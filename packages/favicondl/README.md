# favicondl

Zero-dependency JavaScript/TypeScript SDK for the [FaviconDL](https://favicondl.com/brand-kit-api) Favicon (`/api/extract`), Brand Kit (`/api/brand`), and Batch (`/api/batch`) APIs — works in Node 18+, Cloudflare Workers, Deno, Bun, and modern browsers.

## Installation

```bash
npm install favicondl
```

## Quick Start

```js
import { FaviconDL } from 'favicondl';

const client = new FaviconDL({
  apiKey: process.env.FAVICONDL_API_KEY, // optional for basic calls, free at https://favicondl.com/pricing
});

// 1. Direct image redirect URL for <img> tags (/api/extract)
const iconSrc = client.getFaviconUrl('stripe.com', { size: 128 });

// 2. Full Brand Kit (icon, themeColor, ogImage, manifest, metadata) (/api/brand)
const brand = await client.getBrandKit('stripe.com', { size: 128 });
console.log(brand.themeColor, brand.favicon?.proxyUrl);

// 3. Batch extract multiple domains (/api/batch: 10 Free, 25 Pro, 50 Scale)
const batch = await client.getBatch(['stripe.com', 'linear.app', 'vercel.com'], {
  mode: 'brand',
  size: 128,
});
console.log(batch);
```

## Hosted MCP for AI Agents

Need brand metadata or favicons inside Cursor, VS Code, or Claude Code? Point your MCP client at:

`https://favicondl.com/mcp`

Docs & Pricing: https://favicondl.com/pricing
