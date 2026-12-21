# AGENTS.md

Rules for changing this repository.

## Layout

- `bin/movies-mcp.mjs`: the npm package `@zyx-tw/movies`: the MCP server over stdio on a person's own machine, with its own minute tick for watches.
- `app.mjs`: reads the environment, starts the hosted service and the minute tick (watches, then boards).
- `lib/server.mjs`: HTTP: `/healthz`, public `GET /v1/seats`, and `/mcp`, `/api/agent/next`, `/api/agent/done`, `/api/ack` behind `MOVIES_TOKEN`.
- `lib/mcp.mjs`: the MCP tools and the instructions an agent reads. Its default wording is the npm package's. Every tool has a title, `readOnlyHint` and `destructiveHint`, and a `z.strictObject` input that refuses extra arguments.
- `lib/mcp-http.mjs`: one stateless `/mcp` for MCP 2026-07-28 (`server/discover`) and the 2025 `initialize` era.
- `lib/hosted.mjs`: the hosted service's wording (Kilo, the kilo agent). Not in the npm package.
- `lib/chrome.mjs`: Vieshow in the npm package: the hosted agent's jobs in the person's own Chrome, with a window, or off.
- `lib/datadir.mjs`: where the npm package keeps `movies.db`.
- `lib/movies.mjs`: what the tools do: showtimes, seats, watches and notices.
- `lib/seats.mjs`: one seat map shape for every cinema, the parsers, and where the good seats are.
- `lib/sources/`: Broadway (site API), Shin Kong (site pages), atmovies (HTML) and Vieshow (jobs for the kilo agent).
- `lib/agent.mjs`: the job queue the kilo agent long-polls.
- `lib/board.mjs`: public boards for a page, ported from the old one-off seat service.
- `lib/http.mjs`: the polite client: per-host queue, rate cap, cache and pause after a refusal.
- `kilo/`: the agent on the host with the real Chrome, and its unit.

## Rules

1. Never log in to a cinema, never pick or hold a seat, never start a booking. Seat maps come only from pages a visitor sees without an account. Shin Kong: read its seat page with GET only; its booking starts with a POST to `/Booking/StartTransaction`.
2. Vieshow is read only through an agent: the kilo agent for the hosted service, `lib/chrome.mjs` in the npm package, where it is off unless the person sets `MOVIES_VIESHOW=chrome`. The pace lives in `lib/sources/vieshow.mjs`: one read at a time, 3 s apart, one watch at a time, one page every 15 minutes for it, nothing else while it runs, and an hour's pause after any failure. Do not loosen these: a block lands on kilo's address and breaks its other web tools.
3. A page that is not the one we expect is a failure, never an empty hall. `fromVieshow` returns null for any other page.
4. Do not read a source whose terms forbid automated access or extracting data. Showtimes (秀泰) forbids it: do not add its API.
5. Every request outside the agent goes through `Polite`. Do not raise its caps or remove the pause after 403, 429 or 5xx.
6. Every answer names the sources that failed. Never return an empty list when a source failed.
7. Tests fake every source. No test sends a request off the machine.
8. A new tool gets a test, a row in the README Tools table and a line in the MCP instructions.
9. The npm package works for anyone with no account. Nothing about Kilo, its owner or zyx.tw goes into a file listed in `files` of `package.json`: put it in `lib/hosted.mjs`, `lib/server.mjs`, `lib/agent.mjs`, `lib/board.mjs`, `app.mjs` or `kilo/`. A test checks the package's instructions and tools.
10. In the npm package, stdout carries only MCP messages. Log to stderr. The Chrome in the package uses a fresh profile, never the person's own.

## Release

Merging the Release Please pull request tags the version, publishes `@zyx-tw/movies` to npm through trusted publishing and `server.json` to the official MCP registry (`.github/workflows/release-please.yml`).

## Deploy

A merge to `main` ships the image through land to the Compose stack `movies` on VM 117 (`deploy/carrel-start.sh`, `compose.yaml`), behind https://movies.zyx.tw. The database is in `/opt/movies/data`, so a deploy keeps it.

The kilo agent runs as a user unit on kilo:

1. Copy `kilo/movies-agent.mjs`, `kilo/browser-start.sh` and `kilo/package.json` to `~/.local/share/movies/`, then run `npm install` there.
2. Copy `kilo/movies-agent.service` to `~/.config/systemd/user/`.
3. Write `~/.config/movies/env` (mode 600) with `MOVIES_URL` and `MOVIES_TOKEN`.
4. Run `systemctl --user enable --now movies-agent`.
