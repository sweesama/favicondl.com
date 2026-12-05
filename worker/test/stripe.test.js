import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyStripeSignature, handleStripeWebhook, handleKeyClaim } from '../src/stripe.js';

function createMemoryKv() {
  const map = new Map();
  return {
    map,
    async get(key, type) {
      const val = map.get(key);
      if (val === undefined) return null;
      return type === 'json' ? JSON.parse(val) : val;
    },
    async put(key, value) {
      map.set(key, String(value));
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
  assert.equal(body1.tier, 'pro');

  const upgradedKey = await kv.get('key:fdl_free_existing123', 'json');
  assert.equal(upgradedKey.tier, 'pro');
  assert.equal(upgradedKey.rateLimitPerMinute, 2000);

  const claimRes = await handleKeyClaim(
    new Request('https://favicondl.com/api/keys/claim?session_id=cs_live_test123'),
    env,
    new URL('https://favicondl.com/api/keys/claim?session_id=cs_live_test123'),
  );
  assert.equal(claimRes.status, 200);
  const claimBody = await claimRes.json();
  assert.equal(claimBody.apiKey, 'fdl_free_existing123');
  assert.equal(claimBody.tier, 'pro');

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
});
