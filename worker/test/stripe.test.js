import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyStripeSignature, handleStripeWebhook, handleKeyClaim, sendKeyEmail } from '../src/stripe.js';
import { handleKeySignup, handleKeyRecovery } from '../src/keys.js';

function createMemoryKv() {
  const map = new Map();
  const options = new Map();
  return {
    map,
    options,
    async get(key, type) {
      const val = map.get(key);
      if (val === undefined) return null;
      return type === 'json' ? JSON.parse(val) : val;
    },
    async put(key, value, opts) {
      map.set(key, String(value));
      if (opts) options.set(key, opts);
    },
  };
}

async function signPayload(payload, secret, ts) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(`${ts}.${payload}`));
  const hex = Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('');
  return `t=${ts},v1=${hex}`;
}

test('verifyStripeSignature validates HMAC-SHA256 timestamped signatures', async () => {
  const secret = 'whsec_test_secret_123';
  const payload = JSON.stringify({ id: 'evt_1' });
  const nowSec = 1796460000;
  const header = await signPayload(payload, secret, nowSec);

  assert.equal(await verifyStripeSignature(payload, header, secret, nowSec), true);
  assert.equal(await verifyStripeSignature(payload, header, 'wrong_secret', nowSec), false);
  assert.equal(await verifyStripeSignature(payload, header, secret, nowSec + 400), false);
});

test('Stripe webhook upgrades existing free key, creates session claim, and downgrades on cancel', async () => {
  const kv = createMemoryKv();
  const secret = 'whsec_test_live';
  const env = { API_KEYS: kv, STRIPE_WEBHOOK_SECRET: secret };
  const nowSec = 1796460000;

  await kv.put('email:dev@example.com', JSON.stringify({ key: 'fdl_free_existing123', tier: 'free' }));
  await kv.put('key:fdl_free_existing123', JSON.stringify({ key: 'fdl_free_existing123', email: 'dev@example.com', tier: 'free' }));

  const checkoutPayload = JSON.stringify({
    type: 'checkout.session.completed',
    data: {
      object: {
        id: 'cs_live_test123',
        payment_link: 'plink_1UjEVo4dJ86lxlLd14j0GuQo',
        customer: 'cus_test999',
        customer_details: { email: 'dev@example.com' },
        amount_total: 1900,
      },
    },
  });

  const sig1 = await signPayload(checkoutPayload, secret, nowSec);
  const res1 = await handleStripeWebhook(
    new Request('https://favicondl.com/api/stripe-webhook', {
      method: 'POST',
      headers: { 'stripe-signature': sig1 },
      body: checkoutPayload,
    }),
    env,
    { nowSec },
  );
  assert.equal(res1.status, 200);
  const body1 = await res1.json();
  assert.equal(body1.provisioned, true);
  assert.equal(body1.tier, 'starter');

  const upgradedKey = await kv.get('key:fdl_free_existing123', 'json');
  assert.equal(upgradedKey.tier, 'starter');
  assert.equal(upgradedKey.rateLimitPerMinute, 600);
  assert.equal(upgradedKey.monthlyCap, 2000000);

  const claimRes = await handleKeyClaim(
    new Request('https://favicondl.com/api/keys/claim?session_id=cs_live_test123'),
    env,
    new URL('https://favicondl.com/api/keys/claim?session_id=cs_live_test123'),
  );
  assert.equal(claimRes.status, 200);
  const claimBody = await claimRes.json();
  assert.equal(claimBody.apiKey, 'fdl_free_existing123');
  assert.equal(claimBody.tier, 'starter');

  // Verify $49 link maps to pro (2,000/min, 10M/mo) and $15 topup adds +5M bonusRequests
  const proPayload = JSON.stringify({
    type: 'checkout.session.completed',
    data: {
      object: {
        id: 'cs_live_pro49',
        payment_link: 'plink_1UjEZC4dJ86lxlLdZAzXDOAs',
        customer: 'cus_test999',
        customer_details: { email: 'dev@example.com' },
        amount_total: 4900,
      },
    },
  });
  const proRes = await handleStripeWebhook(
    new Request('https://favicondl.com/api/stripe-webhook', {
      method: 'POST',
      headers: { 'stripe-signature': await signPayload(proPayload, secret, nowSec) },
      body: proPayload,
    }),
    env,
    { nowSec },
  );
  assert.equal(proRes.status, 200);
  const proKey = await kv.get('key:fdl_free_existing123', 'json');
  assert.equal(proKey.tier, 'pro');
  assert.equal(proKey.rateLimitPerMinute, 2000);
  assert.equal(proKey.monthlyCap, 10000000);

  const topupPayload = JSON.stringify({
    type: 'checkout.session.completed',
    data: {
      object: {
        id: 'cs_live_topup15',
        customer: 'cus_test999',
        customer_details: { email: 'dev@example.com' },
        amount_total: 1500,
      },
    },
  });
  const topupRes = await handleStripeWebhook(
    new Request('https://favicondl.com/api/stripe-webhook', {
      method: 'POST',
      headers: { 'stripe-signature': await signPayload(topupPayload, secret, nowSec) },
      body: topupPayload,
    }),
    env,
    { nowSec },
  );
  assert.equal(topupRes.status, 200);
  const topupKey = await kv.get('key:fdl_free_existing123', 'json');
  assert.equal(topupKey.bonusRequests, 5000000);
  assert.equal(topupKey.tier, 'pro');

  const cancelPayload = JSON.stringify({
    type: 'customer.subscription.deleted',
    data: { object: { customer: 'cus_test999' } },
  });
  const sig2 = await signPayload(cancelPayload, secret, nowSec);
  const res2 = await handleStripeWebhook(
    new Request('https://favicondl.com/api/stripe-webhook', {
      method: 'POST',
      headers: { 'stripe-signature': sig2 },
      body: cancelPayload,
    }),
    env,
    { nowSec },
  );
  assert.equal(res2.status, 200);
  const downgradedKey = await kv.get('key:fdl_free_existing123', 'json');
  assert.equal(downgradedKey.tier, 'free');
  assert.equal(downgradedKey.rateLimitPerMinute, 300);
  assert.equal(downgradedKey.monthlyCap, 200000);
  assert.equal(kv.options.get('session:cs_live_test123')?.expirationTtl, 604800);
  assert.equal(body1.emailed, false);
});

test('Stripe webhook sends key email via Resend when RESEND_API_KEY is configured', async () => {
  const kv = createMemoryKv();
  const secret = 'whsec_test_resend';
  const env = { API_KEYS: kv, STRIPE_WEBHOOK_SECRET: secret, RESEND_API_KEY: 're_test_123' };
  const nowSec = 1796460000;
  const sentEmails = [];

  const checkoutPayload = JSON.stringify({
    type: 'checkout.session.completed',
    data: {
      object: {
        id: 'cs_live_resend123',
        payment_link: 'plink_1UjEVo4dJ86lxlLd14j0GuQo',
        customer: 'cus_resend',
        customer_details: { email: 'buyer@example.com' },
        amount_total: 1900,
      },
    },
  });

  const sig = await signPayload(checkoutPayload, secret, nowSec);
  const res = await handleStripeWebhook(
    new Request('https://favicondl.com/api/stripe-webhook', {
      method: 'POST',
      headers: { 'stripe-signature': sig },
      body: checkoutPayload,
    }),
    env,
    {
      nowSec,
      fetch: async (url, init) => {
        sentEmails.push({ url, headers: init.headers, body: JSON.parse(init.body) });
        return new Response(JSON.stringify({ id: 'email_123' }), { status: 200 });
      },
    },
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.emailed, true);
  assert.equal(sentEmails.length, 1);
  assert.equal(sentEmails[0].url, 'https://api.resend.com/emails');
  assert.deepEqual(sentEmails[0].body.to, ['buyer@example.com']);
  assert.match(sentEmails[0].body.text, /fdl_live_/);
});

test('handleKeyRecovery returns key for valid sessionId and never leaks key by email alone', async () => {
  const kv = createMemoryKv();
  await kv.put('email:lost@example.com', JSON.stringify({ key: 'fdl_live_secretkey', tier: 'pro' }));
  await kv.put('key:fdl_live_secretkey', JSON.stringify({
    key: 'fdl_live_secretkey',
    email: 'lost@example.com',
    tier: 'pro',
    rateLimitPerMinute: 2000,
  }));
  await kv.put('session:cs_live_recover123', JSON.stringify({
    apiKey: 'fdl_live_secretkey',
    tier: 'pro',
    rateLimit: '2,000 requests / minute',
  }));

  const sessionHit = await handleKeyRecovery(
    new Request('https://favicondl.com/api/keys/recover', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionId: 'cs_live_recover123' }),
    }),
    { API_KEYS: kv },
  );
  assert.equal(sessionHit.status, 200);
  const sessionBody = await sessionHit.json();
  assert.equal(sessionBody.apiKey, 'fdl_live_secretkey');

  const sessionMiss = await handleKeyRecovery(
    new Request('https://favicondl.com/api/keys/recover', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionId: 'cs_missing' }),
    }),
    { API_KEYS: kv },
  );
  assert.equal(sessionMiss.status, 404);

  const emailedCalls = [];
  const emailWithResend = await handleKeyRecovery(
    new Request('https://favicondl.com/api/keys/recover', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'lost@example.com' }),
    }),
    { API_KEYS: kv, RESEND_API_KEY: 're_test_123' },
    null,
    {
      fetch: async (url, init) => {
        emailedCalls.push(JSON.parse(init.body));
        return new Response(JSON.stringify({ id: 'email_recover' }), { status: 200 });
      },
    },
  );
  assert.equal(emailWithResend.status, 200);
  const resendBody = await emailWithResend.json();
  assert.equal(resendBody.emailed, true);
  assert.equal(resendBody.apiKey, undefined);
  assert.equal(emailedCalls.length, 1);
  assert.match(emailedCalls[0].text, /fdl_live_secretkey/);

  const emailNoResend = await handleKeyRecovery(
    new Request('https://favicondl.com/api/keys/recover', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'lost@example.com' }),
    }),
    { API_KEYS: kv },
  );
  assert.equal(emailNoResend.status, 200);
  const noResendBody = await emailNoResend.json();
  assert.equal(noResendBody.emailed, false);
  assert.equal(noResendBody.apiKey, undefined);
  assert.match(noResendBody.mailtoUrl, /mailto:sweeyeah%40gmail\.com|mailto:sweeyeah@gmail\.com/);
});

test('Cloudflare Email Sending binding sends branded HTML + text email for checkout and recovery', async () => {
  const kv = createMemoryKv();
  const secret = 'whsec_test_cf_email';
  const sentMessages = [];
  const env = {
    API_KEYS: kv,
    STRIPE_WEBHOOK_SECRET: secret,
    EMAIL: {
      async send(msg) {
        sentMessages.push(msg);
        return { messageId: 'cf_msg_123' };
      },
    },
  };
  const nowSec = 1796460000;

  const checkoutPayload = JSON.stringify({
    type: 'checkout.session.completed',
    data: {
      object: {
        id: 'cs_live_cfemail123',
        payment_link: 'plink_1UjEVo4dJ86lxlLd14j0GuQo',
        customer: 'cus_cfemail',
        customer_details: { email: 'cfbuyer@example.com' },
        amount_total: 1900,
      },
    },
  });

  const sig = await signPayload(checkoutPayload, secret, nowSec);
  const webhookRes = await handleStripeWebhook(
    new Request('https://favicondl.com/api/stripe-webhook', {
      method: 'POST',
      headers: { 'stripe-signature': sig },
      body: checkoutPayload,
    }),
    env,
    { nowSec },
  );
  assert.equal(webhookRes.status, 200);
  const webhookBody = await webhookRes.json();
  assert.equal(webhookBody.emailed, true);
  assert.equal(sentMessages.length, 1);
  assert.equal(sentMessages[0].from.email, 'hello@favicondl.com');
  assert.equal(sentMessages[0].from.name, 'FaviconDL');
  assert.equal(sentMessages[0].replyTo.email, 'sweeyeah@gmail.com');
  assert.equal(sentMessages[0].to, 'cfbuyer@example.com');
  assert.match(sentMessages[0].html, /https:\/\/favicondl\.com\/favicons\/android-chrome-192x192\.png/);
  assert.match(sentMessages[0].html, /fdl_live_/);

  const recRes = await handleKeyRecovery(
    new Request('https://favicondl.com/api/keys/recover', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'cfbuyer@example.com' }),
    }),
    env,
  );
  assert.equal(recRes.status, 200);
  const recBody = await recRes.json();
  assert.equal(recBody.emailed, true);
  assert.equal(recBody.apiKey, undefined);
  assert.equal(sentMessages.length, 2);
  assert.match(sentMessages[1].subject, /Recovery/);
});

test('AUTH_LIMITER enforces 429 on signup and recovery endpoints', async () => {
  const kv = createMemoryKv();
  const blockedLimiter = { async limit() { return { success: false }; } };
  const env = { API_KEYS: kv, AUTH_LIMITER: blockedLimiter };

  const signupRes = await handleKeySignup(
    new Request('https://favicondl.com/api/keys', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '1.2.3.4' },
      body: JSON.stringify({ email: 'spam@example.com' }),
    }),
    env,
  );
  assert.equal(signupRes.status, 429);

  const recRes = await handleKeyRecovery(
    new Request('https://favicondl.com/api/keys/recover', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '1.2.3.4' },
      body: JSON.stringify({ email: 'spam@example.com' }),
    }),
    env,
  );
  assert.equal(recRes.status, 429);
});

test('handleKeyRecovery skips duplicate emails during 10-minute cooldown and sendKeyEmail honors daily fuse', async () => {
  const kv = createMemoryKv();
  const sentMessages = [];
  const env = {
    API_KEYS: kv,
    EMAIL: {
      async send(msg) {
        sentMessages.push(msg);
        return { messageId: `msg_${sentMessages.length}` };
      },
    },
  };

  await kv.put('email:cool@example.com', JSON.stringify({ key: 'fdl_free_cool123', tier: 'free' }));
  await kv.put('key:fdl_free_cool123', JSON.stringify({ key: 'fdl_free_cool123', tier: 'free', rateLimitPerMinute: 300 }));

  const first = await handleKeyRecovery(
    new Request('https://favicondl.com/api/keys/recover', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'cool@example.com' }),
    }),
    env,
  );
  assert.equal(first.status, 200);
  assert.equal(sentMessages.length, 1);
  assert.equal(kv.options.get('recover_cd:cool@example.com')?.expirationTtl, 600);

  const second = await handleKeyRecovery(
    new Request('https://favicondl.com/api/keys/recover', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'cool@example.com' }),
    }),
    env,
  );
  assert.equal(second.status, 200);
  const secondBody = await second.json();
  assert.equal(secondBody.emailed, true);
  assert.equal(sentMessages.length, 1);

  const day = new Date(1796460000000).toISOString().slice(0, 10);
  await kv.put(`email_daily:${day}`, '100');

  const freeCapped = await sendKeyEmail(
    env,
    { to: 'free@example.com', apiKey: 'fdl_free_cap', tier: 'free', isRecovery: false },
    { nowMs: 1796460000000 },
  );
  assert.equal(freeCapped.sent, false);
  assert.equal(freeCapped.capped, true);
  assert.equal(sentMessages.length, 1);

  const paidAllowed = await sendKeyEmail(
    env,
    { to: 'pro@example.com', apiKey: 'fdl_live_procap', tier: 'pro', isRecovery: false },
    { nowMs: 1796460000000 },
  );
  assert.equal(paidAllowed.sent, true);
  assert.equal(sentMessages.length, 2);
});
