<!-- 翻译自 README.md(2026-12-11 版)。只翻 "For AI agents" 以上的章节，英文版更新时一起改。 -->

<div align="center">

<h1>movies</h1>

<p><strong>查新竹、桃园与台北电影场次、看座位图、盯好位子的 MCP server。</strong></p>

[![CI](https://img.shields.io/github/actions/workflow/status/zyx-tw/movies/ci.yml?branch=main&style=flat-square&label=CI)](https://github.com/zyx-tw/movies/actions)
[![npm](https://img.shields.io/npm/v/@zyx-tw/movies?style=flat-square)](https://www.npmjs.com/package/@zyx-tw/movies)
[![Glama](https://img.shields.io/badge/Glama-MCP%20server-blue?style=flat-square)](https://glama.ai/mcp/servers/zyx-tw/movies)
[![License](https://img.shields.io/github/license/zyx-tw/movies?style=flat-square)](LICENSE)

[English](README.md) | [繁體中文](README.zh-TW.md) | **简体中文**

</div>

```text
> 16 号在新竹哪里可以看复仇者联盟？好位子在哪？
showtimes { "film": "复仇者联盟", "city": "hsinchu", "date": "2026-12-16" }
  09:50  百老汇竹北       数字/英文   bw:Zhubei:0000989:2026-12-16:09-50:0002
  16:40  新竹大远百威秀   3D 数字     vs:2:1170267
  sources: broadway ok (9), vieshow ok (7), atmovies today only
seats { "showing": "vs:2:1170267" }
  free 142, sold 95, best block: none in the middle rows
```

给想让 agent 帮忙挑新竹、桃园或台北电影场次的人。agent 会列出各影城的场次、读座位图，好位子空出来时通知你。票还是你自己买。它在你的电脑上运行，不用帐号，也不用 API key。

## 功能

- **跨影城场次**：百老汇、新光与威秀从官网读，其他影城从开眼电影网读(只有今天)。
- **座位图**：空位、已售与轮椅位，加上最好的空位与最好的连号区块。
- **盯场次**：`watches` 工具在有连号好位子时通知一次，位子没了又空出来才再通知。
- **用你自己的 Chrome 读威秀**：威秀有防机器人保护，所以预设关闭。打开后，server 会在你电脑上的 Chrome 窗口里，用人的速度读威秀。
- **数据都留在本机**：盯场次的纪录与座位图存在你电脑上的 SQLite 档。

## 快速开始

需要 [Node.js](https://nodejs.org) 22.13 以上。要读威秀还需要 [Google Chrome](https://www.google.com/chrome/)。

1. 把 server 加到你的 client：

   | Client | 安装 |
   |--------|------|
   | Claude Code | `claude mcp add --scope user --transport stdio movies -- npx -y @zyx-tw/movies` |
   | Codex | `codex mcp add movies -- npx -y @zyx-tw/movies` |
   | Cursor | [![Install in Cursor](https://cursor.com/deeplink/mcp-install-dark.svg)](https://cursor.com/en/install-mcp?name=movies&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsIkB6eXgtdHcvbW92aWVzIl19) |
   | VS Code | [![Install in VS Code](https://img.shields.io/badge/VS_Code-Install_Server-0098FF?style=flat-square&logo=visualstudiocode&logoColor=white)](https://insiders.vscode.dev/redirect/mcp/install?name=movies&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22%40zyx-tw%2Fmovies%22%5D%7D) |
   | Claude Desktop | 把下面的 JSON 加进 `claude_desktop_config.json`(Settings、Developer、Edit Config) |
   | Muse Code | 把下面的 Muse Code 区块加进 `~/.config/muse/settings.json` |

   ```json
   { "mcpServers": { "movies": { "command": "npx", "args": ["-y", "@zyx-tw/movies"] } } }
   ```

   Muse Code 读 `mcp_servers`，设置档还要有 `schema_version`。把这段合并进去：

   ```json
   {
     "schema_version": 1,
     "mcp_servers": {
       "movies": { "transport": "stdio", "command": "npx", "args": ["-y", "@zyx-tw/movies"], "mode": "optional" }
     }
   }
   ```

2. 开新的 session，问「16 号在新竹哪里可以看复仇者联盟？好位子在哪？」。

### 威秀

威秀会挡 headless 浏览器，所以预设关闭。关闭时仍可从开眼电影网拿到威秀今天的场次，但没有座位图。要读威秀场次与座位图，设置 `MOVIES_VIESHOW=chrome`：

```sh
claude mcp add --scope user --transport stdio movies -e MOVIES_VIESHOW=chrome -- npx -y @zyx-tw/movies
codex mcp add movies --env MOVIES_VIESHOW=chrome -- npx -y @zyx-tw/movies
```

在 JSON 设置里，于 `args` 旁加上 `"env": { "MOVIES_VIESHOW": "chrome" }`。第一次读威秀时会开一个 Chrome 窗口，闲置 10 分钟后关闭。它用全新的设置档，你的登录与 cookie 都不会送到威秀。

### 云端 agent

有自己 VM 的云端 agent(例如 Meta Muse)可以在那里安装 server。粘贴这段 prompt：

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
> **只有 client 在跑时才会盯场次。** 没有背景服务。server 运行时，每 5 分钟查一次百老汇与新光，每 15 分钟查一次威秀。问 agent「有好位子了吗？」，它会调用 `watches`。

## 使用方式

| 你问 | 它调用 |
|------|--------|
| 「今晚台北的沙丘有哪些场次？」 | `showtimes { "film": "沙丘", "city": "taipei" }` |
| 「给我看那一场的座位」 | `seats { "showing": "vs:2:1170267" }` |
| 「有 2 个好位子空出来时告诉我」 | `watch { "showing": "bw:Zhubei:0000989:2026-12-16:09-50:0002", "size": 2 }` |
| 「我在盯哪些场次？」 | `watches {}` |

## 工具

| 工具 | 作用 | 写入？ |
|------|------|--------|
| `showtimes` | 某部电影在 `hsinchu`、`taoyuan` 或 `taipei` 某天的场次：影城、版本或厅别(Dolby Cinema、IMAX)、时间、影厅、有没有座位图，以及哪些来源有回应 | 读 |
| `seats` | 一个场次的座位图：数量、最好的空位、最好的连号区块，以及文字版座位图 | 读 |
| `watch` | 持续检查一个场次有没有 `size` 个连号好位子 | 写 |
| `watches` | 运行中的盯场次与最后结果，每则新通知只给一次 | 写 |
| `unwatch` | 停止盯一个场次 | 删除 |

## 来源

| 影城 | 场次 | 座位图 | 方式 |
|------|------|--------|------|
| 百老汇 | 竹北、公馆 | 有 | 官网公开 API |
| 新光 | 桃园青埔、台北狮子林、台北天母 | 有 | 官网公开页面 |
| 威秀 | 新竹 3 家、桃园 2 家、大台北 10 家 | 有 | `MOVIES_VIESHOW=chrome` 时，在 Chrome 窗口读官网 |
| 其他(秀泰、美丽华、国宾、乐声等) | 今天 | 没有，要登录 | 开眼电影网 |

## 设置

| 参数 | 作用 | 预设 |
|------|------|------|
| `MOVIES_VIESHOW` | 设成 `chrome` 时，在这台电脑的 Chrome 窗口读威秀 | 关 |
| `MOVIES_CHROME` | 读威秀用的 Chrome 或 Chromium 路径 | 已安装的 Google Chrome |
| `MOVIES_DATA` | `movies.db` 所在的目录 | `~/.local/share/zyx-tw-movies`(Linux，或 `XDG_DATA_HOME` 底下)、`~/Library/Application Support/zyx-tw-movies`(macOS)、`%LOCALAPPDATA%\zyx-tw-movies`(Windows) |

要清掉所有数据，关掉 client 后删除这个目录。

## 运作方式

```mermaid
flowchart LR
  A[MCP client] -- stdio --> B[npx @zyx-tw/movies] --> C[Broadway]
  B --> D[atmovies]
  B --> G[Shin Kong]
  B -- Chrome window, opt in --> F[Vieshow]
  B --> E[(movies.db on your machine)]
```

百老汇最多每秒 1 次请求，新光每 2 秒 1 次，开眼电影网每分钟几次，并缓存 1 小时。威秀一次只读一页，间隔 3 秒。盯场次时每 15 分钟读 1 页，期间不做其他威秀读取。威秀回传的不是预期页面时，威秀暂停 1 小时。server 不登录、不选位，也不买票。

## 限制

- **座位图**只有百老汇、新光与威秀有。其他影城要登录才看得到座位。
- **开眼电影网**只列今天。
- **秀泰**有公开 API，但条款禁止未经同意截取数据，所以不使用。
- **威秀**需要有 Chrome 的桌面电脑。没有屏幕的 server 读不到。
- **盯场次**只在 MCP client 运行 server 时才会检查。

## 自架

同一份程序也能当成一个人的 HTTP 服务运行，搭配一台有 Chrome 的主机上的 agent 读威秀，并把通知推给拥有者。https://movies.zyx.tw 就是这样为拥有者运行，不对其他人开放。

```sh
curl -fsSLO https://raw.githubusercontent.com/zyx-tw/movies/main/compose.yaml
curl -fsSL -o .env https://raw.githubusercontent.com/zyx-tw/movies/main/.env.example
sed -i "s/^MOVIES_TOKEN=.*/MOVIES_TOKEN=$(openssl rand -hex 32)/" .env
mkdir -p data && sudo chown 1000:1000 data
docker compose up -d
claude mcp add --scope user --transport http movies http://127.0.0.1:3210/mcp --header "Authorization: Bearer <MOVIES_TOKEN>"
```

- 读威秀需要在有 Chrome 的主机上跑 `kilo/` 里的 agent。见 [Deploy](AGENTS.md#deploy)。
- `MOVIES_BOARDS` 用 JSON 设置公开看板(`{"name": {"film": "...", "cinemas": ["bw:Zhubei"]}}`)，以唯读方式提供在 `GET /v1/seats?board=`。
- 服务也会读 `MOVIES_TOKEN`、`MOVIES_VERSION`、`PORT`、`MOVIES_BIND` 与 `MOVIES_PORT`。

> [!IMPORTANT]
> port 绑在 127.0.0.1。开放给其他主机前，先在前面加 TLS。

## 其他

给 AI agent 的结构化信息与开发说明在[英文版](README.md#for-ai-agents)。

## 授权

[MIT](LICENSE)
