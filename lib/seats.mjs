// One seat map shape for every cinema, and where the good seats are.
//
// A map is { rows: [{ r, s, n }], free, sold, wheel }:
//   r  the row label ("A", "5")
//   s  one character per position: 0 free, 1 taken, - wheelchair space, + no seat (aisle, gap)
//   n  the seat number at each position ("" where there is no seat)
// rows[0] is the row nearest the screen, in both Broadway's and Vieshow's own previews.

const SEAT = /[01-]/

/** Count and drop empty rows at the front and back. */
export function finish(rows) {
  while (rows.length && !SEAT.test(rows[0].s)) rows.shift()
  while (rows.length && !SEAT.test(rows[rows.length - 1].s)) rows.pop()
  const all = rows.map((r) => r.s).join("")
  return { rows, free: count(all, "0"), sold: count(all, "1"), wheel: count(all, "-") }
}

const count = (s, c) => s.split(c).length - 1

/** Broadway's GetSeatView answer (Data: rows of cols with seatkind and arrayX). */
export function fromBroadway(data) {
  const rows = []
  for (const r of data ?? []) {
    const cols = [...(r.cols ?? [])].sort((a, b) => Number(a.arrayX) - Number(b.arrayX))
    rows.push({
      r: cols.find((c) => c.row)?.row ?? "",
      s: cols.map((c) => (["0", "1", "-"].includes(c.seatkind) ? c.seatkind : "+")).join(""),
      n: cols.map((c) => c.col ?? ""),
    })
  }
  return finish(rows)
}

/**
 * Vieshow's 場次座位預覽 page. Returns null when the HTML is not that page: a redirect to the
 * home page or a bot challenge must never read as "no free seats".
 */
export function fromVieshow(html) {
  const start = html.indexOf('id="GridViewSessionSeats"')
  if (start < 0) return null
  const table = html.slice(start, html.indexOf("</table>", start))
  const rows = []
  for (const tr of table.match(/<tr[^>]*>[\s\S]*?<\/tr>/g) ?? []) {
    let s = ""
    const n = []
    let label = ""
    for (const td of tr.match(/<td[^>]*>[\s\S]*?<\/td>/g) ?? []) {
      const seat = /class="label label-(info|danger)"[^>]*title="([A-Z]+)(\d+)"/.exec(td)
      if (seat) {
        s += seat[1] === "info" ? "0" : "1"
        n.push(String(Number(seat[3])))
        label ||= seat[2]
      } else if (/wheelchair/i.test(td)) {
        s += "-"
        n.push("")
      } else {
        s += "+"
        n.push("")
      }
    }
    rows.push({ r: label, s, n })
  }
  const map = finish(rows)
  return map.rows.length ? map : null
}

/**
 * Shin Kong's 選擇座位 page: one block per column, left to right, each from the front row (A) back.
 * Returns null when the page is another one, or when its own "剩 N 座位" disagrees with the map.
 */
export function fromShinKong(html) {
  const columns = html
    .slice(Math.max(html.indexOf('id="seat_map_windows"'), 0))
    .split('<div class="seat_indicator">')
    .slice(1)
    .map((col) =>
      [...col.matchAll(/<div class="seat seat-item([^"]*)"([\s\S]*?)>\s*<\/div>/g)].map(([, look, data]) => ({
        s: /skc_bg_red_wheelchair/.test(look) ? "-" : /bg-white/.test(look) ? "0" : /skc_bg_red/.test(look) ? "1" : "+",
        n: /data-seat-id="([^"]*)"/.exec(data)?.[1] ?? "",
        r: /data-physical-name="([^"]*)"/.exec(data)?.[1] ?? "",
      })),
    )
    .filter((col) => col.length)
  if (!columns.length) return null
  const hall = /data-movie-screennamealt="([^"]*)"/.exec(html)?.[1].trim() ?? ""
  // Sofa halls sell boxes of 2 (an odd seat and the next even one): put a gap between boxes, so
  // that 2 seats side by side are one box.
  const box = (a, b) => a && b && Math.ceil(a / 2) === Math.ceil(b / 2)
  const wide = /BOX|Sealy/i.test(hall)
    ? columns.flatMap((col, i) => {
        const next = columns[i + 1]
        const inside = next?.some((c, y) => box(Number(c.n), Number(col[y]?.n)))
        return next && !inside ? [col, col.map((c) => ({ s: "+", n: "", r: c.r }))] : [col]
      })
    : columns
  const rows = wide[0].map((_, y) => ({
    r: wide.find((col) => /[01-]/.test(col[y]?.s ?? ""))?.[y].r ?? "",
    s: wide.map((col) => col[y]?.s ?? "+").join(""),
    n: wide.map((col) => (col[y]?.s === "-" ? "" : (col[y]?.n ?? ""))),
  }))
  const map = finish(rows)
  const left = /剩\s*(\d+)\s*座位/.exec(html)?.[1]
  if (!map.rows.length || Number(left) !== map.free) return null
  return { ...map, hall }
}

/**
 * Score every free seat: 0 is the best spot, two thirds of the way back and in the middle.
 * The good zone is the middle rows (from a third back to 85 % back) and the middle 60 % of a row.
 */
export function score(map) {
  const seatRows = map.rows.filter((r) => SEAT.test(r.s))
  const last = Math.max(seatRows.length - 1, 1)
  const out = []
  let ri = 0
  for (const row of map.rows) {
    if (!SEAT.test(row.s)) continue
    const first = row.s.search(SEAT)
    const end = row.s.length - [...row.s].reverse().join("").search(SEAT) - 1
    const mid = (first + end) / 2
    const half = Math.max((end - first) / 2, 1)
    const depth = ri / last
    for (let x = 0; x < row.s.length; x++) {
      if (row.s[x] !== "0") continue
      const across = Math.abs(x - mid) / half
      out.push({
        row: row.r,
        seat: row.n[x],
        x,
        ri,
        good: depth >= 1 / 3 && depth <= 0.85 && across <= 0.6,
        score: Math.round((Math.abs(depth - 2 / 3) + across * 0.8) * 1000) / 1000,
      })
    }
    ri++
  }
  return out.sort((a, b) => a.score - b.score)
}

/**
 * The best block of `size` free seats side by side in the good zone, or null.
 * Seats are side by side when their positions touch: an aisle (+) breaks a block.
 */
export function bestBlock(map, size = 2) {
  const scored = score(map).filter((s) => s.good)
  const at = new Map(scored.map((s) => [`${s.ri}:${s.x}`, s]))
  let best = null
  for (const s of scored) {
    const block = [s]
    for (let k = 1; k < size; k++) {
      const next = at.get(`${s.ri}:${s.x + k}`)
      if (!next) break
      block.push(next)
    }
    if (block.length < size) continue
    const total = block.reduce((a, b) => a + b.score, 0) / size
    if (!best || total < best.score) best = { row: s.row, seats: block.map((b) => b.seat), score: Math.round(total * 1000) / 1000 }
  }
  return best
}

/** What the tools and the page get: the map, the counts and the best seats. */
export function summary(map, size = 2) {
  const scored = score(map)
  return {
    free: map.free,
    sold: map.sold,
    wheelchair: map.wheel,
    good_free: scored.filter((s) => s.good).length,
    best: scored.slice(0, 8).map((s) => `${s.row}-${s.seat}`),
    best_block: bestBlock(map, size),
  }
}

/** The map as text, screen at the top: . free, x taken, w wheelchair, space no seat. */
export function draw(map) {
  const width = Math.max(...map.rows.map((r) => r.r.length), 1)
  const lines = map.rows.map((r) => `${r.r.padStart(width)} ${[...r.s].map((c) => ({ 0: ".", 1: "x", "-": "w" })[c] ?? " ").join("")}`)
  return [`${" ".repeat(width)} screen`, ...lines].join("\n")
}
