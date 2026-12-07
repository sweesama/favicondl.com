export interface FaviconDLOptions {
  apiKey?: string;
  baseUrl?: string;
  fetch?: typeof globalThis.fetch;
}

export interface FaviconUrlOptions {
  size?: number;
  format?: 'json' | 'redirect';
}

export interface RequestOptions {
  size?: number;
  signal?: AbortSignal;
}

export interface BatchOptions extends RequestOptions {
  mode?: 'brand' | 'favicon';
}

export interface BrandFavicon {
  iconUrl: string;
  proxyUrl: string;
  source?: string;
  rel?: string;
  format?: string;
  width?: number | null;
  height?: number | null;
  vector?: boolean;
  nativeWidth?: number | null;
  nativeHeight?: number | null;
  size?: number;
  resized?: boolean;
  upscaled?: boolean;
}

export interface BrandManifest {
  url: string;
  name?: string | null;
  shortName?: string | null;
  themeColor?: string | null;
  backgroundColor?: string | null;
  iconCount?: number;
}

export interface BrandKitResult {
  ok: boolean;
  domain: string;
  pageUrl: string;
  title?: string | null;
  siteName?: string | null;
  description?: string | null;
  themeColor?: string | null;
  ogImage?: string | null;
  canonicalUrl?: string | null;
  language?: string | null;
  favicon: BrandFavicon | null;
  candidates: BrandFavicon[];
  manifest: BrandManifest | null;
}

export class FaviconDLError extends Error {
  status?: number;
  body?: unknown;
  constructor(message: string, details?: { status?: number; body?: unknown });
}

export class FaviconDL {
  apiKey: string;
  baseUrl: string;
  constructor(options?: FaviconDLOptions);
  getFaviconUrl(domain: string, options?: FaviconUrlOptions): string;
  getFavicon(domain: string, options?: RequestOptions): Promise<Record<string, unknown>>;
  getBrandKit(domain: string, options?: RequestOptions): Promise<BrandKitResult>;
  getBatch(urls: string[], options?: BatchOptions): Promise<Record<string, unknown>>;
}

export default FaviconDL;
