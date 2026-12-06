import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';

const API_BASE = (process.env.FAVICONDL_API_BASE || 'https://favicondl.com').replace(/\/+$/, '');
const API_KEY = (process.env.FAVICONDL_API_KEY || '').trim();
const ALLOWED_SIZES = [16, 32, 48, 64, 128, 180, 192, 256, 512];
const REQUEST_TIMEOUT_MS = 15000;

const server = new Server(
  { name: 'favicondl', version: '2.0.0' },
  { capabilities: { tools: {} } },
);

const SIZE_PROPERTY = {
  type: 'integer',
  enum: ALLOWED_SIZES,
  description: 'Square side in pixels: 16, 32, 48, 64, 128, 180, 192, 256 or 512. Any other number snaps to the nearest (a tie uses the smaller size). Omit it to receive the original file. A raster smaller than the snapped size is upscaled and may look soft.',
};

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: 'extract_favicon',
      description: 'Find a usable favicon for a domain or URL. Pass one of 16, 32, 48, 64, 128, 180, 192, 256 or 512 for an exact square PNG. Any other number snaps to the nearest allowed size. Omit size for the original file. Upscaled rasters may look soft.',
      inputSchema: {
        type: 'object',
        properties: {
          url: {
            type: 'string',
            description: 'A domain or full HTTP(S) URL, such as github.com or https://github.com/docs.',
          },
          size: SIZE_PROPERTY,
        },
        required: ['url'],
        additionalProperties: false,
      },
    },
    {
      name: 'extract_brand',
      description: 'Extract a website brand kit in one call: best favicon, icon candidates, title, siteName, description, themeColor, ogImage, canonicalUrl, language, and web manifest info.',
      inputSchema: {
        type: 'object',
        properties: {
          url: {
            type: 'string',
            description: 'Target domain or URL (e.g. "github.com" or "https://linear.app").',
          },
          size: {
            type: 'integer',
            enum: ALLOWED_SIZES,
            description: 'Optional square PNG size for the primary favicon proxyUrl.',
          },
        },
        required: ['url'],
        additionalProperties: false,
      },
    },
  ],
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const toolName = request.params.name;
  if (toolName !== 'extract_favicon' && toolName !== 'extract_brand') {
    throw new Error(`Unknown tool: ${toolName}`);
  }

  const input = request.params.arguments || {};
  const target = String(input.url || '').trim();
  if (!target) {
    return toolError('The url argument is required.');
  }

  const size = clampSize(input.size);
  const endpoint = new URL(
    toolName === 'extract_brand' ? `${API_BASE}/api/brand` : `${API_BASE}/api/extract`,
  );
  endpoint.searchParams.set('url', target);
  if (toolName === 'extract_favicon') {
    endpoint.searchParams.set('format', 'json');
  }
  if (size !== null) endpoint.searchParams.set('size', String(size));

  try {
    const response = await fetchWithTimeout(endpoint);
    const data = await response.json();
    if (!response.ok || !data?.ok) {
      return toolError(data?.error || `Request failed with HTTP ${response.status}.`);
    }

    return {
      content: [{ type: 'text', text: JSON.stringify(data) }],
    };
  } catch (error) {
    return toolError(error instanceof Error ? error.message : 'Request failed.');
  }
});

function clampSize(value) {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return null;
  const n = Math.trunc(parsed);
  let best = ALLOWED_SIZES[0];
  let bestDist = Infinity;
  for (const size of ALLOWED_SIZES) {
    const dist = Math.abs(size - n);
    if (dist < bestDist || (dist === bestDist && size < best)) {
      best = size;
      bestDist = dist;
    }
  }
  return best;
}

async function fetchWithTimeout(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const headers = { accept: 'application/json' };
  if (API_KEY) {
    headers['x-api-key'] = API_KEY;
  }
  try {
    return await fetch(url, {
      headers,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

function toolError(message) {
  return {
    isError: true,
    content: [{ type: 'text', text: message }],
  };
}

await server.connect(new StdioServerTransport());
