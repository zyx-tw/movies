// Shin Kong (新光影城): its own showtimes page, one per cinema with every date on sale, and the
// 選擇座位 page a visitor sees before signing in. Both are plain GETs without an account or a
// bot check, and its site terms do not forbid reading them (checked 2026-12-15).
// Picking a seat needs a login and starts with a POST to /Booking/StartTransaction: never send it.
import { matches } from "../film.mjs"
import { fromShinKong } from "../seats.mjs"

export const BASE = "https://www.skcinemas.com"

// aliases: what people and atmovies call the same cinema.
export const CINEMAS = [
  { id: "sk:1004", name: "桃園青埔新光影城", aliases: ["桃園新光影城"], city: "taoyuan", code: "1004" },
  { id: "sk:1001", name: "台北獅子林新光影城", aliases: ["台北新光影城"], city: "taipei", code: "1001" },
  { id: "sk:1005", name: "台北天母新光影城", aliases: ["天母新光影城"], city: "taipei", code: "1005" },
]

/** A showing id: sk:<cinema>:<film>:<session>. */
export function parseId(id) {
  const m = /^sk:(\d+):(\w+):(\d+)$/.exec(id)
  return m ? { code: m[1], film: m[2], session: m[3] } : null
}

const bookingPath = (p) => `/Booking/Booking?cinemaId=${p.code}&filmId=${p.film}&sessionId=${p.session}`
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " " }
const clean = (s) =>
  s
    .replace(/<[^>]+>/g, "")
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, e) => ENTITIES[e])
    .replace(/\s+/g, " ")
    .trim()

/** The page writes "12-16" without a year: take the year that puts it nearest to today. */
export function fullDate(monthDay, today) {
  const year = Number(today.slice(0, 4))
  const gap = (d) => Math.abs(Date.parse(d) - Date.parse(today))
  return [year - 1, year, year + 1].map((y) => `${y}-${monthDay}`).sort((a, b) => gap(a) - gap(b))[0]
}

/**
 * The showtimes page: [{ film, version, date, time, film_id, session }], or null when the HTML
 * is another page. version is the hall type: "Dolby Cinema", "LUXE", "B.O.X", "數位版".
 */
export function parseSessions(html, today) {
  if (!html.includes('class="bj-session')) return null
  const out = []
  for (const film of html.split('<div class="pt-5 pb-3">').slice(1)) {
    const title = clean(/<h3[^>]*>([\s\S]*?)<\/h3>/.exec(film)?.[1] ?? "")
    for (const group of film.split('<div class="me-2 mt-4">').slice(1)) {
      const day = /<strong>\s*(\d{2}-\d{2})/.exec(group)?.[1]
      if (!title || !day) continue
      const version = clean(/<span class="badge[^>]*>([\s\S]*?)<\/span>/.exec(group)?.[1] ?? "")
        .normalize("NFKC")
        .replace("DolbyCinema", "Dolby Cinema")
      for (const s of group.matchAll(/filmId=(\w+)&amp;sessionId=(\d+)"[\s\S]*?<strong>\s*(\d{2}:\d{2})/g)) {
        out.push({ film: title, version, date: fullDate(day, today), time: s[3], film_id: s[1], session: s[2] })
      }
    }
  }
  return out
}

export class ShinKong {
  /** @param {import("../http.mjs").Polite} http */
  constructor(http, base = BASE) {
    this.http = http
    this.base = base
  }

  /**
   * Showings of the films that match the query at one cinema on one date.
   * @param {string} today YYYY-MM-DD in Taiwan
   */
  async showings(cinema, query, date, today) {
    const html = await this.http.text("shinkong", `${this.base}/Sessions/Sessions?cinemaId=${cinema.code}`, { ttlMs: 10 * 60_000 })
    const all = parseSessions(html, today)
    if (!all) throw new Error("shinkong: the answer was not the showtimes page; the site may have changed")
    return all
      .filter((s) => s.date === date && matches(query, s.film))
      .map((s) => {
        const p = { code: cinema.code, film: s.film_id, session: s.session }
        return {
          id: `sk:${p.code}:${p.film}:${p.session}`,
          cinema: cinema.name,
          cinema_id: cinema.id,
          city: cinema.city,
          film: s.film,
          film_en: "",
          version: s.version,
          date: s.date,
          time: s.time,
          hall: "",
          seat_map: "yes",
          url: this.base + bookingPath(p),
        }
      })
  }

  /** The seat map and hall of one showing, or null when the page has none (started, or off sale). */
  async seats(id, { fresh = false } = {}) {
    const p = parseId(id)
    if (!p) throw new Error(`${id} is not a Shin Kong showing id`)
    // The page keeps the chosen showing in a session cookie and redirects to itself.
    return fromShinKong(await this.http.text("shinkong", this.base + bookingPath(p), { ttlMs: 30_000, fresh, cookieHop: true }))
  }
}
