// The service: reads its settings from the environment, listens, and runs the minute tick
// (due watches, then boards).
import fs from "node:fs"
import path from "node:path"
import { AgentQueue } from "./lib/agent.mjs"
import { Boards, parseBoards } from "./lib/board.mjs"
import { openDb } from "./lib/db.mjs"
import { Polite } from "./lib/http.mjs"
import { HOSTED_TEXT } from "./lib/hosted.mjs"
import { Movies } from "./lib/movies.mjs"
import { createServer } from "./lib/server.mjs"
import { Atmovies } from "./lib/sources/atmovies.mjs"
import { Broadway } from "./lib/sources/broadway.mjs"
import { ShinKong } from "./lib/sources/shinkong.mjs"
import { Vieshow } from "./lib/sources/vieshow.mjs"

const data = process.env.MOVIES_DATA || "./data"
fs.mkdirSync(data, { recursive: true })
const db = openDb(path.join(data, "movies.db"))
const agent = new AgentQueue()
const movies = new Movies({
  db,
  // Broadway: the old service's pace, 1 s apart. atmovies: a few pages, cached for an hour.
  broadway: new Broadway(new Polite({ perMinute: 30, gapMs: 1000, maxWaitMs: 120_000 })),
  shinkong: new ShinKong(new Polite({ perMinute: 12, gapMs: 2000, maxWaitMs: 60_000 })),
  atmovies: new Atmovies(new Polite({ perMinute: 6, gapMs: 2000 })),
  vieshow: new Vieshow(agent),
  text: HOSTED_TEXT,
})
const boards = new Boards({ movies, boards: parseBoards(process.env.MOVIES_BOARDS) })
// The MCP server reports the package version (SemVer); MOVIES_VERSION is the image tag.
const { version } = JSON.parse(fs.readFileSync(new URL("./package.json", import.meta.url), "utf8"))
const build = process.env.MOVIES_VERSION || "dev"
const port = Number(process.env.PORT || 8080)
const token = process.env.MOVIES_TOKEN || ""

createServer({ movies, agent, boards, token, version, build }).listen(port, "0.0.0.0", () => {
  console.log(`movies ${version} (${build}) listens on ${port}, MCP ${token ? "on" : "off"}, boards: ${Object.keys(boards.boards).join(", ") || "none"}`)
})

let ticking = false
async function tick() {
  if (ticking) return
  ticking = true
  try {
    const r = await movies.check()
    if (r.checked) console.log(`watches: ${r.checked} read, ${r.errors.length} failed`)
    await boards.tick()
  } catch (e) {
    console.error("tick", e)
  } finally {
    ticking = false
  }
}
setTimeout(tick, 5_000)
setInterval(tick, 60_000)

for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () => {
    db.close()
    process.exit(0)
  })
}
