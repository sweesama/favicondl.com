/**
 * Tiered rate-limiting helpers for FaviconDL Workers.
 *
 * Authenticated callers (free / pro / scale) are rate-limited by a SHA-256
 * hash of their API key so corporate NAT IPs do not penalize distinct customers
 * and multi-IP callers cannot bypass a single key's quota. Anonymous and site
 * requests fall back to client IP bucketing.
 */

export const TIER_RATE_LABELS = {
  anon: '20 uncached requests/min for anonymous callers',
  free: '300 uncached requests/min (200K/mo cap)',
  keyed: '300 uncached requests/min (200K/mo cap)',
  site: '300 uncached requests/min',
  starter: '600 uncached requests/min (2M/mo cap)',
  pro: '2,000 uncached requests/min (10M/mo cap)',
  scale: '6,000 uncached requests/min (30M/mo cap)',
  enterprise: '10,000+ uncached requests/min',
};

const TEXT_ENCODER = new TextEncoder();

export async function hashKeyForRateLimit(rawKey) {
  const value = String(rawKey || '').trim();
  if (!value) return null;
  try {
    if (globalThis.crypto && globalThis.crypto.subtle) {
      const digest = await globalThis.crypto.subtle.digest('SHA-256', TEXT_ENCODER.encode(value));
      return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0'))
        .join('')
        .slice(0, 24);
    }
  } catch {
    // Fall back to deterministic FNV-1a hex below if SubtleCrypto is unavailable.
  }
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < value.length; i++) {
    const ch = value.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ ch, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

export function buildRateLimitKey(tier, ip, keyHash = null) {
  const safeTier = String(tier || 'anon');
  if (keyHash) {
    return `${safeTier}:key:${keyHash}`;
  }
  return `${safeTier}:ip:${ip || 'unknown'}`;
}

export function selectRateLimiter(env, tier) {
  if (!env) return null;
  if (tier === 'anon') return env.ANON_API_LIMITER || env.API_LIMITER || null;
  if (tier === 'starter') return env.STARTER_API_LIMITER || env.PRO_API_LIMITER || env.API_LIMITER || null;
  if (tier === 'pro') return env.PRO_API_LIMITER || env.API_LIMITER || null;
  if (tier === 'scale') return env.SCALE_API_LIMITER || env.PRO_API_LIMITER || env.API_LIMITER || null;
  if (tier === 'enterprise') return env.ENTERPRISE_API_LIMITER || env.SCALE_API_LIMITER || env.PRO_API_LIMITER || env.API_LIMITER || null;
  return env.API_LIMITER || null;
}

export function rateLimitResponse(tier) {
  const limitLabel = TIER_RATE_LABELS[tier] || TIER_RATE_LABELS.anon;
  return new Response(
    JSON.stringify({
      ok: false,
      error: `Rate limit exceeded (${limitLabel}).`,
      tier,
      upgrade: tier === 'anon'
        ? 'Get a free API key (300 req/min, 200K/mo, 10-domain batches) at https://favicondl.com/pricing#free-key-form'
        : 'Upgrade to Starter ($19, 600 req/min, 2M/mo), Pro ($49, 2,000 req/min, 10M/mo), or Scale ($99, 6,000 req/min, 30M/mo) at https://favicondl.com/pricing',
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

export async function enforceTieredRateLimit(request, env, _url, tier, keyHash = null) {
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  const limiter = selectRateLimiter(env, tier);
  if (!limiter) return null;
  const { success } = await limiter.limit({ key: buildRateLimitKey(tier, ip, keyHash) });
  if (!success) return rateLimitResponse(tier);
  return null;
}
