// Jobs for the agent on kilo, the host with the real Chrome. The agent long-polls
// /api/agent/next, runs one job in its own tab and posts the answer to /api/agent/done.
// The server decides what to read and how often; the agent only runs what it is given.
import crypto from "node:crypto"

export class AgentQueue {
  /** @param {{ now?: () => number, sleep?: (ms: number) => Promise<void>, graceMs?: number }} [o] */
  constructor(o = {}) {
    this.now = o.now ?? Date.now
    this.sleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)))
    this.graceMs = o.graceMs ?? 15_000
    this.waiting = [] // jobs not yet taken
    this.running = new Map() // id -> { job, resolve, reject, timer }
    this.pollers = [] // agents waiting for a job
    this.lastSeen = 0
  }

  /** Is an agent polling now, or did one poll in the last minute? */
  online() {
    return this.pollers.length > 0 || this.now() - this.lastSeen < 60_000
  }

  /**
   * Hand a job to the agent and wait for its answer.
   * @param {object} job { kind: "xhr", origin, urls, gapMs } or { kind: "page", url, referer }
   * @param {number} timeoutMs
   */
  async run(job, timeoutMs = 120_000) {
    // After a restart of either side the agent is back within seconds: give it a moment.
    for (let waited = 0; !this.online() && waited < this.graceMs; waited += 500) await this.sleep(500)
    if (!this.online()) throw new Error("the kilo agent is offline: start movies-agent.service on kilo")
    const id = crypto.randomUUID()
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting = this.waiting.filter((j) => j.id !== id)
        this.running.delete(id)
        reject(new Error(`the kilo agent did not answer in ${timeoutMs / 1000} s`))
      }, timeoutMs)
      this.running.set(id, { resolve, reject, timer })
      const full = { ...job, id }
      const poller = this.pollers.shift()
      if (poller) poller(full)
      else this.waiting.push(full)
    })
  }

  /**
   * The agent asks for a job; resolves with one, or null after waitMs or when the
   * connection drops (signal), so no job goes to an agent that left.
   * @param {number} waitMs
   * @param {AbortSignal} [signal]
   */
  next(waitMs = 25_000, signal) {
    this.lastSeen = this.now()
    const job = this.waiting.shift()
    if (job) return Promise.resolve(job)
    return new Promise((resolve) => {
      const leave = () => {
        clearTimeout(timer)
        this.pollers = this.pollers.filter((p) => p !== give)
        this.lastSeen = this.now()
        resolve(null)
      }
      const give = (j) => {
        clearTimeout(timer)
        signal?.removeEventListener("abort", leave)
        resolve(j)
      }
      const timer = setTimeout(leave, waitMs)
      signal?.addEventListener("abort", leave, { once: true })
      this.pollers.push(give)
    })
  }

  /** The agent's answer to a job. */
  done(id, answer) {
    this.lastSeen = this.now()
    const r = this.running.get(id)
    if (!r) return false
    clearTimeout(r.timer)
    this.running.delete(id)
    if (answer?.ok) r.resolve(answer)
    else {
      const e = new Error(String(answer?.error ?? "the agent reported a failure"))
      e.site = Boolean(answer?.site) // the site failed, not the agent or its browser
      r.reject(e)
    }
    return true
  }
}
