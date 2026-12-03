/**
 * CrimeWatch MCP server over Streamable HTTP: POST /mcp
 *
 * Stateless and read-only: each request gets a fresh server, answers in
 * JSON, and keeps nothing. Bodies are size-limited, requests are rate
 * limited per client, and errors follow JSON-RPC. Setup for each client:
 * /developers/#mcp.
 */
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { createServer } from './_lib/mcp-server.js';
import { DOCS_URL, MCP_URL, MCP_VERSION } from './_lib/meta.js';
import { CACHE_NONE, SECURITY_HEADERS, checkRate, clientKey, corsHeaders, rateHeaders, requestId } from './_lib/http.js';
import { MAX_BATCH, MAX_BODY_BYTES, MCP_LIMIT } from './_lib/limits.js';

const METHODS = 'GET, POST, DELETE, OPTIONS';

/** JSON-RPC error at the HTTP level (before the request reaches the server). */
function rpcError(status: number, code: number, message: string, headers: Record<string, string>, id: unknown = null) {
  return new Response(JSON.stringify({ jsonrpc: '2.0', error: { code, message }, id }), {
    status,
    headers: { ...SECURITY_HEADERS, ...headers, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': CACHE_NONE },
  });
}

/** Reads the body up to the limit without trusting Content-Length. */
async function readBody(req: Request): Promise<string | null> {
  const declared = Number(req.headers.get('content-length') ?? 0);
  if (declared > MAX_BODY_BYTES) return null;
  if (!req.body) return '';
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

export async function POST(req: Request): Promise<Response> {
  const id = requestId(req);
  const rate = checkRate('mcp', clientKey(req), MCP_LIMIT);
  const headers = { ...corsHeaders(METHODS), ...rateHeaders(rate), 'X-Request-Id': id };
  if (!rate.ok) return rpcError(429, -32000, `Too many requests: the limit is ${MCP_LIMIT.limit} a minute. Try again in ${rate.resetSeconds} s.`, headers);
  if (!/^application\/json\b/i.test(req.headers.get('content-type') ?? '')) return rpcError(415, -32000, 'Send JSON-RPC with Content-Type: application/json.', headers);

  const text = await readBody(req);
  if (text === null) return rpcError(413, -32000, `The request body is larger than ${MAX_BODY_BYTES / 1024} KB.`, headers);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return rpcError(400, -32700, 'Parse error: the body is not valid JSON.', headers);
  }
  if (Array.isArray(body) && body.length > MAX_BATCH) return rpcError(400, -32600, `Batches are limited to ${MAX_BATCH} messages.`, headers);

  // Answers are JSON (not a stream), so a client that only accepts JSON is served too.
  const forwarded = new Headers(req.headers);
  forwarded.set('accept', 'application/json, text/event-stream');
  const request = new Request(req.url, { method: 'POST', headers: forwarded });

  const server = createServer();
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  try {
    await server.connect(transport);
    const res = await transport.handleRequest(request, { parsedBody: body });
    const out = new Headers(res.headers);
    for (const [k, v] of Object.entries({ ...SECURITY_HEADERS, ...headers, 'Cache-Control': CACHE_NONE })) out.set(k, v);
    // Read fully before closing the server, so nothing is cut off.
    const payload = res.body ? await res.arrayBuffer() : null;
    return new Response(payload, { status: res.status, headers: out });
  } catch (err) {
    console.error(`[mcp ${id}]`, err instanceof Error ? `${err.name}: ${err.message}` : err);
    return rpcError(500, -32603, 'Internal error. Try again shortly.', headers);
  } finally {
    await transport.close().catch(() => {});
    await server.close().catch(() => {});
  }
}

/** No server-sent stream and no sessions: this server is stateless. */
function notAllowed(req: Request): Response {
  const headers = { ...corsHeaders(METHODS), Allow: 'POST, OPTIONS', 'X-Request-Id': requestId(req) };
  return new Response(
    JSON.stringify({
      jsonrpc: '2.0',
      error: { code: -32000, message: `Method not allowed. This is the CrimeWatch MCP server (v${MCP_VERSION}, Streamable HTTP, stateless): send JSON-RPC by POST to ${MCP_URL}. Setup: ${DOCS_URL}#mcp` },
      id: null,
    }),
    { status: 405, headers: { ...SECURITY_HEADERS, ...headers, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': CACHE_NONE } }
  );
}
export const GET = notAllowed;
export const DELETE = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;

export function OPTIONS(): Response {
  return new Response(null, { status: 204, headers: corsHeaders(METHODS) });
}
