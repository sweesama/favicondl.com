import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hashKeyForRateLimit,
  buildRateLimitKey,
  enforceTieredRateLimit,
} from '../src/ratelimit.js';

test('authenticated keys bucket by keyHash across changing IPs and isolate keys behind shared NAT IP', async () => {
  const hashA = await hashKeyForRateLimit('fdl_pro_alpha');
  const hashB = await hashKeyForRateLimit('fdl_pro_beta');
  assert.ok(hashA && hashA.length >= 16);
  assert.notEqual(hashA, hashB);

  const keyIp1 = buildRateLimitKey('pro', '198.51.100.1', hashA);
  const keyIp2 = buildRateLimitKey('pro', '198.51.100.99', hashA);
  assert.equal(keyIp1, `pro:key:${hashA}`);
  assert.equal(keyIp1, keyIp2);

  const sharedNatA = buildRateLimitKey('pro', '203.0.113.10', hashA);
  const sharedNatB = buildRateLimitKey('pro', '203.0.113.10', hashB);
  assert.notEqual(sharedNatA, sharedNatB);

  const anonIp = buildRateLimitKey('anon', '203.0.113.10', null);
  assert.equal(anonIp, 'anon:ip:203.0.113.10');
});

test('enforceTieredRateLimit routes tiers to their dedicated limiters and returns 429 JSON on reject', async () => {
  const recorded = [];
  const makeLimiter = (name, allow = true) => ({
    async limit({ key }) {
      recorded.push({ name, key });
      return { success: allow };
    },
  });

  const env = {
    API_LIMITER: makeLimiter('free', true),
    ANON_API_LIMITER: makeLimiter('anon', false),
    STARTER_API_LIMITER: makeLimiter('starter', true),
    PRO_API_LIMITER: makeLimiter('pro', true),
    SCALE_API_LIMITER: makeLimiter('scale', true),
    ENTERPRISE_API_LIMITER: makeLimiter('enterprise', true),
  };

  const url = new URL('https://favicondl.com/api/extract?url=github.com');
  const hash = await hashKeyForRateLimit('fdl_scale_1');

  const starterRes = await enforceTieredRateLimit(
    new Request(url, { headers: { 'cf-connecting-ip': '192.0.2.5' } }),
    env,
    url,
    'starter',
    hash,
  );
  assert.equal(starterRes, null);
  assert.deepEqual(recorded.at(-1), { name: 'starter', key: `starter:key:${hash}` });

  const enterpriseRes = await enforceTieredRateLimit(
    new Request(url, { headers: { 'cf-connecting-ip': '192.0.2.5' } }),
    env,
    url,
    'enterprise',
    hash,
  );
  assert.equal(enterpriseRes, null);
  assert.deepEqual(recorded.at(-1), { name: 'enterprise', key: `enterprise:key:${hash}` });

  const scaleRes = await enforceTieredRateLimit(
    new Request(url, { headers: { 'cf-connecting-ip': '192.0.2.5' } }),
    env,
    url,
    'scale',
    hash,
  );
  assert.equal(scaleRes, null);
  assert.deepEqual(recorded.at(-1), { name: 'scale', key: `scale:key:${hash}` });

  const proRes = await enforceTieredRateLimit(
    new Request(url, { headers: { 'cf-connecting-ip': '192.0.2.5' } }),
    env,
    url,
    'pro',
    hash,
  );
  assert.equal(proRes, null);
  assert.deepEqual(recorded.at(-1), { name: 'pro', key: `pro:key:${hash}` });

  const anonRes = await enforceTieredRateLimit(
    new Request(url, { headers: { 'cf-connecting-ip': '192.0.2.9' } }),
    env,
    url,
    'anon',
    null,
  );
  assert.ok(anonRes instanceof Response);
  assert.equal(anonRes.status, 429);
  assert.deepEqual(recorded.at(-1), { name: 'anon', key: 'anon:ip:192.0.2.9' });
  const body = await anonRes.json();
  assert.equal(body.ok, false);
  assert.equal(body.pricingUrl, 'https://favicondl.com/pricing');
});
