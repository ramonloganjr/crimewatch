/** Request limits, shared by the endpoints and the documentation so they never disagree. */
export interface Limit {
  limit: number;
  windowMs: number;
}
/** REST: requests per client per minute (edge-cache hits do not count). */
export const REST_LIMIT: Limit = { limit: 120, windowMs: 60_000 };
/** MCP: requests per client per minute. */
export const MCP_LIMIT: Limit = { limit: 60, windowMs: 60_000 };
/** Largest MCP request body accepted. */
export const MAX_BODY_BYTES = 64 * 1024;
/** Most JSON-RPC messages in one MCP batch. */
export const MAX_BATCH = 20;
