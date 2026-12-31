/**
 * API key management for FaviconDL (`POST /api/keys` signup + KV lookup).
 *
 * Stored in the Cloudflare KV namespace `API_KEYS`:
 *   - `key:<apiKey>`   -> JSON `{ key, email, project, tier, createdAt }`
 *   - `email:<email>`  -> JSON `{ createdAt, tier }` (prevents re-issuing / leaking existing key)
 */

import { sendKeyEmail } from './stripe.js';

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'Content-Type, Accept, X-Api-Key, Authorization',
  'cache-control': 'no-store',
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function generateFreeApiKey() {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `fdl_free_${hex}`;
}

export function extractApiKeyFromRequest(request, url) {
  const headerKey = request.headers.get('x-api-key');
  if (headerKey && headerKey.trim()) return headerKey.trim();

  const auth = request.headers.get('authorization') || '';
  const bearer = /^Bearer\s+(.+)$/i.exec(auth.trim());
  if (bearer && bearer[1]) return bearer[1].trim();

  const queryKey = url && url.searchParams.get('key');
  if (queryKey && queryKey.trim()) return queryKey.trim();

  return null;
}

export async function lookupApiKey(env, rawKey) {
  if (!rawKey || !env || !env.API_KEYS) return null;
  const trimmed = String(rawKey).trim();
  if (!trimmed.startsWith('fdl_') || trimmed.length > 96) return null;
  try {
    const record = await env.API_KEYS.get(`key:${trimmed}`, 'json');
    if (!record || typeof record !== 'object') return null;
    return record;
  } catch {
    return null;
  }
}

export async function handleKeySignup(request, env, _url, deps = {}) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: JSON_HEADERS });
  }

  if (request.method !== 'POST') {
    return new Response(
      JSON.stringify({ ok: false, error: 'Method not allowed. Use POST with JSON { email, project }.' }),
      { status: 405, headers: { ...JSON_HEADERS, allow: 'POST, OPTIONS' } },
    );
  }

  if (!env || !env.API_KEYS) {
    return new Response(
      JSON.stringify({ ok: false, error: 'API key storage is not configured on this environment.' }),
      { status: 503, headers: JSON_HEADERS },
    );
  }

  const signupLimiter = env.AUTH_LIMITER || env.ANON_API_LIMITER;
  if (signupLimiter) {
    const ip = request.headers.get('cf-connecting-ip') || 'unknown';
    const { success } = await signupLimiter.limit({ key: `signup:${ip}` });
    if (!success) {
      return new Response(
        JSON.stringify({ ok: false, error: 'Too many signup requests. Please wait a minute and try again.' }),
        { status: 429, headers: { ...JSON_HEADERS, 'retry-after': '60' } },
      );
    }
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return new Response(
      JSON.stringify({ ok: false, error: 'Invalid JSON body.' }),
      { status: 400, headers: JSON_HEADERS },
    );
  }

  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const project = typeof body?.project === 'string' ? body.project.trim().slice(0, 120) : '';

  if (!email || email.length > 254 || !EMAIL_RE.test(email)) {
    return new Response(
      JSON.stringify({ ok: false, error: 'Please provide a valid email address.' }),
      { status: 400, headers: JSON_HEADERS },
    );
  }

  const existingEmail = await env.API_KEYS.get(`email:${email}`, 'json');
  if (existingEmail) {
    return new Response(
      JSON.stringify({
        ok: false,
        alreadyRegistered: true,
        error: 'An API key has already been issued for this email. Contact sweeyeah@gmail.com if you need a key reset or upgrade.',
      }),
      { status: 409, headers: JSON_HEADERS },
    );
  }

  const apiKey = generateFreeApiKey();
  const createdAt = new Date().toISOString();
  const keyRecord = {
    key: apiKey,
    email,
    project: project || null,
    tier: 'free',
    rateLimitPerMinute: 300,
    monthlyCap: 200000,
    createdAt,
  };
  const emailRecord = {
    key: apiKey,
    createdAt,
    tier: 'free',
  };

  await Promise.all([
    env.API_KEYS.put(`key:${apiKey}`, JSON.stringify(keyRecord)),
    env.API_KEYS.put(`email:${email}`, JSON.stringify(emailRecord)),
  ]);

  const mailRes = await sendKeyEmail(
    env,
    { to: email, apiKey, tier: 'free', rateLimit: '300 requests / minute (200K / month)' },
    deps,
  );

  return new Response(
    JSON.stringify({
      ok: true,
      apiKey,
      tier: 'free',
      rateLimit: '300 requests / minute (200K / month)',
      monthlyCap: 200000,
      emailed: Boolean(mailRes?.sent),
      usage: {
        header: 'X-Api-Key',
        exampleCurl: `curl -H "X-Api-Key: ${apiKey}" "https://favicondl.com/api/extract?url=github.com&format=json"`,
        mcpEndpoint: 'https://favicondl.com/mcp',
      },
    }),
    { status: 201, headers: JSON_HEADERS },
  );
}

/**
 * Recover a lost API key via Stripe session ID (7-day TTL) or email resend
 * when RESEND_API_KEY is configured, without unauthenticated key disclosure.
 */
export async function handleKeyRecovery(request, env, _url, deps = {}) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: JSON_HEADERS });
  }

  if (request.method !== 'POST') {
    return new Response(
      JSON.stringify({ ok: false, error: 'Method not allowed. Use POST with JSON { email } or { sessionId }.' }),
      { status: 405, headers: { ...JSON_HEADERS, allow: 'POST, OPTIONS' } },
    );
  }

  if (!env || !env.API_KEYS) {
    return new Response(
      JSON.stringify({ ok: false, error: 'API key storage is not configured on this environment.' }),
      { status: 503, headers: JSON_HEADERS },
    );
  }

  const recoverLimiter = env.AUTH_LIMITER || env.ANON_API_LIMITER;
  if (recoverLimiter) {
    const ip = request.headers.get('cf-connecting-ip') || 'unknown';
    const { success } = await recoverLimiter.limit({ key: `recover:${ip}` });
    if (!success) {
      return new Response(
        JSON.stringify({ ok: false, error: 'Too many recovery requests. Please wait a minute and try again.' }),
        { status: 429, headers: { ...JSON_HEADERS, 'retry-after': '60' } },
      );
    }
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return new Response(
      JSON.stringify({ ok: false, error: 'Invalid JSON body.' }),
      { status: 400, headers: JSON_HEADERS },
    );
  }

  const sessionId = typeof body?.sessionId === 'string' ? body.sessionId.trim() : '';
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';

  if (sessionId) {
    if (!sessionId.startsWith('cs_') || sessionId.length > 160) {
      return new Response(
        JSON.stringify({ ok: false, error: 'Invalid Stripe session ID. It should start with cs_.' }),
        { status: 400, headers: JSON_HEADERS },
      );
    }

    const record = await env.API_KEYS.get(`session:${sessionId}`, 'json');
    if (record && record.apiKey) {
      return new Response(
        JSON.stringify({
          ok: true,
          apiKey: record.apiKey,
          tier: record.tier,
          rateLimit: record.rateLimit,
        }),
        { status: 200, headers: JSON_HEADERS },
      );
    }

    return new Response(
      JSON.stringify({
        ok: false,
        error: 'Session not found or expired (claims are kept for 7 days). Use email recovery below or contact sweeyeah@gmail.com.',
      }),
      { status: 404, headers: JSON_HEADERS },
    );
  }

  if (!email || email.length > 254 || !EMAIL_RE.test(email)) {
    return new Response(
      JSON.stringify({ ok: false, error: 'Please provide a valid email address or Stripe session ID (cs_...).' }),
      { status: 400, headers: JSON_HEADERS },
    );
  }

  if (env.EMAIL || env.RESEND_API_KEY) {
    const emailRecord = await env.API_KEYS.get(`email:${email}`, 'json');
    if (emailRecord && emailRecord.key) {
      const cooldownKey = `recover_cd:${email}`;
      const onCooldown = await env.API_KEYS.get(cooldownKey);
      if (!onCooldown) {
        const keyRecord = await env.API_KEYS.get(`key:${emailRecord.key}`, 'json');
        const tier = keyRecord?.tier || emailRecord.tier || 'free';
        const rateLimit = keyRecord?.rateLimitPerMinute
          ? `${Number(keyRecord.rateLimitPerMinute).toLocaleString('en-US')} requests / minute`
          : undefined;
        const mailRes = await sendKeyEmail(
          env,
          { to: email, apiKey: emailRecord.key, tier, rateLimit, isRecovery: true },
          deps,
        );
        if (mailRes?.sent) {
          await env.API_KEYS.put(cooldownKey, '1', { expirationTtl: 600 });
        }
      }
    }

    return new Response(
      JSON.stringify({
        ok: true,
        emailed: true,
        message: 'If an API key exists for that email, we have sent it to your inbox.',
      }),
      { status: 200, headers: JSON_HEADERS },
    );
  }

  return new Response(
    JSON.stringify({
      ok: true,
      emailed: false,
      supportEmail: 'sweeyeah@gmail.com',
      portalUrl: 'https://billing.stripe.com/p/login/bJe7sE5Nr9AJ6aj86Fdwc00',
      mailtoUrl: `mailto:sweeyeah@gmail.com?subject=${encodeURIComponent('FaviconDL API Key Recovery')}&body=${encodeURIComponent(`Hi, please resend or rotate my FaviconDL API key for email: ${email}`)}`,
      message: 'For security, keys are not displayed by email alone. Paste your Stripe session ID (cs_...) if you checked out within 7 days, or click below to email sweeyeah@gmail.com for a fast resend/rotation.',
    }),
    { status: 200, headers: JSON_HEADERS },
  );
}
