<!-- 翻譯自 README.md(2026-12-11 版)。只翻 "For AI agents" 以上的章節，英文版更新時一起改。 -->

<div align="center">

<h1>movies</h1>

<p><strong>查新竹、桃園與台北電影場次、看座位圖、盯好位子的 MCP server。</strong></p>

[![CI](https://img.shields.io/github/actions/workflow/status/zyx-tw/movies/ci.yml?branch=main&style=flat-square&label=CI)](https://github.com/zyx-tw/movies/actions)
[![npm](https://img.shields.io/npm/v/@zyx-tw/movies?style=flat-square)](https://www.npmjs.com/package/@zyx-tw/movies)
[![Glama](https://img.shields.io/badge/Glama-MCP%20server-blue?style=flat-square)](https://glama.ai/mcp/servers/zyx-tw/movies)
[![License](https://img.shields.io/github/license/zyx-tw/movies?style=flat-square)](LICENSE)

[English](README.md) | **繁體中文** | [简体中文](README.zh-CN.md)

</div>

```text
> 16 號在新竹哪裡可以看復仇者聯盟？好位子在哪？
showtimes { "film": "復仇者聯盟", "city": "hsinchu", "date": "2026-12-16" }
  09:50  百老匯竹北       數位/英文   bw:Zhubei:0000989:2026-12-16:09-50:0002
  16:40  新竹大遠百威秀   3D 數位     vs:2:1170267
  sources: broadway ok (9), vieshow ok (7), atmovies today only
seats { "showing": "vs:2:1170267" }
  free 142, sold 95, best block: none in the middle rows
```

給想讓 agent 幫忙挑新竹、桃園或台北電影場次的人。agent 會列出各影城的場次、讀座位圖，好位子空出來時通知你。票還是你自己買。它在你的電腦上執行，不用帳號，也不用 API key。

## 功能

- **跨影城場次**：百老匯、新光與威秀從官網讀，其他影城從開眼電影網讀(只有今天)。
- **座位圖**：空位、已售與輪椅位，加上最好的空位與最好的連號區塊。
- **盯場次**：`watches` 工具在有連號好位子時通知一次，位子沒了又空出來才再通知。
- **用你自己的 Chrome 讀威秀**：威秀有防機器人保護，所以預設關閉。打開後，server 會在你電腦上的 Chrome 視窗裡，用人的速度讀威秀。
- **資料都留在本機**：盯場次的紀錄與座位圖存在你電腦上的 SQLite 檔。

## 快速開始

需要 [Node.js](https://nodejs.org) 22.13 以上。要讀威秀還需要 [Google Chrome](https://www.google.com/chrome/)。

1. 把 server 加到你的 client：

   | Client | 安裝 |
   |--------|------|
   | Claude Code | `claude mcp add --scope user --transport stdio movies -- npx -y @zyx-tw/movies` |
   | Codex | `codex mcp add movies -- npx -y @zyx-tw/movies` |
   | Cursor | [![Install in Cursor](https://cursor.com/deeplink/mcp-install-dark.svg)](https://cursor.com/en/install-mcp?name=movies&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsIkB6eXgtdHcvbW92aWVzIl19) |
   | VS Code | [![Install in VS Code](https://img.shields.io/badge/VS_Code-Install_Server-0098FF?style=flat-square&logo=visualstudiocode&logoColor=white)](https://insiders.vscode.dev/redirect/mcp/install?name=movies&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22%40zyx-tw%2Fmovies%22%5D%7D) |
   | Claude Desktop | 把下面的 JSON 加進 `claude_desktop_config.json`(Settings、Developer、Edit Config) |
   | Muse Code | 把下面的 Muse Code 區塊加進 `~/.config/muse/settings.json` |

   ```json
   { "mcpServers": { "movies": { "command": "npx", "args": ["-y", "@zyx-tw/movies"] } } }
   ```

   Muse Code 讀 `mcp_servers`，設定檔還要有 `schema_version`。把這段合併進去：

   ```json
   {
     "schema_version": 1,
     "mcp_servers": {
       "movies": { "transport": "stdio", "command": "npx", "args": ["-y", "@zyx-tw/movies"], "mode": "optional" }
     }
   }
   ```

2. 開新的 session，問「16 號在新竹哪裡可以看復仇者聯盟？好位子在哪？」。

### 威秀

威秀會擋 headless 瀏覽器，所以預設關閉。關閉時仍可從開眼電影網拿到威秀今天的場次，但沒有座位圖。要讀威秀場次與座位圖，設定 `MOVIES_VIESHOW=chrome`：

```sh
claude mcp add --scope user --transport stdio movies -e MOVIES_VIESHOW=chrome -- npx -y @zyx-tw/movies
codex mcp add movies --env MOVIES_VIESHOW=chrome -- npx -y @zyx-tw/movies
```

在 JSON 設定裡，於 `args` 旁加上 `"env": { "MOVIES_VIESHOW": "chrome" }`。第一次讀威秀時會開一個 Chrome 視窗，閒置 10 分鐘後關閉。它用全新的設定檔，你的登入與 cookie 都不會送到威秀。

### 雲端 agent

有自己 VM 的雲端 agent(例如 Meta Muse)可以在那裡安裝 server。貼上這段 prompt：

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
> **只有 client 在跑時才會盯場次。** 沒有背景服務。server 執行時，每 5 分鐘查一次百老匯與新光，每 15 分鐘查一次威秀。問 agent「有好位子了嗎？」，它會呼叫 `watches`。

## 使用方式

| 你問 | 它呼叫 |
|------|--------|
| 「今晚台北的沙丘有哪些場次？」 | `showtimes { "film": "沙丘", "city": "taipei" }` |
| 「給我看那一場的座位」 | `seats { "showing": "vs:2:1170267" }` |
| 「有 2 個好位子空出來時告訴我」 | `watch { "showing": "bw:Zhubei:0000989:2026-12-16:09-50:0002", "size": 2 }` |
| 「我在盯哪些場次？」 | `watches {}` |

## 工具

| 工具 | 作用 | 寫入？ |
|------|------|--------|
| `showtimes` | 某部電影在 `hsinchu`、`taoyuan` 或 `taipei` 某天的場次：影城、版本或廳別(Dolby Cinema、IMAX)、時間、影廳、有沒有座位圖，以及哪些來源有回應 | 讀 |
| `seats` | 一個場次的座位圖：數量、最好的空位、最好的連號區塊，以及文字版座位圖 | 讀 |
| `watch` | 持續檢查一個場次有沒有 `size` 個連號好位子 | 寫 |
| `watches` | 執行中的盯場次與最後結果，每則新通知只給一次 | 寫 |
| `unwatch` | 停止盯一個場次 | 刪除 |

## 來源

| 影城 | 場次 | 座位圖 | 方式 |
|------|------|--------|------|
| 百老匯 | 竹北、公館 | 有 | 官網公開 API |
| 新光 | 桃園青埔、台北獅子林、台北天母 | 有 | 官網公開頁面 |
| 威秀 | 新竹 3 家、桃園 2 家、大台北 10 家 | 有 | `MOVIES_VIESHOW=chrome` 時，在 Chrome 視窗讀官網 |
| 其他(秀泰、美麗華、國賓、樂聲等) | 今天 | 沒有，要登入 | 開眼電影網 |

## 設定

| 參數 | 作用 | 預設 |
|------|------|------|
| `MOVIES_VIESHOW` | 設成 `chrome` 時，在這台電腦的 Chrome 視窗讀威秀 | 關 |
| `MOVIES_CHROME` | 讀威秀用的 Chrome 或 Chromium 路徑 | 已安裝的 Google Chrome |
| `MOVIES_DATA` | `movies.db` 所在的目錄 | `~/.local/share/zyx-tw-movies`(Linux，或 `XDG_DATA_HOME` 底下)、`~/Library/Application Support/zyx-tw-movies`(macOS)、`%LOCALAPPDATA%\zyx-tw-movies`(Windows) |

要清掉所有資料，關掉 client 後刪除這個目錄。

## 運作方式

```mermaid
flowchart LR
  A[MCP client] -- stdio --> B[npx @zyx-tw/movies] --> C[Broadway]
  B --> D[atmovies]
  B --> G[Shin Kong]
  B -- Chrome window, opt in --> F[Vieshow]
  B --> E[(movies.db on your machine)]
```

百老匯最多每秒 1 次請求，新光每 2 秒 1 次，開眼電影網每分鐘幾次，並快取 1 小時。威秀一次只讀一頁，間隔 3 秒。盯場次時每 15 分鐘讀 1 頁，期間不做其他威秀讀取。威秀回傳的不是預期頁面時，威秀暫停 1 小時。server 不登入、不選位，也不買票。

## 限制

- **座位圖**只有百老匯、新光與威秀有。其他影城要登入才看得到座位。
- **開眼電影網**只列今天。
- **秀泰**有公開 API，但條款禁止未經同意擷取資料，所以不使用。
- **威秀**需要有 Chrome 的桌面電腦。沒有螢幕的 server 讀不到。
- **盯場次**只在 MCP client 執行 server 時才會檢查。

## 自架

同一份程式也能當成一個人的 HTTP 服務執行，搭配一台有 Chrome 的主機上的 agent 讀威秀，並把通知推給擁有者。https://movies.zyx.tw 就是這樣為擁有者執行，不對其他人開放。

```sh
curl -fsSLO https://raw.githubusercontent.com/zyx-tw/movies/main/compose.yaml
curl -fsSL -o .env https://raw.githubusercontent.com/zyx-tw/movies/main/.env.example
sed -i "s/^MOVIES_TOKEN=.*/MOVIES_TOKEN=$(openssl rand -hex 32)/" .env
mkdir -p data && sudo chown 1000:1000 data
docker compose up -d
claude mcp add --scope user --transport http movies http://127.0.0.1:3210/mcp --header "Authorization: Bearer <MOVIES_TOKEN>"
```

- 讀威秀需要在有 Chrome 的主機上跑 `kilo/` 裡的 agent。見 [Deploy](AGENTS.md#deploy)。
- `MOVIES_BOARDS` 用 JSON 設定公開看板(`{"name": {"film": "...", "cinemas": ["bw:Zhubei"]}}`)，以唯讀方式提供在 `GET /v1/seats?board=`。
- 服務也會讀 `MOVIES_TOKEN`、`MOVIES_VERSION`、`PORT`、`MOVIES_BIND` 與 `MOVIES_PORT`。

> [!IMPORTANT]
> port 綁在 127.0.0.1。開放給其他主機前，先在前面加 TLS。

## 其他

給 AI agent 的結構化資訊與開發說明在[英文版](README.md#for-ai-agents)。

## 授權

[MIT](LICENSE)
