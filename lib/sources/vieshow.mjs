// Vieshow (威秀): behind Akamai bot protection, so only a real Chrome with a window reads it,
// through an agent (the hosted service's agent, or lib/chrome.mjs in the npm package), at a
// human pace. Its own quick-booking lists (/api/GetLstDic*) give the showings, and its 場次座位預覽 page gives the seat map. No login, no seat selection.
//
// The rules live here, not in the agent:
// - one read at a time, a few seconds apart;
// - while a Vieshow watch runs, nothing else reads Vieshow: answers come from the last read;
// - any failure (not the page or JSON we expect, 403, a challenge) pauses Vieshow for an hour.
import { matches, versionOf } from "../film.mjs"
import { fromVieshow } from "../seats.mjs"

export const ORIGIN = "https://www.vscinemas.com.tw"
export const SALES = "https://sales.vscinemas.com.tw"
export const PAUSE_MS = 60 * 60_000
export const GAP_MS = 2000

// The values of its own cinema list (/api/GetLstDicCinema), Hsinchu, Greater Taipei and Taoyuan.
export const CINEMAS = [
  { id: "vs:2|HS", name: "新竹大遠百威秀", city: "hsinchu" },
  { id: "vs:2|HSGC", name: "新竹大遠百威秀 Gold Class", city: "hsinchu" },
  { id: "vs:14|BC", name: "新竹巨城威秀", city: "hsinchu" },
  { id: "vs:1|TP", name: "台北信義威秀", city: "taipei" },
  { id: "vs:21|MU", name: "MUVIE CINEMAS 台北松仁", city: "taipei" },
  { id: "vs:21|MUC", name: "MUVIE CINEMAS 台北松仁 MUCROWN", city: "taipei" },
  { id: "vs:35|NL", name: "台北南港 LaLaport 威秀", city: "taipei" },
  { id: "vs:12|QS", name: "台北京站威秀", city: "taipei" },
  { id: "vs:34|TX", name: "台北西門威秀", city: "taipei" },
  { id: "vs:16|BQ", name: "板橋大遠百威秀", city: "taipei" },
  { id: "vs:30|GM", name: "中和環球威秀", city: "taipei" },
  { id: "vs:32|HU", name: "新店裕隆城威秀", city: "taipei" },
  { id: "vs:19|LK", name: "林口 MITSUI OUTLET PARK 威秀", city: "taipei" },
  { id: "vs:20|TY", name: "桃園統領威秀", city: "taoyuan" },
  { id: "vs:33|TG", name: "桃園桃知道威秀", city: "taoyuan" },
]

/** vs:<cinemacode>:<sessionId> */
export function parseId(id) {
  const m = /^vs:(\d+):(\d+)$/.exec(id)
  return m ? { cinemacode: m[1], session: m[2] } : null
}

/** YYYY-MM-DD plus one day. */
export const nextDay = (date) => new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)

export const seatUrl = (p) => `${SALES}/VoucherTicketing/SessionSeats.aspx?cinemacode=${p.cinemacode}&txtSessionId=${p.session}`

export class Vieshow {
  /**
   * @param {import("../agent.mjs").AgentQueue} agent
   * @param {{ now?: () => number }} [o]
   */
  constructor(agent, o = {}) {
    this.agent = agent
    this.now = o.now ?? Date.now
    this.pauseUntil = 0
    this.reason = ""
    this.watching = null // the showing id of the one Vieshow watch, while it runs
    this.tail = Promise.resolve()
    this.cache = new Map()
    this.lists = new Map() // cinema id -> { until, films }
  }

  /** Why Vieshow cannot be read now, or "". */
  blocked({ forWatch = false } = {}) {
    if (this.now() < this.pauseUntil) return `Vieshow is paused until ${new Date(this.pauseUntil).toISOString()} after ${this.reason}`
    if (this.watching && !forWatch) return `a Vieshow watch on ${this.watching} is running, so nothing else reads Vieshow`
    return ""
  }

  fail(reason) {
    this.pauseUntil = this.now() + PAUSE_MS
    this.reason = reason
    return new Error(`vieshow: ${reason}; paused for an hour`)
  }

  /** Run one agent job after the one before it. */
  #one(job, opts) {
    const why = this.blocked(opts)
    if (why) return Promise.reject(new Error(`vieshow: ${why}`))
    const run = this.tail.then(() =>
      this.agent.run(job).catch((e) => {
        throw e.site ? this.fail(e.message) : new Error(`vieshow: ${e.message}`)
      }),
    )
    this.tail = run.catch(() => {})
    return run
  }

  /** Same-origin requests from a Vieshow tab: returns the parsed JSON of each. */
  async #xhr(paths) {
    const answer = await this.#one({ kind: "xhr", origin: ORIGIN + "/", urls: paths.map((p) => ORIGIN + p), gapMs: GAP_MS })
    return paths.map((p, i) => {
      const r = answer.results?.[i]
      if (!r || r.status !== 200) throw this.fail(`HTTP ${r?.status ?? "none"} from ${p}`)
      try {
        return JSON.parse(r.body)
      } catch {
        throw this.fail(`${p} did not answer JSON (a bot challenge?)`)
      }
    })
  }

  /**
   * Showings of films matching the query on one date (YYYY-MM-DD) at the city's Vieshow cinemas,
   * or only those whose name matches `cinema`. Up to two agent jobs: the film lists, then the
   * sessions of the matching films.
   */
  async showings(city, query, date, cinema = "") {
    const key = `${city}|${query}|${date}|${cinema}`
    const hit = this.cache.get(key)
    if (hit && hit.until > this.now()) return hit.value
    const cinemas = CINEMAS.filter((c) => c.city === city && (!cinema || matches(cinema, c.name)))
    // Each cinema's film list changes rarely: keep it for 30 minutes, so another date or film asks only for sessions.
    const stale = cinemas.filter((c) => !(this.lists.get(c.id)?.until > this.now()))
    if (stale.length) {
      const got = await this.#xhr(stale.map((c) => `/api/GetLstDicMovie?cinema=${encodeURIComponent(c.id.slice(3))}`))
      stale.forEach((c, i) => this.lists.set(c.id, { until: this.now() + 30 * 60_000, films: got[i] ?? [] }))
    }
    const pairs = []
    for (const c of cinemas) {
      for (const m of this.lists.get(c.id)?.films ?? []) if (matches(query, m.strText)) pairs.push({ cinema: c, movie: m })
    }
    const out = []
    if (pairs.length) {
      const day = date.replaceAll("-", "/")
      const sessions = await this.#xhr(
        pairs.map((p) => `/api/GetLstDicSession?cinema=${encodeURIComponent(p.cinema.id.slice(3))}&movie=${encodeURIComponent(p.movie.strValue)}&date=${encodeURIComponent(day)}`),
      )
      pairs.forEach((p, i) => {
        for (const s of sessions[i] ?? []) {
          const q = new URLSearchParams(String(s.strValue).split("DtmAdvanceBookingDate")[0])
          const code = q.get("cinemacode")
          const session = q.get("txtSessionId")
          const time = /^(\d{1,2}):(\d{2})/.exec(String(s.strText))
          if (!code || !session || !time || out.some((o) => o.id === `vs:${code}:${session}`)) continue
          // A show after midnight is listed under the evening before: 00:25 on 12-16 starts on 12-17.
          const late = Number(time[1]) < 5
          out.push({
            id: `vs:${code}:${session}`,
            cinema: p.cinema.name,
            cinema_id: p.cinema.id,
            city,
            film: String(p.movie.strText).replace(/^\s*\([^)]*\)\s*/, ""),
            film_en: "",
            version: versionOf(p.movie.strText),
            date: late ? nextDay(date) : date,
            time: `${time[1].padStart(2, "0")}:${time[2]}`,
            hall: "",
            seat_map: "browser",
            url: seatUrl({ cinemacode: code, session }),
          })
        }
      })
    }
    this.cache.set(key, { until: this.now() + 10 * 60_000, value: out })
    return out
  }

  /**
   * Load the seat preview page once and parse it. Any page that is not the preview fails and pauses Vieshow.
   * @param {string} id
   * @param {{ forWatch?: boolean }} [opts]
   */
  async seats(id, opts = {}) {
    const p = parseId(id)
    if (!p) throw new Error(`${id} is not a Vieshow showing id`)
    const answer = await this.#one({ kind: "page", url: seatUrl(p), referer: ORIGIN + "/" }, opts)
    if (answer.status !== 200) throw this.fail(`HTTP ${answer.status} on the seat page`)
    const map = fromVieshow(String(answer.html ?? ""))
    if (!map) throw this.fail(`the seat page was not the preview (landed on ${answer.final_url || "?"}: "${answer.title || ""}")`)
    // The page header names the date, time and hall: "2026-12-16 16:40 新竹大遠百威秀影城 第8廳".
    const head = String(answer.html).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ")
    const when = /(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})/.exec(head)
    const hall = /第\s*\d+\s*廳/.exec(head)?.[0] ?? ""
    return { ...map, hall, starts: when ? { date: when[1], time: when[2] } : null }
  }
}
