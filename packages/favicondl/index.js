const DEFAULT_BASE_URL = 'https://favicondl.com';

/**
 * Error thrown when a FaviconDL API request fails or returns a non-2xx response.
 */
export class FaviconDLError extends Error {
  /**
   * @param {string} message
   * @param {{ status?: number, body?: unknown }} [details]
   */
  constructor(message, details = {}) {
    super(message);
    this.name = 'FaviconDLError';
    this.status = details.status;
    this.body = details.body;
  }
}

function normalizeBaseUrl(baseUrl) {
  return String(baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '');
}

function assertDomainInput(domain) {
  const value = String(domain || '').trim();
  if (!value) {
    throw new TypeError('A non-empty domain or URL string is required.');
  }
  return value;
}

/**
 * Zero-dependency client for the FaviconDL Favicon, Brand Kit, and Batch APIs.
 */
export class FaviconDL {
  /**
   * @param {{ apiKey?: string, baseUrl?: string, fetch?: typeof globalThis.fetch }} [options]
   */
  constructor(options = {}) {
    this.apiKey = options.apiKey ? String(options.apiKey).trim() : '';
    this.baseUrl = normalizeBaseUrl(options.baseUrl);
    this._fetch = options.fetch || globalThis.fetch;
    if (typeof this._fetch !== 'function') {
      throw new Error('Global fetch is unavailable; provide a custom fetch function in options.');
    }
  }

  /**
   * Build the direct image or JSON endpoint URL for a single website favicon.
   * @param {string} domain
   * @param {{ size?: number, format?: 'json' }} [options]
   * @returns {string}
   */
  getFaviconUrl(domain, options = {}) {
    const clean = assertDomainInput(domain);
    const params = new URLSearchParams({ url: clean });
    if (options.size != null) {
      params.set('size', String(options.size));
    }
    if (options.format === 'json') {
      params.set('format', 'json');
    }
    return `${this.baseUrl}/api/favicon?${params.toString()}`;
  }

  /**
   * Extract favicon metadata for a single domain as JSON.
   * @param {string} domain
   * @param {{ size?: number, signal?: AbortSignal }} [options]
   * @returns {Promise<Record<string, any>>}
   */
  async getFavicon(domain, options = {}) {
    const url = this.getFaviconUrl(domain, { size: options.size, format: 'json' });
    return this._requestJson(url, { method: 'GET', signal: options.signal });
  }

  /**
   * Extract a full Brand Kit (icon, candidates, themeColor, ogImage, manifest, metadata).
   * @param {string} domain
   * @param {{ size?: number, signal?: AbortSignal }} [options]
   * @returns {Promise<Record<string, any>>}
   */
  async getBrandKit(domain, options = {}) {
    const clean = assertDomainInput(domain);
    const params = new URLSearchParams({ url: clean });
    if (options.size != null) {
      params.set('size', String(options.size));
    }
    return this._requestJson(`${this.baseUrl}/api/brand?${params.toString()}`, {
      method: 'GET',
      signal: options.signal,
    });
  }

  /**
   * Extract favicons and metadata for up to 50 domains in one request (Pro/Scale API key required).
   * @param {string[]} domains
   * @param {{ size?: number, signal?: AbortSignal }} [options]
   * @returns {Promise<Record<string, any>>}
   */
  async getBatch(domains, options = {}) {
    if (!Array.isArray(domains) || domains.length === 0) {
      throw new TypeError('domains must be a non-empty array of domain strings.');
    }
    if (domains.length > 50) {
      throw new RangeError('domains may contain at most 50 entries per /api/batch request.');
    }
    if (!this.apiKey) {
      throw new FaviconDLError('An API key is required for /api/batch requests.');
    }
    const payload = { domains: domains.map(assertDomainInput) };
    if (options.size != null) {
      payload.size = options.size;
    }
    return this._requestJson(`${this.baseUrl}/api/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: options.signal,
    });
  }

  async _requestJson(url, init) {
    const headers = new Headers(init.headers || {});
    headers.set('Accept', 'application/json');
    if (this.apiKey) {
      headers.set('x-api-key', this.apiKey);
    }

    const res = await this._fetch(url, {
      ...init,
      headers,
    });

    const text = await res.text();
    let parsed = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = text;
    }

    if (!res.ok) {
      const msg =
        (parsed && typeof parsed === 'object' && (parsed.error || parsed.message)) ||
        `FaviconDL API request failed with HTTP ${res.status}`;
      throw new FaviconDLError(msg, { status: res.status, body: parsed });
    }

    return parsed;
  }
}

export default FaviconDL;
