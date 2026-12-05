import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeHtmlEntities, parseBrandMeta, extractBrand } from '../src/brand.js';

test('decodeHtmlEntities decodes named, decimal, and hex entities cleanly', () => {
  assert.equal(decodeHtmlEntities('Acme &amp; Co. &mdash; &#39;Fast&#39; &#x2764;'), 'Acme & Co. &mdash; \'Fast\' ❤');
  assert.equal(decodeHtmlEntities('  Hello   &quot;World&quot;  '), 'Hello "World"');
});

test('parseBrandMeta extracts title, Open Graph, theme-color, canonical, lang, and manifest', () => {
  const html = `<!doctype html>
  <html lang="en-US">
    <head>
      <title>Linear &ndash; Plan and build products</title>
      <meta name="description" content="Linear streamlines software projects &amp; roadmaps." />
      <meta property="og:site_name" content="Linear" />
      <meta name="theme-color" content="#0F1011" />
      <meta property="og:image" content="/static/og-banner.png" />
      <link rel="canonical" href="https://linear.app/" />
      <link rel="manifest" href="/site.webmanifest" />
      <!-- <meta name="theme-color" content="#FFFFFF" /> -->
    </head>
    <body></body>
  </html>`;

  const meta = parseBrandMeta(html, 'https://linear.app/features');
  assert.equal(meta.language, 'en-US');
  assert.equal(meta.title, 'Linear &ndash; Plan and build products');
  assert.equal(meta.siteName, 'Linear');
  assert.equal(meta.description, 'Linear streamlines software projects & roadmaps.');
  assert.equal(meta.themeColor, '#0F1011');
  assert.equal(meta.ogImage, 'https://linear.app/static/og-banner.png');
  assert.equal(meta.canonicalUrl, 'https://linear.app/');
  assert.equal(meta.manifestUrl, 'https://linear.app/site.webmanifest');
});

test('parseBrandMeta handles reversed attribute order and og/twitter fallbacks', () => {
  const html = `<html><head>
    <meta content="Acme Cloud" property="og:title">
    <meta content="Docs portal" name="twitter:description">
    <meta content="https://cdn.acme.test/social.jpg" name="twitter:image">
    <meta content="#2563eb" name="msapplication-TileColor">
    <meta content="Acme" name="application-name">
  </head></html>`;

  const meta = parseBrandMeta(html, 'https://acme.test/');
  assert.equal(meta.title, 'Acme Cloud');
  assert.equal(meta.siteName, 'Acme');
  assert.equal(meta.description, 'Docs portal');
  assert.equal(meta.themeColor, '#2563eb');
  assert.equal(meta.ogImage, 'https://cdn.acme.test/social.jpg');
  assert.equal(meta.canonicalUrl, null);
  assert.equal(meta.manifestUrl, null);
});

test('extractBrand integrates parseTarget, favicon, and HTML metadata', async () => {
  const bad = await extractBrand('localhost');
  assert.equal(bad.ok, false);
  assert.equal(bad.status, 400);

  const good = await extractBrand('github.com', {
    size: 128,
    proxyBase: 'https://favicondl.com/api/proxy',
    deps: {
      extractFavicon: async (_input, opts) => ({
        ok: true,
        domain: 'github.com',
        iconUrl: 'https://github.githubassets.com/favicons/favicon.svg',
        proxyUrl: `${opts.proxyBase}?url=https%3A%2F%2Fgithub.githubassets.com%2Ffavicons%2Ffavicon.svg`,
        source: 'html',
        rel: 'icon',
        format: 'svg',
        width: null,
        height: null,
        vector: true,
        pageUrl: 'https://github.com/',
        candidates: [],
      }),
      safeFetch: async (fetchUrl) => ({
        ok: true,
        status: 200,
        url: fetchUrl,
        body: Buffer.from('<html lang="en"><head><title>GitHub</title><meta name="theme-color" content="#1e2327"></head></html>'),
      }),
    },
  });

  assert.equal(good.ok, true);
  assert.equal(good.domain, 'github.com');
  assert.equal(good.title, 'GitHub');
  assert.equal(good.themeColor, '#1e2327');
  assert.equal(good.favicon.proxyUrl, 'https://favicondl.com/api/proxy?url=https%3A%2F%2Fgithub.githubassets.com%2Ffavicons%2Ffavicon.svg&size=128');
});
