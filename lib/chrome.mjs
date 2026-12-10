// Vieshow in the npm package: the same jobs the hosted agent runs, in the person's own Chrome.
// Akamai refuses headless Chrome, so the browser opens with a window. It starts on the first
// Vieshow read and closes after 10 idle minutes. A fresh profile each time: no account, no cookie
// of the person's own browsing. The pace and the pauses stay in lib/sources/vieshow.mjs.

const IDLE_MS = 10 * 60_000

/** An error the Vieshow source turns into an hour's pause: the site answered badly. */
const siteError = (message) => Object.assign(new Error(message), { site: true })

export class ChromeAgent {
  /** @param {{ channel?: string, executablePath?: string, load?: () => Promise<any> }} [o] */
  constructor(o = {}) {
    this.channel = o.channel ?? "chrome"
    this.executablePath = o.executablePath
    this.load = o.load ?? (() => import("playwright-core"))
    this.browser = null
    this.tab = null
    this.timer = null
  }

  async open() {
    if (this.browser?.isConnected()) return this.browser
    let chromium
    try {
      ;({ chromium } = await this.load())
    } catch {
      throw new Error("playwright-core is missing: reinstall @zyx-tw/movies")
    }
    try {
      this.browser = await chromium.launch({
        headless: false,
        ...(this.executablePath ? { executablePath: this.executablePath } : { channel: this.channel }),
        args: ["--window-size=1100,800"],
      })
    } catch (e) {
      throw new Error(`Chrome did not start (${String(e.message ?? e).split("\n")[0]}). Install Google Chrome, or set MOVIES_CHROME to its path.`)
    }
    this.context = await this.browser.newContext()
    return this.browser
  }

  idle() {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.close(), IDLE_MS)
    this.timer.unref?.()
  }

  async close() {
    clearTimeout(this.timer)
    const b = this.browser
    this.browser = null
    this.tab = null
    await b?.close().catch(() => {})
  }

  /**
   * Run one job, as the hosted agent does: { kind: "xhr", origin, urls, gapMs } or { kind: "page", url, referer }.
   * Resolves with the answer; a site failure rejects with `site: true`.
   */
  async run(job) {
    await this.open()
    try {
      if (job.kind === "xhr") return await this.#xhr(job)
      if (job.kind === "page") return await this.#page(job)
      throw new Error(`unknown job kind ${job.kind}`)
    } catch (e) {
      if (e.site) throw e
      // A navigation that times out or breaks is the site's answer.
      throw siteError(String(e.message ?? e).slice(0, 300))
    } finally {
      this.idle()
    }
  }

  async #xhr(job) {
    if (!this.tab || this.tab.isClosed() || !this.tab.url().startsWith(job.origin)) {
      this.tab = await this.context.newPage()
      const res = await this.tab.goto(job.origin, { waitUntil: "domcontentloaded", timeout: 45_000 })
      if (!res || res.status() !== 200) throw siteError(`the start page answered HTTP ${res?.status() ?? "none"}`)
      await this.tab.waitForTimeout(job.gapMs ?? 3000)
    }
    const results = []
    for (const url of job.urls) {
      const r = await this.tab.evaluate(async (u) => {
        const res = await fetch(u, { headers: { accept: "application/json" } })
        return { status: res.status, body: await res.text() }
      }, url)
      results.push(r)
      if (r.status !== 200) break
      await this.tab.waitForTimeout(job.gapMs ?? 3000)
    }
    return { ok: true, results }
  }

  async #page(job) {
    const p = await this.context.newPage()
    try {
      const res = await p.goto(job.url, { referer: job.referer, waitUntil: "domcontentloaded", timeout: 45_000 })
      await p.waitForTimeout(2000)
      return { ok: true, status: res?.status() ?? 0, final_url: p.url(), title: await p.title(), html: await p.content() }
    } finally {
      await p.close().catch(() => {})
    }
  }
}

/** Vieshow while it is off: every read fails at once with how to turn it on, and nothing pauses. */
export class VieshowOff {
  async run() {
    throw new Error("off. Set MOVIES_VIESHOW=chrome to read it in a Chrome window on this machine; atmovies lists today's Vieshow showings without seat maps")
  }

  async close() {}
}
