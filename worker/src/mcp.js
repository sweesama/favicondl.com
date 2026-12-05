/**
 * Hosted Remote MCP endpoint for FaviconDL (`GET` / `POST` / `OPTIONS /mcp`).
 *
 * Implements MCP Streamable HTTP (JSON-RPC 2.0, protocolVersion 2025-03-26)
 * exposing:
 *   - `extract_favicon`: extract / resize a domain's best favicon + candidates
 *   - `extract_brand`: extract favicon + brand metadata (title, description,
 *     siteName, themeColor, ogImage, canonicalUrl, language, manifest)
 */
import * as extractorMod from '../../api/_lib/extractor.js';
import * as brandMod from './brand.js';

const MCP_PROTOCOL_VERSION = '2025-03-26';
const SERVER_INFO = {
  name: 'favicondl',
  version: '1.0.0',
};

const MCP_TOOLS = [
  {
    name: 'extract_favicon',
    description:
      'Extract the highest-resolution favicon (SVG, PNG, Apple Touch Icon, or Web App Manifest icon) and verified candidates for any website or domain.',
    inputSchema: {
      type: 'object',
      properties: {
        url: {
          type: 'string',
          description: 'Target domain or URL (e.g. "github.com" or "https://stripe.com/docs").',
        },
        size: {
          type: 'integer',
          enum: [16, 32, 48, 64, 128, 180, 192, 256, 512],
          description: 'Optional square PNG output size. Omit for the original icon.',
        },
      },
      required: ['url'],
    },
  },
  {
    name: 'extract_brand',
    description:
      'Extract a website brand kit in one call: best favicon, icon candidates, title, siteName, description, themeColor, ogImage, canonicalUrl, language, and web manifest info.',
    inputSchema: {
      type: 'object',
      properties: {
        url: {
          type: 'string',
          description: 'Target domain or URL (e.g. "github.com" or "https://linear.app").',
        },
        size: {
          type: 'integer',
          enum: [16, 32, 48, 64, 128, 180, 192, 256, 512],
          description: 'Optional square PNG size for the primary favicon proxyUrl.',
        },
      },
      required: ['url'],
    },
  },
];

const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'Content-Type, Accept, Mcp-Session-Id, X-Api-Key, Authorization',
  'cache-control': 'no-store',
};

function jsonResponse(payload, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

function rpcSuccess(id, result) {
  return jsonResponse({ jsonrpc: '2.0', id: id ?? null, result }, 200);
}

function rpcError(id, code, message, status = 200) {
  return jsonResponse({ jsonrpc: '2.0', id: id ?? null, error: { code, message } }, status);
}

export async function handleMcpRequest(request, _env, url, deps = {}) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (request.method === 'GET') {
    return jsonResponse({
      ok: true,
      name: SERVER_INFO.name,
      version: SERVER_INFO.version,
      protocolVersion: MCP_PROTOCOL_VERSION,
      transport: 'streamable-http',
      endpoint: `${url.origin}/mcp`,
      pricing: 'https://favicondl.com/pricing',
      docs: 'https://favicondl.com/documentation.html',
      tools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description })),
    });
  }

  if (request.method !== 'POST') {
    return jsonResponse(
      { ok: false, error: 'Method not allowed. Use GET for discovery or POST for MCP JSON-RPC.' },
      405,
      { allow: 'GET, POST, OPTIONS' },
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return rpcError(null, -32700, 'Parse error: invalid JSON', 400);
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return rpcError(null, -32600, 'Invalid Request: expected JSON-RPC object', 400);
  }

  const { id, method, params } = body;

  if (method === 'initialize') {
    const requestedVersion =
      typeof params?.protocolVersion === 'string' && params.protocolVersion
        ? params.protocolVersion
        : MCP_PROTOCOL_VERSION;
    return rpcSuccess(id, {
      protocolVersion: requestedVersion,
      capabilities: {
        tools: { listChanged: false },
      },
      serverInfo: SERVER_INFO,
    });
  }

  if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
    return new Response(null, { status: 202, headers: CORS_HEADERS });
  }

  if (method === 'ping') {
    return rpcSuccess(id, {});
  }

  if (method === 'tools/list') {
    return rpcSuccess(id, { tools: MCP_TOOLS });
  }

  if (method === 'tools/call') {
    const toolName = params?.name;
    const args = params?.arguments && typeof params.arguments === 'object' ? params.arguments : {};
    const targetUrl = typeof args.url === 'string' ? args.url.trim() : '';

    if (!targetUrl) {
      return rpcSuccess(id, {
        isError: true,
        content: [{ type: 'text', text: 'Missing required argument: url' }],
      });
    }

    const proxyBase = `${url.origin}/api/proxy`;
    const size = args.size;

    try {
      let data;
      if (toolName === 'extract_favicon') {
        const fn = deps.extractFavicon || extractorMod.extractFavicon;
        data = await fn(targetUrl, { size, timeoutMs: 8000, proxyBase });
      } else if (toolName === 'extract_brand') {
        const fn = deps.extractBrand || brandMod.extractBrand;
        data = await fn(targetUrl, { size, timeoutMs: 8000, proxyBase });
      } else {
        return rpcError(id, -32602, `Unknown tool: ${String(toolName)}`);
      }

      if (!data || data.ok === false) {
        return rpcSuccess(id, {
          isError: true,
          content: [{ type: 'text', text: data?.error || 'Extraction failed' }],
          structuredContent: data || { ok: false, error: 'Extraction failed' },
        });
      }

      return rpcSuccess(id, {
        content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
        structuredContent: data,
      });
    } catch (err) {
      return rpcSuccess(id, {
        isError: true,
        content: [{ type: 'text', text: String((err && err.message) || err || 'Tool execution error') }],
      });
    }
  }

  return rpcError(id, -32601, `Method not found: ${String(method)}`);
}
