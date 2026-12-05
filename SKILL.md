---
name: favicondl
displayName: Favicon & Brand Kit API · FaviconDL
description: Extract website favicons (exact 16–512px PNG or original SVG/ICO), Brand Kit metadata (/api/brand), batch domain assets (/api/batch), or connect Hosted Remote MCP at https://favicondl.com/mcp. Works via HTTPS API, zero-dependency CLI, or MCP.
version: 2.0.0
---

# FaviconDL

FaviconDL provides a fast Cloudflare Workers REST API, Hosted Remote MCP server (`https://favicondl.com/mcp`), and lightweight command-line wrappers for extracting website favicons and brand metadata from any domain or URL.

## What it supports

- **Favicon extraction (`/api/extract`)**: Request `16`, `32`, `48`, `64`, `128`, `180`, `192`, `256`, or `512` for an exact square PNG (ties snap to the smaller size), or omit `size` for the site's original SVG/PNG/ICO/WebP file.
- **Brand Kit extraction (`/api/brand`)**: Fetch the `favicon` object together with `title`, `siteName`, `description`, `themeColor`, `ogImage`, `canonicalUrl`, `language`, and `manifest` metadata (`manifest.url`, `manifest.name`, etc.) in one request.
- **Batch extraction (`POST /api/batch`)**: Query multiple domains in one JSON POST (`10` domains/call for Anonymous/Free Key, `25` for Pro, `50` for Scale).
- **Hosted Remote MCP (`/mcp`)**: Zero-install Streamable HTTP MCP server exposing `extract_favicon` and `extract_brand` for Claude, Cursor, Windsurf, OpenClaw, and other MCP clients.
- **Safe proxy & SSRF guards**: Rejects private-network targets, unsupported protocols, oversized responses, and non-image payloads.

When `size` is set, the download is a PNG of the snapped size. A raster smaller than that size is upscaled and may look soft (`upscaled: true`); SVG is rasterized crisply at the snapped size. When `size` is omitted, the file format is whatever the site published.

## Hosted Remote MCP (Recommended)

Connect any Streamable HTTP MCP client directly with zero local installation:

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

- Discovery & health check: `GET https://favicondl.com/mcp`
- Tools exposed: `extract_favicon`, `extract_brand`
- Local stdio package is also available under `mcp/server.mjs` if an offline stdio wrapper is required.

## REST API

### 1. Single Favicon (`/api/extract`)

Download mode (`302 Found` redirect to image):

```bash
curl -fL -o github-favicon.img "https://favicondl.com/api/extract?url=github.com&size=128"
```

JSON metadata mode (`&format=json`):

```bash
curl "https://favicondl.com/api/extract?url=github.com&size=128&format=json"
```

| Parameter | Required | Default | Description |
|---|---:|---:|---|
| `url` | yes | — | Domain or full HTTP(S) URL |
| `size` | no | original file | One of `16`, `32`, `48`, `64`, `128`, `180`, `192`, `256`, `512`. Other numbers snap to the nearest (ties use the smaller size) via 308 redirect. |
| `format` | no | `redirect` | Use `json` for metadata (`iconUrl`, `proxyUrl`, `source`, `nativeWidth`, `nativeHeight`, `upscaled`); otherwise receive a 302 image redirect. |

### 2. Brand Kit (`/api/brand`)

Returns the chosen `favicon` object plus brand metadata (`title`, `siteName`, `description`, `themeColor`, `ogImage`, `canonicalUrl`, `language`, `manifest` object including `manifest.url`):

```bash
curl "https://favicondl.com/api/brand?url=github.com&size=128"
```

### 3. Batch Extraction (`POST /api/batch`)

```bash
curl -X POST "https://favicondl.com/api/batch" \
  -H "Content-Type: application/json" \
  -H "X-Api-Key: YOUR_API_KEY" \
  -d '{"urls":["github.com","stripe.com","openai.com"],"size":64}'
```

Batch size limits per call: `10` (Anonymous / Free Key), `25` (Pro), `50` (Scale).

## Plans & Rate Limits

Edge-cached hits on `/api/extract` and `/api/brand` are fast and unmetered. Uncached limits per IP:

- **Anonymous (`$0`)**: `60 req/min` (no key needed)
- **Free Developer Key (`$0/mo`)**: `300 req/min` — instant key at `https://favicondl.com/pricing#free-key-form` or `POST https://favicondl.com/api/keys`
- **Pro (`$19/mo`)**: `2,000 req/min` + 25 domains/call batch — `https://favicondl.com/pricing`
- **Scale (`$49/mo`)**: `10,000 req/min` + 50 domains/call batch — `https://favicondl.com/pricing`

Pass your key via `X-Api-Key: <key>`, `Authorization: Bearer <key>`, or `?key=<key>`.

## Install the CLI wrappers

### Windows PowerShell

```powershell
Invoke-WebRequest -Uri "https://raw.githubusercontent.com/sweesama/favicondl.com/main/favicondl.ps1" -OutFile "$env:USERPROFILE\favicondl.ps1"
.\favicondl.ps1 -Domain "github.com" -Size 128
```

### Linux or macOS

```bash
curl -fsSL -o ~/favicondl.sh "https://raw.githubusercontent.com/sweesama/favicondl.com/main/favicondl.sh"
chmod +x ~/favicondl.sh
./favicondl.sh github.com 128
```

## Reference Links

- OpenAPI: `https://favicondl.com/openapi.yaml`
- Agent guide: `https://favicondl.com/llms.txt`
- Human API documentation: `https://favicondl.com/documentation.html`
- Pricing & instant Free API Key: `https://favicondl.com/pricing`
- Apify Store Actor: `https://apify.com/sweesama/favicondl-com`

## Errors

- `400`: missing URL or invalid input.
- `405`: unsupported HTTP method.
- `429`: rate limit exceeded (`Retry-After: 60`).
- `502`: icon discovery failed or no usable image URL was returned.
- `504`: the extraction or upstream request timed out.

Retry temporary `502` or `504` errors with backoff. Do not silently switch to an unrelated third-party favicon service; the API already performs its own discovery and safe fallback logic.
