/**
 * favicondl.com on Cloudflare Workers.
 *
 * - /api/extract, /api/favicon, /api/proxy run the existing Vercel handlers
 *   from ../../api unchanged (through vercel-adapter.js; sharp -> WASM shim).
 * - Everything else is served from static assets with the same redirects,
 *   rewrites and headers as vercel.json (read at build time, so vercel.json
 *   stays the single source of truth), plus the old middleware.js language
 *   redirect on "/".
 * - API responses are cached per data center with the Cache API using the
 *   s-maxage the handlers already set (Vercel's CDN did this before).
 */
import vercelConfig from '../../vercel.json';
import extractHandler from '../../api/extract.js';
import faviconHandler from '../../api/favicon.js';
import proxyHandler from '../../api/proxy.js';
import { runVercelHandler } from './vercel-adapter.js';
import { handleBrandRequest } from './brand.js';
import { handleMcpRequest } from './mcp.js';
import { handleKeySignup, handleKeyRecovery, extractApiKeyFromRequest, lookupApiKey } from './keys.js';
import { handleBatchRequest } from './batch.js';
import { handleStripeWebhook, handleKeyClaim } from './stripe.js';

const API_ROUTES = {
  '/api/extract': extractHandler,
  '/api/favicon': faviconHandler,
  '/api/proxy': proxyHandler,
  '/api/brand': { native: handleBrandRequest },
};

const SITE_HOSTS = new Set(['favicondl.com', 'www.favicondl.com']);

// Statuses Vercel's CDN stored for function responses.
const CACHEABLE_STATUS = new Set([200, 301, 302, 307, 308, 404, 410]);

/* ----------------------------------------------------------------------- */
/* vercel.json semantics                                                    */
/* ----------------------------------------------------------------------- */

function compileSource(source) {
  const names = [];
  let pattern = '';
  for (let i = 0; i < source.length; ) {
    const rest = source.slice(i);
    const param = /^:([A-Za-z0-9_]+)/.exec(rest);
    if (param) {
      names.push(param[1]);
      pattern += '([^/]+)';
      i += param[0].length;
      continue;
    }
    if (rest.startsWith('(.*)')) {
      names.push(String(names.length));
      pattern += '(.*)';
      i += 4;
      continue;
    }
    pattern += source[i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    i++;
  }
  return { re: new RegExp(`^${pattern}$`), names };
}

function compileRules(rules) {
  return (rules || []).map((rule) => ({ ...rule, ...compileSource(rule.source) }));
}

const REDIRECTS = compileRules(vercelConfig.redirects);
const REWRITES = compileRules(vercelConfig.rewrites);
const HEADER_RULES = compileRules(vercelConfig.headers);

function matchRule(rules, path) {
  for (const rule of rules) {
    const m = rule.re.exec(path);
    if (!m) continue;
    let dest = rule.destination || '';
    rule.names.forEach((name, idx) => {
      dest = dest.split(`:${name}`).join(m[idx + 1]);
    });
    return { rule, dest };
  }
  return null;
}

function applySiteHeaders(response, url) {
  const res = new Response(response.body, response);
  for (const rule of HEADER_RULES) {
    if (!rule.re.test(url.pathname)) continue;
    for (const { key, value } of rule.headers) res.headers.set(key, value);
  }
  // Vercel served the PowerShell CLI as a download; the asset store has no type for .ps1.
  if (url.pathname.endsWith('.ps1') && !res.headers.has('content-type')) {
    res.headers.set('content-type', 'application/octet-stream');
  }
  // Production assets come back as plain "text/html"; Vercel always sent the
  // charset, and some pages depend on it rather than on <meta charset>.
  const type = res.headers.get('content-type');
  if (type && /^(text\/|application\/(javascript|json|xml))/i.test(type) && !/charset=/i.test(type)) {
    res.headers.set('content-type', `${type}; charset=utf-8`);
  }
  if (url.hostname.endsWith('.workers.dev')) res.headers.set('x-robots-tag', 'noindex');
  return res;
}

/* ----------------------------------------------------------------------- */
/* Former middleware.js: language redirect on first visit to "/"            */
/* ----------------------------------------------------------------------- */

const SUPPORTED_LANGS = ['zh', 'ja', 'ko', 'es'];
const LANG_COOKIE = 'preferred_lang';

function languageRedirect(request, url) {
  if (url.pathname !== '/' && url.pathname !== '/index.html') return null;
  const cookie = request.headers.get('cookie') || '';
  if (cookie.includes(`${LANG_COOKIE}=`)) return null;
  const preferred = (request.headers.get('accept-language') || '')
    .split(',')
    .map((part) => {
      const [lang, q] = part.trim().split(';q=');
      return { lang: lang.trim(), q: q ? parseFloat(q) : 1.0 };
    })
    .sort((a, b) => b.q - a.q)
    .map((item) => item.lang);
  for (const lang of preferred) {
    const code = lang.split('-')[0].toLowerCase();
    if (SUPPORTED_LANGS.includes(code)) {
      return new Response(null, {
        status: 302,
        headers: {
          location: `/${code}/`,
          'set-cookie': `${LANG_COOKIE}=${code}; Path=/; Max-Age=31536000; SameSite=Lax`,
        },
      });
    }
  }
  return null;
}

/* ----------------------------------------------------------------------- */
/* Static assets                                                            */
/* ----------------------------------------------------------------------- */

function assetRequest(request, url, path) {
  const target = new URL(url);
  target.pathname = path;
  return new Request(target.toString(), { method: request.method, headers: request.headers });
}

// vercel.json redirects run before middleware on Vercel (e.g. /index.html is
// a 308 to / even for a Korean browser; the language redirect happens on /).
function configRedirect(url) {
  const redirect = matchRule(REDIRECTS, url.pathname);
  if (!redirect) return null;
  const location = new URL(redirect.dest, url);
  location.search = url.search;
  const status = redirect.rule.statusCode || (redirect.rule.permanent === false ? 307 : 308);
  return new Response(null, { status, headers: { location: location.pathname + location.search } });
}

async function serveStatic(request, env, url) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method Not Allowed', { status: 405, headers: { allow: 'GET, HEAD' } });
  }
  const direct = await env.ASSETS.fetch(request);
  if (direct.status !== 404) return direct;

  const candidates = [];
  const rewrite = matchRule(REWRITES, url.pathname);
  if (rewrite) candidates.push(rewrite.dest);
  if (url.pathname.endsWith('/')) candidates.push(`${url.pathname}index.html`);
  else if (!/\.[A-Za-z0-9]+$/.test(url.pathname)) candidates.push(`${url.pathname}/index.html`);

  for (const path of candidates) {
    const res = await env.ASSETS.fetch(assetRequest(request, url, path));
    if (res.status !== 404) return res;
  }

  const notFound = await env.ASSETS.fetch(assetRequest(request, url, '/404.html'));
  return new Response(request.method === 'HEAD' ? null : notFound.body, { status: 404, headers: notFound.headers });
}

/* ----------------------------------------------------------------------- */
/* API with edge cache, rate limit and caller logging                       */
/* ----------------------------------------------------------------------- */

function sharedMaxAge(headers) {
  const value = headers.get('cdn-cache-control') || headers.get('cache-control') || '';
  if (/no-store|private/i.test(value)) return 0;
  const m = /s-maxage=(\d+)/i.exec(value);
  return m ? Number(m[1]) : 0;
}

function hostOf(value) {
  if (!value) return null;
  try {
    return new URL(value).host;
  } catch {
    return null;
  }
}

function logApi(request, url, fields) {
  const cf = request.cf || {};
  let target = url.searchParams.get('url') || url.searchParams.get('domain') || '';
  target = hostOf(/^[a-z]+:\/\//i.test(target) ? target : `https://${target}`) || target.slice(0, 80);
  console.log({
    evt: 'api',
    route: url.pathname,
    target,
    size: url.searchParams.get('size') || null,
    format: url.searchParams.get('format') || null,
    referer: hostOf(request.headers.get('referer')),
    origin: hostOf(request.headers.get('origin')),
    ua: (request.headers.get('user-agent') || '').slice(0, 160),
    country: cf.country || null,
    asn: cf.asn || null,
    as_org: cf.asOrganization || null,
    ...fields,
  });
}

function isSiteRequest(request, url) {
  const refererHost = hostOf(request.headers.get('referer'));
  const originHost = hostOf(request.headers.get('origin'));
  return (
    (refererHost && (SITE_HOSTS.has(refererHost) || refererHost === url.host)) ||
    (originHost && (SITE_HOSTS.has(originHost) || originHost === url.host))
  );
}

async function resolveCallerTier(request, env, url, { allowKvLookup = true } = {}) {
  if (isSiteRequest(request, url)) return 'site';
  const rawKey = extractApiKeyFromRequest(request, url);
  if (rawKey) {
    if (!allowKvLookup) return 'keyed';
    const record = await lookupApiKey(env, rawKey);
    if (record) return record.tier || 'free';
  }
  return 'anon';
}

function buildCacheKey(url) {
  const cacheUrl = new URL(url.toString());
  cacheUrl.searchParams.delete('key');
  return new Request(cacheUrl.toString(), { method: 'GET' });
}

const TIER_RATE_LABELS = {
  anon: '60 uncached requests/min for anonymous callers',
  free: '300 uncached requests/min',
  keyed: '300 uncached requests/min',
  site: '300 uncached requests/min',
  pro: '2,000 uncached requests/min',
  scale: '10,000 uncached requests/min',
};

function rateLimitResponse(tier) {
  const limitLabel = TIER_RATE_LABELS[tier] || TIER_RATE_LABELS.anon;
  return new Response(
    JSON.stringify({
      ok: false,
      error: `Rate limit exceeded (${limitLabel}).`,
      tier,
      upgrade: 'Get a free API key (300 req/min) or Pro/Scale plan at https://favicondl.com/pricing',
      pricingUrl: 'https://favicondl.com/pricing',
    }),
    {
      status: 429,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'retry-after': '60',
        'access-control-allow-origin': '*',
        'cache-control': 'no-store',
      },
    },
  );
}

async function enforceTieredRateLimit(request, env, _url, tier) {
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  let limiter = env.API_LIMITER;
  if (tier === 'anon') {
    limiter = env.ANON_API_LIMITER || env.API_LIMITER;
  } else if (tier === 'pro') {
    limiter = env.PRO_API_LIMITER || env.API_LIMITER;
  } else if (tier === 'scale') {
    limiter = env.SCALE_API_LIMITER || env.PRO_API_LIMITER || env.API_LIMITER;
  }
  if (!limiter) return null;
  const { success } = await limiter.limit({ key: `${tier}:${ip}` });
  if (!success) return rateLimitResponse(tier);
  return null;
}

async function handleApi(request, env, ctx, url, handler) {
  const started = Date.now();
  const isGet = request.method === 'GET';
  const cache = caches.default;
  const cacheKey = buildCacheKey(url);
  let callerTier = null;

  if (isGet) {
    const hit = await cache.match(cacheKey);
    if (hit) {
      const res = new Response(hit.body, hit);
      const original = res.headers.get('x-origin-cache-control');
      if (original) res.headers.set('cache-control', original);
      res.headers.delete('x-origin-cache-control');
      res.headers.set('x-cache', 'HIT');
      const hitTier = await resolveCallerTier(request, env, url, { allowKvLookup: false });
      logApi(request, url, { status: res.status, cache: 'HIT', tier: hitTier, ms: Date.now() - started });
      return res;
    }

    callerTier = await resolveCallerTier(request, env, url, { allowKvLookup: true });
    const limited = await enforceTieredRateLimit(request, env, url, callerTier);
    if (limited) {
      logApi(request, url, { status: 429, cache: 'MISS', tier: callerTier, ms: Date.now() - started });
      return limited;
    }
  }

  let response;
  try {
    response = handler && handler.native
      ? await handler.native(request, url)
      : await runVercelHandler(handler, request);
  } catch (error) {
    console.error({ evt: 'api_error', route: url.pathname, message: String(error && error.message) });
    response = new Response(JSON.stringify({ ok: false, error: 'Internal error' }), {
      status: 500,
      headers: { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*' },
    });
  }

  const ttl = isGet ? sharedMaxAge(response.headers) : 0;
  if (ttl > 0 && CACHEABLE_STATUS.has(response.status)) {
    const copy = response.clone();
    const headers = new Headers(copy.headers);
    headers.set('x-origin-cache-control', headers.get('cache-control') || '');
    headers.set('cache-control', `public, max-age=${ttl}`);
    ctx.waitUntil(cache.put(cacheKey, new Response(copy.body, { status: copy.status, headers })).catch(() => {}));
  }

  const res = new Response(response.body, response);
  res.headers.set('x-cache', 'MISS');
  const missTier = callerTier || (await resolveCallerTier(request, env, url, { allowKvLookup: false }));
  logApi(request, url, { status: res.status, cache: 'MISS', tier: missTier, ms: Date.now() - started });
  return res;
}

/* ----------------------------------------------------------------------- */

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // www used to be redirected by Vercel; keep the same 301 once DNS points here.
    if (url.hostname === 'www.favicondl.com') {
      return Response.redirect(`https://favicondl.com${url.pathname}${url.search}`, 301);
    }

    if (url.pathname === '/api/keys') {
      return applySiteHeaders(await handleKeySignup(request, env, url), url);
    }

    if (url.pathname === '/api/keys/claim') {
      return applySiteHeaders(await handleKeyClaim(request, env, url), url);
    }

    if (url.pathname === '/api/keys/recover') {
      return applySiteHeaders(await handleKeyRecovery(request, env, url), url);
    }

    if (url.pathname === '/api/stripe-webhook') {
      return applySiteHeaders(await handleStripeWebhook(request, env), url);
    }

    if (url.pathname === '/api/batch') {
      const started = Date.now();
      let tier = 'anon';
      if (request.method === 'POST') {
        tier = await resolveCallerTier(request, env, url, { allowKvLookup: true });
        const limited = await enforceTieredRateLimit(request, env, url, tier);
        if (limited) {
          logApi(request, url, { status: 429, cache: 'BYPASS', tier, ms: Date.now() - started });
          return applySiteHeaders(limited, url);
        }
      }
      const res = await handleBatchRequest(request, env, url, tier);
      logApi(request, url, { status: res.status, cache: 'BYPASS', tier, ms: Date.now() - started });
      return applySiteHeaders(res, url);
    }

    if (url.pathname === '/mcp') {
      const started = Date.now();
      let tier = 'anon';
      if (request.method === 'POST') {
        tier = await resolveCallerTier(request, env, url, { allowKvLookup: true });
        const limited = await enforceTieredRateLimit(request, env, url, tier);
        if (limited) {
          logApi(request, url, { status: 429, cache: 'BYPASS', tier, ms: Date.now() - started });
          return applySiteHeaders(limited, url);
        }
      }
      const res = await handleMcpRequest(request, env, url);
      logApi(request, url, { status: res.status, cache: 'BYPASS', tier, ms: Date.now() - started });
      return applySiteHeaders(res, url);
    }

    const handler = API_ROUTES[url.pathname];
    if (handler) {
      return applySiteHeaders(await handleApi(request, env, ctx, url, handler), url);
    }

    const redirect = configRedirect(url);
    if (redirect) return applySiteHeaders(redirect, url);

    const lang = languageRedirect(request, url);
    if (lang) return applySiteHeaders(lang, url);

    try {
      return applySiteHeaders(await serveStatic(request, env, url), url);
    } catch (error) {
      console.error({ evt: 'static_error', path: url.pathname, message: String(error && error.message) });
      return new Response('Internal Error', { status: 500 });
    }
  },
};
