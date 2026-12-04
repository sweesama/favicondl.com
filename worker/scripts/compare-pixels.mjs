// Pixel comparison of resized proxy output: candidate vs production.
//   node scripts/compare-pixels.mjs http://127.0.0.1:8787
import { createRequire } from 'node:module';
const sharp = createRequire(new URL('../../package.json', import.meta.url))('sharp');

const candidate = process.argv[2] || 'http://127.0.0.1:8787';
const reference = process.argv[3] || 'https://favicondl.com';
const cases = [
  ['https://github.com/favicon.ico', 64],
  ['https://github.com/favicon.ico', 16],
  ['https://www.google.com/favicon.ico', 128],
  ['https://github.githubassets.com/favicons/favicon.svg', 48],
  ['https://www.wikipedia.org/static/favicon/wikipedia.ico', 32],
  ['https://www.apple.com/favicon.ico', 256],
  ['https://www.youtube.com/s/desktop/favicon.ico', 64],
  ['https://abs.twimg.com/favicons/raw/twitter-2.png', 32],
];

async function raw(base, url, size) {
  const res = await fetch(`${base}/api/proxy?url=${encodeURIComponent(url)}&size=${size}`);
  if (res.status !== 200) return { status: res.status };
  const buf = Buffer.from(await res.arrayBuffer());
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { status: 200, data, w: info.width, h: info.height, bytes: buf.length };
}

for (const [url, size] of cases) {
  const [a, b] = await Promise.all([raw(candidate, url, size), raw(reference, url, size)]);
  if (a.status !== 200 || b.status !== 200) {
    console.log(`${size}px ${url}: status candidate=${a.status} production=${b.status}`);
    continue;
  }
  let sum = 0;
  let max = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    const aa = a.data[i + 3];
    const ba = b.data[i + 3];
    for (let c = 0; c < 3; c++) {
      const d = Math.abs((a.data[i + c] * aa) / 255 - (b.data[i + c] * ba) / 255);
      sum += d;
      if (d > max) max = d;
    }
    sum += Math.abs(aa - ba);
  }
  console.log(`${size}px ${url}: ${a.w}x${a.h} vs ${b.w}x${b.h}, mean diff ${(sum / a.data.length).toFixed(2)}/255, max ${max.toFixed(0)}, bytes ${a.bytes} vs ${b.bytes}`);
}
