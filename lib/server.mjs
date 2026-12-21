// The HTTP side:
//   GET  /healthz
//   GET  /v1/seats?board=<name>   public and read only: a board's stored data, for a page
//   POST /mcp                     the MCP tools
//   POST /api/agent/next          the kilo agent asks for a job and for notices to tell Kilo
//   POST /api/agent/done          the kilo agent answers a job
//   POST /api/ack                 the kilo agent marks notices as told
// Everything under /mcp and /api needs the bearer token.
import crypto from "node:crypto"
import http from "node:http"
import { HOSTED_MCP } from "./hosted.mjs"
import { makeServer } from "./mcp.mjs"
import { mcpHandler } from "./mcp-http.mjs"

const digest = (v) => crypto.createHash("sha256").update(v).digest()
const send = (res, code, body, headers = {}) =>
  res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers }).end(JSON.stringify(body))

async function readJson(req, limit) {
  const chunks = []
  let size = 0
  for await (const c of req) {
    size += c.length
    if (size > limit) return { error: 413 }
    chunks.push(c)
  }
  const raw = Buffer.concat(chunks).toString("utf8")
  if (!raw) return { body: {} }
  try {
    return { body: JSON.parse(raw) }
  } catch {
    return { error: 400 }
  }
}

/**
 * @param {object} o
 * @param {import("./movies.mjs").Movies} o.movies
 * @param {import("./agent.mjs").AgentQueue} o.agent
 * @param {import("./board.mjs").Boards} o.boards
 * @param {string} o.token
 * @param {string} [o.version] the package version, SemVer: the MCP serverInfo.version
 * @param {string} [o.build] the image tag the service runs
 * @param {number} [o.pollMs] how long /api/agent/next waits for a job
 */
export function createServer({ movies, agent, boards, token, version = "0.0.0", build = "dev", pollMs = 25_000 }) {
  const allowed = (req) => {
    const got = /^Bearer (.+)$/.exec(req.headers.authorization || "")?.[1]
    return Boolean(token && got && crypto.timingSafeEqual(digest(got), digest(token)))
  }
  const API = ["/mcp", "/api/agent/next", "/api/agent/done", "/api/ack"]
  // Each MCP request gets its own server: no session lives between calls.
  const mcp = mcpHandler(() => makeServer(movies, version, HOSTED_MCP))
  // RFC 6750: a 401 names the scheme, and invalid_token when a token was sent.
  const challenge = (req) =>
    req.headers.authorization ? 'Bearer realm="movies", error="invalid_token"' : 'Bearer realm="movies"'

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://x")
    const path = url.pathname
    try {
      if (path === "/healthz") return send(res, 200, { ok: true, version, build, agent: agent.online() ? "online" : "offline" })
      if (path === "/v1/seats") return board(url, req, res)
      if (!API.includes(path)) return send(res, 404, { error: "Not found. The MCP endpoint is /mcp." })
      if (!token) return send(res, 503, { error: "The service has no MOVIES_TOKEN set." })
      if (!allowed(req)) return send(res, 401, { error: "Send Authorization: Bearer <token>." }, { "www-authenticate": challenge(req) })
      if (req.method !== "POST") return send(res, 405, { error: "Use POST." })
      const { body, error } = await readJson(req, 4 * 1024 * 1024)
      if (error === 413) return send(res, 413, { error: "A request is 4 MiB at most." })
      if (error) return send(res, 400, { error: "The body must be JSON." })

      if (path === "/api/agent/next") {
        const notices = movies.offer()
        if (notices.length) return send(res, 200, { job: null, notices })
        const gone = new AbortController()
        res.on("close", () => gone.abort())
        const job = await agent.next(pollMs, gone.signal)
        if (!res.writableEnded && !res.destroyed) send(res, 200, { job, notices: [] })
        return
      }
      if (path === "/api/agent/done") {
        if (typeof body.id !== "string") return send(res, 400, { error: "id is the job id." })
        return send(res, 200, { taken: agent.done(body.id, body) })
      }
      if (path === "/api/ack") {
        const ids = Array.isArray(body.ids) ? body.ids.filter((n) => Number.isInteger(n)) : []
        return send(res, 200, movies.ack(ids))
      }
      await mcp(req, res, body)
    } catch (e) {
      console.error(e)
      if (!res.headersSent) send(res, 500, { error: "The request failed on the server; see its log." })
    }
  })

  function board(url, req, res) {
    const cors = { "access-control-allow-origin": "*" }
    if (req.method !== "GET") return send(res, 405, { error: "Use GET." }, cors)
    const q = Object.fromEntries(url.searchParams)
    const name = q.board ?? ""
    if (!boards.boards[name]) return send(res, 404, { error: "No such board." }, cors)
    const f = { theater: q.theater ?? "all", date: q.date ?? "all", slot: q.slot ?? "all" }
    if (!["all", "bw", "hs", "bc"].includes(f.theater) || !["all", "am", "pm", "night"].includes(f.slot) || !boards.known(name, f.date)) {
      return send(res, 400, { error: "bad filter" }, cors)
    }
    boards.poll(name, f, q.watch === "1")
    return send(res, 200, boards.payload(name), cors)
  }
}
