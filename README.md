<div align="center">

<h1>movies</h1>

<p><strong>An MCP server that finds film showings in Hsinchu, Taoyuan and Taipei, reads seat maps and watches for good seats.</strong></p>

[![CI](https://img.shields.io/github/actions/workflow/status/zyx-tw/movies/ci.yml?branch=main&style=flat-square&label=CI)](https://github.com/zyx-tw/movies/actions)
[![npm](https://img.shields.io/npm/v/@zyx-tw/movies?style=flat-square)](https://www.npmjs.com/package/@zyx-tw/movies)
[![Glama](https://img.shields.io/badge/Glama-MCP%20server-blue?style=flat-square)](https://glama.ai/mcp/servers/zyx-tw/movies)
[![License](https://img.shields.io/github/license/zyx-tw/movies?style=flat-square)](LICENSE)

**English** | [繁體中文](README.zh-TW.md) | [简体中文](README.zh-CN.md)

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

For anyone who lets an agent pick a film night in Hsinchu, Taoyuan or Taipei. The agent lists showings across cinemas, reads the seat map and tells you when good seats open up. You still buy the ticket. It runs on your machine with no account and no API key.

## Features

- **Showings across chains**: Broadway, Shin Kong and Vieshow from their own sites, every other cinema from atmovies (today only).
- **Seat maps**: free, taken and wheelchair seats, the best free seats and the best block side by side.
- **Watch a showing**: the `watches` tool reports once when good seats side by side are free, and again only after they were gone.
- **Vieshow in your own Chrome**: Vieshow sits behind bot protection, so it is off by default. Turn it on and the server reads it in a Chrome window on your machine at a human pace.
- **Keep everything local**: watches and seat maps live in a SQLite file on your machine.

## Quick start

You need [Node.js](https://nodejs.org) 22.13 or later. For Vieshow you also need [Google Chrome](https://www.google.com/chrome/).

1. Add the server to your client:

   | Client | Install |
   |--------|---------|
   | Claude Code | `claude mcp add --scope user --transport stdio movies -- npx -y @zyx-tw/movies` |
   | Codex | `codex mcp add movies -- npx -y @zyx-tw/movies` |
   | Cursor | [![Install in Cursor](https://cursor.com/deeplink/mcp-install-dark.svg)](https://cursor.com/en/install-mcp?name=movies&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsIkB6eXgtdHcvbW92aWVzIl19) |
   | VS Code | [![Install in VS Code](https://img.shields.io/badge/VS_Code-Install_Server-0098FF?style=flat-square&logo=visualstudiocode&logoColor=white)](https://insiders.vscode.dev/redirect/mcp/install?name=movies&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22%40zyx-tw%2Fmovies%22%5D%7D) |
   | Claude Desktop | add the JSON below to `claude_desktop_config.json` (Settings, Developer, Edit Config) |
   | Muse Code | add the Muse Code block below to `~/.config/muse/settings.json` |

   ```json
   { "mcpServers": { "movies": { "command": "npx", "args": ["-y", "@zyx-tw/movies"] } } }
   ```

   Muse Code reads `mcp_servers`, and its settings file needs `schema_version`. Merge this into the file:

   ```json
   {
     "schema_version": 1,
     "mcp_servers": {
       "movies": { "transport": "stdio", "command": "npx", "args": ["-y", "@zyx-tw/movies"], "mode": "optional" }
     }
   }
   ```

2. Start a new session and ask "Where can I see Avengers in Hsinchu on the 16th, and where are the good seats?".

### Vieshow

Vieshow (威秀) blocks headless browsers, so it is off by default. Without it you still get today's Vieshow showings from atmovies, without seat maps. To read Vieshow showings and seat maps, set `MOVIES_VIESHOW=chrome`:

```sh
claude mcp add --scope user --transport stdio movies -e MOVIES_VIESHOW=chrome -- npx -y @zyx-tw/movies
codex mcp add movies --env MOVIES_VIESHOW=chrome -- npx -y @zyx-tw/movies
```

In a JSON config, add `"env": { "MOVIES_VIESHOW": "chrome" }` next to `args`. A Chrome window then opens on the first Vieshow read and closes after 10 idle minutes. It uses a fresh profile, so none of your logins or cookies reach Vieshow.

### Cloud agents

A cloud agent with its own VM, such as Meta Muse, can install the server there. Paste this prompt:

```text
Install the MCP server @zyx-tw/movies on your own machine and use it for me.
1. Make sure Node.js 22.13 or later is installed: run `node --version`, and install Node.js 22 or 24 if it is missing or older.
2. Run `npx -y @zyx-tw/movies --version` to check that the package installs.
3. Add it as a stdio MCP server: command `npx`, args `["-y", "@zyx-tw/movies"]`. It needs no account, key or token. Leave Vieshow off: a server without a screen cannot open the Chrome window it needs.
4. List its tools. You should see showtimes, seats, watch, watches and unwatch.
5. Call showtimes with {"film": "<a film I name>", "city": "taipei"} and show me the showings with their cinema, time and whether they have a seat map.
It only reads public pages. It never logs in, picks seats or buys a ticket.
```

> [!NOTE]
> **Watches run only while your client runs.** There is no background service. While the server runs it checks Broadway and Shin Kong watches every 5 minutes and Vieshow watches every 15. Ask your agent "Any good seats yet?" and it calls `watches`.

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
| `showtimes` | Showings of a film in `hsinchu`, `taoyuan` or `taipei` on a date: cinema, version or hall type (Dolby Cinema, IMAX), time, hall, seat map or not, and which sources answered | read |
| `seats` | One showing's seat map: counts, the best free seats, the best block side by side and the map as text | read |
| `watch` | Keep checking a showing for `size` good seats side by side | write |
| `watches` | The running watches with their last result, and each new notice once | write |
| `unwatch` | Stop a watch | destroy |

## Sources

| Chain | Showings | Seat map | How |
|-------|----------|----------|-----|
| Broadway (百老匯) | Zhubei, Gongguan | yes | its public site API |
| Vieshow (威秀) | 3 in Hsinchu, 2 in Taoyuan, 10 in Greater Taipei | yes | its own pages, in a Chrome window, when `MOVIES_VIESHOW=chrome` |
| Shin Kong (新光影城) | Taoyuan Qingpu, Taipei Shizilin and Tianmu | yes | its public site pages |
| Others (秀泰, 美麗華, 國賓, 樂聲 and more) | today | no, it needs a login | atmovies |

## Configuration

| Key | Sets | Default |
|-----|------|---------|
| `MOVIES_VIESHOW` | `chrome` reads Vieshow in a Chrome window on this machine | off |
| `MOVIES_CHROME` | The path of a Chrome or Chromium to use for Vieshow | the installed Google Chrome |
| `MOVIES_DATA` | The directory of `movies.db` | `~/.local/share/zyx-tw-movies` (Linux, or under `XDG_DATA_HOME`), `~/Library/Application Support/zyx-tw-movies` (macOS), `%LOCALAPPDATA%\zyx-tw-movies` (Windows) |

To forget everything, close the client and delete that directory.

## How it works

```mermaid
flowchart LR
  A[MCP client] -- stdio --> B[npx @zyx-tw/movies] --> C[Broadway]
  B --> D[atmovies]
  B --> G[Shin Kong]
  B -- Chrome window, opt in --> F[Vieshow]
  B --> E[(movies.db on your machine)]
```

Broadway gets 1 request a second at most, Shin Kong 1 every 2 seconds, atmovies a few a minute with an hour of cache. Vieshow gets one read at a time, 3 seconds apart, and a watch loads 1 page every 15 minutes with no other Vieshow read while it runs. Any Vieshow answer that is not the page it expects pauses Vieshow for an hour. The server never logs in, never picks a seat and never buys.

## Limits

- **Seat maps** exist only for Broadway, Shin Kong and Vieshow. The other chains show seats only after a login.
- **atmovies** lists today only.
- **Showtimes (秀泰)** has a public API, but its terms forbid extracting data without consent, so it is not used.
- **Vieshow** needs a desktop with Chrome. A server without a screen cannot read it.
- **Watches** are checked only while an MCP client runs the server.

## Self-hosting

The same code runs as one person's HTTP service, with an agent on a host with Chrome that reads Vieshow and pushes each notice to its owner. This is how https://movies.zyx.tw runs for its owner; it is not open to others.

```sh
curl -fsSLO https://raw.githubusercontent.com/zyx-tw/movies/main/compose.yaml
curl -fsSL -o .env https://raw.githubusercontent.com/zyx-tw/movies/main/.env.example
sed -i "s/^MOVIES_TOKEN=.*/MOVIES_TOKEN=$(openssl rand -hex 32)/" .env
mkdir -p data && sudo chown 1000:1000 data
docker compose up -d
claude mcp add --scope user --transport http movies http://127.0.0.1:3210/mcp --header "Authorization: Bearer <MOVIES_TOKEN>"
```

- Vieshow needs the agent in `kilo/` on a host with Chrome. See [Deploy](AGENTS.md#deploy).
- `MOVIES_BOARDS` sets public boards as JSON (`{"name": {"film": "...", "cinemas": ["bw:Zhubei"]}}`), served read-only at `GET /v1/seats?board=`.
- The service also reads `MOVIES_TOKEN`, `MOVIES_VERSION`, `PORT`, `MOVIES_BIND` and `MOVIES_PORT`.

> [!IMPORTANT]
> The port binds to 127.0.0.1. Put TLS in front before you open it to another host.

## For AI agents

Facts for coding agents and LLM tools. The rules for changing the code are in [AGENTS.md](AGENTS.md).

- **Summary**: MCP server that lists film showings in Hsinchu, Taoyuan and Taipei, reads Broadway, Shin Kong and Vieshow seat maps and watches a showing for good seats, on the user's own machine.
- **Type**: mcp
- **Interfaces**: MCP `movies` (stdio, `npx -y @zyx-tw/movies`); self-hosted: MCP at `/mcp` (streamable HTTP, bearer token)
- **Install**: `claude mcp add --scope user --transport stdio movies -- npx -y @zyx-tw/movies`
- **Run**: the host starts the MCP server; nothing to run by hand
- **Verify**: call `showtimes` with a film and `"city": "taipei"` and check that `sources` has broadway, shinkong and atmovies ok
- **Config**: `MOVIES_VIESHOW`, `MOVIES_CHROME`, `MOVIES_DATA`
- **Secrets**: none
- **Limits**: Vieshow is opt in and needs a desktop with Chrome; seat maps only for Broadway, Shin Kong and Vieshow; watches are checked only while the client runs; never logs in or buys

## Development

```sh
git clone https://github.com/zyx-tw/movies && cd movies
npm install
npm test
```

CI runs the tests on Node 22 and 24 with every source faked, builds the image and smoke-tests it. Merging the Release Please pull request publishes to npm and the MCP registry.

## License

[MIT](LICENSE)
