// Broadway (百老匯): the public JSON its own site calls, including the 預覽座位 seat preview.
// No login, no seat selection. Branches: Zhubei (Hsinchu County) and Taipei (Gongguan).
import { matches } from "../film.mjs"
import { fromBroadway } from "../seats.mjs"

export const BASE = "https://www.broadway-cineplex.com.tw"

export const CINEMAS = [
  { id: "bw:Zhubei", chain: "broadway", name: "百老匯竹北", city: "hsinchu", code: "Zhubei" },
  { id: "bw:Taipei", chain: "broadway", name: "百老匯公館", city: "taipei", code: "Taipei" },
]

/** A showing id: bw:<branch>:<programid>:<YYYY-MM-DD>:<HH-MM>:<hall>. */
export function parseId(id) {
  const m = /^bw:(Zhubei|Taipei):(\d+):(\d{4}-\d{2}-\d{2}):(\d{2}-\d{2}):(\w+)$/.exec(id)
  if (!m) return null
  const [, code, program, date, time, hall] = m
  return { code, program, date, time, hall }
}

export class Broadway {
  /** @param {import("../http.mjs").Polite} http */
  constructor(http, base = BASE) {
    this.http = http
    this.base = base
  }

  async films(code) {
    const d = await this.http.json("broadway", `${this.base}/Movie/GetMovieList/${code}`, { ttlMs: 10 * 60_000 })
    return d?.Data ?? []
  }

  /**
   * Showings of the films that match the query, on one date or every date they list.
   * @returns {Promise<object[]>}
   */
  async showings(cinema, query, date) {
    const out = []
    for (const f of await this.films(cinema.code)) {
      if (!matches(query, f.cname, f.ename)) continue
      const dates = (f.datedata ?? []).map((d) => d.date).filter((d) => !date || d === date)
      for (const day of dates) {
        const t = await this.http.json("broadway", `${this.base}/Movie/GetMovieAlltime/${cinema.code}/${f.programid}/${day}`, { ttlMs: 5 * 60_000 })
        for (const g of t?.Data ?? []) {
          for (const s of g.subtimedata ?? []) {
            const time = String(s["時間"] ?? "")
            const hhmm = startTime(time)
            if (!hhmm) continue
            out.push({
              id: `bw:${cinema.code}:${f.programid}:${s.showdate}:${time.slice(0, 5).replace(":", "-")}:${s.hall}`,
              cinema: cinema.name,
              cinema_id: cinema.id,
              city: cinema.city,
              film: f.cname,
              film_en: f.ename ?? "",
              version: s.SubName2 ?? g.SubName2 ?? "",
              date: s.showdate,
              time: hhmm,
              hall: s.hallname ?? s.hall,
              seat_map: "yes",
              url: `${this.base}/quick-view.html`,
            })
          }
        }
      }
    }
    return out
  }

  /** The seat map of one showing, or null when Broadway returns none. */
  async seats(id, { fresh = false } = {}) {
    const p = parseId(id)
    if (!p) throw new Error(`${id} is not a Broadway showing id`)
    const d = await this.http.json("broadway", `${this.base}/Movie/GetSeatView/${p.code}/${p.program}/${p.date}/${p.time}/${p.hall}`, { ttlMs: 30_000, fresh })
    if (!d?.status || !d.Data?.length) return null
    const map = fromBroadway(d.Data)
    return map.rows.length ? map : null
  }
}

/** "09:50" stays; Broadway writes a session after midnight as "01:10隔日" on the day before. */
export function startTime(time) {
  const m = /^(\d{2}):(\d{2})/.exec(time)
  if (!m) return ""
  return time.includes("隔日") ? `${Number(m[1]) + 24}:${m[2]}` : `${m[1]}:${m[2]}`
}
