# favicondl.com on Cloudflare Workers

This folder deploys the whole site (static pages + `/api/*`) as one Cloudflare
Worker named `favicondl`. The Vercel deployment keeps working unchanged; both
read the same files.

## How it fits together

| Piece | Where |
|---|---|
| Static pages | Repo root, uploaded as Workers static assets. `../.assetsignore` keeps server code, tooling, tests and `node_modules` private. |
| Redirects, rewrites, headers | Read from `../vercel.json` at build time by `src/index.js`, so `vercel.json` stays the only place to edit them. |
| Language redirect on `/` | Ported from `../middleware.js` into `src/index.js`. |
| `/api/extract`, `/api/favicon`, `/api/proxy` | The unchanged handlers in `../api`, run through `src/vercel-adapter.js`. |
| Exact-size PNG (`size=`) | `../api/_lib/resize.js` calls `sharp`; `wrangler.jsonc` aliases it to `src/sharp-shim.js` (Photon + resvg WASM). |
| API edge cache | Cache API, using the `s-maxage` the handlers already send (Vercel's CDN did this before). |
| Abuse protection | Rate Limiting binding: 300 uncached API requests per IP per minute. |
| Who calls the API | Structured `evt: "api"` logs in Workers Logs (route, target host, referer/origin host, user agent, country, ASN/AS org, cache status). No IP addresses are logged. |

## Commands (run in this folder)

```bash
npm ci            # once
npm test          # sharp-shim vs real sharp (needs `npm ci` in the repo root too)
npx wrangler dev  # local server on http://localhost:8787
npx wrangler deploy --dry-run --outdir .wrangler/dry-run
npx wrangler deploy
```

Deploy from a Linux checkout (CI / Workers Builds) when possible: a Windows
checkout with `core.autocrlf=true` rewrites line endings in SVG/text assets.

## Going live (not done yet)

1. Push this folder to GitHub.
2. Cloudflare dashboard → Workers & Pages → `favicondl` → Settings → Builds →
   Connect `sweesama/favicondl.com`, branch `main`, root directory `worker`,
   build command `npm ci`, deploy command `npx wrangler deploy`. Every push
   (including the daily blog bot) then deploys automatically, like Vercel.
3. Add routes to `wrangler.jsonc` and deploy:
   `"routes": [{ "pattern": "favicondl.com/*", "zone_name": "favicondl.com" },
   { "pattern": "www.favicondl.com/*", "zone_name": "favicondl.com" }]`.
   DNS records stay as they are, so removing the routes is an instant rollback
   to Vercel.
4. After a week without problems, remove the Vercel project's domain.

## Not covered yet

- The Cache API does nothing on `*.workers.dev`; edge caching only works once
  the Worker serves `favicondl.com`.
- Fonts are not available to resvg, so text inside an SVG favicon is skipped
  when `size=` rasterizes it.
- Inputs larger than 2048x2048 pixels are refused for `size=` (Workers memory),
  sharp allowed 4096x4096.
