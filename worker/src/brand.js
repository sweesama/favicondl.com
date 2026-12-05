/**
 * Website Brand & Metadata Extraction API (`GET /api/brand?url=...&size=...`).
 *
 * Combines FaviconDL's verified favicon pipeline (`extractFavicon`) with
 * HTML <head> brand metadata (title, siteName, description, themeColor,
 * ogImage, canonicalUrl, language, manifestUrl + web app manifest fields).
 */
import * as extractorMod from '../../api/_lib/extractor.js';
import * as resizeMod from '../../api/_lib/resize.js';
import * as httpCacheMod from '../../api/_lib/httpCache.js';

const { extractFavicon, safeFetch, parseTarget, parseManifest } = extractorMod;
const { parseRequestedSize, attachSize } = resizeMod;
const { SUCCESS_SITE_CACHE, SUCCESS_FALLBACK_CACHE } = httpCacheMod;

const ACCEPT_HTML = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8';
const ACCEPT_JSON = 'application/manifest+json,application/json;q=0.9,*/*;q=0.8';
const MAX_HTML_BYTES = 1024 * 1024;
const MAX_MANIFEST_BYTES = 256 * 1024;

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

export function decodeHtmlEntities(input) {
  if (!input) return '';
  return String(input)
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, num) => {
      const code = parseInt(num, 10);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
    })
    .replace(/&([a-z]+);/gi, (full, name) => NAMED_ENTITIES[name.toLowerCase()] ?? full)
    .replace(/\s+/g, ' ')
    .trim();
}

function parseAttributes(tagText) {
  const attrs = {};
  const attrRe = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let m;
  while ((m = attrRe.exec(tagText)) !== null) {
    const key = m[1].toLowerCase();
    const val = m[2] ?? m[3] ?? m[4] ?? '';
    attrs[key] = decodeHtmlEntities(val);
  }
  return attrs;
}

function resolveHttpUrl(raw, baseUrl) {
  if (!raw || !baseUrl) return null;
  try {
    const resolved = new URL(raw.trim(), baseUrl);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return null;
    return resolved.toString();
  } catch {
    return null;
  }
}

export function parseBrandMeta(html, pageUrl) {
  const raw = String(html || '');
  const headMatch = /<head\b[^>]*>([\s\S]*?)<\/head>/i.exec(raw);
  const scanArea = (headMatch ? headMatch[1] : raw.slice(0, 262144))
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ');

  const htmlTagMatch = /<html\b([^>]*)>/i.exec(raw.slice(0, 4096));
  const htmlAttrs = htmlTagMatch ? parseAttributes(htmlTagMatch[1]) : {};
  const language = htmlAttrs.lang ? htmlAttrs.lang.trim() : null;

  const titleMatch = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(scanArea);
  const rawTitle = titleMatch ? decodeHtmlEntities(titleMatch[1]) : '';

  const metas = {};
  const metaRe = /<meta\b([^>]*?)\/?>/gi;
  let m;
  while ((m = metaRe.exec(scanArea)) !== null) {
    const attrs = parseAttributes(m[1]);
    const key = (attrs.property || attrs.name || attrs['http-equiv'] || '').toLowerCase();
    const content = attrs.content;
    if (key && content && !(key in metas)) {
      metas[key] = content;
    }
  }

  let canonicalUrl = null;
  let manifestUrl = null;
  const linkRe = /<link\b([^>]*?)\/?>/gi;
  while ((m = linkRe.exec(scanArea)) !== null) {
    const attrs = parseAttributes(m[1]);
    const rels = (attrs.rel || '').toLowerCase().split(/\s+/).filter(Boolean);
    if (!canonicalUrl && rels.includes('canonical') && attrs.href) {
      canonicalUrl = resolveHttpUrl(attrs.href, pageUrl);
    }
    if (!manifestUrl && rels.includes('manifest') && attrs.href) {
      manifestUrl = resolveHttpUrl(attrs.href, pageUrl);
    }
  }

  const title = rawTitle || metas['og:title'] || metas['twitter:title'] || null;
  const siteName = metas['og:site_name'] || metas['application-name'] || null;
  const description = metas.description || metas['og:description'] || metas['twitter:description'] || null;
  const themeColor = metas['theme-color'] || metas['msapplication-tilecolor'] || null;
  const rawOgImage =
    metas['og:image:secure_url'] ||
    metas['og:image'] ||
    metas['twitter:image'] ||
    metas['twitter:image:src'] ||
    null;
  const ogImage = rawOgImage ? resolveHttpUrl(rawOgImage, pageUrl) : null;

  return {
    title,
    siteName,
    description,
    themeColor,
    ogImage,
    canonicalUrl,
    language,
    manifestUrl,
  };
}

async function fetchManifestDetails(manifestUrl, pageUrl, timeoutMs) {
  if (!manifestUrl) return null;
  const res = await safeFetch(manifestUrl, {
    accept: ACCEPT_JSON,
    timeoutMs: Math.min(timeoutMs, 2500),
    maxBytes: MAX_MANIFEST_BYTES,
    referer: pageUrl,
  });
  if (!res || !res.ok || !res.body) return null;
  try {
    const parsed = JSON.parse(res.body.toString('utf8'));
    if (!parsed || typeof parsed !== 'object') return null;
    const iconList = typeof parseManifest === 'function' ? parseManifest(res.body, res.url || manifestUrl) : [];
    return {
      url: res.url || manifestUrl,
      name: typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.trim() : null,
      shortName: typeof parsed.short_name === 'string' && parsed.short_name.trim() ? parsed.short_name.trim() : null,
      themeColor: typeof parsed.theme_color === 'string' && parsed.theme_color.trim() ? parsed.theme_color.trim() : null,
      backgroundColor:
        typeof parsed.background_color === 'string' && parsed.background_color.trim()
          ? parsed.background_color.trim()
          : null,
      iconCount: Array.isArray(iconList) ? iconList.length : 0,
    };
  } catch {
    return null;
  }
}

export async function extractBrand(targetInput, options = {}) {
  const { size, timeoutMs = 8000, proxyBase = 'https://favicondl.com/api/proxy', deps = {} } = options;
  const target = parseTarget(targetInput);
  if (!target) {
    return { ok: false, status: 400, error: 'Invalid URL or domain' };
  }

  let requestedSize;
  if (size !== undefined && size !== null && String(size).trim() !== '') {
    requestedSize = parseRequestedSize(size);
    if (requestedSize === null) {
      return { ok: false, status: 400, error: 'Invalid size parameter. Allowed: 16, 32, 48, 64, 128, 180, 192, 256, 512.' };
    }
  }

  const trimmed = String(targetInput || '').trim();
  const initialPageUrl = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
    ? trimmed
    : `${target.protocol}//${trimmed.replace(/^\/+/, '')}`;

  const runExtractFavicon = deps.extractFavicon || extractFavicon;
  const runSafeFetch = deps.safeFetch || safeFetch;

  const started = Date.now();
  const [faviconRaw, pageRes] = await Promise.all([
    runExtractFavicon(targetInput, { size: requestedSize, timeoutMs, proxyBase }),
    runSafeFetch(initialPageUrl, {
      accept: ACCEPT_HTML,
      timeoutMs: Math.min(timeoutMs, 5500),
      maxBytes: MAX_HTML_BYTES,
      truncate: true,
    }),
  ]);

  if (!faviconRaw || !faviconRaw.ok) {
    return {
      ok: false,
      status: (faviconRaw && faviconRaw.status) || 502,
      error: (faviconRaw && faviconRaw.error) || 'Could not extract favicon or brand metadata.',
    };
  }

  const favicon = attachSize(faviconRaw, requestedSize);
  const finalPageUrl = (pageRes && pageRes.ok && pageRes.url) || favicon.pageUrl || initialPageUrl;
  const htmlText = pageRes && pageRes.ok && pageRes.body ? pageRes.body.toString('utf8') : '';
  const meta = htmlText ? parseBrandMeta(htmlText, finalPageUrl) : parseBrandMeta('', finalPageUrl);

  const remainingMs = timeoutMs - (Date.now() - started);
  let manifest = null;
  if (meta.manifestUrl && remainingMs > 400) {
    manifest = await fetchManifestDetails(meta.manifestUrl, finalPageUrl, remainingMs);
  }

  const resolvedThemeColor = meta.themeColor || (manifest && manifest.themeColor) || null;
  const resolvedSiteName =
    meta.siteName || (manifest && (manifest.shortName || manifest.name)) || null;

  return {
    ok: true,
    domain: favicon.domain || target.domain,
    pageUrl: finalPageUrl,
    title: meta.title,
    siteName: resolvedSiteName,
    description: meta.description,
    themeColor: resolvedThemeColor,
    ogImage: meta.ogImage,
    canonicalUrl: meta.canonicalUrl,
    language: meta.language,
    favicon: {
      iconUrl: favicon.iconUrl,
      proxyUrl: favicon.proxyUrl,
      source: favicon.source,
      rel: favicon.rel || null,
      format: favicon.format || null,
      width: favicon.width ?? null,
      height: favicon.height ?? null,
      vector: !!favicon.vector,
      nativeWidth: favicon.nativeWidth ?? null,
      nativeHeight: favicon.nativeHeight ?? null,
      size: favicon.size ?? null,
      resized: !!favicon.resized,
      upscaled: !!favicon.upscaled,
    },
    candidates: Array.isArray(favicon.candidates) ? favicon.candidates : [],
    manifest,
  };
}

export async function handleBrandRequest(request, url) {
  const baseHeaders = {
    'content-type': 'application/json; charset=utf-8',
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, OPTIONS',
    'access-control-allow-headers': 'Content-Type, Accept, X-Api-Key, Authorization',
  };

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: baseHeaders });
  }

  if (request.method !== 'GET') {
    return new Response(JSON.stringify({ ok: false, error: 'Method not allowed. Use GET.' }), {
      status: 405,
      headers: { ...baseHeaders, allow: 'GET, OPTIONS', 'cache-control': 'no-store' },
    });
  }

  const target = (url.searchParams.get('url') || url.searchParams.get('domain') || '').trim();
  if (!target) {
    return new Response(JSON.stringify({ ok: false, error: 'Missing required query parameter: url' }), {
      status: 400,
      headers: { ...baseHeaders, 'cache-control': 'no-store' },
    });
  }

  const size = url.searchParams.get('size');
  const result = await extractBrand(target, {
    size,
    timeoutMs: 8500,
    proxyBase: `${url.origin}/api/proxy`,
  });

  if (!result || !result.ok) {
    const status = (result && result.status) || 502;
    return new Response(JSON.stringify({ ok: false, error: (result && result.error) || 'Extraction failed' }), {
      status,
      headers: {
        ...baseHeaders,
        'cache-control': 'public, max-age=0, s-maxage=300',
        'cdn-cache-control': 'public, max-age=0, s-maxage=300',
      },
    });
  }

  const isFallback =
    result.favicon && (result.favicon.source === 'google_s2' || result.favicon.source === 'duckduckgo');
  const cacheControl = isFallback ? SUCCESS_FALLBACK_CACHE : SUCCESS_SITE_CACHE;

  return new Response(JSON.stringify(result), {
    status: 200,
    headers: {
      ...baseHeaders,
      'cache-control': cacheControl,
      'cdn-cache-control': cacheControl,
    },
  });
}
