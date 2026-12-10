#!/usr/bin/env node
// The agent on kilo: long-polls the movies service for jobs, runs each in the real Chrome
// that kilo's web tools share (kilo-browser, CDP on 127.0.0.1), and tells Kilo home about
// each notice through kilod's socket.
//
// It only runs what the server hands it; the server owns the Vieshow pace and pauses.
// It opens its own tabs and never touches another tab: home and the web tools use the same browser.
//
// Settings (environment):
//   MOVIES_URL            the service, e.g. https://movies.zyx.tw
//   MOVIES_TOKEN          its bearer token
//   MOVIES_NOTIFY_SOCKET  kilod's socket (default /run/kilo/kilo.sock)
//   MOVIES_CDP            CDP address (default http://127.0.0.1:9377)
//   MOVIES_BROWSER_START  a command that starts the browser and re-arms its idle stop
//   MOVIES_PLAYWRIGHT     path to playwright-core (default: the one next to this file)
import { execFile } from "node:child_process"
import net from "node:net"
import { promisify } from "node:util"

const env = process.env
const URL_ = (env.MOVIES_URL ?? "").replace(/\/$/, "")
const TOKEN = env.MOVIES_TOKEN ?? ""
const SOCKET = env.MOVIES_NOTIFY_SOCKET ?? "/run/kilo/kilo.sock"
const CDP = env.MOVIES_CDP ?? "http://127.0.0.1:9377"
const START = env.MOVIES_BROWSER_START ?? ""
const TAB_IDLE_MS = 10 * 60_000
const { chromium } = await import(env.MOVIES_PLAYWRIGHT ?? "playwright-core")
const run = promisify(execFile)

if (!URL_ || !TOKEN) {
  console.error("movies-agent: set MOVIES_URL and MOVIES_TOKEN")
  process.exit(2)
}

async function api(path, body, timeoutMs = 60_000) {
  const res = await fetch(URL_ + path, {
    method: "POST",
    headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`)
  return res.json()
}

/** Send one line to Kilo home. True when kilod took it. */
function tellHome(text) {
  return new Promise((resolve) => {
    const s = net.createConnection(SOCKET)
    let got = ""
    s.setTimeout(30_000, () => {
      s.destroy()
      resolve(false)
    })
    s.on("connect", () => s.write(JSON.stringify({ notify_home: text, from: "movies" }) + "\n"))
    s.on("data", (d) => {
      got += d
      if (got.includes("\n") || got.includes("}")) s.end()
    })
    s.on("close", () => {
      try {
        resolve(Boolean(JSON.parse(got || "{}").ok))
      } catch {
        resolve(false)
      }
    })
    s.on("error", () => resolve(false))
  })
}

// ---- the browser ---------------------------------------------------------

let browser = null
let tab = null // the agent's own tab for same-origin requests
let tabUsed = 0

async function connect() {
  if (START) await run("bash", [START], { timeout: 60_000 })
  if (!browser || !browser.isConnected()) browser = await chromium.connectOverCDP(CDP)
  return browser.contexts()[0]
}

async function closeTab() {
  if (tab && !tab.isClosed()) await tab.close().catch(() => {})
  tab = null
}

/** Same-origin fetches from the agent's own tab, gapMs apart. */
async function xhr(job) {
  const ctx = await connect()
  if (!tab || tab.isClosed() || !tab.url().startsWith(job.origin) || Date.now() - tabUsed > TAB_IDLE_MS) {
    await closeTab()
    tab = await ctx.newPage()
    const res = await tab.goto(job.origin, { waitUntil: "domcontentloaded", timeout: 45_000 })
    if (!res || res.status() !== 200) return { ok: false, site: true, error: `the start page answered HTTP ${res?.status() ?? "none"}` }
    await tab.waitForTimeout(job.gapMs ?? 3000)
  }
  const results = []
  for (const url of job.urls) {
    const r = await tab.evaluate(async (u) => {
      const res = await fetch(u, { headers: { accept: "application/json" } })
      return { status: res.status, body: await res.text() }
    }, url)
    results.push(r)
    tabUsed = Date.now()
    if (r.status !== 200) break
    await tab.waitForTimeout(job.gapMs ?? 3000)
  }
  return { ok: true, results }
}

/** Load one page in a new tab and return its HTML. */
async function page(job) {
  const ctx = await connect()
  const p = await ctx.newPage()
  try {
    const res = await p.goto(job.url, { referer: job.referer, waitUntil: "domcontentloaded", timeout: 45_000 })
    await p.waitForTimeout(2000)
    return { ok: true, status: res?.status() ?? 0, final_url: p.url(), title: await p.title(), html: await p.content() }
  } finally {
    await p.close().catch(() => {})
  }
}

async function runJob(job) {
  try {
    await connect()
  } catch (e) {
    return { ok: false, error: `the browser did not start: ${String(e.message ?? e).slice(0, 200)}` }
  }
  try {
    if (job.kind === "xhr") return await xhr(job)
    if (job.kind === "page") return await page(job)
    return { ok: false, error: `unknown job kind ${job.kind}` }
  } catch (e) {
    // A navigation that times out or breaks is the site's answer: the server pauses on it.
    return { ok: false, site: true, error: String(e.message ?? e).slice(0, 300) }
  }
}

// ---- the loop ------------------------------------------------------------

let backoff = 1000
for (;;) {
  try {
    const { job, notices } = await api("/api/agent/next", {}, 60_000)
    backoff = 1000
    if (notices?.length) {
      const told = []
      for (const n of notices) if (await tellHome(n.text)) told.push(n.id)
      if (told.length) await api("/api/ack", { ids: told })
      console.log(`notices: ${told.length}/${notices.length} told`)
    }
    if (job) {
      const answer = await runJob(job)
      console.log(`job ${job.kind} ${job.url ?? job.urls?.length + " urls"}: ${answer.ok ? "ok" : answer.error}`)
      await api("/api/agent/done", { id: job.id, ...answer })
    }
    if (tab && Date.now() - tabUsed > TAB_IDLE_MS) await closeTab()
  } catch (e) {
    console.error(`movies-agent: ${e.message}; retry in ${backoff / 1000} s`)
    await new Promise((r) => setTimeout(r, backoff))
    backoff = Math.min(backoff * 2, 60_000)
  }
}
