const test = require('node:test');
const assert = require('node:assert/strict');
const {
  parseDomains,
  buildEmbedSnippet,
  domainToLabel,
  normalizeSize
} = require('./embed-generator.js');

test('parseDomains normalizes URLs, deduplicates, drops invalid/XSS inputs, and enforces max limit', () => {
  const input = 'https://www.Stripe.com/docs\nLINEAR.APP, invalid, <script>alert(1)</script>, stripe.com, vercel.com/';
  assert.deepEqual(parseDomains(input, 20), ['stripe.com', 'linear.app', 'vercel.com']);

  const many = Array.from({ length: 25 }, (_, i) => `site${i}.com`).join('\n');
  assert.equal(parseDomains(many, 20).length, 20);
});

test('normalizeSize snaps to supported embed sizes 32, 48, 64', () => {
  assert.equal(normalizeSize(16), 32);
  assert.equal(normalizeSize(48), 48);
  assert.equal(normalizeSize(128), 64);
});

test('buildEmbedSnippet renders Logo Wall, Link Cards, and Markdown with permanent /api/extract URLs', () => {
  const wall = buildEmbedSnippet({
    domains: ['stripe.com', 'linear.app'],
    style: 'logo-wall',
    size: 48,
    theme: 'light',
    includeAttribution: true
  });
  assert.ok(wall.includes('https://favicondl.com/api/extract?url=stripe.com&size=48'));
  assert.ok(wall.includes('https://favicondl.com/api/extract?url=linear.app&size=48'));
  assert.ok(wall.includes('https://favicondl.com/embed'));
  assert.ok(wall.includes('Icons by'));

  const cardsDarkNoAttr = buildEmbedSnippet({
    domains: ['vercel.com'],
    style: 'link-cards',
    size: 64,
    theme: 'dark',
    includeAttribution: false
  });
  assert.ok(cardsDarkNoAttr.includes('#0f172a'));
  assert.ok(cardsDarkNoAttr.includes('https://favicondl.com/api/extract?url=vercel.com&size=64'));
  assert.ok(!cardsDarkNoAttr.includes('Icons by'));

  const md = buildEmbedSnippet({
    domains: ['github.com'],
    style: 'markdown',
    size: 32,
    includeAttribution: true
  });
  assert.ok(md.includes('<a href="https://github.com"><img src="https://favicondl.com/api/extract?url=github.com&size=32"'));
  assert.ok(md.includes('https://favicondl.com/embed'));
});

test('domainToLabel formats readable brand labels cleanly', () => {
  assert.equal(domainToLabel('stripe.com'), 'Stripe');
  assert.equal(domainToLabel('linear.app'), 'Linear');
});
