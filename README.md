# Mzu favicondl - Favicon Downloader, Brand Kit API & Hosted MCP

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-sweesama-favicondl-com-c43278cf/badge.svg)](https://www.tensorblock.co/mcp/servers/github-sweesama-favicondl-com-c43278cf)

> **https://favicondl.com** — 快速提取任意网站图标与品牌资产（Favicon + Brand Kit API + 托管 Remote MCP）

[![favicondl MCP server – quality and maintenance score on Glama](https://glama.ai/mcp/servers/sweesama/favicondl.com/badges/score.svg)](https://glama.ai/mcp/servers/sweesama/favicondl.com)

### ⚡ Quick Install Hosted Remote MCP (`https://favicondl.com/mcp`)

- **[Add to Cursor](cursor://anysphere.cursor-deeplink/mcp/install?name=favicondl&config=eyJ1cmwiOiJodHRwczovL2Zhdmljb25kbC5jb20vbWNwIn0%3D)** · **[Install in VS Code](vscode:mcp/install?%7B%22name%22%3A%22favicondl%22%2C%22type%22%3A%22http%22%2C%22url%22%3A%22https%3A%2F%2Ffavicondl.com%2Fmcp%22%7D)**
- **Claude Code CLI**: `claude mcp add --transport http favicondl https://favicondl.com/mcp`
- **JS/TS SDK (`packages/favicondl`)**: `npm install favicondl` — zero-dependency client for `/api/brand`, `/api/extract`, and `/api/batch` ([SDK README](packages/favicondl/README.md)) · Live [Brand Kit API](https://favicondl.com/brand-kit-api)

输入网址/域名 → 即时提取高清 favicon（ICO / PNG / SVG / Apple Touch Icon）与完整品牌元数据（Title、Description、Brand Color、OG Image、Web Manifest）。现已全面迁移至 Cloudflare Workers Paid，提供 Hosted Remote MCP（`https://favicondl.com/mcp`）、`/api/brand`、`/api/batch`、5 语言支持、API Key 体系与自助账单闭环。

## 🌟 功能特点

### 主页 - Favicon Extractor & Brand Kit Preview
- ✅ 输入任意域名/网址，即时预览网站图标（全部热门站点图标已本地化首屏极速直出）
- ✅ 支持 `16` 到 `512` 像素精确输出，以及未放大/失真提示
- ✅ 首页集成 `/api/brand` 品牌资产实时预览卡片与原生赞助展示位（`/sponsor`）
- ✅ 一键复制 Direct URL 与 HTML 代码片段
- ✅ 支持图片下载、JSON 元数据和 302 重定向模式
- ✅ Cloudflare Worker 边缘计算：HTML、SVG、manifest、Apple Touch Icon 多级发现与 WASM 精确缩放（`@cf-wasm/photon` + `@cf-wasm/resvg`）

### 工具页面 - 图片转 Favicon
- ✅ 拖拽上传图片（支持 PNG、JPG、SVG、GIF、WebP）
- ✅ 自动生成多种标准尺寸（16×16 ~ 512×512）
- ✅ ZIP 打包下载（包含所有尺寸 + manifest.json + HTML 代码）
- ✅ 单个尺寸独立下载
- ✅ 批量获取多网站 Favicon（最多 100 个域名）
- ✅ PNG / JPG / ICO 格式互转 + 自定义尺寸

### 🌐 多语言支持（i18n）
- ✅ **5 种语言**：English、中文、日本語、한국어、Español
- ✅ URL 路径路由（`/zh/`、`/ja/`、`/ko/`、`/es/`）
- ✅ 语言切换下拉菜单 + Twemoji 国旗图标
- ✅ hreflang SEO 标签（所有页面自动生成）
- ✅ `i18n/build.js` 一键构建所有语言版本

### 📝 博客自动发布系统
- ✅ **AI 生成文章**：NVIDIA NIM（OpenAI 兼容接口）生成 5 语言元数据（标题/描述/CTA）+ 五国语言正文
- ✅ **GitHub Actions 自动化**：每天 UTC 00:00 自动生成 + i18n 构建 + commit & push
- ✅ **关键词队列**：`blog/queue.json` 管理待发布关键词
- ✅ **8 维度质量评分**：词数/代码示例/FAQ/内链/AI套话/标题/列表/多语言平衡 → A/B/C 自动评级
- ✅ **多模型降级**：Qwen 3.5 122B → DeepSeek V4 Flash（NVIDIA NIM）
- ✅ **飞书通知**：每日发布结果 + 质量评级推送到飞书群
- ✅ **IndexNow 推送**：自动通知 Google/Bing 抓取新页面

### 📊 数据分析
- ✅ Google Analytics（G-7QLC8QV609）全站部署

## 🛠️ 技术栈

| 类别 | 技术 |
|------|------|
| **前端** | HTML5 + CSS3 + JavaScript (ES6+) |
| **样式** | Tailwind CSS (CDN) |
| **动画** | Anime.js |
| **图标与图像处理** | Cloudflare Workers + WASM（`@cf-wasm/photon` + `@cf-wasm/resvg`） + 前端 Canvas |
| **存储与限流** | Cloudflare KV（`API_KEYS`） + 四档原生 Rate Limit + 边缘 WAF Rate Limiting |
| **Agent 接入** | REST API（`/api/extract` · `/api/brand` · `/api/batch`）+ OpenAPI + `llms.txt` + CLI |
| **MCP** | 托管 Remote Streamable HTTP MCP（`https://favicondl.com/mcp`）+ 本地 stdio（`mcp/server.mjs`） |
| **支付与发信** | Stripe Payment Links + Webhook 自动发 Key + Customer Portal + Cloudflare 原生 Email Sending |
| **i18n 构建** | Node.js + Cheerio（950+ 多语言页面） |
| **博客生成** | NVIDIA NIM（OpenAI 兼容 API） |
| **CI/CD** | GitHub Actions + Cloudflare Workers Builds |
| **数据分析** | Google Analytics 4（G-7QLC8QV609） |

## 💰 运行成本架构

| 项目 | 方案 | 成本 |
|------|------|------|
| 静态托管 + Edge API + 图片代理 | Cloudflare Workers Paid（`worker/`，含 1,000 万次请求/月） | **$5/月** |
| 数据存储与限流 | Cloudflare KV + Workers Rate Limiting + Edge WAF | **包含在内** |
| 官方域名发信（SPF/DKIM/DMARC） | Cloudflare Email Sending（`hello@favicondl.com`，含 3,000 封/月） | **$0 额外费用** |
| 图片处理 | Workers WASM + 浏览器 Canvas | **$0** |
| 支付收款（Pro/Scale/Sponsor） | Stripe（独立账户 + Customer Portal） | **按交易抽成** |
| 数据分析 | Google Analytics 4 | **$0** |

## 📁 项目结构

```
favicon/
├── index.html                  # 主页 - Favicon 获取器
├── tools.html                  # 工具页面（图片转换/批量处理）
├── documentation.html          # API 文档页面
├── privacy.html                # 隐私政策
├── 404.html                    # 404 错误页面
├── main.js                     # 主页 JavaScript
├── tools.js                    # 工具页 JavaScript
├── cloudflare-worker.js        # Cloudflare Worker 源码（单独部署）
├── sitemap.xml                 # 站点地图
├── robots.txt                  # 爬虫指引
│
├── i18n/                       # 多语言构建系统
│   ├── build.js                # i18n 构建脚本（生成 zh/ja/ko/es 页面）
│   ├── translations.js         # 翻译字典（5 语言）
│   └── package.json
│
├── blog/                       # 博客系统
│   ├── index.html              # 博客首页
│   ├── blog.css                # 博客样式
│   ├── blog.js                 # 博客 JS（语言切换/下拉菜单）
│   ├── *.html                  # 各篇博客文章（英文源文件）
│   ├── articles.json           # 文章索引（标题/描述/日期，5 语言）
│   ├── queue.json              # 关键词发布队列
│   └── scripts/
│       ├── generate-article.js # AI 文章生成脚本（NVIDIA NIM API）
│       └── package.json
│
├── zh/                         # 中文页面（i18n build 自动生成）
├── ja/                         # 日本語页面
├── ko/                         # 한국어页面
├── es/                         # Español 页面
│
├── .github/workflows/
│   └── daily-blog.yml          # GitHub Actions：每日自动生成博客
├── favicondl.ps1               # Windows PowerShell CLI 下载器
├── favicondl.sh                # Linux/macOS Bash CLI 下载器
├── SKILL.md                    # Agent/OpenClaw skill canonical source
├── mcp/                        # 本地 MCP Server（extract_favicon）
│   ├── server.mjs
│   ├── package.json
│   └── README.md
│
└── favicons/                   # 网站自身的 favicon 资源
```

## 🚀 部署方式

### 方式 1: Cloudflare Workers Paid（当前线上生产环境）
- 入口位于 `worker/src/index.js`（配置见 `worker/wrangler.jsonc`），静态资源直接服务仓库根目录，API 全部运行在 Cloudflare 边缘节点上。
- 推送到 `main` 后通过 Cloudflare Workers Builds 自动执行 `npm ci --include=dev && npx wrangler deploy`。

### 方式 2: 本地开发调试
```bash
cd worker && npm install && npm run dev
# 或仅预览静态页面
npx serve .
```

## 📖 使用说明

### 获取网站 Favicon
1. 在主页输入框输入域名（如 `google.com`）
2. 系统自动获取并显示图标预览
3. 点击"复制"获取 URL 或 HTML 代码
4. 点击"下载图标"保存到本地

### 图片转 Favicon
1. 进入"工具"页面 → "图片转 Favicon"
2. 拖拽或选择图片上传
3. 选择需要的尺寸
4. 点击"下载 ZIP 包"获取所有文件

### i18n 多语言构建
```bash
cd i18n
npm install
node build.js
```
会读取英文源文件 + `translations.js` 字典，自动生成 `/zh/`、`/ja/`、`/ko/`、`/es/` 下的所有页面（含博客）。

### 博客文章生成
```bash
cd blog/scripts
npm install
NVIDIA_API_KEY=your_key node generate-article.js
```
从 `queue.json` 取下一个关键词，调用 NVIDIA NIM 生成 5 语言文章，输出 HTML + 更新 `articles.json` + `sitemap.xml`。需要设置 `NVIDIA_API_KEY` 环境变量。

GitHub Actions 每天 UTC 00:00 自动执行上述流程 + i18n 构建 + commit & push。

## 🔧 API 与 Hosted MCP 说明

### 1. Hosted Remote MCP（推荐 AI Agent 免安装直连）
无需安装 npm 包，直接在 Claude、Cursor、Windsurf 等支持 Streamable HTTP 的客户端配置：

```json
{
  "mcpServers": {
    "favicondl": {
      "type": "streamable-http",
      "url": "https://favicondl.com/mcp",
      "headers": {
        "X-Api-Key": "OPTIONAL_API_KEY"
      }
    }
  }
}
```
暴露工具：`extract_favicon`、`extract_brand`。本地 stdio 版本仍保留在 `mcp/server.mjs`。

### 2. 核心 REST 接口
- **Favicon 提取**：`GET https://favicondl.com/api/extract?url=github.com&size=128`（参数：`url` 目标域名或网址、`size` 目标尺寸、`format=redirect|json`）
- **Brand Kit 元数据**：`GET https://favicondl.com/api/brand?url=github.com&size=128`（返回 `favicon` 对象 + `title`、`siteName`、`description`、`themeColor`、`ogImage`、`canonicalUrl`、`language`、`manifest` 对象含 `manifest.url`）
- **批量提取**：`POST https://favicondl.com/api/batch`（JSON `{ "urls": [...], "size": 64 }`，按套餐支持每次 3 / 10 / 25 / 50 个域名）

`size` 可选，只接受 16、32、48、64、128、180、192、256、512（其他数字就近归位并 308 跳转），得到恰好该边长的正方形 PNG；省略 `size` 则返回网站原始图标。响应头与 JSON 会标明原始尺寸与是否放大（`upscaled`）。

### 3. 定价、配额与第三方渠道
- **Anonymous（$0）**：20 次/分 未命中缓存 + 每次 3 域名批量提取（CDN 缓存命中不限次数）
- **Free Key（$0/月）**：300 次/分（在 [/pricing](https://favicondl.com/pricing) 即领即用，支持官网邮件找回与 7 天 Session 取回）
- **Pro（$19/月）**：2,000 次/分 + 每次 25 域名批量提取
- **Scale（$49/月）**：10,000 次/分 + 每次 50 域名批量提取
- **原生赞助席位**：[/sponsor](https://favicondl.com/sponsor)（$149/月 首页赞助位 / $299/月 全站联合赞助）
- **Apify Store Actor**：[sweesama/favicondl-com](https://apify.com/sweesama/favicondl-com)

### CLI 下载
```powershell
.\\favicondl.ps1 -Domain "github.com" -Size 128
```

```bash
./favicondl.sh github.com 128
```

完整说明见 [documentation.html](https://favicondl.com/documentation.html)、`SKILL.md`、`llms.txt` 与 `openapi.yaml`。

## 📝 更新日志

### v2.0.0 (2026-12-05)
- ✅ **全量迁移至 Cloudflare Workers Paid**：使用 `@cf-wasm/photon` + `@cf-wasm/resvg` 边缘图像缩放，静态资产 + 边缘 API 统一部署，性能与稳定性大幅提升。
- ✅ **上线 Brand Kit 与 Batch API**：新增 `GET /api/brand` 品牌元数据接口与 `POST /api/batch` 批量接口（10/25/50 域名）。
- ✅ **Hosted Remote MCP 上线**：开放免安装 Streamable HTTP 端点 `https://favicondl.com/mcp`，同步更新 `server.json` 与 `SKILL.md`。
- ✅ **商业化闭环 & 5 语言升级**：上线独立 Stripe Pro/Scale/Sponsor 收款、Webhook 自动发 Key、Customer Portal、Pricing/Sponsor 五语言页与 `sitemap.xml` 补全。
- ✅ **首页性能优化 & 原生邮件找回**：将首页 36 个热门站点图标全部本地化解决外链卡顿；启用 Cloudflare 原生 Email Sending（`hello@favicondl.com` + HTML Logo 模板），并通过 Edge WAF 与 `AUTH_LIMITER`（仅限 `/api/keys` 与 `/api/keys/recover` 接口 `5 req/min`，不影响 60/300/2,000/10,000 业务 API 限额）加固防刷。
- ✅ **上架 Apify Store**：发布 [`sweesama/favicondl-com`](https://apify.com/sweesama/favicondl-com) Actor。

### v1.5.0 (2026-10-20)
- ✅ **`size` 按请求返回精确尺寸**：`16`–`512`（含 `32`）得到恰好 N×N 的 PNG。缩小用 Lanczos，放大用高质量重采样，非正方形用透明边补齐，SVG 按目标尺寸栅格化。省略 `size` 仍返回原始文件。
- ✅ **标明原图尺寸**：JSON 增加 `nativeWidth`、`nativeHeight`、`upscaled`、`outputWidth`、`outputHeight`；图片响应带 `X-Favicon-Native-Size` 与 `X-Favicon-Upscaled`。放大后的位图不会被描述成清晰原图。
- ✅ **首页预览**：显示原始尺寸；当导出尺寸大于原图时给出简短提示。

### v1.4.1 (2026-06-14)
- ✅ **补充博客关键词库存**：`blog/queue.json` 新增 30 个 `pending` 关键词，恢复每日自动发布。
- ✅ **排查飞书 0 库存通知**：飞书通知读取的是 GitHub 远端仓库状态；远端队列已全部 `done` 时会持续提示“剩余 0 篇”。本地如果未及时 `git pull`，可能看到旧的 `pending` 状态，造成误判。
- ✅ **后续维护建议**：收到“关键词已耗尽”通知后，先同步远端最新代码，再检查 `blog/queue.json` 的 `pending` 数量；补充关键词后需要提交并推送到 GitHub，自动任务才会恢复。
- ✅ **数据支撑关键词扩展**：基于 RealFaviconGenerator、Favicon.io、Next.js 官方文档、Wix/Squarespace 帮助文档、Shopify/Squarespace 用户社区和 SEOptimer 故障排查内容，额外补充 50 个高相关 `pending` 关键词；调研记录见 `blog/keyword-research.md`。

### v1.4.0 (2026-03-10)
- ✅ **8 维度质量评分器**：自动评估文章质量（A/B/C 评级），评分记录到 articles.json
- ✅ **模型升级**：主力模型升级为 Gemini 3.1 Flash Lite（速度快 64%，质量持平）
- ✅ **飞书通知升级**：每日通知包含文章质量评级和分数
- ✅ **IndexNow 自动推送**：发布后主动通知 Google/Bing 抓取
- ✅ **多语言深度本地化**：AI Prompt 从直译升级为文化适配改写
- ✅ **反 AI 八股文**：20+ 条套话黑名单 + 中英文双语检测

### v1.3.0 (2026-02-12)
- ✅ **5 语言支持**：新增日本語、한국어、Español（URL 路径路由）
- ✅ **i18n 构建系统**：`i18n/build.js` 一键生成 80+ 多语言页面
- ✅ **博客 AI 生成扩展**：单次 Gemini API 调用输出 5 语言元数据
- ✅ **GitHub Actions 优化**：生成文章后自动运行 i18n build
- ✅ **Google Analytics 全站部署**（G-7QLC8QV609）
- ✅ 博客语言切换器修复（CSS/JS + 缓存版本号 v=20260211）
- ✅ hreflang 标签去重（build 幂等性）
- ✅ 图标加载 Bug 修复（未定义变量 toTry/fallbackSources）

### v1.2.0 (2026-02)
- ✅ 语言切换 UI 产品化：下拉菜单 + Twemoji 国旗图片
- ✅ 修复语言跨页面持久化（全局 click 拦截器 + localStorage/URL 双通道）
- ✅ 缓存破除机制（JS 文件加版本参数）
- ✅ 新增 SEO：OG 标签、Twitter Card、canonical URL、robots.txt、sitemap.xml
- ✅ 新增网站 favicon（SVG）
- ✅ 新增隐私政策页 + 404 错误页

### v1.1.0 (2026-01)
- ✅ Cloudflare Worker 图标发现优化（候选上限 + 提前停止策略）
- ✅ 修复批量 ZIP 下载 CORS 问题（通过 Worker 代理）
- ✅ 图标卡片垂直居中优化
- ✅ 批量处理命名模式（域名 / 索引）

### v1.0.0 (2024-12)
- ✅ 完成主页 Favicon 获取功能
- ✅ 完成图片转 Favicon 工具
- ✅ 完成批量处理 + ZIP 打包
- ✅ 完成 manifest.json / HTML 代码生成

## 📄 许可证

MIT License

## 🙏 致谢

- Cloudflare Worker - Favicon discovery and protected image proxy
- NVIDIA NIM - AI article generation
- [Tailwind CSS](https://tailwindcss.com) - CSS 框架
- [Anime.js](https://animejs.com) - 动画库
- [JSZip](https://stuk.github.io/jszip/) - ZIP 生成库
- [Cheerio](https://cheerio.js.org/) - HTML 解析（i18n 构建）
- [Twemoji](https://github.com/twitter/twemoji) - 国旗表情图标
