import test from 'node:test';
import assert from 'node:assert/strict';
import { handleBatchRequest, maxBatchSizeForTier } from '../src/batch.js';

test('maxBatchSizeForTier enforces tier caps', () => {
  assert.equal(maxBatchSizeForTier('anon'), 3);
  assert.equal(maxBatchSizeForTier('free'), 10);
  assert.equal(maxBatchSizeForTier('starter'), 15);
  assert.equal(maxBatchSizeForTier('pro'), 25);
  assert.equal(maxBatchSizeForTier('scale'), 50);
  assert.equal(maxBatchSizeForTier('enterprise'), 50);
});

test('POST /api/batch rejects >3 URLs for anon and processes valid batches cleanly', async () => {
  const tooManyReq = new Request('https://favicondl.com/api/batch', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      urls: Array.from({ length: 4 }, (_, i) => `site${i}.example`),
    }),
  });
  const tooManyRes = await handleBatchRequest(tooManyReq, {}, new URL(tooManyReq.url), 'anon');
  assert.equal(tooManyRes.status, 403);
  const tooManyBody = await tooManyRes.json();
  assert.equal(tooManyBody.maxUrls, 3);
  assert.match(tooManyBody.upgrade, /pricing#free-key-form/);

  const freeReq = new Request('https://favicondl.com/api/batch', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      urls: Array.from({ length: 4 }, (_, i) => `site${i}.example`),
      mode: 'brand',
    }),
  });
  const freeRes = await handleBatchRequest(freeReq, {}, new URL(freeReq.url), 'free', {
    extractBrand: async (domain) => ({ ok: true, domain }),
  });
  assert.equal(freeRes.status, 200);
  const freeBody = await freeRes.json();
  assert.equal(freeBody.maxUrls, 10);
  assert.equal(freeBody.count, 4);

  const validReq = new Request('https://favicondl.com/api/batch', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ urls: ['github.com', 'stripe.com'], mode: 'brand', size: 128 }),
  });
  const validRes = await handleBatchRequest(validReq, {}, new URL(validReq.url), 'pro', {
    extractBrand: async (domain) => ({ ok: true, domain, title: domain.toUpperCase() }),
  });
  assert.equal(validRes.status, 200);
  const validBody = await validRes.json();
  assert.equal(validBody.ok, true);
  assert.equal(validBody.maxUrls, 25);
  assert.equal(validBody.count, 2);
  assert.equal(validBody.results[0].domain, 'github.com');
  assert.equal(validBody.results[1].title, 'STRIPE.COM');
});
