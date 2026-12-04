// Compares a candidate deployment with production, request by request.
//   node scripts/compare.mjs http://127.0.0.1:8787 [https://favicondl.com]
// Checks status, redirect target, content type, body hash (static files) or
// key fields (API JSON / image size). Exit code 1 if anything differs.
import { createHash } from 'node:crypto';

const candidate = process.argv[2] || 'http://127.0.0.1:8787';
const reference = process.argv[3] || 'https://favicondl.com';

const STATIC = [
  '/', '/index.html', '/zh', '/zh/', '/ja/', '/ko/', '/es/',
  '/blog/', '/zh/blog/', '/ja/blog', '/es/blog/',
  '/tools.html', '/documentation.html', '/privacy.html', '/bulk-favicon-downloader.html', '/favicon-embed.html',
  '/favicon-checker', '/favicon-checker.html', '/favicon-checker/', '/svg-to-favicon', '/svg-to-favicon.html',
  '/favicon/', '/favicon', '/favicon/github', '/favicon/github/', '/favicon/youtube',
  '/blog/favicon-not-showing.html', '/blog/chrome-not-showing-favicons.html', '/zh/blog/chrome-not-showing-favicons.html',
  '/es/blog/favicon-sizes-guide.html', '/es/tamanos-de-favicon.html', '/ja/blog/what-is-favicon.html',
  '/sitemap.xml', '/robots.txt', '/llms.txt', '/openapi.yaml', '/favicondl.sh', '/favicondl.ps1',
  '/favicon.ico', '/favicon.svg', '/favicons/favicon.ico', '/badges/favicons-by-favicondl.svg',
  '/main.js', '/tools.js', '/analytics.js', '/blog/blog.css',
  '/this-page-does-not-exist', '/blog/missing.html', '/api/nope',
];

const LANG = [
  { path: '/', headers: { 'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8' } },
  { path: '/', headers: { 'accept-language': 'ja-JP,ja;q=0.9' } },
  { path: '/', headers: { 'accept-language': 'zh-CN', cookie: 'preferred_lang=en' } },
  { path: '/index.html', headers: { 'accept-language': 'ko-KR' } },
];

const API = [
  '/api/extract?url=github.com&format=json',
  '/api/extract?url=github.com',
  '/api/favicon?domain=github.com',
  '/api/extract?url=wikipedia.org&size=32&format=json',
  '/api/extract?url=https://www.GitHub.com/&format=json',
  '/api/extract?format=json',
  '/api/extract?url=localhost&format=json',
  // Unencoded proxy URLs are a 308 to these canonical (encoded) forms.
  '/api/proxy?url=https://github.com/favicon.ico&size=64',
  `/api/proxy?url=${encodeURIComponent('https://github.com/favicon.ico')}`,
  `/api/proxy?url=${encodeURIComponent('https://github.com/favicon.ico')}&size=64`,
  `/api/proxy?url=${encodeURIComponent('https://www.google.com/favicon.ico')}&size=128`,
  `/api/proxy?url=${encodeURIComponent('https://github.githubassets.com/favicons/favicon.svg')}&size=48`,
  `/api/proxy?url=${encodeURIComponent('https://www.wikipedia.org/static/favicon/wikipedia.ico')}&size=32`,
  `/api/proxy?url=${encodeURIComponent('https://www.apple.com/favicon.ico')}&size=256`,
  `/api/proxy?url=${encodeURIComponent('http://169.254.169.254/latest/meta-data')}`,
  `/api/proxy?url=${encodeURIComponent('https://github.com/')}`,
];

const IMPORTANT_HEADERS = ['content-type', 'location', 'content-language', 'x-frame-options', 'x-content-type-options', 'strict-transport-security', 'access-control-allow-origin', 'x-favicon-native-size', 'x-favicon-upscaled', 'x-favicon-output-size', 'set-cookie'];

async function get(base, path, headers = {}) {
  const res = await fetch(base + path, { redirect: 'manual', headers: { 'user-agent': 'favicondl-compare/1.0', ...headers } });
  const buf = Buffer.from(await res.arrayBuffer());
  const h = {};
  for (const k of IMPORTANT_HEADERS) {
    let v = res.headers.get(k);
    if (v === null) continue;
    if (k === 'location') v = v.replace(base, '').replace(/^https?:\/\/[^/]+/, '');
    if (k === 'content-type') v = v.replace(/\s+/g, '').toLowerCase();
    if (k === 'set-cookie') v = v.split(';')[0];
    h[k] = v;
  }
  return { status: res.status, headers: h, body: buf };
}

function pngSize(buf) {
  if (buf.length > 24 && buf[0] === 0x89 && buf[1] === 0x50) return `${buf.readUInt32BE(16)}x${buf.readUInt32BE(20)}`;
  return null;
}

function apiSummary(r) {
  const ct = r.headers['content-type'] || '';
  if (ct.includes('json')) {
    try {
      const j = JSON.parse(r.body.toString('utf8'));
      return { ok: j.ok, error: j.error, source: j.source, iconUrl: j.iconUrl, width: j.width, height: j.height, size: j.size, upscaled: j.upscaled };
    } catch {
      return { json: 'invalid' };
    }
  }
  if (ct.startsWith('image/')) return { image: ct, png: pngSize(r.body), bytes: r.body.length > 0 };
  return { bytes: r.body.length };
}

let failures = 0;
function report(label, a, b, fields) {
  // Vercel sends redirects without the site headers and with a text/plain
  // body; extra security headers on our redirects are not a regression.
  const isRedirect = a.status >= 300 && a.status < 400 && a.status === b.status;
  const skip = isRedirect ? new Set(['content-type', 'content-language', 'x-frame-options', 'x-content-type-options', 'access-control-allow-origin']) : new Set();
  const diffs = [];
  for (const f of fields) {
    if (skip.has(f)) continue;
    const av = JSON.stringify(a[f]);
    const bv = JSON.stringify(b[f]);
    if (av !== bv) diffs.push(`${f}: candidate=${av} production=${bv}`);
  }
  if (diffs.length) {
    failures++;
    console.log(`DIFF  ${label}\n      ${diffs.join('\n      ')}`);
  } else {
    console.log(`ok    ${label}`);
  }
}

for (const path of STATIC) {
  const [a, b] = await Promise.all([get(candidate, path), get(reference, path)]);
  const hash = (r) => (r.status === 200 ? createHash('sha256').update(r.body.toString('latin1').replace(/\r\n/g, '\n')).digest('hex').slice(0, 12) : '-');
  report(path, { status: a.status, ...a.headers, body: hash(a) }, { status: b.status, ...b.headers, body: hash(b) }, ['status', 'location', 'content-type', 'content-language', 'x-frame-options', 'x-content-type-options', 'body']);
}

for (const { path, headers } of LANG) {
  const [a, b] = await Promise.all([get(candidate, path, headers), get(reference, path, headers)]);
  report(`${path} ${JSON.stringify(headers)}`, { status: a.status, ...a.headers }, { status: b.status, ...b.headers }, ['status', 'location', 'set-cookie']);
}

for (const path of API) {
  const [a, b] = await Promise.all([get(candidate, path), get(reference, path)]);
  report(path, { status: a.status, ...a.headers, ...apiSummary(a) }, { status: b.status, ...b.headers, ...apiSummary(b) }, [
    'status', 'location', 'content-type', 'access-control-allow-origin', 'x-favicon-native-size', 'x-favicon-upscaled', 'x-favicon-output-size',
    'ok', 'error', 'source', 'iconUrl', 'width', 'height', 'size', 'upscaled', 'png',
  ]);
}

console.log(`\n${failures} difference(s)`);
process.exit(failures ? 1 : 0);
