// The MCP tools. Each returns JSON text; a failure returns the cause and the fix as text.
import { McpServer } from "@modelcontextprotocol/server"
import { z } from "zod"
import { CITIES } from "./movies.mjs"

// The default texts are for the npm package on the person's own machine, with no account.
// The hosted service passes its own texts (lib/hosted.mjs), which the package does not ship.
const LOCAL = `Movies finds showings of a film in Hsinchu, Taoyuan and Greater Taipei, reads their seat maps and watches a showing for good seats.
- showtimes takes the film the person names (Chinese or English title, any part of it), a city and a date. It reads Broadway and Shin Kong from their own sites, Vieshow when it is on, and atmovies for every other cinema (today only). version names the hall type when the cinema gives it: Dolby Cinema, IMAX, LUXE, 3D. Read "sources": tell the person which cinemas are missing when a source failed.
- seats reads one showing: counts, the best free seats (middle rows, middle of the row) and the map as text. Only Broadway, Shin Kong (新光影城) and Vieshow showings have seat maps; for the other chains say there is none, they need a login.
- Vieshow is off unless the person set MOVIES_VIESHOW=chrome. Then it is read in a Chrome window on this machine at a human pace: a whole city can take a minute, so pass cinema when the person named one. While a Vieshow watch runs, nothing else reads Vieshow and seats answers from the last read. After a failure Vieshow pauses for an hour: say so, do not retry. When it is off, atmovies still lists today's Vieshow showings, without a seat map.
- watch keeps checking a showing for a number of good seats side by side while the MCP client runs: Broadway and Shin Kong every 5 minutes, Vieshow every 15 minutes and one Vieshow watch at a time. It stops at the start time. watches lists them and returns "reached" with each new notice once: call it when a session starts and tell the person.
- Movies never logs in, picks seats or buys. Give the person the cinema's own link to buy.`

const text = (v) => ({ content: [{ type: "text", text: JSON.stringify(v, null, 2) }] })
const fail = (e) => ({ isError: true, content: [{ type: "text", text: String(e?.message ?? e) }] })
const wrap = (fn) => async (a) => {
  try {
    return text(await fn(a))
  } catch (e) {
    return fail(e)
  }
}

const showing = z.string().describe("A showing id from showtimes, e.g. bw:Zhubei:0000989:2026-12-16:09-50:0002, sk:1004:HO00005075:378363 or vs:2:1170267.")
const size = z.number().int().min(1).max(8).optional().describe("Seats side by side. Default 2.")

/**
 * @param {import("./movies.mjs").Movies} movies
 * @param {string} [version]
 * @param {{instructions: string, watchLead: string}} [hosted] the hosted service's texts; none for the npm package
 */
export function makeServer(movies, version = "dev", hosted = null) {
  const local = !hosted
  const server = new McpServer({ name: "movies", version }, { instructions: hosted?.instructions ?? LOCAL })
  const read = { readOnlyHint: true, destructiveHint: false, openWorldHint: true }

  server.registerTool(
    "showtimes",
    {
      title: "Find showtimes",
      description: "Showings of a film in a city on one date: cinema, version, date, time, hall and whether it has a seat map, plus which sources answered.",
      inputSchema: z.strictObject({
        film: z.string().min(1).max(80).describe("The film, e.g. '復仇者聯盟' or 'Avengers'."),
        city: z.enum(CITIES).describe("hsinchu (Hsinchu City and County), taipei (Taipei and New Taipei) or taoyuan."),
        date: z.string().optional().describe("YYYY-MM-DD. Default today in Taiwan."),
        cinema: z.string().max(40).optional().describe("Only cinemas whose name has this, e.g. '信義', '巨城' or '青埔'. Faster for Vieshow."),
      }),
      annotations: read,
    },
    wrap((a) => movies.showtimes(a)),
  )
  server.registerTool(
    "seats",
    {
      title: "Read seats",
      description: "The seat map of one showing: free and taken counts, the best free seats, the best block of seats side by side, and the map as text.",
      inputSchema: z.strictObject({ showing, size }),
      annotations: read,
    },
    wrap((a) => movies.seats(a)),
  )
  server.registerTool(
    "watch",
    {
      title: "Watch a showing",
      description:
        (hosted?.watchLead ?? "Watch a showing: the watches tool reports when `size` good seats side by side are free. ") +
        "Watching the same showing again changes the size.",
      inputSchema: z.strictObject({ showing, size, note: z.string().max(200).optional().describe("Why, in a few words, repeated in the notice.") }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    wrap((a) => movies.watch(a)),
  )
  server.registerTool(
    "watches",
    local
      ? {
          title: "List watches",
          description: 'The running watches with their last result and last check, and "reached": each new notice (good seats free, 3 failed reads, or the showing started), once.',
          inputSchema: z.strictObject({}),
          // Not read only: it marks the notices it returns as handed over.
          annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
        }
      : {
          title: "List watches",
          description: "The running watches with their last result and last check.",
          inputSchema: z.strictObject({}),
          annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
        },
    wrap(() => (local ? movies.watchesAndNotices() : movies.watches())),
  )
  server.registerTool(
    "unwatch",
    {
      title: "Stop watching",
      description: "Stop watching a showing.",
      inputSchema: z.strictObject({ showing }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    wrap((a) => movies.unwatch(a)),
  )
  return server
}
