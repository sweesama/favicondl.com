import test from 'node:test';
import assert from 'node:assert/strict';
import { FaviconDL, FaviconDLError } from './index.js';

function createMockFetch(handler) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    return handler(url, init);
  };
  return { fn, calls };
}

test('getFaviconUrl builds clean encoded /api/extract URLs', () => {
  const client = new FaviconDL({ baseUrl: 'https://favicondl.com/' });
  assert.equal(
    client.getFaviconUrl('stripe.com', { size: 128 }),
    'https://favicondl.com/api/extract?url=stripe.com&size=128'
  );
  assert.equal(
    client.getFaviconUrl('https://linear.app', { size: 64, format: 'json' }),
    'https://favicondl.com/api/extract?url=https%3A%2F%2Flinear.app&size=64&format=json'
  );
});

test('getBrandKit sends GET request with x-api-key and parses Brand Kit JSON', async () => {
  const sample = { ok: true, domain: 'stripe.com', themeColor: '#635bff' };
  const mock = createMockFetch(async () => ({
    ok: true,
    status: 200,
    text: async () => JSON.stringify(sample),
  }));

  const client = new FaviconDL({ apiKey: 'fdk_test_123', fetch: mock.fn });
  const result = await client.getBrandKit('stripe.com', { size: 128 });

  assert.deepEqual(result, sample);
  assert.equal(mock.calls.length, 1);
  assert.equal(mock.calls[0].url, 'https://favicondl.com/api/brand?url=stripe.com&size=128');
  assert.equal(mock.calls[0].init.headers.get('x-api-key'), 'fdk_test_123');
});

test('getBatch validates inputs and sends POST { urls, mode, size } with or without apiKey', async () => {
  const mock = createMockFetch(async () => ({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({ ok: true, results: [] }),
  }));

  const anonClient = new FaviconDL({ fetch: mock.fn });
  await assert.rejects(() => anonClient.getBatch([]), TypeError);
  const anonRes = await anonClient.getBatch(['stripe.com']);
  assert.equal(anonRes.ok, true);
  assert.equal(mock.calls[0].url, 'https://favicondl.com/api/batch');
  assert.equal(mock.calls[0].init.method, 'POST');
  assert.deepEqual(JSON.parse(mock.calls[0].init.body), {
    urls: ['stripe.com'],
    mode: 'brand',
  });

  const proClient = new FaviconDL({ apiKey: 'fdk_pro_456', fetch: mock.fn });
  const proRes = await proClient.getBatch(['stripe.com', 'vercel.com'], { mode: 'favicon', size: 64 });
  assert.equal(proRes.ok, true);
  assert.equal(mock.calls[1].init.headers.get('x-api-key'), 'fdk_pro_456');
  assert.deepEqual(JSON.parse(mock.calls[1].init.body), {
    urls: ['stripe.com', 'vercel.com'],
    mode: 'favicon',
    size: 64,
  });
});

test('throws FaviconDLError with status and body on non-2xx responses', async () => {
  const mock = createMockFetch(async () => ({
    ok: false,
    status: 429,
    text: async () => JSON.stringify({ error: 'Rate limit exceeded' }),
  }));

  const client = new FaviconDL({ fetch: mock.fn });
  await assert.rejects(
    () => client.getFavicon('stripe.com'),
    (err) => err instanceof FaviconDLError && err.status === 429 && err.message === 'Rate limit exceeded'
  );
});
