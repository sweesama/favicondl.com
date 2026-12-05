import { Actor } from 'apify';

await Actor.init();

const input = (await Actor.getInput()) || {};
const rawUrls = Array.isArray(input.urls) ? input.urls : [];
const urls = rawUrls.map((u) => String(u || '').trim()).filter(Boolean);

if (urls.length === 0) {
  throw new Error('Input "urls" must contain at least one domain or URL.');
}

const mode = input.mode === 'favicon' ? 'favicon' : 'brand';
const size = Number.isInteger(input.size) ? input.size : null;
const apiKey = typeof input.apiKey === 'string' && input.apiKey.trim() ? input.apiKey.trim() : null;
const concurrency = Math.max(1, Math.min(20, Number(input.concurrency) || 5));

const headers = { Accept: 'application/json' };
if (apiKey) {
  headers['X-Api-Key'] = apiKey;
}

async function fetchOne(targetUrl) {
  const endpoint = new URL(
    mode === 'brand' ? 'https://favicondl.com/api/brand' : 'https://favicondl.com/api/extract',
  );
  endpoint.searchParams.set('url', targetUrl);
  if (mode === 'favicon') endpoint.searchParams.set('format', 'json');
  if (size) endpoint.searchParams.set('size', String(size));

  const res = await fetch(endpoint.toString(), { headers });
  const body = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  return { inputUrl: targetUrl, status: res.status, ...body };
}

for (let i = 0; i < urls.length; i += concurrency) {
  const batch = urls.slice(i, i + concurrency);
  const results = await Promise.all(batch.map(fetchOne));
  await Actor.pushData(results);
}

await Actor.exit();
