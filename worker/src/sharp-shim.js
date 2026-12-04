/**
 * Minimal stand-in for the subset of `sharp` that api/_lib/resize.js uses,
 * so the shared Vercel code runs unchanged inside Cloudflare Workers.
 *
 *   sharp(input, { raw?, density?, limitInputPixels? })
 *     .rotate()
 *     .resize(w, h, { fit: 'contain', background: transparent, ... })
 *     .png({...})
 *     .toBuffer({ resolveWithObject: true })  ->  { data: Buffer, info: { width, height } }
 *
 * Raster decoding, Lanczos3 resampling and PNG encoding use Photon (WASM);
 * SVG rasterization uses resvg (WASM). Resampling is done on premultiplied
 * alpha (like libvips) so transparent edges do not get dark fringes.
 * wrangler.jsonc aliases `sharp` to this file; Node tests import it directly.
 */
import { PhotonImage, SamplingFilter, resize as photonResize } from '@cf-wasm/photon';
import { Resvg } from '@cf-wasm/resvg';

// Workers have 128 MB per isolate. A 2048x2048 RGBA frame is 16 MB and we
// hold a few copies, so stay well below sharp's 4096x4096 default.
export const MAX_INPUT_PIXELS = 2048 * 2048;

function toBytes(input) {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  if (typeof input === 'string') return new TextEncoder().encode(input);
  throw new TypeError('Unsupported input');
}

function looksLikeSvg(bytes) {
  const head = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, Math.min(bytes.length, 4096)));
  return /<svg[\s>]/i.test(head);
}

function checkPixels(width, height) {
  if (!(width > 0 && height > 0)) throw new Error('Image has no size');
  if (width * height > MAX_INPUT_PIXELS) throw new Error('Input image exceeds pixel limit');
}

function decodeRaster(bytes) {
  const img = PhotonImage.new_from_byteslice(bytes);
  try {
    const width = img.get_width();
    const height = img.get_height();
    checkPixels(width, height);
    return { pixels: img.get_raw_pixels(), width, height };
  } finally {
    img.free();
  }
}

async function decodeSvg(bytes, target) {
  const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  // Read the intrinsic size first so the longest side renders at `target`.
  const probe = await Resvg.async(text);
  const w = probe.width;
  const h = probe.height;
  probe.free();
  const resvg = await Resvg.async(text, {
    fitTo: { mode: w >= h ? 'width' : 'height', value: target },
    background: 'rgba(0,0,0,0)',
    font: { loadSystemFonts: false },
  });
  try {
    const rendered = resvg.render();
    const png = rendered.asPng();
    rendered.free();
    return decodeRaster(png);
  } finally {
    resvg.free();
  }
}

function premultiply(px) {
  const out = new Uint8Array(px.length);
  for (let i = 0; i < px.length; i += 4) {
    const a = px[i + 3];
    out[i] = (px[i] * a + 127) / 255;
    out[i + 1] = (px[i + 1] * a + 127) / 255;
    out[i + 2] = (px[i + 2] * a + 127) / 255;
    out[i + 3] = a;
  }
  return out;
}

function unpremultiply(px) {
  for (let i = 0; i < px.length; i += 4) {
    const a = px[i + 3];
    if (a === 0) {
      px[i] = 0;
      px[i + 1] = 0;
      px[i + 2] = 0;
      continue;
    }
    if (a === 255) continue;
    // Lanczos can ring a colour slightly above its alpha; clamp before dividing.
    px[i] = Math.min(255, Math.round((Math.min(px[i], a) * 255) / a));
    px[i + 1] = Math.min(255, Math.round((Math.min(px[i + 1], a) * 255) / a));
    px[i + 2] = Math.min(255, Math.round((Math.min(px[i + 2], a) * 255) / a));
  }
  return px;
}

function resample(pixels, width, height, nw, nh) {
  if (nw === width && nh === height) return pixels;
  const src = new PhotonImage(premultiply(pixels), width, height);
  let dst;
  try {
    dst = photonResize(src, nw, nh, SamplingFilter.Lanczos3);
    return unpremultiply(dst.get_raw_pixels());
  } finally {
    src.free();
    if (dst) dst.free();
  }
}

/** fit: 'contain' on a transparent canvas, centred like sharp's default gravity. */
function contain(pixels, width, height, W, H) {
  const scale = Math.min(W / width, H / height);
  const nw = Math.max(1, Math.min(W, Math.round(width * scale)));
  const nh = Math.max(1, Math.min(H, Math.round(height * scale)));
  const scaled = resample(pixels, width, height, nw, nh);
  if (nw === W && nh === H) return scaled;
  const out = new Uint8Array(W * H * 4);
  const left = Math.floor((W - nw) / 2);
  const top = Math.floor((H - nh) / 2);
  for (let y = 0; y < nh; y++) {
    out.set(scaled.subarray(y * nw * 4, (y + 1) * nw * 4), ((top + y) * W + left) * 4);
  }
  return out;
}

function encodePng(pixels, width, height) {
  const img = new PhotonImage(pixels, width, height);
  try {
    return img.get_bytes();
  } finally {
    img.free();
  }
}

const toBuffer = (bytes) => (typeof Buffer !== 'undefined' ? Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength) : bytes);

class Pipeline {
  constructor(input, options) {
    this.input = input;
    this.options = options || {};
    this.width = null;
    this.height = null;
  }

  // EXIF orientation is not applied; favicons essentially never carry it.
  rotate() {
    return this;
  }

  resize(width, height) {
    this.width = width;
    this.height = height ?? width;
    return this;
  }

  png() {
    return this;
  }

  async toBuffer(opts) {
    const W = this.width;
    const H = this.height;
    if (!(W > 0 && H > 0)) throw new Error('resize() is required');

    let decoded;
    const raw = this.options.raw;
    if (raw) {
      checkPixels(raw.width, raw.height);
      decoded = { pixels: toBytes(this.input), width: raw.width, height: raw.height };
    } else {
      const bytes = toBytes(this.input);
      decoded = looksLikeSvg(bytes) ? await decodeSvg(bytes, Math.max(W, H)) : decodeRaster(bytes);
    }

    const pixels = contain(decoded.pixels, decoded.width, decoded.height, W, H);
    const data = toBuffer(encodePng(pixels, W, H));
    if (opts && opts.resolveWithObject) {
      return { data, info: { format: 'png', width: W, height: H, channels: 4, size: data.length } };
    }
    return data;
  }
}

export default function sharp(input, options) {
  return new Pipeline(input, options);
}
