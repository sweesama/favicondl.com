/**
 * API key management for FaviconDL (`POST /api/keys` signup + KV lookup).
 *
 * Stored in the Cloudflare KV namespace `API_KEYS`:
 *   - `key:<apiKey>`   -> JSON `{ key, email, project, tier, createdAt }`
 *   - `email:<email>`  -> JSON `{ createdAt, tier }` (prevents re-issuing / leaking existing key)
 */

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

export async function handleKeySignup(request, env, _url) {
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

  if (env.ANON_API_LIMITER) {
    const ip = request.headers.get('cf-connecting-ip') || 'unknown';
    const { success } = await env.ANON_API_LIMITER.limit({ key: `signup:${ip}` });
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

  return new Response(
    JSON.stringify({
      ok: true,
      apiKey,
      tier: 'free',
      rateLimit: '300 requests / minute',
      usage: {
        header: 'X-Api-Key',
        exampleCurl: `curl -H "X-Api-Key: ${apiKey}" "https://favicondl.com/api/extract?url=github.com&format=json"`,
        mcpEndpoint: 'https://favicondl.com/mcp',
      },
    }),
    { status: 201, headers: JSON_HEADERS },
  );
}
