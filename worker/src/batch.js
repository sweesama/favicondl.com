/**
 * Batch favicon & brand extraction endpoint (`POST /api/batch`).
 *
 * Enforces tier-based batch sizes per request:
 *   - anon:                up to 3 domains
 *   - free / keyed / site: up to 10 domains
 *   - starter:             up to 15 domains
 *   - pro:                 up to 25 domains
 *   - scale / enterprise:  up to 50 domains
 */
import * as extractorMod from '../../api/_lib/extractor.js';
import * as resizeMod from '../../api/_lib/resize.js';
import { extractBrand } from './brand.js';

const { extractFavicon } = extractorMod;
const { parseRequestedSize, attachSize } = resizeMod;

const CORS_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'Content-Type, Accept, X-Api-Key, Authorization',
  'cache-control': 'no-store',
};

const TIER_MAX_URLS = {
  anon: 3,
  free: 10,
  keyed: 10,
  site: 10,
  starter: 15,
  pro: 25,
  scale: 50,
  enterprise: 50,
};

export function maxBatchSizeForTier(tier) {
  return TIER_MAX_URLS[tier] || 10;
}

export async function handleBatchRequest(request, _env, url, tier = 'anon', deps = {}) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (request.method !== 'POST') {
    return new Response(
      JSON.stringify({ ok: false, error: 'Method not allowed. Use POST with JSON { urls, mode, size }.' }),
      { status: 405, headers: { ...CORS_HEADERS, allow: 'POST, OPTIONS' } },
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ ok: false, error: 'Invalid JSON body.' }), {
      status: 400,
      headers: CORS_HEADERS,
    });
  }

  const rawUrls = Array.isArray(body?.urls) ? body.urls : [];
  const urls = rawUrls.map((u) => String(u || '').trim()).filter(Boolean);
  if (urls.length === 0) {
    return new Response(
      JSON.stringify({ ok: false, error: 'Field "urls" must be a non-empty array of domains or URLs.' }),
      { status: 400, headers: CORS_HEADERS },
    );
  }

  const maxAllowed = maxBatchSizeForTier(tier);
  if (urls.length > maxAllowed) {
    return new Response(
      JSON.stringify({
        ok: false,
        error: `Batch limit exceeded for "${tier}" tier (max ${maxAllowed} domains per request; got ${urls.length}).`,
        tier,
        maxUrls: maxAllowed,
        upgrade: tier === 'anon'
          ? 'Get a free API key for up to 10 domains/call at https://favicondl.com/pricing#free-key-form'
          : 'Upgrade to Starter (15/call), Pro (25/call), or Scale (50/call) at https://favicondl.com/pricing',
        pricingUrl: 'https://favicondl.com/pricing',
      }),
      { status: 403, headers: CORS_HEADERS },
    );
  }

  const mode = body?.mode === 'favicon' ? 'favicon' : 'brand';
  let requestedSize;
  if (body?.size !== undefined && body?.size !== null && String(body.size).trim() !== '') {
    requestedSize = parseRequestedSize(body.size);
    if (requestedSize === null) {
      return new Response(
        JSON.stringify({ ok: false, error: 'Invalid size parameter. Allowed: 16, 32, 48, 64, 128, 180, 192, 256, 512.' }),
        { status: 400, headers: CORS_HEADERS },
      );
    }
  }

  const proxyBase = `${url.origin}/api/proxy`;
  const runExtractBrand = deps.extractBrand || extractBrand;
  const runExtractFavicon = deps.extractFavicon || extractFavicon;
  const concurrency = Math.max(1, Math.min(5, urls.length));

  const results = new Array(urls.length);
  let cursor = 0;

  async function workerLoop() {
    while (cursor < urls.length) {
      const idx = cursor++;
      const targetUrl = urls[idx];
      try {
        if (mode === 'brand') {
          const out = await runExtractBrand(targetUrl, {
            size: requestedSize,
            timeoutMs: 7500,
            proxyBase,
          });
          results[idx] = { input: targetUrl, ...out };
        } else {
          const raw = await runExtractFavicon(targetUrl, {
            size: requestedSize,
            timeoutMs: 7500,
            proxyBase,
          });
          if (!raw || !raw.ok) {
            results[idx] = {
              input: targetUrl,
              ok: false,
              error: (raw && raw.error) || 'Extraction failed',
            };
          } else {
            results[idx] = { input: targetUrl, ...attachSize(raw, requestedSize) };
          }
        }
      } catch (err) {
        results[idx] = {
          input: targetUrl,
          ok: false,
          error: String((err && err.message) || err || 'Extraction error'),
        };
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => workerLoop()));

  return new Response(
    JSON.stringify({
      ok: true,
      tier,
      mode,
      maxUrls: maxAllowed,
      count: results.length,
      results,
    }),
    { status: 200, headers: CORS_HEADERS },
  );
}
