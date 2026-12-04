/**
 * Runs a Vercel-style Node handler `(req, res) => {}` inside a Worker and
 * returns a standard Response. Only the parts of the req/res API used by
 * api/extract.js, api/favicon.js and api/proxy.js are implemented.
 */

class MockResponse {
  constructor() {
    this.statusCode = 200;
    this.headers = new Headers();
    this.body = null;
    this.finished = false;
  }

  setHeader(name, value) {
    this.headers.set(name, Array.isArray(value) ? value.join(', ') : String(value));
    return this;
  }

  getHeader(name) {
    return this.headers.get(name) ?? undefined;
  }

  removeHeader(name) {
    this.headers.delete(name);
  }

  status(code) {
    this.statusCode = code;
    return this;
  }

  json(value) {
    if (!this.headers.has('content-type')) this.headers.set('content-type', 'application/json; charset=utf-8');
    this.body = JSON.stringify(value);
    this.finished = true;
    return this;
  }

  send(value) {
    if (value !== null && typeof value === 'object' && !ArrayBuffer.isView(value) && !(value instanceof ArrayBuffer)) {
      return this.json(value);
    }
    if (typeof value === 'string' && !this.headers.has('content-type')) {
      this.headers.set('content-type', 'text/html; charset=utf-8');
    }
    this.body = value ?? null;
    this.finished = true;
    return this;
  }

  end(value) {
    if (value !== undefined) this.body = value;
    this.finished = true;
    return this;
  }

  redirect(a, b) {
    const code = typeof a === 'number' ? a : 302;
    const location = typeof a === 'number' ? b : a;
    this.statusCode = code;
    this.headers.set('location', String(location));
    this.body = null;
    this.finished = true;
    return this;
  }

  toResponse(method) {
    const noBody = method === 'HEAD' || this.statusCode === 204 || this.statusCode === 304;
    return new Response(noBody ? null : this.body, { status: this.statusCode, headers: this.headers });
  }
}

export async function runVercelHandler(handler, request) {
  const url = new URL(request.url);
  const headers = {};
  request.headers.forEach((value, key) => {
    headers[key.toLowerCase()] = value;
  });
  headers.host = url.host;
  const req = {
    method: request.method,
    url: url.pathname + url.search,
    headers,
    query: Object.fromEntries(url.searchParams),
  };
  const res = new MockResponse();
  await handler(req, res);
  return res.toResponse(request.method);
}
