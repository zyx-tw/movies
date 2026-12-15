// atmovies (開眼電影網): today's showtimes at every cinema in a region, one page per film.
// No seat maps. Read only when asked, with a cache; its robots.txt has no rule for these paths.
import { matches } from "../film.mjs"

export const BASE = "https://www.atmovies.com.tw"
export const REGIONS = { hsinchu: "a35", taipei: "a02", taoyuan: "a03" }

const strip = (s) => s.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim()

/** Films on the now-showing and coming-soon lists: [{ id, title }]. */
export function parseList(html) {
  const out = []
  for (const m of html.matchAll(/<a href="\/movie\/(f[a-z0-9]+)\/">([\s\S]*?)<\/a>/g)) {
    const title = strip(m[2])
    if (title && !out.some((f) => f.id === m[1])) out.push({ id: m[1], title })
  }
  return out
}

/** One film's showings in a region: [{ theater_id, theater, version, times: ["10:40"] }]. */
export function parseFilm(html) {
  const start = html.indexOf("<!-- film showtime")
  if (start < 0) return []
  const block = html.slice(start, html.indexOf("<!-- film showtime end", start))
  const out = []
  for (const ul of block.match(/<ul>[\s\S]*?<\/ul>/g) ?? []) {
    const t = /href="\/showtime\/(t\w+)\/a\d+\/"[^>]*>([^<]+)</.exec(ul)
    if (!t) continue
    const version = strip(/class="filmVersion">([^<]*)/.exec(ul)?.[1] ?? "")
    const times = [...ul.matchAll(/<li>\s*(\d{1,2})[:：](\d{2})\s*<\/li>/g)].map((m) => `${m[1].padStart(2, "0")}:${m[2]}`)
    out.push({ theater_id: t[1], theater: strip(t[2]), version, times })
  }
  return out
}

export class Atmovies {
  /** @param {import("../http.mjs").Polite} http */
  constructor(http, base = BASE) {
    this.http = http
    this.base = base
  }

  async films() {
    const out = []
    for (const path of ["/movie/now/", "/movie/next/"]) {
      for (const f of parseList(await this.http.text("atmovies", this.base + path, { ttlMs: 60 * 60_000 }))) {
        if (!out.some((o) => o.id === f.id)) out.push(f)
      }
    }
    return out
  }

  /**
   * Today's showings of the films matching the query in a city.
   * @param {string} today YYYY-MM-DD in Taiwan
   */
  async showings(city, query, today) {
    const region = REGIONS[city]
    const out = []
    const films = (await this.films()).filter((f) => matches(query, f.title))
    for (const f of films) {
      const html = await this.http.text("atmovies", `${this.base}/showtime/${f.id}/${region}/`, { ttlMs: 60 * 60_000 })
      for (const g of parseFilm(html)) {
        for (const time of g.times) {
          out.push({
            id: `at:${g.theater_id}:${today}:${time.replace(":", "-")}:${f.id}`,
            cinema: g.theater,
            cinema_id: `at:${g.theater_id}`,
            city,
            film: f.title,
            film_en: "",
            version: g.version,
            date: today,
            time,
            hall: "",
            seat_map: "no",
            url: `${this.base}/showtime/${g.theater_id}/${region}/`,
          })
        }
      }
    }
    return { films: films.map((f) => f.title), showings: out }
  }
}
