# FaviconDL MCP Server (v2.0.0)

> **Tip:** For zero-install setup in Cursor, Claude Desktop, Windsurf, or VS Code, we recommend using the hosted Remote MCP endpoint at `https://favicondl.com/mcp` (Streamable HTTP). This directory provides the local `stdio` / Docker server (`v2.0.0`) with full parity.

This local MCP server exposes two tools powered by the FaviconDL API:

- `extract_favicon` — Find and optionally resize a website's highest-resolution favicon (SVG, PNG, Apple Touch Icon, or Web App Manifest icon) and verified candidates.
- `extract_brand` — Extract a website's brand kit in one call (`favicon`, `candidates`, `title`, `siteName`, `description`, `themeColor`, `ogImage`, `canonicalUrl`, `language`, and `manifest`).

## Install

```bash
git clone https://github.com/sweesama/favicondl.com.git
cd favicondl.com/mcp
npm install
```

## Run

```bash
npm start
```

## MCP client configuration

Point your client at `mcp/server.mjs` using its absolute path on your machine. Optionally pass `FAVICONDL_API_KEY` for higher rate limits (Free: 300/min, Pro: 2,000/min, Scale: 10,000/min; anonymous default: 60/min):

```json
{
  "mcpServers": {
    "favicondl": {
      "command": "node",
      "args": ["/absolute/path/to/favicondl.com/mcp/server.mjs"],
      "env": {
        "FAVICONDL_API_KEY": "fdl_optional_api_key"
      }
    }
  }
}
```

Both `extract_favicon` and `extract_brand` accept:

- `url`: a domain or full HTTP(S) URL
- `size`: optional exact output size (`16`, `32`, `48`, `64`, `128`, `180`, `192`, `256`, or `512`). Omit it for the original file. A raster smaller than `size` is upscaled and may look soft.

`extract_favicon` returns `ok`, `domain`, `size`, `iconUrl`, `proxyUrl`, and `source`, plus `nativeWidth`, `nativeHeight`, `outputWidth`, `outputHeight`, and `upscaled` when a size was requested. `proxyUrl` is the exact square PNG in that case; `iconUrl` stays the original file.

`extract_brand` returns `ok`, `domain`, `pageUrl`, `title`, `siteName`, `description`, `themeColor`, `ogImage`, `canonicalUrl`, `language`, `favicon`, `candidates`, and `manifest`.

On Windows, use a path such as `C:/path/to/favicondl.com/mcp/server.mjs`.

## Docker

A `Dockerfile` at the repository root builds the server into a small image (used by MCP directories such as Glama):

```bash
docker build -t favicondl-mcp .
docker run -i --rm -e FAVICONDL_API_KEY=fdl_optional_api_key favicondl-mcp
```

The container speaks MCP over stdio, so run it with `-i`.
