// Parsers against pages and answers saved from the real sites on 2026-12-10.
import assert from "node:assert/strict"
import fs from "node:fs"
import { test } from "node:test"
import { matches, normalise, versionOf } from "../lib/film.mjs"
import { bestBlock, draw, fromBroadway, fromVieshow, score, summary } from "../lib/seats.mjs"
import { parseFilm, parseList } from "../lib/sources/atmovies.mjs"
import { startTime } from "../lib/sources/broadway.mjs"
import { oldTime, pageTime } from "../lib/board.mjs"

const fx = (name) => fs.readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8")

test("film titles match across sources", () => {
  assert.equal(normalise("(3D 數位)復仇者聯盟：末日崛起"), "復仇者聯盟末日崛起")
  assert.equal(versionOf("(3D 數位)復仇者聯盟：末日崛起"), "3D 數位")
  assert.ok(matches("復仇者聯盟", "(數位)復仇者聯盟：末日崛起"))
  assert.ok(matches("avengers", "復仇者聯盟：末日崛起", "AVENGERS: DOOMSDAY"))
  assert.ok(matches("末日崛起", "復仇者聯盟:末日崛起"))
  assert.ok(!matches("沙丘", "復仇者聯盟：末日崛起"))
  assert.ok(!matches("", "anything"))
})

test("Broadway seat view becomes a map, front row first", () => {
  const map = fromBroadway(JSON.parse(fx("bw-seats.json")).Data)
  assert.ok(map.rows.length > 3)
  assert.equal(map.free + map.sold + map.wheel, [...map.rows.map((r) => r.s).join("")].filter((c) => c !== "+").length)
  assert.ok(map.rows.every((r) => r.s.length === r.n.length))
  assert.match(draw(map), /screen/)
})

test("Vieshow seat preview: counts match the page", () => {
  const map = fromVieshow(fx("vs-seats.html"))
  assert.equal(map.free, 142)
  assert.equal(map.sold, 95)
  assert.equal(map.wheel, 8)
  assert.equal(map.rows[0].r, "A")
  assert.equal(map.rows.at(-1).r, "N")
})

test("a page that is not the seat preview is a failure, not an empty hall", () => {
  assert.equal(fromVieshow("<html><title>威秀影城 - VIESHOW CINEMAS</title><body>home</body></html>"), null)
  assert.equal(fromVieshow(""), null)
})

test("best seats: middle rows, middle of the row, aisles break a block", () => {
  // 6 rows, front first. Row D has a block of 2 broken by an aisle in the middle.
  const rows = [
    { r: "A", s: "0000000000" },
    { r: "B", s: "0000000000" },
    { r: "C", s: "1111111111" },
    { r: "D", s: "1110+01111" },
    { r: "E", s: "1111001111" },
    { r: "F", s: "0000000000" },
  ].map((r) => ({ ...r, n: [...r.s].map((c, i) => (c === "+" ? "" : String(i + 1))) }))
  const map = { rows, free: 0, sold: 0, wheel: 0 }
  const best = bestBlock(map, 2)
  assert.deepEqual(best, { row: "E", seats: ["5", "6"], score: best.score })
  assert.equal(bestBlock(map, 3), null)
  // Front rows are never good.
  assert.ok(score(map).filter((s) => s.row === "A").every((s) => !s.good))
  assert.equal(summary(map, 2).best_block.row, "E")
})

test("atmovies: film list and one film's showings in a region", () => {
  const films = parseList(fx("at-now.html"))
  assert.ok(films.length > 20)
  assert.ok(films.every((f) => /^f[a-z0-9]+$/.test(f.id) && f.title))
  const g = parseFilm(fx("at-film-a35.html"))
  assert.equal(g.length, 6)
  assert.deepEqual(g[0], { theater_id: "t03505", theater: "新竹大遠百威秀影城", version: "國語版", times: ["12:00", "16:20", "18:30"] })
  assert.deepEqual(parseFilm(fx("at-film-none.html")), [])
})

test("Broadway after-midnight times count past 24", () => {
  assert.equal(startTime("09:50"), "09:50")
  assert.equal(startTime("01:10隔日"), "25:10")
  assert.equal(startTime("x"), "")
  assert.equal(oldTime("25:10"), "01:10隔日")
  assert.equal(oldTime("09:50"), "09:50")
  assert.deepEqual(pageTime("2026-12-17", "00:25"), { date: "2026-12-16", time: "00:25隔日" })
  assert.deepEqual(pageTime("2026-12-17", "16:40"), { date: "2026-12-17", time: "16:40" })
})
