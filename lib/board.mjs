// A board: one film at chosen Broadway branches, kept fresh for a public page
// (dev.zyx.tw/avengers-seats). It ports the old one-off service:
// - every hour: the film's showings and the seat map of every future one;
// - while a page polls with watch=1 (in the last WATCH_MS): every minute, only the showings
//   the open pages filter to, at most MINUTE_CAP a minute, the oldest read first.
// Vieshow is never read for a board: the page shows Vieshow maps that Kilo read anyway.
import { CINEMAS as BW, parseId } from "./sources/broadway.mjs"
import { startsAt } from "./movies.mjs"
import { matches } from "./film.mjs"

export const HOUR_MS = 60 * 60_000
export const WATCH_MS = 150_000
export const MINUTE_CAP = 12
const MAX_FILTERS = 64

/**
 * Boards from MOVIES_BOARDS: {"avengers": {"film": "復仇者聯盟：末日崛起", "cinemas": ["bw:Zhubei"]}}.
 * @returns {Record<string, { film: string, cinemas: string[] }>}
 */
export function parseBoards(text) {
  if (!text) return {}
  const raw = JSON.parse(text)
  const out = {}
  for (const [name, b] of Object.entries(raw)) {
    if (!/^[a-z0-9-]{1,40}$/.test(name)) throw new Error(`board name ${name} must be a-z, 0-9 or -`)
    const cinemas = (b.cinemas ?? []).filter((c) => BW.some((x) => x.id === c))
    if (!b.film || !cinemas.length) throw new Error(`board ${name} needs film and Broadway cinemas`)
    out[name] = { film: String(b.film), cinemas }
  }
  return out
}

export class Boards {
  /**
   * @param {object} o
   * @param {import("./movies.mjs").Movies} o.movies
   * @param {Record<string, { film: string, cinemas: string[] }>} o.boards
   */
  constructor({ movies, boards }) {
    this.movies = movies
    this.boards = boards
    this.lastFull = {} // board -> ms
    this.updatedAt = {} // board -> ms
    this.watchers = new Map() // "board|theater|date|slot" -> last poll ms
    this.busy = false
  }

  now() {
    return this.movies.now()
  }

  /** The board's showings as stored, oldest first. */
  showings(name) {
    const b = this.boards[name]
    const rows = this.movies.db.prepare("select json from showings where id like 'bw:%' order by starts_at").all()
    return rows.map((r) => JSON.parse(r.json)).filter((s) => b.cinemas.includes(s.cinema_id) && matches(b.film, s.film, s.film_en))
  }

  async full(name) {
    const b = this.boards[name]
    for (const id of b.cinemas) {
      const c = BW.find((x) => x.id === id)
      this.movies.save(await this.movies.broadway.showings(c, b.film))
    }
    const now = this.now()
    for (const s of this.showings(name)) {
      if (startsAt(s.date, s.time) <= now) continue
      await this.movies.read(s.id).catch((e) => console.error("board read", s.id, e.message))
    }
    this.lastFull[name] = this.now()
    this.updatedAt[name] = this.now()
  }

  async minute(name) {
    const now = this.now()
    const filters = []
    for (const [key, t] of this.watchers) {
      if (now - t > WATCH_MS) this.watchers.delete(key)
      else if (key.startsWith(name + "|")) filters.push(key.split("|").slice(1))
    }
    if (!filters.length) return
    const want = this.showings(name)
      .filter((s) => startsAt(s.date, s.time) > now && filters.some((f) => fits(s, f)))
      .map((s) => ({ s, at: this.movies.lastMap(s.id)?.fetched_at ?? "" }))
      .sort((a, b) => a.at.localeCompare(b.at))
    for (const { s } of want.slice(0, MINUTE_CAP)) await this.movies.read(s.id).catch((e) => console.error("board read", s.id, e.message))
    this.updatedAt[name] = this.now()
  }

  /** One tick: called every minute. */
  async tick() {
    if (this.busy) return
    this.busy = true
    try {
      for (const name of Object.keys(this.boards)) {
        try {
          if (this.now() - (this.lastFull[name] ?? 0) >= HOUR_MS) await this.full(name)
          else await this.minute(name)
        } catch (e) {
          console.error("board", name, e.message)
        }
      }
    } finally {
      this.busy = false
    }
  }

  /** A page poll: remember its filter when it asks to watch. */
  poll(name, f, watch) {
    const key = [name, f.theater, f.date, f.slot].join("|")
    if (watch && (this.watchers.has(key) || this.watchers.size < MAX_FILTERS)) this.watchers.set(key, this.now())
  }

  /** The page's JSON, in the old service's shape. */
  payload(name) {
    const now = this.now()
    const live = [...this.watchers].some(([k, t]) => k.startsWith(name + "|") && now - t <= WATCH_MS)
    const sessions = this.showings(name).map((s) => {
      const p = parseId(s.id)
      const m = this.movies.lastMap(s.id)
      return {
        key: s.id,
        theater: s.cinema,
        program: p.program,
        date: s.date,
        time: oldTime(s.time),
        hall: p.hall,
        hallName: s.hall,
        version: s.version,
        ...(m && { ...m.map, fetchedAt: m.fetched_at }),
      }
    })
    const dates = [...new Set(sessions.map((s) => s.date))].sort()
    return {
      updatedAt: taipeiIso(this.updatedAt[name] ?? newest(sessions)),
      stopped: false,
      mode: live ? "minute" : "hour",
      dates,
      requestsLastHour: this.movies.broadway.http.sentLastHour(new URL(this.movies.broadway.base).host),
      sessions,
      vieshow: this.vieshow(name),
    }
  }

  /** Vieshow showings of the board's film in Hsinchu that Kilo listed, with the map when one was read. */
  vieshow(name) {
    const b = this.boards[name]
    const rows = this.movies.db
      .prepare("select s.json, m.json as map, m.fetched_at from showings s left join maps m on m.showing_id = s.id where s.id like 'vs:%' order by s.starts_at")
      .all()
    const sessions = rows
      .map((r) => ({ s: JSON.parse(r.json), map: r.map ? JSON.parse(r.map) : null, at: r.fetched_at }))
      .filter(({ s }) => s.city === "hsinchu" && matches(b.film, s.film))
      .map(({ s, map, at }) => ({
        key: s.id,
        theater: s.cinema,
        version: s.version,
        ...pageTime(s.date, s.time),
        hall: s.hall,
        ...(map && { rows: map.rows, free: map.free, total: map.free + map.sold, fetchedAt: at }),
      }))
    if (!sessions.length) return null
    return { fetchedAt: sessions.map((s) => s.fetchedAt ?? "").sort().at(-1) || null, sessions }
  }

  known(name, date) {
    return date === "all" || this.showings(name).some((s) => s.date === date)
  }
}

/** Broadway's own way to write a show after midnight, which the old page shows: "25:10" is "01:10隔日". */
export function oldTime(time) {
  const h = Number(time.slice(0, 2))
  return h >= 24 ? `${String(h - 24).padStart(2, "0")}${time.slice(2)}隔日` : time
}

/** Milliseconds as an ISO time in Taiwan, or null. */
const taipeiIso = (ms) => (ms ? new Date(ms + 8 * 3600_000).toISOString().replace("Z", "+08:00").replace(/\.\d{3}/, "") : null)

/** The newest map read among the sessions: the board's age after a restart, when no round has run yet. */
const newest = (sessions) => Math.max(0, ...sessions.map((s) => Date.parse(s.fetchedAt ?? "") || 0)) || null

/** A show after midnight goes on the evening before, as "00:25隔日", the way the page draws Broadway's. */
export function pageTime(date, time) {
  if (Number(time.slice(0, 2)) >= 5) return { date, time }
  const day = new Date(Date.parse(`${date}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)
  return { date: day, time: `${time}隔日` }
}

/** The old page's filter: theater (all, bw, hs, bc), date, slot (am, pm, night). */
export function fits(s, [theater, date, slot]) {
  if (!["all", "bw"].includes(theater) || !["all", s.date].includes(date)) return false
  const h = Number(s.time.slice(0, 2))
  return slot === "all" || { am: h < 12, pm: h >= 12 && h < 17, night: h >= 17 }[slot]
}

