// The MCP tools. Each returns JSON text; a failure returns the cause and the fix as text.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { z } from "zod"
import { CITIES } from "./movies.mjs"

const INSTRUCTIONS = `Movies finds showings of a film in Hsinchu and Greater Taipei, reads their seat maps and watches a showing for good seats, for one person.
- showtimes takes the film the person names (Chinese or English title, any part of it), a city and a date. It reads Broadway and Vieshow from their own sites, and atmovies for every other cinema (today only). Read "sources": tell the person which cinemas are missing when a source failed.
- seats reads one showing: counts, the best free seats (middle rows, middle of the row) and the map as text. Only Broadway and Vieshow showings have seat maps; the other chains need a login.
- Vieshow is read with the real Chrome on kilo at a human pace: a whole city can take a minute, so pass cinema when the person named one. While a Vieshow watch runs, nothing else reads Vieshow and seats answers from the last read. After a failure Vieshow pauses for an hour: say so, do not retry.
- watch tells Kilo when a number of good seats side by side are free at a showing: Broadway every 5 minutes, Vieshow every 15 minutes and one Vieshow watch at a time. It stops at the start time.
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

const showing = z.string().describe("A showing id from showtimes, e.g. bw:Zhubei:0000989:2026-12-16:09-50:0002 or vs:2:1170267.")
const size = z.number().int().min(1).max(8).optional().describe("Seats side by side. Default 2.")

/** @param {import("./movies.mjs").Movies} movies */
export function makeServer(movies, version = "dev") {
  const server = new McpServer({ name: "movies", version }, { instructions: INSTRUCTIONS })
  const read = { readOnlyHint: true, openWorldHint: true }

  server.registerTool(
    "showtimes",
    {
      description: "Showings of a film in a city on one date: cinema, version, date, time, hall and whether it has a seat map, plus which sources answered.",
      inputSchema: {
        film: z.string().min(1).max(80).describe("The film, e.g. '復仇者聯盟' or 'Avengers'."),
        city: z.enum(CITIES).describe("hsinchu (Hsinchu City and County) or taipei (Taipei and New Taipei)."),
        date: z.string().optional().describe("YYYY-MM-DD. Default today in Taiwan."),
        cinema: z.string().max(40).optional().describe("Only cinemas whose name has this, e.g. '信義' or '巨城'. Faster for Vieshow in Taipei."),
      },
      annotations: read,
    },
    wrap((a) => movies.showtimes(a)),
  )
  server.registerTool(
    "seats",
    {
      description: "The seat map of one showing: free and taken counts, the best free seats, the best block of seats side by side, and the map as text.",
      inputSchema: { showing, size },
      annotations: read,
    },
    wrap((a) => movies.seats(a)),
  )
  server.registerTool(
    "watch",
    {
      description: "Watch a showing: Kilo is told when `size` good seats side by side are free. Watching the same showing again changes the size.",
      inputSchema: { showing, size, note: z.string().max(200).optional().describe("Why, in a few words, repeated in the notice.") },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    wrap((a) => movies.watch(a)),
  )
  server.registerTool(
    "watches",
    { description: "The running watches with their last result and last check.", inputSchema: {}, annotations: { readOnlyHint: true } },
    wrap(() => movies.watches()),
  )
  server.registerTool(
    "unwatch",
    { description: "Stop watching a showing.", inputSchema: { showing }, annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true } },
    wrap((a) => movies.unwatch(a)),
  )
  return server
}
