<div align="center">

<h1>movies</h1>

<p><strong>An MCP server that finds film showings in Hsinchu and Taipei, reads seat maps and watches for good seats.</strong></p>

[![CI](https://img.shields.io/github/actions/workflow/status/zyx-tw/movies/ci.yml?branch=main&style=flat-square&label=CI)](https://github.com/zyx-tw/movies/actions)
[![Image](https://img.shields.io/badge/ghcr.io-zyx--tw%2Fmovies-111111?style=flat-square&logo=docker&logoColor=white)](https://github.com/zyx-tw/movies/pkgs/container/movies)
[![MCP](https://img.shields.io/badge/MCP-server-000000?style=flat-square)](https://modelcontextprotocol.io)
[![License](https://img.shields.io/github/license/zyx-tw/movies?style=flat-square)](LICENSE)

</div>

```text
> Where can I see Avengers in Hsinchu on the 16th, and where are the good seats?
showtimes { "film": "復仇者聯盟", "city": "hsinchu", "date": "2026-12-16" }
  09:50  百老匯竹北       數位/英文   bw:Zhubei:0000989:2026-12-16:09-50:0002
  16:40  新竹大遠百威秀   3D 數位     vs:2:1170267
  sources: broadway ok (9), vieshow ok (7), atmovies today only
seats { "showing": "vs:2:1170267" }
  free 142, sold 95, best block: none in the middle rows
```

For a person who lets an agent pick a film night. The agent lists showings across cinemas, reads the seat map and hears when good seats open up. The person still buys the ticket.

## Features

- **Showings across chains**: Broadway and Vieshow from their own sites, every other cinema from atmovies (today only).
- **Seat maps**: free, taken and wheelchair seats, the best free seats and the best block side by side.
- **Watch a showing**: the agent is told once when good seats side by side are free, and again only after they were gone.
- **Vieshow through a real browser**: Vieshow sits behind bot protection, so an agent on the host with a real Chrome reads it at a human pace.
- **A public board**: one film's seat maps as read-only JSON for a web page.

## Quick start

```sh
curl -fsSLO https://raw.githubusercontent.com/zyx-tw/movies/main/compose.yaml
curl -fsSL -o .env https://raw.githubusercontent.com/zyx-tw/movies/main/.env.example
sed -i "s/^MOVIES_TOKEN=.*/MOVIES_TOKEN=$(openssl rand -hex 32)/" .env
mkdir -p data && sudo chown 1000:1000 data
docker compose up -d
```

`ghcr.io/zyx-tw/movies` listens on 127.0.0.1:3210. Add it to Claude Code:

```sh
claude mcp add --scope user --transport http movies http://127.0.0.1:3210/mcp --header "Authorization: Bearer <MOVIES_TOKEN>"
```

Vieshow needs the agent in `kilo/` on a host with Chrome. See [Deploy](AGENTS.md#deploy).

> [!IMPORTANT]
> The port binds to 127.0.0.1. Put TLS in front before you open it to another host.

## Usage

| You ask | It calls |
|---------|----------|
| "What's on for Dune in Taipei tonight?" | `showtimes { "film": "沙丘", "city": "taipei" }` |
| "Show me the seats for that one" | `seats { "showing": "vs:2:1170267" }` |
| "Tell me when 2 good seats free up" | `watch { "showing": "bw:Zhubei:0000989:2026-12-16:09-50:0002", "size": 2 }` |
| "What am I watching?" | `watches {}` |

## Tools

| Tool | Does | Writes? |
|------|------|---------|
| `showtimes` | Showings of a film in `hsinchu` or `taipei` on a date: cinema, version, time, hall, seat map or not, and which sources answered | read |
| `seats` | One showing's seat map: counts, the best free seats, the best block side by side and the map as text | read |
| `watch` | Tell the agent when `size` good seats side by side are free at a showing | write |
| `watches` | The running watches with their last result | read |
| `unwatch` | Stop a watch | destroy |

## Sources

| Chain | Showings | Seat map | How |
|-------|----------|----------|-----|
| Broadway (百老匯) | Zhubei, Gongguan | yes | its public site API |
| Vieshow (威秀) | 3 in Hsinchu, 10 in Greater Taipei | yes | its own pages, through the real Chrome |
| Others (秀泰, 美麗華, 國賓, 新光, 樂聲 and more) | today | no, it needs a login | atmovies |

## Configuration

| Key | Sets | Default |
|-----|------|---------|
| `MOVIES_TOKEN` | The bearer token for `/mcp` and `/api` | required |
| `MOVIES_BOARDS` | Public boards as JSON: `{"name": {"film": "...", "cinemas": ["bw:Zhubei"]}}` | none |
| `MOVIES_DATA` | The directory of `movies.db` | `/data` in the image |
| `MOVIES_VERSION` | The image tag, shown by `/healthz` | `main` |
| `MOVIES_BIND`, `MOVIES_PORT` | Where compose publishes the port | `127.0.0.1`, `3210` |

## How it works

```mermaid
flowchart LR
  A[agent] -- MCP --> B[movies] --> C[Broadway]
  B --> D[atmovies]
  E[kilo agent] -- long poll /api/agent --> B
  E -- real Chrome --> F[Vieshow]
  E -- notice --> A
```

Broadway gets 1 request a second at most, atmovies a few a minute with an hour of cache. Vieshow gets one read at a time, 3 seconds apart, and a watch loads 1 page every 15 minutes with no other Vieshow read while it runs. Any Vieshow answer that is not the page it expects pauses Vieshow for an hour. The service never logs in, never picks a seat and never buys.

## For AI agents

Facts for coding agents and LLM tools. The rules for changing the code are in [AGENTS.md](AGENTS.md).

- **Summary**: An MCP server that lists film showings in Hsinchu and Taipei, reads Broadway and Vieshow seat maps and watches a showing for good seats.
- **Type**: mcp
- **Interfaces**: MCP `movies` at `/mcp` (streamable HTTP, bearer token), HTTP `/api/agent/next`, `/api/agent/done`, `/api/ack`, public `GET /v1/seats?board=`, `/healthz`
- **Install**: `docker compose up -d`, plus `kilo/` on a host with Chrome for Vieshow
- **Run**: `MOVIES_TOKEN=dev node app.mjs`
- **Verify**: `curl -s http://127.0.0.1:8080/healthz` prints `"ok":true`
- **Config**: `MOVIES_TOKEN`, `MOVIES_BOARDS`, `MOVIES_DATA`, `MOVIES_VERSION`, `PORT`
- **Secrets**: `MOVIES_TOKEN`, in the stack's `.env`, the kilo agent's env file and the agent's MCP config
- **Limits**: Seat maps exist only for Broadway and Vieshow: the other chains show seats only after a login. atmovies lists today only. Showtimes (秀泰) has a public API, but its terms forbid extracting data without consent, so it is not used. Vieshow reads stop when the kilo agent is offline.

## Development

```sh
git clone https://github.com/zyx-tw/movies && cd movies
npm install
npm test
```

CI runs the tests with every source faked, builds the image and smoke-tests it.

## License

[MIT](LICENSE)
