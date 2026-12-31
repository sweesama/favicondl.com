/**
 * Stripe Webhook fulfillment (`POST /api/stripe-webhook`) and post-checkout
 * API key claim (`GET /api/keys/claim?session_id=...`).
 *
 * Uses Web Crypto HMAC-SHA256 (`crypto.subtle`) so there are zero Node crypto
 * compatibility issues in Cloudflare Workers.
 */

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'Content-Type, Stripe-Signature',
  'cache-control': 'no-store',
};

const STARTER_PAYMENT_LINK_ID = 'plink_1UjEVo4dJ86lxlLd14j0GuQo'; // $19/mo -> Starter (600/min, 2M/mo)
const PRO_PAYMENT_LINK_ID = 'plink_1UjEZC4dJ86lxlLdZAzXDOAs'; // $49/mo -> Pro (2,000/min, 10M/mo)
const SPONSOR_PAYMENT_LINK_ID = 'plink_1UjEXN4dJ86lxlLdVAHi02DK';
const CUSTOMER_PORTAL_URL = 'https://billing.stripe.com/p/login/bJe7sE5Nr9AJ6aj86Fdwc00';
const TOPUP_REQUESTS_AMOUNT = 5_000_000;

const TIER_RATE_LIMITS = {
  free: { rateLimitPerMinute: 300, monthlyCap: 200_000, label: '300 requests / minute (200K / month)' },
  starter: { rateLimitPerMinute: 600, monthlyCap: 2_000_000, label: '600 requests / minute (2M / month)' },
  pro: { rateLimitPerMinute: 2000, monthlyCap: 10_000_000, label: '2,000 requests / minute (10M / month)' },
  scale: { rateLimitPerMinute: 6000, monthlyCap: 30_000_000, label: '6,000 requests / minute (30M / month)' },
  enterprise: { rateLimitPerMinute: 10000, monthlyCap: 100_000_000, label: '10,000+ requests / minute (custom)' },
};

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Build branded HTML + plain-text email content featuring the official FaviconDL
 * logo and clean copyable key/curl/MCP snippets.
 */
export function buildKeyEmailContent({ apiKey, tier = 'free', rateLimit = '', isRecovery = false }) {
  const tierLabel = String(tier || 'free').toUpperCase();
  const limitText = rateLimit || TIER_RATE_LIMITS[tier]?.label || '300 requests / minute';
  const subject = isRecovery
    ? `Your FaviconDL ${tierLabel} API Key (Recovery)`
    : `Your FaviconDL ${tierLabel} API Key is Ready`;
  const intro = isRecovery
    ? `Here is your recovered FaviconDL ${tierLabel} API key:`
    : `Thanks for choosing FaviconDL! Here is your ${tierLabel} API key:`;
  const curlExample = `curl -H "X-Api-Key: ${apiKey}" "https://favicondl.com/api/extract?url=github.com&format=json"`;

  const text = [
    intro,
    '',
    `API Key: ${apiKey}`,
    `Tier: ${tierLabel} (${limitText})`,
    '',
    'Quick test (cURL):',
    curlExample,
    '',
    'Hosted Remote MCP endpoint:',
    'https://favicondl.com/mcp',
    '',
    'API Docs: https://favicondl.com/documentation.html',
    `Manage billing, cancel, or download invoices: ${CUSTOMER_PORTAL_URL}`,
    'Need help? Reply directly to this email or write sweeyeah@gmail.com',
  ].join('\n');

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:0;background-color:#f5f5f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,Helvetica,Arial,sans-serif;color:#111827;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f5f5f7;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#ffffff;border:1px solid #e5e7eb;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="padding:24px 28px;border-bottom:1px solid #f3f4f6;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td style="vertical-align:middle;">
                    <img src="https://favicondl.com/favicons/android-chrome-192x192.png" alt="FaviconDL" width="36" height="36" style="display:inline-block;vertical-align:middle;border-radius:8px;border:0;" />
                    <span style="display:inline-block;vertical-align:middle;margin-left:10px;font-size:18px;font-weight:700;color:#111827;letter-spacing:-0.01em;">FaviconDL</span>
                  </td>
                  <td align="right" style="vertical-align:middle;">
                    <span style="display:inline-block;padding:4px 10px;border-radius:999px;background-color:#eef2ff;color:#1d4ed8;font-size:12px;font-weight:600;">${escapeHtml(tierLabel)}</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              <h1 style="margin:0 0 10px;font-size:20px;line-height:1.35;color:#111827;">${escapeHtml(subject)}</h1>
              <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#4b5563;">${escapeHtml(intro)}</p>
              <div style="margin:0 0 8px;font-size:12px;font-weight:600;color:#6b7280;text-transform:uppercase;letter-spacing:0.05em;">Your API Key (${escapeHtml(limitText)})</div>
              <pre style="margin:0 0 20px;padding:14px 16px;background-color:#111827;color:#4ade80;border-radius:10px;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:13px;line-height:1.5;overflow-x:auto;white-space:pre-wrap;word-break:break-all;">${escapeHtml(apiKey)}</pre>
              <div style="margin:0 0 8px;font-size:12px;font-weight:600;color:#6b7280;text-transform:uppercase;letter-spacing:0.05em;">Quick Test (cURL)</div>
              <pre style="margin:0 0 20px;padding:12px 14px;background-color:#f9fafb;border:1px solid #e5e7eb;color:#1f2937;border-radius:10px;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:12px;line-height:1.5;overflow-x:auto;white-space:pre-wrap;word-break:break-all;">${escapeHtml(curlExample)}</pre>
              <p style="margin:0 0 22px;font-size:13px;line-height:1.6;color:#4b5563;">
                <strong>Hosted Remote MCP:</strong> <code style="background:#f3f4f6;padding:2px 6px;border-radius:4px;font-size:12px;">https://favicondl.com/mcp</code> (pass via <code style="background:#f3f4f6;padding:2px 6px;border-radius:4px;font-size:12px;">X-Api-Key</code> header)
              </p>
              <table role="presentation" cellspacing="0" cellpadding="0">
                <tr>
                  <td style="padding-right:10px;padding-bottom:8px;">
                    <a href="https://favicondl.com/documentation.html" style="display:inline-block;padding:10px 18px;background-color:#111827;color:#ffffff;text-decoration:none;border-radius:10px;font-size:13px;font-weight:600;">Read API Docs</a>
                  </td>
                  <td style="padding-bottom:8px;">
                    <a href="${escapeHtml(CUSTOMER_PORTAL_URL)}" style="display:inline-block;padding:10px 18px;background-color:#ffffff;color:#111827;border:1px solid #d1d5db;text-decoration:none;border-radius:10px;font-size:13px;font-weight:600;">Manage Billing</a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 28px;background-color:#f9fafb;border-top:1px solid #f3f4f6;font-size:12px;line-height:1.5;color:#6b7280;">
              Sent by <strong>FaviconDL</strong> · <a href="https://favicondl.com" style="color:#4b5563;text-decoration:underline;">favicondl.com</a><br />
              Need help? Reply to this email or contact <a href="mailto:sweeyeah@gmail.com" style="color:#4b5563;text-decoration:underline;">sweeyeah@gmail.com</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, html, text };
}

/**
 * Send API key provisioning or recovery details via native Cloudflare Email
 * Sending (`env.EMAIL`), falling back to Resend (`env.RESEND_API_KEY`) if present.
 * Enforces a daily KV safety fuse so free/recovery abuse cannot exhaust monthly
 * quota or block paid customer onboarding. Never throws so webhooks stay resilient.
 */
export async function sendKeyEmail(env, { to, apiKey, tier = 'free', rateLimit = '', isRecovery = false }, deps = {}) {
  if (!to || !apiKey) {
    return { sent: false, skipped: true };
  }

  const hasCloudflareEmail = Boolean(env?.EMAIL && typeof env.EMAIL.send === 'function');
  const hasResend = Boolean(env?.RESEND_API_KEY);
  if (!hasCloudflareEmail && !hasResend) {
    return { sent: false, skipped: true };
  }

  const tierLabel = String(tier || 'free').toUpperCase();
  const isPaidCheckout = (tier === 'pro' || tier === 'scale') && !isRecovery;
  const dailyCap = isPaidCheckout ? 500 : 100;
  const day = new Date(deps.nowMs || Date.now()).toISOString().slice(0, 10);
  const dailyKey = `email_daily:${day}`;
  let dailyCount = 0;

  if (env?.API_KEYS) {
    try {
      dailyCount = Number(await env.API_KEYS.get(dailyKey)) || 0;
      if (dailyCount >= dailyCap) {
        console.warn({ evt: 'email_daily_cap_reached', day, count: dailyCount, cap: dailyCap, tier: tierLabel, isRecovery });
        return { sent: false, capped: true };
      }
    } catch {}
  }

  const recordSendSuccess = async () => {
    if (!env?.API_KEYS) return;
    try {
      await env.API_KEYS.put(dailyKey, String(dailyCount + 1), { expirationTtl: 90000 });
    } catch {}
  };

  const { subject, html, text } = buildKeyEmailContent({ apiKey, tier, rateLimit, isRecovery });
  const fromAddress = env?.EMAIL_FROM_ADDRESS || 'hello@favicondl.com';
  const fromName = env?.EMAIL_FROM_NAME || 'FaviconDL';

  if (hasCloudflareEmail) {
    try {
      const cfRes = await env.EMAIL.send({
        from: { email: fromAddress, name: fromName },
        replyTo: { email: 'sweeyeah@gmail.com', name: 'FaviconDL Support' },
        to,
        subject,
        html,
        text,
      });
      await recordSendSuccess();
      return { sent: true, provider: 'cloudflare', messageId: cfRes?.messageId || null };
    } catch (error) {
      console.error({ evt: 'cf_email_error', message: String(error && error.message), tier: tierLabel });
    }
  }

  if (!hasResend) {
    return { sent: false, skipped: true };
  }

  const from = env.EMAIL_FROM || `${fromName} <${fromAddress}>`;
  const fetchImpl = deps.fetch || fetch;
  try {
    const res = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${env.RESEND_API_KEY}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        from,
        reply_to: 'sweeyeah@gmail.com',
        to: [to],
        subject,
        html,
        text,
      }),
    });
    if (res.ok) {
      await recordSendSuccess();
    } else {
      console.error({ evt: 'key_email_error', status: res.status, tier: tierLabel });
    }
    return { sent: res.ok, provider: 'resend', status: res.status };
  } catch (error) {
    console.error({ evt: 'key_email_exception', message: String(error && error.message) });
    return { sent: false, error: true };
  }
}

function generateLiveApiKey() {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `fdl_live_${hex}`;
}

function timingSafeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function verifyStripeSignature(rawBody, sigHeader, secret, nowSec = Math.floor(Date.now() / 1000)) {
  if (!sigHeader || !secret) return false;

  let timestamp = null;
  const signatures = [];
  for (const part of String(sigHeader).split(',')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k === 't') timestamp = Number(v);
    else if (k === 'v1' && v) signatures.push(v.toLowerCase());
  }

  if (!Number.isFinite(timestamp) || signatures.length === 0) return false;
  if (Math.abs(nowSec - timestamp) > 300) return false;

  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signedBuf = await crypto.subtle.sign('HMAC', key, enc.encode(`${timestamp}.${rawBody}`));
  const expectedHex = Array.from(new Uint8Array(signedBuf), (b) => b.toString(16).padStart(2, '0')).join('');

  return signatures.some((sig) => timingSafeEqualHex(sig, expectedHex));
}

function resolveTierFromCheckoutSession(session, env = null) {
  const paymentLink = typeof session?.payment_link === 'string' ? session.payment_link : '';
  if (paymentLink === SPONSOR_PAYMENT_LINK_ID) return { ignored: 'sponsor' };
  if (env?.STRIPE_TOPUP_PAYMENT_LINK_ID && paymentLink === env.STRIPE_TOPUP_PAYMENT_LINK_ID) {
    return { topup: TOPUP_REQUESTS_AMOUNT };
  }
  if (env?.STRIPE_SCALE_PAYMENT_LINK_ID && paymentLink === env.STRIPE_SCALE_PAYMENT_LINK_ID) {
    return { tier: 'scale' };
  }
  if (paymentLink === PRO_PAYMENT_LINK_ID) return { tier: 'pro' };
  if (paymentLink === STARTER_PAYMENT_LINK_ID) return { tier: 'starter' };

  const metaTopup = Number(session?.metadata?.topup_requests);
  if (Number.isFinite(metaTopup) && metaTopup > 0) return { topup: Math.floor(metaTopup) };

  const metaTier = session?.metadata?.tier;
  if (metaTier === 'starter' || metaTier === 'pro' || metaTier === 'scale' || metaTier === 'enterprise') {
    return { tier: metaTier };
  }

  const amount = Number(session?.amount_total);
  if (amount >= 14900) return { ignored: 'sponsor_amount' };
  if (amount === 1500) return { topup: TOPUP_REQUESTS_AMOUNT };
  if (amount === 9900) return { tier: 'scale' };
  if (amount === 4900) return { tier: 'pro' };
  if (amount === 1900) return { tier: 'starter' };

  return { tier: 'starter' };
}

export async function handleStripeWebhook(request, env, deps = {}) {
  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ ok: false, error: 'Method not allowed' }), {
      status: 405,
      headers: { ...JSON_HEADERS, allow: 'POST' },
    });
  }

  const secret = env?.STRIPE_WEBHOOK_SECRET;
  if (!secret) {
    return new Response(JSON.stringify({ ok: false, error: 'STRIPE_WEBHOOK_SECRET not configured' }), {
      status: 503,
      headers: JSON_HEADERS,
    });
  }

  if (!env?.API_KEYS) {
    return new Response(JSON.stringify({ ok: false, error: 'API_KEYS KV not configured' }), {
      status: 503,
      headers: JSON_HEADERS,
    });
  }

  const rawBody = await request.text();
  const sigHeader = request.headers.get('stripe-signature') || '';
  const valid = await verifyStripeSignature(rawBody, sigHeader, secret, deps.nowSec);
  if (!valid) {
    return new Response(JSON.stringify({ ok: false, error: 'Invalid Stripe webhook signature' }), {
      status: 400,
      headers: JSON_HEADERS,
    });
  }

  let event;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return new Response(JSON.stringify({ ok: false, error: 'Invalid JSON payload' }), {
      status: 400,
      headers: JSON_HEADERS,
    });
  }

  const eventType = event?.type;
  const obj = event?.data?.object;

  if (eventType === 'checkout.session.completed' && obj) {
    const resolved = resolveTierFromCheckoutSession(obj, env);
    if (resolved.ignored) {
      return new Response(JSON.stringify({ ok: true, ignored: resolved.ignored }), {
        status: 200,
        headers: JSON_HEADERS,
      });
    }

    const email = String(obj.customer_details?.email || obj.customer_email || '').trim().toLowerCase();
    const customerId = typeof obj.customer === 'string' ? obj.customer : '';
    const sessionId = typeof obj.id === 'string' ? obj.id : '';
    const nowIso = new Date().toISOString();

    let apiKey = null;
    let existingKeyRecord = null;

    if (email) {
      const existingEmail = await env.API_KEYS.get(`email:${email}`, 'json');
      if (existingEmail && existingEmail.key) {
        apiKey = existingEmail.key;
        existingKeyRecord = await env.API_KEYS.get(`key:${apiKey}`, 'json');
      }
    }

    if (!apiKey) {
      apiKey = generateLiveApiKey();
    }

    if (resolved.topup) {
      const currentTier = existingKeyRecord?.tier || 'free';
      const currentLimits = TIER_RATE_LIMITS[currentTier] || TIER_RATE_LIMITS.free;
      const bonusRequests = Number(existingKeyRecord?.bonusRequests || 0) + resolved.topup;
      const keyRecord = {
        ...(existingKeyRecord || {}),
        key: apiKey,
        email: email || (existingKeyRecord && existingKeyRecord.email) || null,
        tier: currentTier,
        rateLimitPerMinute: existingKeyRecord?.rateLimitPerMinute || currentLimits.rateLimitPerMinute,
        monthlyCap: existingKeyRecord?.monthlyCap || currentLimits.monthlyCap,
        bonusRequests,
        stripeCustomerId: customerId || (existingKeyRecord && existingKeyRecord.stripeCustomerId) || null,
        stripeTopupSessionId: sessionId || null,
        createdAt: (existingKeyRecord && existingKeyRecord.createdAt) || nowIso,
        updatedAt: nowIso,
      };
      const writes = [env.API_KEYS.put(`key:${apiKey}`, JSON.stringify(keyRecord))];
      if (email && !existingKeyRecord) {
        writes.push(env.API_KEYS.put(`email:${email}`, JSON.stringify({ key: apiKey, tier: currentTier, updatedAt: nowIso })));
      }
      await Promise.all(writes);
      return new Response(JSON.stringify({ ok: true, topup: true, addedRequests: resolved.topup, bonusRequests }), {
        status: 200,
        headers: JSON_HEADERS,
      });
    }

    const tier = resolved.tier;
    const limits = TIER_RATE_LIMITS[tier] || TIER_RATE_LIMITS.starter;

    const keyRecord = {
      ...(existingKeyRecord || {}),
      key: apiKey,
      email: email || (existingKeyRecord && existingKeyRecord.email) || null,
      tier,
      rateLimitPerMinute: limits.rateLimitPerMinute,
      monthlyCap: limits.monthlyCap,
      stripeCustomerId: customerId || (existingKeyRecord && existingKeyRecord.stripeCustomerId) || null,
      stripeSessionId: sessionId || null,
      createdAt: (existingKeyRecord && existingKeyRecord.createdAt) || nowIso,
      updatedAt: nowIso,
    };

    const writes = [env.API_KEYS.put(`key:${apiKey}`, JSON.stringify(keyRecord))];

    if (email) {
      writes.push(
        env.API_KEYS.put(
          `email:${email}`,
          JSON.stringify({ key: apiKey, tier, updatedAt: nowIso }),
        ),
      );
    }

    if (customerId) {
      writes.push(
        env.API_KEYS.put(
          `customer:${customerId}`,
          JSON.stringify({ key: apiKey, email: email || null, tier, updatedAt: nowIso }),
        ),
      );
    }

    if (sessionId) {
      writes.push(
        env.API_KEYS.put(
          `session:${sessionId}`,
          JSON.stringify({
            apiKey,
            tier,
            rateLimit: limits.label,
            email: email || null,
            createdAt: nowIso,
          }),
          { expirationTtl: 604800 },
        ),
      );
    }

    await Promise.all(writes);
    const mailRes = email
      ? await sendKeyEmail(env, { to: email, apiKey, tier, rateLimit: limits.label }, deps)
      : { sent: false, skipped: true };
    return new Response(JSON.stringify({ ok: true, provisioned: true, tier, emailed: Boolean(mailRes?.sent) }), {
      status: 200,
      headers: JSON_HEADERS,
    });
  }

  if (eventType === 'customer.subscription.deleted' && obj) {
    const customerId = typeof obj.customer === 'string' ? obj.customer : '';
    if (customerId) {
      const custRecord = await env.API_KEYS.get(`customer:${customerId}`, 'json');
      if (custRecord && custRecord.key) {
        const nowIso = new Date().toISOString();
        const freeLimit = TIER_RATE_LIMITS.free.rateLimitPerMinute;
        const keyRecord = (await env.API_KEYS.get(`key:${custRecord.key}`, 'json')) || {
          key: custRecord.key,
        };
        keyRecord.tier = 'free';
        keyRecord.rateLimitPerMinute = freeLimit;
        keyRecord.monthlyCap = TIER_RATE_LIMITS.free.monthlyCap;
        keyRecord.updatedAt = nowIso;

        const writes = [
          env.API_KEYS.put(`key:${custRecord.key}`, JSON.stringify(keyRecord)),
          env.API_KEYS.put(
            `customer:${customerId}`,
            JSON.stringify({ ...custRecord, tier: 'free', updatedAt: nowIso }),
          ),
        ];
        if (custRecord.email) {
          writes.push(
            env.API_KEYS.put(
              `email:${custRecord.email}`,
              JSON.stringify({ key: custRecord.key, tier: 'free', updatedAt: nowIso }),
            ),
          );
        }
        await Promise.all(writes);
        return new Response(JSON.stringify({ ok: true, downgraded: true, tier: 'free' }), {
          status: 200,
          headers: JSON_HEADERS,
        });
      }
    }
    return new Response(JSON.stringify({ ok: true, ignored: 'unknown_customer' }), {
      status: 200,
      headers: JSON_HEADERS,
    });
  }

  return new Response(JSON.stringify({ ok: true, ignored: eventType || 'unknown' }), {
    status: 200,
    headers: JSON_HEADERS,
  });
}

export async function handleKeyClaim(request, env, url) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: JSON_HEADERS });
  }

  if (request.method !== 'GET') {
    return new Response(JSON.stringify({ ok: false, error: 'Method not allowed. Use GET.' }), {
      status: 405,
      headers: { ...JSON_HEADERS, allow: 'GET, OPTIONS' },
    });
  }

  if (!env?.API_KEYS) {
    return new Response(JSON.stringify({ ok: false, error: 'API_KEYS KV not configured' }), {
      status: 503,
      headers: JSON_HEADERS,
    });
  }

  const sessionId = (url.searchParams.get('session_id') || '').trim();
  if (!sessionId || !sessionId.startsWith('cs_') || sessionId.length > 160) {
    return new Response(JSON.stringify({ ok: false, error: 'Invalid or missing session_id.' }), {
      status: 400,
      headers: JSON_HEADERS,
    });
  }

  const record = await env.API_KEYS.get(`session:${sessionId}`, 'json');
  if (!record || !record.apiKey) {
    return new Response(
      JSON.stringify({
        ok: false,
        pending: true,
        error: 'Key provisioning is still processing or session_id expired.',
      }),
      { status: 404, headers: JSON_HEADERS },
    );
  }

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
