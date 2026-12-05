import test from 'node:test';
import assert from 'node:assert/strict';
import { handleMcpRequest } from '../src/mcp.js';

test('GET /mcp returns hosted Streamable HTTP server discovery document', async () => {
  const req = new Request('https://favicondl.com/mcp', { method: 'GET' });
  const res = await handleMcpRequest(req, {}, new URL(req.url));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.name, 'favicondl');
  assert.equal(body.version, '2.0.0');
  assert.equal(body.transport, 'streamable-http');
  assert.deepEqual(
    body.tools.map((t) => t.name),
    ['extract_favicon', 'extract_brand'],
  );
});

test('POST /mcp handles initialize, tools/list, and tools/call cleanly', async () => {
  const initReq = new Request('https://favicondl.com/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-03-26' },
    }),
  });
  const initRes = await handleMcpRequest(initReq, {}, new URL(initReq.url));
  assert.equal(initRes.status, 200);
  const initJson = await initRes.json();
  assert.equal(initJson.id, 1);
  assert.equal(initJson.result.serverInfo.name, 'favicondl');
  assert.equal(initJson.result.serverInfo.version, '2.0.0');

  const listReq = new Request('https://favicondl.com/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
  });
  const listRes = await handleMcpRequest(listReq, {}, new URL(listReq.url));
  const listJson = await listRes.json();
  assert.equal(listJson.result.tools.length, 2);

  const callReq = new Request('https://favicondl.com/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: {
        name: 'extract_brand',
        arguments: { url: 'github.com', size: 128 },
      },
    }),
  });
  const callRes = await handleMcpRequest(callReq, {}, new URL(callReq.url), {
    extractBrand: async (u, opts) => ({
      ok: true,
      domain: u,
      size: opts.size,
      title: 'GitHub',
      themeColor: '#1e2327',
    }),
  });
  const callJson = await callRes.json();
  assert.equal(callJson.id, 3);
  assert.equal(callJson.result.structuredContent.ok, true);
  assert.equal(callJson.result.structuredContent.domain, 'github.com');
  assert.equal(callJson.result.structuredContent.size, 128);
});

test('POST /mcp returns JSON-RPC errors on bad JSON and unknown method', async () => {
  const badJsonReq = new Request('https://favicondl.com/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{invalid',
  });
  const badJsonRes = await handleMcpRequest(badJsonReq, {}, new URL(badJsonReq.url));
  assert.equal(badJsonRes.status, 400);
  const badJson = await badJsonRes.json();
  assert.equal(badJson.error.code, -32700);

  const unknownReq = new Request('https://favicondl.com/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'resources/list' }),
  });
  const unknownRes = await handleMcpRequest(unknownReq, {}, new URL(unknownReq.url));
  const unknownJson = await unknownRes.json();
  assert.equal(unknownJson.error.code, -32601);
});
