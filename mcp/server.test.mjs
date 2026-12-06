import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_PATH = path.join(__dirname, 'server.mjs');

function startMockApi() {
  const requests = [];
  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url, 'http://127.0.0.1');
    requests.push({
      path: reqUrl.pathname,
      query: Object.fromEntries(reqUrl.searchParams.entries()),
      apiKey: req.headers['x-api-key'] || null,
    });

    res.setHeader('content-type', 'application/json');
    if (reqUrl.pathname === '/api/extract') {
      res.end(
        JSON.stringify({
          ok: true,
          domain: 'github.com',
          size: Number(reqUrl.searchParams.get('size')) || null,
          iconUrl: 'https://github.githubassets.com/favicons/favicon.svg',
          proxyUrl: 'https://favicondl.com/api/proxy?url=https%3A%2F%2Fgithub.githubassets.com%2Ffavicons%2Ffavicon.svg',
          source: 'html',
        }),
      );
      return;
    }

    if (reqUrl.pathname === '/api/brand') {
      res.end(
        JSON.stringify({
          ok: true,
          domain: 'favicondl.com',
          title: 'FaviconDL',
          themeColor: '#ffffff',
          language: 'en',
          favicon: { iconUrl: 'https://favicondl.com/favicon/android-chrome-512x512.png' },
        }),
      );
      return;
    }

    res.statusCode = 404;
    res.end(JSON.stringify({ ok: false, error: 'Not found' }));
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${port}`,
        requests,
        close: () => new Promise((done) => server.close(done)),
      });
    });
  });
}

function createRpcClient(child) {
  let buffer = '';
  const pending = new Map();

  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    let newlineIndex;
    while ((newlineIndex = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, newlineIndex).trim();
      buffer = buffer.slice(newlineIndex + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      if (msg.id !== undefined && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    }
  });

  let nextId = 1;
  return {
    send(method, params) {
      const id = nextId++;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
      });
    },
    notify(method, params) {
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);
    },
  };
}

test('local stdio MCP v2.0.0 supports extract_favicon, extract_brand, and FAVICONDL_API_KEY', async () => {
  const mockApi = await startMockApi();
  const child = spawn(process.execPath, [SERVER_PATH], {
    cwd: __dirname,
    env: {
      ...process.env,
      FAVICONDL_API_BASE: mockApi.baseUrl,
      FAVICONDL_API_KEY: 'fdl_test_123',
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  try {
    const rpc = createRpcClient(child);

    const init = await rpc.send('initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'test-client', version: '1.0.0' },
    });
    assert.equal(init.serverInfo.name, 'favicondl');
    assert.equal(init.serverInfo.version, '2.0.0');

    rpc.notify('notifications/initialized', {});

    const listed = await rpc.send('tools/list', {});
    const toolNames = listed.tools.map((t) => t.name);
    assert.deepEqual(toolNames, ['extract_favicon', 'extract_brand']);

    const faviconRes = await rpc.send('tools/call', {
      name: 'extract_favicon',
      arguments: { url: 'github.com', size: 100 },
    });
    assert.equal(faviconRes.isError, undefined);
    const faviconData = JSON.parse(faviconRes.content[0].text);
    assert.equal(faviconData.ok, true);
    assert.equal(faviconData.size, 128);

    const brandRes = await rpc.send('tools/call', {
      name: 'extract_brand',
      arguments: { url: 'favicondl.com' },
    });
    assert.equal(brandRes.isError, undefined);
    const brandData = JSON.parse(brandRes.content[0].text);
    assert.equal(brandData.ok, true);
    assert.equal(brandData.themeColor, '#ffffff');
    assert.equal(brandData.language, 'en');

    assert.equal(mockApi.requests.length, 2);
    assert.deepEqual(mockApi.requests[0], {
      path: '/api/extract',
      query: { url: 'github.com', format: 'json', size: '128' },
      apiKey: 'fdl_test_123',
    });
    assert.deepEqual(mockApi.requests[1], {
      path: '/api/brand',
      query: { url: 'favicondl.com' },
      apiKey: 'fdl_test_123',
    });
  } finally {
    child.kill();
    await mockApi.close();
  }
});
