// Compares the WASM sharp stand-in (src/sharp-shim.js) with real sharp on the
// inputs api/_lib/resize.js actually feeds it. Run from worker/: npm test
// (needs the repo root's `npm install` so ../node_modules/sharp exists).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import shim, { MAX_INPUT_PIXELS } from '../src/sharp-shim.js';

const requireRoot = createRequire(new URL('../../package.json', import.meta.url));
const sharp = requireRoot('sharp');

async function rawOf(png) {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

// Mean absolute difference over premultiplied RGBA (ignores colour where alpha is 0).
function meanDiff(a, b) {
  assert.equal(a.data.length, b.data.length);
  let sum = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    const aa = a.data[i + 3];
    const ba = b.data[i + 3];
    for (let c = 0; c < 3; c++) sum += Math.abs((a.data[i + c] * aa) / 255 - (b.data[i + c] * ba) / 255);
    sum += Math.abs(aa - ba);
  }
  return sum / a.data.length;
}

async function compare(input, size, options, tolerance) {
  const expected = await sharp(input, options)
    .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 }, kernel: 'lanczos2' })
    .png()
    .toBuffer();
  const { data, info } = await shim(input, options)
    .rotate()
    .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png({ compressionLevel: 6, effort: 2 })
    .toBuffer({ resolveWithObject: true });
  assert.equal(info.width, size);
  assert.equal(info.height, size);
  assert.ok(Buffer.isBuffer(data));
  assert.deepEqual([...data.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
  const got = await rawOf(data);
  assert.equal(got.width, size);
  assert.equal(got.height, size);
  const diff = meanDiff(got, await rawOf(expected));
  assert.ok(diff <= tolerance, `mean diff ${diff.toFixed(2)} > ${tolerance}`);
  return got;
}

function gradient(width, height, alpha = () => 255) {
  const px = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      px[i] = Math.round((x / (width - 1)) * 255);
      px[i + 1] = Math.round((y / (height - 1)) * 255);
      px[i + 2] = 128;
      px[i + 3] = alpha(x, y);
    }
  }
  return px;
}

const circleAlpha = (w, h) => (x, y) => (Math.hypot(x - w / 2, y - h / 2) < Math.min(w, h) / 2.2 ? 255 : 0);

test('opaque PNG: downscale and upscale match sharp', async () => {
  const png = await sharp(gradient(64, 64), { raw: { width: 64, height: 64, channels: 4 } }).png().toBuffer();
  await compare(png, 32, {}, 3);
  await compare(png, 128, {}, 3);
});

test('transparent non-square PNG is centred on a transparent square', async () => {
  const png = await sharp(gradient(100, 60, circleAlpha(100, 60)), { raw: { width: 100, height: 60, channels: 4 } })
    .png()
    .toBuffer();
  const got = await compare(png, 64, {}, 4);
  assert.equal(got.data[3], 0, 'top-left corner stays transparent');
  assert.equal(got.data[got.data.length - 1], 0, 'bottom-right corner stays transparent');
});

test('JPEG, GIF and WebP inputs decode', async () => {
  const base = sharp(gradient(48, 48), { raw: { width: 48, height: 48, channels: 4 } });
  await compare(await base.clone().jpeg({ quality: 95 }).toBuffer(), 16, {}, 4);
  await compare(await base.clone().gif().toBuffer(), 32, {}, 12);
  await compare(await base.clone().webp({ lossless: true }).toBuffer(), 32, {}, 3);
});

test('raw RGBA input (decoded ICO frames) is resized', async () => {
  // Downscale matches closely. On upscale libvips ignores the kernel option
  // and uses its own interpolator, so a hard-edged 16px icon differs by a
  // fraction of a pixel along the edge; 10/255 allows that and nothing more.
  const big = gradient(64, 64, circleAlpha(64, 64));
  await compare(big, 16, { raw: { width: 64, height: 64, channels: 4 } }, 4);
  const small = gradient(16, 16, circleAlpha(16, 16));
  await compare(small, 32, { raw: { width: 16, height: 16, channels: 4 } }, 10);
});

test('SVG is rasterized at the target size', async () => {
  const svg = Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 16"><rect width="32" height="16" rx="4" fill="#1e90ff"/><circle cx="16" cy="8" r="5" fill="#fff"/></svg>'
  );
  const got = await compare(svg, 64, { density: 288 }, 8);
  assert.equal(got.data[3], 0, 'letterbox area above the wide SVG is transparent');
});

test('oversized inputs are refused before decoding', async () => {
  const side = Math.ceil(Math.sqrt(MAX_INPUT_PIXELS)) + 1;
  await assert.rejects(
    shim(Buffer.alloc(16), { raw: { width: side, height: side, channels: 4 } }).resize(32, 32).png().toBuffer(),
    /pixel limit/
  );
  const bigPng = await sharp({
    create: { width: 3000, height: 3000, channels: 4, background: { r: 30, g: 144, b: 255, alpha: 1 } },
  })
    .png()
    .toBuffer();
  await assert.rejects(shim(bigPng).resize(64, 64).png().toBuffer(), /pixel limit/);
});

test('2000x2000 PNG (e.g. nfl.com) resizes to 64x64', async () => {
  const png2k = await sharp({
    create: { width: 2000, height: 2000, channels: 4, background: { r: 20, g: 120, b: 220, alpha: 1 } },
  })
    .png()
    .toBuffer();
  const { data, info } = await shim(png2k).resize(64, 64).png().toBuffer({ resolveWithObject: true });
  assert.equal(info.width, 64);
  assert.equal(info.height, 64);
  assert.deepEqual([...data.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
});
