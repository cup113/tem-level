# CET / TEM 词级查询

输入一个英文单词，查看它属于 CET4 / CET6 / TEM4 / TEM8 中的哪些词表、徽标显示哪一级、
中文释义和 COCA 词频。SvelteKit 3 + Svelte 5 + TypeScript + Vite 8 + Tailwind CSS 4，
`@sveltejs/adapter-node` 输出 Node 服务；浏览器只调用服务端 `/api/lookup`，约 3 MB 的词库
不会进入客户端包。另提供只读 MCP 端点 `/mcp`。

![docker](https://github.com/cup113/tem-level/actions/workflows/docker.yml/badge.svg)
![GHCR](https://img.shields.io/badge/ghcr.io-cup113%2Ftem--level-2496ed)

<p align="center"><img src="docs/preview.png" width="360" alt="查询 abandon、abacus、serendipity 的结果"></p>

## 词级规则

一个词可以同时属于多个词表，徽标只显示优先级最高的一级，卡片保留全部归属：

**CET4 › CET6 › TEM4 › TEM8**

| 徽标 | 含义 | 来源 |
| --- | --- | --- |
| **CET4** | CET4 标签 | ECDICT 的 `tag` 含 `cet4` |
| **CET6** | CET6 标签 | ECDICT 的 `tag` 含 `cet6` |
| **TEM4** | 英语专业四级基础词 | `sources/英语专业四八级词汇表.txt`，未标 `*` |
| **TEM8** | 英语专业八级词 | 同一词表，行首 `*`；或 ECDICT CET 标签词同时属于 TEM8 |
| **未收录** | 四个词表都没有 | — |

- 释义：带 CET 标签的词使用 ECDICT `translation`（已把字面 `\n` 转成 `；`，并规整中文标点）；
  仅 TEM 收录的词保留原 TEM 释义；四个词表都未收录的词没有释义。
- 词频：COCA 排名与出现次数，按**归一化后的完整拼写**精确匹配。`A. D.` 不会借用 `ad` 的
  排名，`an` 也不会借用 `a` 的。只做 trim、转小写、折叠空白，不去标点。
- 未收录但拼写合法的词仍返回有效结果（`inAnyList=false`、`primaryLevel=null`），不是错误。

例子：

| 查询 | 主级别 | 全部归属 | 释义来源 |
| --- | --- | --- | --- |
| abandon | CET4 | CET4、CET6、TEM4 | ECDICT |
| ability | CET4 | CET4、TEM4 | ECDICT |
| abacus | TEM8 | TEM8 | TEM |
| a / able / about | TEM4 | TEM4 | TEM |
| serendipity | 未收录 | — | 无（有 COCA 排名） |

ECDICT 的 CET 标签是它自己的、**不完整的分类**，不是官方完整考纲：`a`、`able`、`about`
都没有 `cet4` 标签，会落到 TEM4；不要把它当作“不在 CET4 标签里就不是四级词”的依据。

## 数据

- TEM 词表：**12,740** 条（TEM4 8,740 / TEM8 4,000）。沿用同形异义编号合并、词头缺失行跳过
  等原规则，并修正了源表的三类解析问题：空格分隔的异体拼写（`authorise authorize`）、
  全角逗号分隔的异体拼写（`civilisation，civilization`）、括号可选拼写（`afterward(s)`、
  `council(l)or`、`judg(e) ment`）。没有 `[ ]` 读音的行（如 `casino kəˈsiːnəʊ /n. 赌场`）
  取第一个词作词头，真正的短语（`A. D.`、`ad hoc`、`Grand Prix`、`ball-point pen` 等）仍保持
  完整；`coup d'é tat(s)` 规范为 `coup d'état` / `coup d'états`。
- ECDICT：固定提交 `39cfb9672c0906b63569e0453c2e6abfb9ab182a`，只保留 `tag` 中以空白分隔
  出现 `cet4` 或 `cet6` 的行：5,805 行（3,849 行带 cet4，5,407 行带 cet6，3,451 行两者都有）。
  原始 66 MB 文件不入库；vendored 子集是 1.65 MB。
- 合并后 **13,129** 条：5,805 行 ECDICT 全部有条目；其中 5,416 行与 TEM 重叠，**389** 行是
  新增（17 行仅 cet4、271 行仅 cet6、101 行两者都有）。118 和 372 是“带 cet4 标签 / 带 cet6
  标签”的含标签计数，会把 101 个两者都有的新词算两次，所以不是 490 个新词。
- COCA：53,795 个唯一 lemma（来自 60,022 行）；521 个已列入词表的词没有 COCA 排名。
- 构建脚本对来源哈希、行数、CET 标签计数、TEM 数量、合并总数、定义非空和重复 headword
  都做了硬性校验；解析“塌缩”会直接构建失败。生成物是 `data/lexicon.json`（约 2.97 MB，
  gitignore），只在服务端读取。

仍然跳过的源异常：一行缺失词头的损坏行（`v. 1. …`）；`question(n)aire` 只取正确拼写
`questionnaire`，不生成 `questionaire`；`bad(worse, worst)`、`far (farther, …)` 括号里的语法
说明不作为词头。少数词条仍带原表的 OCR 噪声，见“已知限制”。

来源、固定哈希、过滤命令和再分发条件见 [sources/README.md](sources/README.md) 与
[NOTICE.md](NOTICE.md)。**Apache-2.0 只覆盖代码；TEM 与 COCA 两份原始材料的授权状态未明，
不是开放许可数据。**

## 本地开发

需要 Node.js 24（本仓库在 24.24.0 上验证）和 pnpm 12.31.0。

```bash
pnpm install
pnpm dev          # 先生成 data/lexicon.json，再启动 Vite 开发服务器
pnpm test         # Vitest：数据、查询语义、API、UI 规则、MCP 协议（官方 v2 客户端 + 真实 HTTP）
pnpm check        # 生成数据 + svelte-kit sync + svelte-check（TypeScript 7 需 content mapper）
pnpm build        # 生成数据 + vite build + 校验客户端包不含词库
pnpm start        # 运行构建后的 Node 服务（默认 http://localhost:3000）
```

通过 `localhost`/`127.0.0.1`/`[::1]` 访问 `pnpm start` 时，MCP 图标和 `websiteUrl` 会自动使用
`http://host:port`，不需要额外设置 `ORIGIN`；公开 HTTPS 部署请设置公开 origin（见 MCP 与 Docker 两节）。

命令行版与页面共用同一套服务端索引：

```bash
node scripts/query.mjs abandon abacus serendipity
```

`pnpm build:data` 只重建 `data/lexicon.json`，完全离线。需要重新生成 ECDICT 子集时才运行
`pnpm fetch:ecdict`：它按固定提交下载原始文件到 `.cache/`，校验原始 SHA-256，过滤后校验并写出
vendored 子集与 MIT 许可证；也可以 `pnpm fetch:ecdict -- --raw path/to/ecdict.csv` 使用已有文件。
普通构建、测试和 Docker 构建都只读 `sources/ecdict-cet4-cet6.csv`，不联网。

## Umami 统计与隐私

`src/app.html` 的初始 `<head>` 直接包含下面这个精确标签（不是运行时注入）：

```html
<script defer src="https://umami.cup11.top/script.js" data-website-id="01ee8e46-25b7-4a86-8027-855c4037a4e7"></script>
```

Umami tracker 就绪后，`src/lib/analytics.ts` 通过官方 `umami.track(eventName, data)` 发送以下
自定义事件：

| 事件 | 数据 |
| --- | --- |
| `lookup_completed` | `{ result: 'listed' \| 'unlisted', memberships: string[], input: 'form' \| 'example' }` |
| `lookup_failed` | `{ reason: 'validation' \| 'network' \| 'server' \| 'bad_response' }` |
| `example_clicked` | `{ example: 'abandon' \| 'abacus' \| 'serendipity' }` |
| `definition_toggled` | `{ action: 'expanded' \| 'collapsed' }` |

- 自定义事件只含结果类别、词表名、错误类别、固定示例词和展开动作；**不发送**用户输入的单词或
  查询、释义、音标、词频数值或页面文本。`memberships` 发送前还会过滤成四个级别名；`example_clicked`
  只接受固定的三个示例词。
- 没有 `window.umami`、`window` 不存在（SSR）或 tracker 抛错时，所有事件都是 no-op，绝不影响查询。
- 这个精确脚本本身是第三方 Umami tracker，会按 Umami 站点配置收集访问/页面浏览等标准数据；
  本仓库不控制自托管 Umami 的保留策略。
- 本地开发也会加载这个标签（没有按环境关闭），所以本地访问可能计入 Umami。不想计入时用浏览器
  网络拦截/扩展屏蔽 `https://umami.cup11.top/script.js`，或本地临时移除标签。构建和测试本身
  不访问 Umami；analytics 测试使用假 tracker。

## 图标与 favicon

- `src/app.html` 的初始 `<head>` 同时声明 SVG 图标（`type="image/svg+xml"`、`sizes="any"`）和
  ICO fallback；`static/favicon.svg` 与 `static/favicon.ico`（16/32/48 三种尺寸）都存在。
  构建后的服务器对 `/favicon.svg` 和 `/favicon.ico` 均返回 200，内容类型分别是
  `image/svg+xml` 和 `image/x-icon`。
- 之前 `/favicon.ico` 的 404 只是浏览器/探测器的自动请求产生的噪声，不影响页面渲染；现在该文件
  存在，404 消失。MCP `serverInfo`/工具图标使用 `/favicon.svg` 的绝对 URL，见 MCP 一节。

## HTTP 接口

### `POST /api/lookup`

请求：

```http
POST /api/lookup
Content-Type: application/json

{"word":"abandon"}
```

已收录：

```json
{
  "query": "abandon",
  "word": "abandon",
  "inAnyList": true,
  "primaryLevel": "CET4",
  "memberships": ["CET4", "CET6", "TEM4"],
  "definition": "vt. 放弃，抛弃，遗弃，使屈从，沉溺，放纵；n. 放任，无拘束，狂热",
  "frequency": { "rank": 2195, "total": 16540 }
}
```

未收录但拼写合法时返回 200，`inAnyList=false`、`primaryLevel=null`、`memberships=[]`、
`definition=""`，`frequency` 仍可能非空。空词、超过 100 字符、不含拉丁字母、非字符串或不是 JSON
对象时返回 400 `{"error":"…"}`。响应带 `Cache-Control: no-store`。词级和字段顺序始终是
CET4、CET6、TEM4、TEM8。

### `GET /healthz`

返回 `{"status":"ok","service":"tem-level"}`，供 Docker 健康检查使用。

## MCP 端点

`POST /mcp` 是公开的只读 Streamable HTTP MCP 端点，使用 `@modelcontextprotocol/server`
v2 的 Web 原生处理器，在 SvelteKit 的 `+server.ts` 中直接运行，不使用 Node
`IncomingMessage` 传输。现代 2026-07-28 请求走 `createMcpHandler`；旧 2025 请求先用
`isLegacyRequest` 分类，再交给 `WebStandardStreamableHTTPServerTransport`
（`enableJsonResponse: true`）处理。**两个时代都返回单个 `application/json` 响应，不是 SSE。**
无状态：`GET`、`DELETE` 和 `OPTIONS` 都显式返回 **405**（`Allow: POST`），只允许 `POST`。
现代路径使用 `responseMode: 'auto'`（这些工具不发送 progress/log 通知，因此仍是单个 JSON），
所以 v2.6.0 在 `responseMode: 'json'` 下会打印的 “drops mid-call notifications” 提示不再出现。

工具成功结果是 **membership-first JSON**，不返回派生主级别：

| 工具 | 输入 | `structuredContent` |
| --- | --- | --- |
| `lookup_word` | `{ "word": string }` | `{ word, memberships, definition, frequency }` |
| `lookup_words` | `{ "words": string[] }` | `{ results: [{ word, memberships, definition, frequency }, ...] }` |

- `memberships` 是完整归属数组，固定按 CET4 › CET6 › TEM4 › TEM8 顺序；未收录为 `[]`。
- `definition` 未收录为 `""`；`frequency` 是 `{ rank, total }` 或 `null`；未收录词仍可能有频率。
- 结果**没有** `primaryLevel`、`query`、`inAnyList`。网页用的 `/api/lookup` 仍是原形状（含
  `query`/`primaryLevel`/`inAnyList`），不受影响。
- 成功时 `content` 只有一个 `text` block，内容是 `JSON.stringify(payload, null, 2)`，与
  `structuredContent` 是同一个对象；没有说明性散文。参数或批量错误仍是 `isError: true` 的文本错误。
- `lookup_words` 按输入顺序返回一项结果（重复项保留）；空数组、超过 50 项或任一非法项使整批失败。
- 两个工具都声明 `readOnlyHint: true`、`destructiveHint: false`、`idempotentHint: true`、
  `openWorldHint: false`。未知但拼写合法的词返回合法未收录对象，不是工具错误。
- 输入约束：单次 1–50 个词；每个词最多 100 字符，trim 后必须含拉丁字母。

`lookup_word` 的 `structuredContent` 示例（`content[0].text` 是同一个对象的 2 空格缩进 JSON）：

```json
{
  "word": "abandon",
  "memberships": ["CET4", "CET6", "TEM4"],
  "definition": "vt. 放弃，抛弃，遗弃，使屈从，沉溺，放纵；n. 放任，无拘束，狂热",
  "frequency": { "rank": 2195, "total": 16540 }
}
```

未收录：`{"word":"serendipity","memberships":[],"definition":"","frequency":{"rank":24935,"total":465}}`。
批量：`lookup_words` 返回 `{"results":[<上述对象>, ...]}`，顺序与输入一致。

`serverInfo`（`initialize` / `server/discover`）带 `title`、`description`、`websiteUrl`，两个工具也
带 `icons`。图标是绝对 URL `<public-origin>/favicon.svg`，`mimeType: "image/svg+xml"`、
`sizes: ["any"]`；`websiteUrl` 是 `<public-origin>/`。public origin 默认取经过 Host 校验的请求
origin，可用 `MCP_PUBLIC_URL`（绝对 `http(s)` URL）覆盖；客户端是否显示图标因客户端而异。
当 `MCP_PUBLIC_URL` 与 `ORIGIN` 都未设置时，如果 adapter-node 给出的请求 URL 是 `https://` 但
host 是 loopback（`localhost` / `127.0.0.1` / `[::1]`），这里会按 `http://host:port` 解析，所以
本机 HTTP 的 `pnpm start`、`docker run` 和默认 compose 都得到可访问的图标 URL；非 loopback
保持请求协议（公开站点默认 https）。显式 `ORIGIN`/`MCP_PUBLIC_URL` 优先；公开 HTTPS 部署请把
`ORIGIN` 和/或 `MCP_PUBLIC_URL` 设置成公开 HTTPS origin（例如 `https://words.example.com`）。

用官方 v2 客户端连接：

```js
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';

const client = new Client({ name: 'my-client', version: '1.0.0' });
await client.connect(new StreamableHTTPClientTransport(new URL('http://localhost:8080/mcp')));

const { tools } = await client.listTools();
const result = await client.callTool({
  name: 'lookup_words',
  arguments: { words: ['abandon', 'abacus', 'serendipity'] }
});
console.log(result.structuredContent);

await client.close();
```

也可以直接 `curl` 发一个旧的 2025 时代无状态请求（现在也是单个 JSON；官方 v2 客户端会自动协商
现代版本并加上 `MCP-Protocol-Version`、`Mcp-Method`、`Mcp-Name` 等必需头）：

```bash
curl -s http://localhost:8080/mcp \
  -H 'content-type: application/json' \
  -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"lookup_word","arguments":{"word":"abandon"}}}'
```

配置（环境变量，见 `src/lib/server/mcp.ts`）：

| 变量 | 默认 | 作用 |
| --- | --- | --- |
| `MCP_ALLOWED_HOSTS` | `localhost,127.0.0.1,[::1]` | 允许的 `Host` 主机名；逗号分隔。可写完整 URL/带端口，最终按 hostname 比较 |
| `MCP_ALLOWED_ORIGINS` | 同上 | 校验带 `Origin` 请求的主机名（通过校验 ≠ 浏览器可跨源读取）；不发送 `Origin` 的非浏览器客户端直接放行 |
| `MCP_PUBLIC_URL` | 未设置（请求 origin；loopback https 自动按 http） | serverInfo/tool 图标和 `websiteUrl` 的公开 origin，例如 `https://words.example.com`；需为绝对 `http(s)` URL |
| `ORIGIN` | 未设置（adapter-node 默认 https；compose 默认 `http://localhost:8080`） | adapter-node 的公开 origin；公开 HTTPS 部署请设为 `https://…` |

对外部署时把 allowlist 两个变量设置成客户端实际使用的主机名，例如
`MCP_ALLOWED_HOSTS=words.example.com`、`MCP_ALLOWED_ORIGINS=words.example.com`（端口无关）。
公开 HTTPS 部署请把 `ORIGIN` 和/或 `MCP_PUBLIC_URL` 设为 `https://words.example.com`（或你的公开
origin）；否则请求 origin/图标可能仍来自 localhost 或代理转发的头。Host/Origin 校验在协议处理之前
执行，失败返回 403；这不是身份认证，端点按设计公开只读。
MCP 处理器自身的请求体上限为 1 MiB，超限返回 413；adapter-node 的 `BODY_SIZE_LIMIT` 默认
512 KiB，可能更早以 413 拒绝过大的请求（按需调大该变量）。端点不读取或返回任何文件系统
路径，也没有写操作。

### 浏览器跨源（CORS）

本端点**不实现 CORS**：响应不发送 `Access-Control-Allow-Origin`，`OPTIONS /mcp` 显式返回 405，
也不会返回 CORS 头。`MCP_ALLOWED_ORIGINS` 只决定一个已经带上 `Origin`
的请求是通过校验还是被 403 拒绝，**不会**让普通网页跨源读取响应。浏览器内请使用同源页面
（或同源反向代理），或使用对目标站点拥有 host permissions 的扩展；独立 MCP 客户端、桌面和
服务端进程通常不发送 `Origin`，可以直接连接。若必须有普通网页的跨源客户端，需要在前面加
同源代理或自行实现 CORS 预检和响应头。

## Docker 部署

```bash
docker build -t tem-level .
docker run -d --name tem-level -p 8080:3000 tem-level
```

或直接使用官方镜像（镜像现在监听容器的 3000 端口）：

```bash
docker run -d --name tem-level -p 8080:3000 ghcr.io/cup113/tem-level:latest
```

打开 <http://localhost:8080>；MCP 端点是 <http://localhost:8080/mcp>。仓库里的
[compose.yaml](compose.yaml) 做同一件事：

```bash
docker compose up -d --build
```

本机通过 `localhost`/`127.0.0.1`/`[::1]` 访问时（`pnpm start`、上面的 `docker run` 和 compose），
MCP 图标与 `websiteUrl` 会自动使用 `http://host:port`，默认不需要额外 env；compose 还显式默认
`ORIGIN=http://localhost:8080`。

镜像由 GitHub Actions 在推送到 `main` 时构建推送；工作流先运行 `pnpm test`、`pnpm check`、
`pnpm build`，再构建 Docker 镜像。Dockerfile 是多阶段 Node 24 镜像：构建阶段用冻结
lockfile 安装依赖、运行 `pnpm build`（生成词库并校验客户端包不含词库）；运行阶段只用
`pnpm install --prod --frozen-lockfile` 安装生产依赖，复制 `build/`、`data/lexicon.json`、
`LICENSE/NOTICE.md` 和 ECDICT 许可证，以 `node` 用户运行。默认监听 3000 端口，但运行时
`PORT` 可以覆盖它（例如 Coolify 的 Docker Image 资源会注入 `PORT=80`）；镜像健康检查会跟随
运行时 `PORT` 访问 `/healthz`，不会写死端口。tag 有 `latest`、`sha-xxxx`，打 `v*` 标签时还会
推送语义化版本。

公开 HTTPS 部署必须把 `ORIGIN` 和/或 `MCP_PUBLIC_URL` 设为公开 origin（例如
`https://words.example.com`），并把 `MCP_ALLOWED_HOSTS` / `MCP_ALLOWED_ORIGINS` 设成客户端实际
使用的主机名（compose 默认只允许 localhost）。否则 compose 的本地 `ORIGIN` 默认值/回退会让
request URL、图标或 `websiteUrl` 仍指向本地。若放在反向代理后面，让代理保留/转发原始 `Host`
和 `Origin`。

## 目录

| 路径 | 作用 |
| --- | --- |
| [src/routes/+page.svelte](src/routes/+page.svelte) | 单页查询界面：输入校验、加载/错误状态、25 张卡片、去重置顶、长释义展开 |
| [src/lib/components/ResultCard.svelte](src/lib/components/ResultCard.svelte) | 结果卡片：单徽标、全部归属、4 行折叠、随视口/定义框尺寸重新测量（ResizeObserver + resize）、COCA 排名 |
| [src/app.css](src/app.css) | Tailwind 4 入口、明暗主题变量、四级别与未收录配色 |
| [src/lib/levels.ts](src/lib/levels.ts) | 浏览器/服务端共用的级别、归一化与输入规则 |
| [src/lib/analytics.ts](src/lib/analytics.ts) | Umami 自定义事件助手：隐私安全 payload、SSR/缺失 tracker 时 no-op |
| [src/lib/examples.ts](src/lib/examples.ts) | 固定示例词（也用于 `example_clicked`） |
| [src/lib/server/lexicon.ts](src/lib/server/lexicon.ts) | 只在服务端读取 `data/lexicon.json` 并建索引 |
| [src/routes/api/lookup/+server.ts](src/routes/api/lookup/+server.ts) | JSON 查询接口 |
| [src/routes/mcp/+server.ts](src/routes/mcp/+server.ts) | `/mcp` 路由（调用 Web 原生处理器） |
| [src/lib/server/mcp.ts](src/lib/server/mcp.ts) | MCP 工具、membership-first JSON、双时代 JSON 传输、Host/Origin、allowlist/`MCP_PUBLIC_URL` |
| [src/routes/healthz/+server.ts](src/routes/healthz/+server.ts) | 健康检查 |
| [src/hooks.server.ts](src/hooks.server.ts) | 安全响应头、按路径的缓存策略 |
| [static/favicon.svg](static/favicon.svg) / [static/favicon.ico](static/favicon.ico) | 页面图标；ICO 为 16/32/48 多尺寸 |
| [scripts/build-data.mjs](scripts/build-data.mjs) | 离线解析并生成 `data/lexicon.json`，带严格计数/哈希守卫 |
| [scripts/fetch-ecdict.mjs](scripts/fetch-ecdict.mjs) | 固定提交下载、校验、过滤 ECDICT |
| [scripts/verify-client.mjs](scripts/verify-client.mjs) | 构建后确认客户端产物不含词库 |
| [scripts/query.mjs](scripts/query.mjs) | 命令行查询 |
| [tests/](tests/) | Vitest：数据、查询、API、UI 规则、分析事件、静态资源、MCP 协议（官方客户端 + 真实 HTTP，现代/旧时代 JSON） |
| [sources/](sources/) | 两份原始材料 + ECDICT 子集、许可证、元数据（来源与限制见 sources/README.md） |
| [rounds/](rounds/) | 早期两次设计决策的候选记录（历史资料） |
| [Dockerfile](Dockerfile) | Node 24 多阶段镜像 |
| [compose.yaml](compose.yaml) | 一条 `docker compose up -d --build`，8080 → 3000 |
| [.github/workflows/docker.yml](.github/workflows/docker.yml) | 测试、类型检查、构建后构建并推送 `ghcr.io/cup113/tem-level` |
| [CHANGELOG.md](CHANGELOG.md) | 版本变更记录 |

## 安全说明

- 所有动态响应带 `X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer`、
  `X-Frame-Options: DENY` 和基础 `Permissions-Policy`；`/api/*`、`/mcp`、`/healthz` 带
  `Cache-Control: no-store`，首页为 `no-cache`。
- SvelteKit 自带的全局表单 CSRF 检查在本项目设为 `trustedOrigins: ['*']`：它会在路由之前
  拦截无 body 的 `DELETE /mcp`，使 `/mcp` 路由无法返回 405。本项目没有 form action；唯一的写方法
  路由是只收 JSON 的 `/api/lookup` 和自行校验 Host/Origin 的 `/mcp`。
- `/api/lookup`、`/mcp` 都是公开只读、无认证的接口；不要把它们当作访问控制边界。

## 已知限制

- ECDICT 的 CET 标签不完整，且是 ECDICT 自己的分类，不是官方考纲；CET4/CET6 的归属只在
  ECDICT 标注范围内有意义。
- ECDICT 释义来自其 `translation` 列，保留了 `[经]`、`[计]` 等学科标签和原始标点；个别条目
  质量一般。仅 TEM 收录的词保留原表 OCR 噪声（例如 `prop.`）。
- 同形异义合并后是一条长释义，没有按词性分栏。
- COCA 只给排名和语料出现次数，没有换算成每百万词；60k 表之外的词没有排名（词表内共 521 个）。
- 排名三档只用同一蓝色的明度区分，弱光或低对比屏幕上的差别很小。
- 没有历史持久化，刷新即清空；结果卡片只在当前页面会话内保留，最多 25 张。
- 界面按 360px 起设计，只为中文界面书写；没有登录、限流或服务端结果缓存。

## License

代码以 [Apache-2.0](LICENSE) 发布。`sources/` 中 TEM 与 COCA 两份数据不属于该授权范围，
再分发条件未明；ECDICT 子集按 MIT 许可分发（见 [sources/ECDICT.LICENSE](sources/ECDICT.LICENSE)）。
完整说明见 [NOTICE.md](NOTICE.md)。
