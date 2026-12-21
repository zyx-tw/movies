// The service with every source faked: no test sends a request off the machine.
import assert from "node:assert/strict"
import fs from "node:fs"
import { test } from "node:test"
import { AgentQueue } from "../lib/agent.mjs"
import { Boards } from "../lib/board.mjs"
import { openDb } from "../lib/db.mjs"
import { Movies } from "../lib/movies.mjs"
import { createServer } from "../lib/server.mjs"
import { Atmovies } from "../lib/sources/atmovies.mjs"
import { Broadway } from "../lib/sources/broadway.mjs"
import { ShinKong } from "../lib/sources/shinkong.mjs"
import { PAUSE_MS, Vieshow } from "../lib/sources/vieshow.mjs"

const fx = (name) => fs.readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8")
const NOW = Date.parse("2026-12-10T20:00:00+08:00")

/** A fake Polite: answers from fixtures by URL. */
function fakeHttp(routes) {
  const calls = []
  const answer = (url) => {
    calls.push(url)
    for (const [re, v] of routes) if (re.test(url)) return typeof v === "function" ? v(url) : v
    throw new Error(`no fake for ${url}`)
  }
  return { calls, json: async (_s, url) => answer(url), text: async (_s, url) => answer(url), sentLastHour: () => calls.length }
}

const vsSeats = fx("vs-seats.html")
// The same hall with every seat free: the real page has its middle rows sold out.
const vsEmpty = vsSeats.replaceAll("label label-danger", "label label-info")
const VS_MOVIES = [
  { strText: "(3D 數位)復仇者聯盟：末日崛起", strValue: "HO00018010" },
  { strText: "(數位)沙丘：第三部", strValue: "HO00018066" },
]
const VS_SESSIONS = [
  { strValue: "cinemacode=2&txtSessionId=1170267", strText: "16:40" },
  { strValue: "cinemacode=2&txtSessionId=1170265", strText: "00:25" },
]

/** A fake kilo agent: polls the queue and answers like the real browser would. */
function fakeAgent(agent, { page = () => ({ ok: true, status: 200, final_url: "x", title: "場次座位預覽", html: vsEmpty }) } = {}) {
  const jobs = []
  let stop = false
  ;(async () => {
    while (!stop) {
      const job = await agent.next(20)
      if (!job) continue
      jobs.push(job)
      if (job.kind === "xhr") {
        const results = job.urls.map((u) => ({
          status: 200,
          body: JSON.stringify(u.includes("GetLstDicMovie") ? (u.endsWith("cinema=2%7CHS") ? VS_MOVIES : []) : VS_SESSIONS),
        }))
        agent.done(job.id, { ok: true, results })
      } else agent.done(job.id, page(job))
    }
  })()
  return { jobs, stop: () => (stop = true) }
}

function setup(o = {}) {
  let now = o.now ?? NOW
  const clock = () => now
  const db = openDb(":memory:")
  const agent = new AgentQueue({ now: clock, graceMs: 0 })
  const bwHttp = fakeHttp([
    [/GetMovieList\/Zhubei/, JSON.parse(fx("bw-movies.json"))],
    [/GetMovieList\/Taipei/, { Data: [] }],
    [/GetMovieAlltime/, JSON.parse(fx("bw-times.json"))],
    [/GetSeatView/, o.bwSeats ?? JSON.parse(fx("bw-seats.json"))],
  ])
  const atHttp = fakeHttp([
    [/\/movie\/(now|next)\//, fx("at-now.html")],
    [/\/showtime\//, fx("at-film-a35.html")],
  ])
  const skHttp = fakeHttp([
    [/\/Sessions\//, o.skSessions ?? fx("sk-sessions.html")],
    [/\/Booking\//, fx("sk-seats.html")],
  ])
  const vieshow = new Vieshow(agent, { now: clock })
  const movies = new Movies({ db, broadway: new Broadway(bwHttp, "https://bw.test"), shinkong: new ShinKong(skHttp, "https://sk.test"), atmovies: new Atmovies(atHttp, "https://at.test"), vieshow, now: clock })
  return { db, agent, movies, vieshow, bwHttp, skHttp, atHttp, tick: (ms) => (now += ms) }
}

test("showtimes joins Broadway and Vieshow, and drops their atmovies copies", async () => {
  const s = setup({ now: Date.parse("2026-12-16T08:00:00+08:00") })
  const a = fakeAgent(s.agent)
  try {
    const r = await s.movies.showtimes({ film: "復仇者聯盟", city: "hsinchu", date: "2026-12-16" })
    assert.ok(r.sources.every((x) => x.ok), JSON.stringify(r.sources))
    const bw = r.showings.filter((x) => x.id.startsWith("bw:"))
    const vs = r.showings.filter((x) => x.id.startsWith("vs:"))
    assert.ok(bw.length > 0)
    assert.equal(vs.length, 2)
    const v = vs.find((x) => x.id === "vs:2:1170267")
    assert.equal(v.version, "3D 數位")
    assert.equal(v.time, "16:40")
    // Listed under 12-16, it starts after midnight.
    const late = vs.find((x) => x.id === "vs:2:1170265")
    assert.deepEqual([late.date, late.time], ["2026-12-17", "00:25"])
    // atmovies answered for today, but its Broadway and Vieshow rows are dropped.
    assert.ok(!r.showings.some((x) => x.id.startsWith("at:") && /百老匯|威秀/.test(x.cinema)))
    // Two agent jobs: the film lists of 3 Hsinchu cinemas, then 1 session list.
    assert.deepEqual(a.jobs.map((j) => j.urls.length), [3, 1])
    // Another date reuses the film lists: only the sessions are asked.
    await s.movies.showtimes({ film: "復仇者聯盟", city: "hsinchu", date: "2026-12-17" })
    assert.deepEqual(a.jobs.map((j) => j.urls.length), [3, 1, 1])
    // A cinema filter keeps only that cinema, from every source.
    const one = await s.movies.showtimes({ film: "復仇者聯盟", city: "hsinchu", date: "2026-12-18", cinema: "巨城" })
    assert.ok(one.showings.every((x) => x.cinema.includes("巨城")))
    assert.equal(a.jobs.length, 3)
  } finally {
    a.stop()
  }
})

test("Taoyuan: Shin Kong by hall type with seats and a watch, both Vieshow cinemas asked", async () => {
  const s = setup({ now: Date.parse("2026-12-15T18:00:00+08:00") })
  const a = fakeAgent(s.agent)
  try {
    const r = await s.movies.showtimes({ film: "沙丘", city: "taoyuan", date: "2026-12-16" })
    assert.ok(r.sources.every((x) => x.ok), JSON.stringify(r.sources))
    assert.deepEqual(a.jobs[0].urls.map((u) => decodeURIComponent(u.split("cinema=")[1])), ["20|TY", "33|TG"])
    const dolby = r.showings.filter((x) => x.version === "Dolby Cinema")
    assert.deepEqual(dolby.map((x) => [x.id, x.cinema, x.time, x.seat_map]), [
      ["sk:1004:HO00005075:378363", "桃園青埔新光影城", "12:25", "yes"],
      ["sk:1004:HO00005075:378364", "桃園青埔新光影城", "18:40", "yes"],
    ])
    const seats = await s.movies.seats({ showing: dolby[0].id })
    assert.equal(seats.free, 147)
    assert.equal(seats.showing.hall, "Dolby")
    assert.equal(s.movies.watch({ showing: dolby[1].id }).every_minutes, 5)
    // The name atmovies uses finds the cinema too.
    const byName = await s.movies.showtimes({ film: "沙丘", city: "taoyuan", date: "2026-12-16", cinema: "桃園新光影城" })
    assert.ok(byName.showings.length > 0)
  } finally {
    a.stop()
  }
})

test("a Shin Kong page that is not the showtimes is a named failure", async () => {
  const s = setup({ now: Date.parse("2026-12-15T18:00:00+08:00"), skSessions: "<html>home</html>" })
  const r = await s.movies.showtimes({ film: "沙丘", city: "taoyuan", date: "2026-12-16", cinema: "青埔" })
  const sk = r.sources.find((x) => x.source === "shinkong")
  assert.equal(sk.ok, false)
  assert.match(r.notes.join(" "), /failed/)
})

test("seats reads a Vieshow showing through the agent and finds the best block", async () => {
  const s = setup()
  const a = fakeAgent(s.agent)
  try {
    s.movies.save([{ id: "vs:2:1170267", cinema: "新竹大遠百威秀", city: "hsinchu", film: "復仇者聯盟：末日崛起", version: "3D 數位", date: "2026-12-16", time: "16:40", hall: "", url: "u" }])
    const r = await s.movies.seats({ showing: "vs:2:1170267", size: 2 })
    assert.equal(r.free, 237)
    assert.equal(r.best_block.seats.length, 2)
    assert.equal(a.jobs[0].kind, "page")
    assert.equal(a.jobs[0].referer, "https://www.vscinemas.com.tw/")
    assert.equal(s.movies.showing("vs:2:1170267").hall, "第8廳")
  } finally {
    a.stop()
  }
})

test("a Vieshow page that is not the preview pauses Vieshow for an hour", async () => {
  const s = setup()
  const a = fakeAgent(s.agent, { page: () => ({ ok: true, status: 200, final_url: "https://www.vscinemas.com.tw/", title: "home", html: "<html></html>" }) })
  try {
    await assert.rejects(s.movies.read("vs:2:1170267"), /paused for an hour/)
    await assert.rejects(s.movies.read("vs:2:1170267"), /paused until/)
    assert.equal(a.jobs.length, 1)
    s.tick(PAUSE_MS + 1)
    await s.movies.read("vs:2:1170267").catch(() => {})
    assert.equal(a.jobs.length, 2)
  } finally {
    a.stop()
  }
})

test("a navigation the site breaks pauses Vieshow; a browser that does not start does not", async () => {
  const s = setup()
  let answer = { ok: false, error: "the browser did not start: x" }
  const a = fakeAgent(s.agent, { page: () => answer })
  try {
    await assert.rejects(s.movies.read("vs:2:1170267"), /browser did not start/)
    assert.equal(s.vieshow.blocked(), "")
    answer = { ok: false, site: true, error: "net::ERR_HTTP_RESPONSE_CODE_FAILURE" }
    await assert.rejects(s.movies.read("vs:2:1170267"), /paused for an hour/)
    assert.match(s.vieshow.blocked(), /paused until/)
  } finally {
    a.stop()
  }
})

test("a job waits a moment for an agent that is coming back", async () => {
  const agent = new AgentQueue({ graceMs: 2000, sleep: (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 20))) })
  setTimeout(async () => {
    const job = await agent.next(1000)
    agent.done(job.id, { ok: true, status: 200 })
  }, 50)
  assert.equal((await agent.run({ kind: "page", url: "u" })).status, 200)
})

test("with no agent polling, Vieshow fails with the fix", async () => {
  const s = setup()
  await assert.rejects(s.movies.read("vs:2:1170267"), /agent is offline/)
})

test("a Vieshow watch: one at a time, every 15 minutes, and on-demand reads answer from the last read", async () => {
  const s = setup()
  const a = fakeAgent(s.agent)
  try {
    const base = { cinema: "新竹大遠百威秀", city: "hsinchu", film: "復仇者聯盟：末日崛起", version: "3D 數位", date: "2026-12-16", hall: "", url: "u" }
    s.movies.save([{ ...base, id: "vs:2:1", time: "16:40" }, { ...base, id: "vs:2:2", time: "19:40" }])
    s.movies.watch({ showing: "vs:2:1", size: 2 })
    assert.throws(() => s.movies.watch({ showing: "vs:2:2" }), /one Vieshow showing is watched at a time/)
    await s.movies.check()
    assert.equal(a.jobs.length, 1)
    await s.movies.check() // not due yet
    assert.equal(a.jobs.length, 1)
    // On demand while the watch runs: no new page load, the last read with a note.
    const r = await s.movies.seats({ showing: "vs:2:1" })
    assert.equal(a.jobs.length, 1)
    assert.match(r.notes[0], /watch on vs:2:1 is running/)
    await assert.rejects(s.movies.seats({ showing: "vs:2:2" }), /no earlier read/)
    s.tick(15 * 60_000)
    await s.movies.check()
    assert.equal(a.jobs.length, 2)
    // One notice for the first time good seats were free, none for the second read.
    const n = s.movies.offer()
    assert.equal(n.length, 1)
    assert.match(n[0].text, /好位通知/)
    s.movies.unwatch({ showing: "vs:2:1" })
    assert.equal(s.vieshow.watching, null)
  } finally {
    a.stop()
  }
})

test("a Broadway watch tells Kilo again only after the seats were gone, and ends at the start", async () => {
  const full = JSON.parse(fx("bw-seats.json"))
  const soldOut = { status: true, Data: full.Data.map((r) => ({ ...r, cols: r.cols.map((c) => ({ ...c, seatkind: c.seatkind === "0" ? "1" : c.seatkind })) })) }
  let answer = full
  const s = setup({ bwSeats: undefined })
  s.movies.broadway.http = fakeHttp([[/GetSeatView/, () => answer]])
  const id = "bw:Zhubei:0000989:2026-12-16:09-50:0002"
  s.movies.save([{ id, cinema: "百老匯竹北", city: "hsinchu", film: "復仇者聯盟：末日崛起", version: "數位/英文", date: "2026-12-16", time: "09:50", hall: "2廳", url: "u" }])
  s.movies.watch({ showing: id, size: 2 })
  await s.movies.check()
  const first = s.movies.offer()
  assert.equal(first.length, 1, JSON.stringify(first))
  s.movies.ack(first.map((n) => n.id))
  answer = soldOut
  s.tick(5 * 60_000)
  await s.movies.check()
  answer = full
  s.tick(5 * 60_000)
  await s.movies.check()
  s.tick(5 * 60_000)
  await s.movies.check()
  const again = s.movies.offer()
  assert.equal(again.length, 1)
  s.movies.ack(again.map((n) => n.id))
  s.tick(7 * 24 * 3600_000)
  await s.movies.check()
  const end = s.movies.offer()
  assert.equal(end.at(-1).kind, "ended")
  assert.equal(s.movies.watches().length, 0)
})

test("HTTP: health, token gate, tools, the agent loop and the public board", async () => {
  const s = setup({ now: Date.parse("2026-12-15T12:00:00+08:00") })
  const boards = new Boards({ movies: s.movies, boards: { avengers: { film: "復仇者聯盟：末日崛起", cinemas: ["bw:Zhubei"] } } })
  await boards.tick()
  const server = createServer({ movies: s.movies, agent: s.agent, boards, token: "t", pollMs: 50 })
  await new Promise((r) => server.listen(0, "127.0.0.1", r))
  const base = `http://127.0.0.1:${server.address().port}`
  const post = (path, body, token = "t") =>
    fetch(base + path, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...(token && { authorization: `Bearer ${token}` }) },
      body: JSON.stringify(body),
    })
  try {
    assert.equal((await fetch(base + "/healthz")).status, 200)
    assert.equal((await post("/mcp", { jsonrpc: "2.0", id: 1, method: "tools/list" }, "")).status, 401)
    const list = await (await post("/mcp", { jsonrpc: "2.0", id: 1, method: "tools/list" })).json()
    assert.deepEqual(list.result.tools.map((t) => t.name).sort(), ["seats", "showtimes", "unwatch", "watch", "watches"])

    // The agent long-polls and gets nothing; a notice comes back at once.
    assert.deepEqual(await (await post("/api/agent/next", {})).json(), { job: null, notices: [] })
    s.movies.notice({ id: 1, showing_id: "x" }, "seats", "hello")
    const got = await (await post("/api/agent/next", {})).json()
    assert.equal(got.notices[0].text, "hello")
    assert.deepEqual(await (await post("/api/ack", { ids: [got.notices[0].id] })).json(), { acked: 1 })

    // The board: public, read only, the old page's shape.
    const b = await fetch(base + "/v1/seats?board=avengers&theater=all&date=all&slot=all&watch=1")
    assert.equal(b.status, 200)
    assert.equal(b.headers.get("access-control-allow-origin"), "*")
    const page = await b.json()
    assert.equal(page.mode, "minute")
    assert.ok(page.sessions.length > 0)
    assert.ok(page.sessions[0].rows)
    assert.equal(page.sessions[0].theater, "百老匯竹北")
    // After a restart the board's age comes from the stored maps.
    boards.updatedAt = {}
    assert.ok((await (await fetch(base + "/v1/seats?board=avengers")).json()).updatedAt)
    // A Vieshow showing Kilo listed shows up; its map only after a read.
    s.movies.save([{ id: "vs:2:9", cinema: "新竹大遠百威秀", city: "hsinchu", film: "復仇者聯盟：末日崛起", version: "數位", date: "2026-12-16", time: "21:15", hall: "", url: "u" }])
    const v = (await (await fetch(base + "/v1/seats?board=avengers")).json()).vieshow
    assert.deepEqual([v.sessions.length, v.sessions[0].key, v.sessions[0].rows], [1, "vs:2:9", undefined])
    assert.equal((await fetch(base + "/v1/seats?board=nope")).status, 404)
    assert.equal((await fetch(base + "/v1/seats?board=avengers&slot=bad")).status, 400)
  } finally {
    server.close()
  }
})

test("MCP standard: both protocol eras, no echoed version, strict tools, a 401 challenge", async () => {
  const s = setup()
  const boards = new Boards({ movies: s.movies, boards: {} })
  const server = createServer({ movies: s.movies, agent: s.agent, boards, token: "t", version: "1.2.3", pollMs: 50 })
  await new Promise((r) => server.listen(0, "127.0.0.1", r))
  const url = `http://127.0.0.1:${server.address().port}/mcp`
  const META = {
    "io.modelcontextprotocol/protocolVersion": "2026-07-28",
    "io.modelcontextprotocol/clientInfo": { name: "t", version: "0" },
    "io.modelcontextprotocol/clientCapabilities": {},
  }
  const rpc = async (method, params, headers = {}, token = "t") => {
    const r = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...(token && { authorization: `Bearer ${token}` }), ...headers },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    })
    return { status: r.status, headers: r.headers, body: await r.json().catch(() => null) }
  }
  const modern = (method, params = {}) =>
    rpc(method, { ...params, _meta: META }, { "mcp-protocol-version": "2026-07-28", "mcp-method": method, ...(params.name && { "mcp-name": params.name }) })
  try {
    const init = (v) => rpc("initialize", { protocolVersion: v, capabilities: {}, clientInfo: { name: "t", version: "0" } })
    assert.equal((await init("2025-11-25")).body.result.protocolVersion, "2025-11-25")
    assert.equal((await init("1999-01-01")).body.result.protocolVersion, "2025-11-25")
    assert.equal((await init("2025-11-25")).body.result.serverInfo.version, "1.2.3")
    assert.equal((await rpc("tools/list", {}, { "mcp-protocol-version": "1999-01-01" })).status, 400)

    const discover = await modern("server/discover")
    assert.deepEqual(discover.body.result.supportedVersions, ["2026-07-28"])
    const { tools } = (await modern("tools/list")).body.result
    for (const t of tools) {
      assert.ok(t.title, `${t.name} has a title`)
      assert.equal(typeof t.annotations.readOnlyHint, "boolean", `${t.name} readOnlyHint`)
      assert.equal(typeof t.annotations.destructiveHint, "boolean", `${t.name} destructiveHint`)
      assert.equal(t.inputSchema.additionalProperties, false, `${t.name} refuses extra arguments`)
    }
    assert.equal((await modern("tools/call", { name: "watches", arguments: {} })).body.result.isError, undefined)

    const unknown = await rpc("tools/call", { name: "nope", arguments: {} }, { "mcp-protocol-version": "2025-11-25" })
    assert.equal(unknown.body.error.code, -32602)
    const extra = await rpc("tools/call", { name: "watches", arguments: { bogus: 1 } }, { "mcp-protocol-version": "2025-11-25" })
    assert.equal(extra.body.result.isError, true)

    const none = await rpc("tools/list", {}, {}, "")
    assert.equal(none.status, 401)
    assert.equal(none.headers.get("www-authenticate"), 'Bearer realm="movies"')
    const bad = await rpc("tools/list", {}, {}, "wrong")
    assert.match(bad.headers.get("www-authenticate"), /error="invalid_token"/)
  } finally {
    server.close()
  }
})

// ---- the npm package ------------------------------------------------------

test("local: the instructions and tools never mention Kilo or zyx; hosted keeps them", async () => {
  const { Client } = await import("@modelcontextprotocol/client")
  const { InMemoryTransport } = await import("@modelcontextprotocol/server")
  const { makeServer } = await import("../lib/mcp.mjs")
  const { HOSTED_MCP } = await import("../lib/hosted.mjs")
  const read = async (hosted) => {
    const client = new Client({ name: "test", version: "0" })
    const [a, b] = InMemoryTransport.createLinkedPair()
    await makeServer(setup().movies, "test", hosted).connect(a)
    await client.connect(b)
    return { client, text: JSON.stringify([client.getInstructions(), await client.listTools()]) }
  }
  const local = await read(null)
  assert.deepEqual(local.text.match(/Kilo|zyx/gi), null)
  assert.match((await read(HOSTED_MCP)).text, /Kilo/)
  const r = await local.client.callTool({ name: "watches", arguments: {} })
  assert.deepEqual(JSON.parse(r.content[0].text), { watches: [], reached: [] })
})

test("local: watches hands over each notice once, and the watch note names no one", async () => {
  const s = setup()
  const id = "bw:Zhubei:0000989:2026-12-16:09-50:0002"
  s.movies.save([{ id, cinema: "百老匯竹北", city: "hsinchu", film: "復仇者聯盟：末日崛起", version: "數位/英文", date: "2026-12-16", time: "09:50", hall: "2廳", url: "u" }])
  const w = s.movies.watch({ showing: id, size: 2 })
  assert.match(w.note, /watches tool/)
  await s.movies.check()
  const first = s.movies.watchesAndNotices()
  assert.equal(first.reached.length, 1)
  assert.equal(first.reached[0].kind, "seats")
  assert.equal(first.watches.length, 1)
  assert.equal(s.movies.watchesAndNotices().reached.length, 0)
})

test("local: Vieshow off fails as a source with the fix, and does not pause", async () => {
  const { VieshowOff } = await import("../lib/chrome.mjs")
  const s = setup()
  s.movies.vieshow = new Vieshow(new VieshowOff(), { now: () => NOW })
  const r = await s.movies.showtimes({ film: "復仇者", city: "hsinchu", date: "2026-12-10" })
  const vs = r.sources.find((x) => x.source === "vieshow")
  assert.equal(vs.ok, false)
  assert.match(vs.error, /MOVIES_VIESHOW=chrome/)
  assert.equal(s.movies.vieshow.blocked(), "")
  assert.equal(r.sources.find((x) => x.source === "atmovies").ok, true)
})

/** A fake playwright: one browser, pages that answer like Vieshow. */
function fakePlaywright({ home = 200, api = 200 } = {}) {
  const log = []
  const page = () => ({
    closed: false,
    current: "about:blank",
    async goto(url) {
      log.push(`goto ${url}`)
      this.current = url
      return { status: () => home }
    },
    url() {
      return this.current
    },
    isClosed() {
      return this.closed
    },
    async waitForTimeout() {},
    async evaluate(_fn, u) {
      log.push(`fetch ${u}`)
      return { status: api, body: "[]" }
    },
    async title() {
      return "場次座位預覽"
    },
    async content() {
      return "<html></html>"
    },
    async close() {
      this.closed = true
    },
  })
  const browser = { connected: true, isConnected: () => browser.connected, newContext: async () => ({ newPage: async () => page() }), close: async () => (browser.connected = false) }
  return { log, load: async () => ({ chromium: { launch: async (o) => (log.push(`launch headless=${o.headless} ${o.channel}`), browser) } }) }
}

test("local: the Chrome agent opens a window, runs the hosted agent's jobs and reports site failures", async () => {
  const { ChromeAgent } = await import("../lib/chrome.mjs")
  const fake = fakePlaywright()
  const agent = new ChromeAgent({ load: fake.load })
  const r = await agent.run({ kind: "xhr", origin: "https://www.vscinemas.com.tw/", urls: ["https://www.vscinemas.com.tw/api/a", "https://www.vscinemas.com.tw/api/b"], gapMs: 0 })
  assert.deepEqual(r.results.map((x) => x.status), [200, 200])
  assert.equal(fake.log[0], "launch headless=false chrome")
  const p = await agent.run({ kind: "page", url: "https://sales.vscinemas.com.tw/x", referer: "https://www.vscinemas.com.tw/" })
  assert.equal(p.status, 200)
  await agent.close()

  const blocked = new ChromeAgent({ load: fakePlaywright({ home: 403 }).load })
  await assert.rejects(blocked.run({ kind: "xhr", origin: "https://www.vscinemas.com.tw/", urls: ["u"], gapMs: 0 }), (e) => e.site === true && /403/.test(e.message))
  await blocked.close()
})

test("local: the npm bin speaks MCP on stdio and writes nothing else to stdout", async () => {
  const { spawn } = await import("node:child_process")
  const os = await import("node:os")
  const path = await import("node:path")
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "movies-bin-"))
  const bin = new URL("../bin/movies-mcp.mjs", import.meta.url).pathname
  const child = spawn(process.execPath, [bin], { env: { ...process.env, MOVIES_DATA: dir }, stdio: ["pipe", "pipe", "pipe"] })
  let out = ""
  child.stdout.on("data", (d) => (out += d))
  const send = (m) => child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n")
  send({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "0" } } })
  send({ method: "notifications/initialized" })
  send({ id: 2, method: "tools/list" })
  const deadline = Date.now() + 10_000
  while (!out.includes('"id":2') && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50))
  child.stdin.end()
  await new Promise((r) => child.on("close", r))
  const lines = out.trim().split("\n").map((l) => JSON.parse(l))
  const tools = lines.find((m) => m.id === 2).result.tools.map((t) => t.name).sort()
  assert.deepEqual(tools, ["seats", "showtimes", "unwatch", "watch", "watches"])
  assert.ok(fs.existsSync(path.join(dir, "movies.db")))
  fs.rmSync(dir, { recursive: true })
})

test("local: the data directory is fixed per person and MOVIES_DATA moves it", async () => {
  const { dataDir } = await import("../lib/datadir.mjs")
  assert.equal(dataDir({ MOVIES_DATA: "/x" }, "linux", "/h"), "/x")
  assert.equal(dataDir({}, "linux", "/h"), "/h/.local/share/zyx-tw-movies")
  assert.equal(dataDir({}, "darwin", "/h"), "/h/Library/Application Support/zyx-tw-movies")
})

test("a cookie hop follows one redirect on the same host with its cookies, and no other host", async () => {
  const { Polite } = await import("../lib/http.mjs")
  const seen = []
  const site = (location) => async (url, init) => {
    seen.push([url, init.headers.cookie ?? ""])
    if (seen.length % 2) return new Response(null, { status: 302, headers: { location, "set-cookie": "sid=1; path=/; HttpOnly" } })
    return new Response("the page")
  }
  const http = new Polite({ fetch: site("/b"), gapMs: 0 })
  assert.equal(await http.text("x", "https://x.test/a", { cookieHop: true }), "the page")
  assert.deepEqual(seen, [["https://x.test/a", ""], ["https://x.test/b", "sid=1"]])
  seen.length = 0
  const away = new Polite({ fetch: site("https://other.test/"), gapMs: 0 })
  await assert.rejects(away.text("x", "https://x.test/a", { cookieHop: true }), /redirected to other.test/)
  assert.equal(seen.length, 1)
})
