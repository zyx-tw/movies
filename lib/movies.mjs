// What the tools do: list showings, read a seat map, and watch a showing for good seats.
import { matches } from "./film.mjs"
import { draw, summary, bestBlock } from "./seats.mjs"
import { CINEMAS as BW } from "./sources/broadway.mjs"
import { REGIONS } from "./sources/atmovies.mjs"
import { CINEMAS as SK } from "./sources/shinkong.mjs"

export const CITIES = Object.keys(REGIONS)
const TZ = 8 * 3600_000

/** YYYY-MM-DD in Taiwan. */
export const taiwanDate = (ms) => new Date(ms + TZ).toISOString().slice(0, 10)
const iso = (ms) => new Date(ms + TZ).toISOString().replace("Z", "+08:00").replace(/\.\d{3}/, "")

/** The start of a showing in ms; "25:10" is 01:10 on the next day. */
export function startsAt(date, time) {
  const [h, m] = time.split(":").map(Number)
  return Date.parse(`${date}T00:00:00+08:00`) + (h * 60 + m) * 60_000
}

// How often a watch reads its showing.
export const EVERY_MS = { bw: 5 * 60_000, sk: 5 * 60_000, vs: 15 * 60_000 }

// Wording for the npm package on a person's own machine. The hosted service overrides it.
export const LOCAL_TEXT = {
  vieshowNote: "read with Chrome on this machine",
  watchNote: (size) => `The watches tool reports when ${size} good seats side by side are free, checked only while the MCP client runs. It stops at the start time.`,
}

export class Movies {
  /**
   * @param {object} o
   * @param {import("node:sqlite").DatabaseSync} o.db
   * @param {import("./sources/broadway.mjs").Broadway} o.broadway
   * @param {import("./sources/shinkong.mjs").ShinKong} o.shinkong
   * @param {import("./sources/atmovies.mjs").Atmovies} o.atmovies
   * @param {import("./sources/vieshow.mjs").Vieshow} o.vieshow
   * @param {() => number} [o.now]
   * @param {Partial<typeof LOCAL_TEXT>} [o.text] the hosted service's wording (lib/hosted.mjs)
   */
  constructor({ db, broadway, shinkong, atmovies, vieshow, now = Date.now, text = {} }) {
    Object.assign(this, { db, broadway, shinkong, atmovies, vieshow, now })
    this.text = { ...LOCAL_TEXT, ...text }
    const w = this.db.prepare("select showing_id from watches where active = 1 and showing_id like 'vs:%' limit 1").get()
    this.vieshow.watching = w?.showing_id ?? null
  }

  // ---- showings ----------------------------------------------------------

  save(showings) {
    const put = this.db.prepare(
      "insert into showings (id, json, starts_at, updated_at) values (?, ?, ?, ?) on conflict(id) do update set json = excluded.json, starts_at = excluded.starts_at, updated_at = excluded.updated_at",
    )
    for (const s of showings) put.run(s.id, JSON.stringify(s), iso(startsAt(s.date, s.time)), iso(this.now()))
  }

  showing(id) {
    const row = this.db.prepare("select json from showings where id = ?").get(id)
    return row ? JSON.parse(row.json) : null
  }

  /**
   * Every showing of a film in a city on a date, from every source, with which sources answered.
   * The sources run at the same time; `cinema` keeps only cinemas whose name matches it.
   * @param {{ film: string, city: string, date?: string, cinema?: string }} a
   */
  async showtimes({ film, city, date, cinema = "" }) {
    if (!CITIES.includes(city)) throw new Error(`city must be one of ${CITIES.join(", ")}`)
    const today = taiwanDate(this.now())
    const day = date ?? today
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error("date is YYYY-MM-DD")
    const settle = async (source, fn, note = "") => {
      try {
        const got = await fn()
        return { source, ok: true, got, note }
      } catch (e) {
        return { source, ok: false, got: [], error: String(e.message ?? e) }
      }
    }
    const [bw, sk, vs, at] = await Promise.all([
      settle("broadway", async () => {
        const out = []
        for (const c of BW.filter((c) => c.city === city && (!cinema || matches(cinema, c.name)))) out.push(...(await this.broadway.showings(c, film, day)))
        return out
      }),
      settle("shinkong", async () => {
        const out = []
        for (const c of SK.filter((c) => c.city === city && (!cinema || matches(cinema, c.name, ...c.aliases)))) out.push(...(await this.shinkong.showings(c, film, day, today)))
        return out
      }),
      settle("vieshow", () => this.vieshow.showings(city, film, day, cinema), this.text.vieshowNote),
      day === today ? settle("atmovies", async () => (await this.atmovies.showings(city, film, today)).showings) : null,
    ])
    // Broadway, Shin Kong and Vieshow come from their own sites when those answered: they carry ids for the seat map.
    if (at) at.got = at.got.filter((s) => !(bw.ok && /百老匯/.test(s.cinema)) && !(sk.ok && /新光/.test(s.cinema)) && !(vs.ok && /威秀/.test(s.cinema)) && (!cinema || matches(cinema, s.cinema)))
    const sources = [bw, sk, vs, at ?? { source: "atmovies", ok: true, got: [], note: "atmovies lists today only" }].map(({ source, ok, got, note, error }) => ({
      source,
      ok,
      ...(ok ? { showings: got.length } : { error }),
      ...(note && { note }),
    }))
    const all = [...bw.got, ...sk.got, ...vs.got, ...(at?.got ?? [])]
    this.save(all.filter((s) => !s.id.startsWith("at:")))
    all.sort((a, b) => (a.date + a.time + a.cinema).localeCompare(b.date + b.time + b.cinema))
    const notes = []
    if (!all.length) notes.push("No showing matched. Try a shorter title, the English title, another date or no cinema filter.")
    if (!sources.every((s) => s.ok)) notes.push("Some sources failed: tell the person which cinemas are missing.")
    return { film, city, date: day, ...(cinema && { cinema }), showings: all, sources, notes }
  }

  // ---- seats -------------------------------------------------------------

  storeMap(id, map) {
    this.db
      .prepare("insert into maps (showing_id, json, fetched_at) values (?, ?, ?) on conflict(showing_id) do update set json = excluded.json, fetched_at = excluded.fetched_at")
      .run(id, JSON.stringify(map), iso(this.now()))
  }

  lastMap(id) {
    const row = this.db.prepare("select json, fetched_at from maps where showing_id = ?").get(id)
    return row ? { map: JSON.parse(row.json), fetched_at: row.fetched_at } : null
  }

  /** Read the map from the cinema now. */
  async read(id, { forWatch = false } = {}) {
    let map
    if (id.startsWith("bw:")) map = await this.broadway.seats(id, { fresh: forWatch })
    else if (id.startsWith("vs:")) {
      const { hall, starts, ...seatMap } = await this.vieshow.seats(id, { forWatch })
      map = seatMap
      // The seat page is the truth for the hall and the start: the session list writes a
      // show after midnight under the evening before.
      const s = this.showing(id)
      if (s) this.save([{ ...s, hall: hall || s.hall, ...(starts ?? {}) }])
    } else if (id.startsWith("sk:")) {
      const got = await this.shinkong.seats(id, { fresh: forWatch })
      if (!got) throw new Error("Shin Kong shows no seat map for this showing: it may have started or left the sale, or the page changed.")
      const { hall, ...seatMap } = got
      map = seatMap
      const s = this.showing(id)
      if (s && hall) this.save([{ ...s, hall }])
    } else if (id.startsWith("at:")) throw new Error("This cinema has no public seat map: only Broadway, Shin Kong and Vieshow showings have one.")
    else throw new Error(`Unknown showing id ${id}: take one from showtimes.`)
    if (!map) throw new Error("The cinema returned no seat map for this showing.")
    this.storeMap(id, map)
    return { map, fetched_at: iso(this.now()) }
  }

  /** @param {{ showing: string, size?: number }} a */
  async seats({ showing, size = 2 }) {
    let got
    const notes = []
    const why = showing.startsWith("vs:") ? this.vieshow.blocked() : ""
    if (why) {
      got = this.lastMap(showing)
      if (!got) throw new Error(`${why}, and there is no earlier read of this showing.`)
      notes.push(`${why}: this is the read from ${got.fetched_at}.`)
    } else {
      got = await this.read(showing)
    }
    return {
      showing: this.showing(showing) ?? { id: showing },
      fetched_at: got.fetched_at,
      ...summary(got.map, size),
      map: draw(got.map),
      legend: ". free, x taken, w wheelchair space; row 1 of the drawing is nearest the screen",
      notes,
    }
  }

  // ---- watches -----------------------------------------------------------

  /** @param {{ showing: string, size?: number, note?: string }} a */
  watch({ showing, size = 2, note = "" }) {
    const s = this.showing(showing)
    if (!s) throw new Error("Unknown showing: list it with showtimes first.")
    if (!/^(bw|sk|vs):/.test(showing)) throw new Error("Only Broadway, Shin Kong and Vieshow showings have a seat map to watch.")
    if (startsAt(s.date, s.time) <= this.now()) throw new Error("This showing has started.")
    if (showing.startsWith("vs:")) {
      const other = this.db.prepare("select showing_id from watches where active = 1 and showing_id like 'vs:%' and showing_id != ?").get(showing)
      if (other) throw new Error(`Only one Vieshow showing is watched at a time, and ${other.showing_id} is. Unwatch it first.`)
      this.vieshow.watching = showing
    }
    this.db
      .prepare(
        "insert into watches (showing_id, size, note, created_at) values (?, ?, ?, ?) on conflict(showing_id) do update set size = excluded.size, note = excluded.note, active = 1, armed = 1, failures = 0, last_error = null",
      )
      .run(showing, size, note, iso(this.now()))
    const every = EVERY_MS[showing.slice(0, 2)] / 60_000
    return { watching: s, size, every_minutes: every, note: this.text.watchNote(size) }
  }

  watches() {
    return this.db
      .prepare("select id, showing_id, size, note, armed, failures, last_error, last_result, last_checked from watches where active = 1 order by id")
      .all()
      .map((w) => ({ ...w, showing: this.showing(w.showing_id) }))
  }

  unwatch({ showing }) {
    const r = this.db.prepare("update watches set active = 0 where showing_id = ? and active = 1").run(showing)
    if (this.vieshow.watching === showing) this.vieshow.watching = null
    return { stopped: r.changes > 0 }
  }

  notice(w, kind, text) {
    this.db.prepare("insert into notices (kind, watch_id, showing_id, text, at) values (?, ?, ?, ?, ?)").run(kind, w.id, w.showing_id, text, iso(this.now()))
  }

  label(s) {
    return s ? `${s.film} ${s.version} ${s.cinema} ${s.date} ${s.time}` : "?"
  }

  /** Read every watch that is due, one after another. Called every minute. */
  async check() {
    const now = this.now()
    const errors = []
    let checked = 0
    for (const w of this.db.prepare("select * from watches where active = 1 order by id").all()) {
      const s = this.showing(w.showing_id)
      if (!s || startsAt(s.date, s.time) <= now) {
        this.db.prepare("update watches set active = 0 where id = ?").run(w.id)
        if (this.vieshow.watching === w.showing_id) this.vieshow.watching = null
        this.notice(w, "ended", `movies 盯場結束(已開演)：${this.label(s)}`)
        continue
      }
      const every = EVERY_MS[w.showing_id.slice(0, 2)]
      if (w.last_checked && now - Date.parse(w.last_checked) < every - 5_000) continue
      checked++
      try {
        const { map } = await this.read(w.showing_id, { forWatch: true })
        const block = bestBlock(map, w.size)
        const result = block ? `${block.row} 排 ${block.seats.join("、")} 號` : ""
        this.db
          .prepare("update watches set last_checked = ?, failures = 0, last_error = null, last_result = ?, armed = ? where id = ?")
          .run(iso(now), result, block ? 0 : 1, w.id)
        if (block && w.armed) {
          const why = w.note ? `(${w.note})` : ""
          this.notice(w, "seats", `movies 好位通知${why}：${this.label(s)} 有 ${w.size} 個相連好位，${result}，空位 ${map.free}。${s.url}`)
        }
      } catch (e) {
        const msg = String(e.message ?? e)
        errors.push({ showing: w.showing_id, error: msg })
        const failures = w.failures + 1
        this.db.prepare("update watches set last_checked = ?, failures = ?, last_error = ? where id = ?").run(iso(now), failures, msg, w.id)
        if (failures === 3) this.notice(w, "failing", `movies 盯場連續 3 次讀不到座位：${this.label(s)}。原因：${msg}`)
      }
    }
    return { checked, errors }
  }

  /** For the npm package: the watches, and every notice not yet handed over, once. */
  watchesAndNotices() {
    const reached = this.db.prepare("select id, kind, showing_id, text, at from notices where acked_at is null order by id").all()
    this.ack(reached.map((n) => n.id))
    return { watches: this.watches(), reached }
  }

  /** Notices not acknowledged and not offered in the last 5 minutes; marks them offered. */
  offer() {
    const since = iso(this.now() - 5 * 60_000)
    const rows = this.db.prepare("select id, kind, text from notices where acked_at is null and (offered_at is null or offered_at < ?) order by id").all(since)
    const mark = this.db.prepare("update notices set offered_at = ? where id = ?")
    for (const r of rows) mark.run(iso(this.now()), r.id)
    return rows
  }

  ack(ids) {
    const mark = this.db.prepare("update notices set acked_at = ? where id = ? and acked_at is null")
    let n = 0
    for (const id of ids) n += mark.run(iso(this.now()), id).changes
    return { acked: n }
  }
}
