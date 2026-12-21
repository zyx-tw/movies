#!/usr/bin/env node
// The npm package: the MCP server over stdio on the person's own machine. No account, no token.
// While it runs, a minute tick checks the watches that are due. stdout carries only the
// protocol; every log goes to stderr.
import fs from "node:fs"
import path from "node:path"
import { serveStdio } from "@modelcontextprotocol/server/stdio"
import { ChromeAgent, VieshowOff } from "../lib/chrome.mjs"
import { dataDir } from "../lib/datadir.mjs"
import { openDb } from "../lib/db.mjs"
import { Polite } from "../lib/http.mjs"
import { makeServer } from "../lib/mcp.mjs"
import { Movies } from "../lib/movies.mjs"
import { Atmovies } from "../lib/sources/atmovies.mjs"
import { Broadway } from "../lib/sources/broadway.mjs"
import { ShinKong } from "../lib/sources/shinkong.mjs"
import { Vieshow } from "../lib/sources/vieshow.mjs"

const pkg = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"))
const env = process.env

if (process.argv.includes("--version")) {
  console.log(pkg.version)
  process.exit(0)
}
if (process.argv.includes("--help")) {
  console.log(`${pkg.name} ${pkg.version}: an MCP server over stdio. Add it to an MCP client; it is not run by hand.
Data: ${dataDir()} (set MOVIES_DATA to move it).
Vieshow: ${env.MOVIES_VIESHOW === "chrome" ? "on, in a Chrome window" : "off; set MOVIES_VIESHOW=chrome to read it in a Chrome window"}.
Docs: https://github.com/zyx-tw/movies`)
  process.exit(0)
}

const dir = dataDir()
fs.mkdirSync(dir, { recursive: true })
const db = openDb(path.join(dir, "movies.db"))
const agent = env.MOVIES_VIESHOW === "chrome" ? new ChromeAgent({ executablePath: env.MOVIES_CHROME || undefined }) : new VieshowOff()
const movies = new Movies({
  db,
  broadway: new Broadway(new Polite({ perMinute: 30, gapMs: 1000, maxWaitMs: 120_000 })),
  shinkong: new ShinKong(new Polite({ perMinute: 12, gapMs: 2000, maxWaitMs: 60_000 })),
  atmovies: new Atmovies(new Polite({ perMinute: 6, gapMs: 2000 })),
  vieshow: new Vieshow(agent),
})
// serveStdio picks the protocol era from the first message: 2025 initialize or 2026-07-28 server/discover.
serveStdio(() => makeServer(movies, pkg.version))
console.error(`movies ${pkg.version} on stdio, data in ${dir}, Vieshow ${agent instanceof ChromeAgent ? "on" : "off"}`)

let ticking = false
const tick = async () => {
  if (ticking) return
  ticking = true
  try {
    await movies.check()
  } catch (e) {
    console.error("watch check", e)
  } finally {
    ticking = false
  }
}
setTimeout(tick, 5_000).unref()
setInterval(tick, 60_000).unref()

const close = async () => {
  await agent.close()
  db.close()
  process.exit(0)
}
process.stdin.on("end", close)
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, close)
