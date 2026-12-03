/**
 * HTTP plumbing shared by the REST API and the MCP endpoint: CORS, security
 * headers, a per-client rate limit, conditional caching (ETag), and one error
 * shape. Errors never include stack traces or internal details.
 */
import { createHash, randomUUID } from 'node:crypto';
import { ZodError } from 'zod';
import { describeIssues } from './schemas.js';
import { DataUnavailableError } from './store.js';
import { NotFoundError } from './query.js';
import { responseMeta } from './meta.js';
import type { Limit } from './limits.js';

export type { Limit };

export type ErrorCode =
  | 'invalid_parameters'
  | 'not_found'
  | 'method_not_allowed'
  | 'payload_too_large'
  | 'unsupported_media_type'
  | 'not_acceptable'
  | 'rate_limited'
  | 'data_unavailable'
  | 'internal_error';

const STATUS: Record<ErrorCode, number> = {
  invalid_parameters: 400,
  not_found: 404,
  method_not_allowed: 405,
  not_acceptable: 406,
  payload_too_large: 413,
  unsupported_media_type: 415,
  rate_limited: 429,
  internal_error: 500,
  data_unavailable: 503,
};

export class ApiError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: unknown,
    readonly hint?: string
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/* ---------------------------------------------------------------- headers */

const EXPOSED = ['ETag', 'RateLimit-Limit', 'RateLimit-Remaining', 'RateLimit-Reset', 'Retry-After', 'X-Request-Id', 'Mcp-Session-Id', 'Mcp-Protocol-Version'];

/** Open to every origin (read-only public data, no cookies or credentials). */
export function corsHeaders(methods: string): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': methods,
    'Access-Control-Allow-Headers': 'Content-Type, Accept, If-None-Match, Mcp-Protocol-Version, Mcp-Session-Id, Last-Event-ID',
    'Access-Control-Expose-Headers': EXPOSED.join(', '),
    'Access-Control-Max-Age': '86400',
  };
}

/** Responses are data, never documents: nothing in them may run or be framed. */
export const SECURITY_HEADERS: Record<string, string> = {
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'cross-origin',
  'X-Robots-Tag': 'noindex',
};

/** Cached at the edge for an hour, served stale while it refreshes. The data changes on rebuilds only. */
export const CACHE_PUBLIC = 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400';
export const CACHE_NONE = 'no-store';

export const requestId = (req: Request) => req.headers.get('x-vercel-id') ?? randomUUID();

/* ------------------------------------------------------------- rate limit */

/**
 * Fixed-window limit per client address, kept in each server instance's
 * memory. It stops bursts from one client; the edge cache absorbs most
 * repeat traffic before it reaches a function at all.
 */
export interface LimitResult {
  ok: boolean;
  limit: number;
  remaining: number;
  resetSeconds: number;
}

const windows = new Map<string, { count: number; reset: number }>();
const MAX_TRACKED = 10_000;

export function clientKey(req: Request): string {
  // Set by Vercel's edge; clients cannot override them there.
  const ip = req.headers.get('x-real-ip') ?? req.headers.get('x-vercel-forwarded-for')?.split(',')[0] ?? req.headers.get('x-forwarded-for')?.split(',')[0];
  return (ip ?? 'unknown').trim().slice(0, 64);
}

export function checkRate(scope: string, key: string, rule: Limit, now = Date.now()): LimitResult {
  if (windows.size > MAX_TRACKED) for (const [k, w] of windows) if (w.reset <= now) windows.delete(k);
  const id = `${scope}:${key}`;
  let w = windows.get(id);
  if (!w || w.reset <= now) {
    w = { count: 0, reset: now + rule.windowMs };
    windows.set(id, w);
  }
  w.count += 1;
  return { ok: w.count <= rule.limit, limit: rule.limit, remaining: Math.max(0, rule.limit - w.count), resetSeconds: Math.max(1, Math.ceil((w.reset - now) / 1000)) };
}

/** For tests. */
export const resetRateLimits = () => windows.clear();

export function rateHeaders(r: LimitResult): Record<string, string> {
  return {
    'RateLimit-Limit': String(r.limit),
    'RateLimit-Remaining': String(r.remaining),
    'RateLimit-Reset': String(r.resetSeconds),
    ...(r.ok ? {} : { 'Retry-After': String(r.resetSeconds) }),
  };
}

/* -------------------------------------------------------------- responses */

const etagOf = (body: string) => `W/"${createHash('sha256').update(body).digest('base64url').slice(0, 27)}"`;

function notModified(req: Request, etag: string) {
  const inm = req.headers.get('if-none-match');
  return !!inm && inm.split(',').some(t => t.trim() === etag || t.trim() === '*');
}

export function send(
  req: Request,
  body: string,
  init: { status?: number; type: string; headers?: Record<string, string>; cache?: string; filename?: string }
): Response {
  const status = init.status ?? 200;
  const headers: Record<string, string> = {
    ...SECURITY_HEADERS,
    'Content-Type': init.type,
    'Cache-Control': init.cache ?? (status === 200 ? CACHE_PUBLIC : CACHE_NONE),
    Vary: 'Accept-Encoding',
    ...(init.filename ? { 'Content-Disposition': `inline; filename="${init.filename}"` } : {}),
    ...init.headers,
  };
  if (status === 200) {
    const etag = etagOf(body);
    headers['ETag'] = etag;
    if (notModified(req, etag)) return new Response(null, { status: 304, headers });
  }
  return new Response(req.method === 'HEAD' ? null : body, { status, headers });
}

export const json = (req: Request, data: unknown, init: { status?: number; headers?: Record<string, string>; cache?: string } = {}) =>
  send(req, JSON.stringify(data, null, 2), { ...init, type: 'application/json; charset=utf-8' });

/** The one error shape: { error: { code, message, details?, hint? }, meta }. */
export function errorBody(err: unknown, reqId: string) {
  const e = toApiError(err);
  if (e.code === 'internal_error') console.error(`[${reqId}]`, err instanceof Error ? `${err.name}: ${err.message}` : err);
  return {
    status: STATUS[e.code],
    body: {
      error: { code: e.code, message: e.message, ...(e.details ? { details: e.details } : {}), ...(e.hint ? { hint: e.hint } : {}), request_id: reqId },
      meta: responseMeta(null),
    },
  };
}

export function toApiError(err: unknown): ApiError {
  if (err instanceof ApiError) return err;
  if (err instanceof ZodError) return new ApiError('invalid_parameters', 'Some parameters are not valid.', describeIssues(err));
  if (err instanceof NotFoundError) return new ApiError('not_found', err.message, undefined, err.hint);
  if (err instanceof DataUnavailableError) return new ApiError('data_unavailable', err.message);
  return new ApiError('internal_error', 'Something went wrong on our side. Try again shortly.');
}

export function errorResponse(req: Request, err: unknown, headers: Record<string, string> = {}) {
  const id = requestId(req);
  const { status, body } = errorBody(err, id);
  return send(req, JSON.stringify(body, null, 2), {
    status,
    type: 'application/json; charset=utf-8',
    cache: status === 404 ? 'public, max-age=60, s-maxage=300' : CACHE_NONE,
    headers: { 'X-Request-Id': id, ...headers },
  });
}

/* ------------------------------------------------------------------- CSV */

/** RFC 4180, with formula-looking text neutralised for spreadsheet safety. */
export function toCsv(rows: Record<string, unknown>[], columns: string[]): string {
  const cell = (v: unknown) => {
    if (v === null || v === undefined) return '';
    if (Array.isArray(v)) v = v.join(';');
    let s = String(v);
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [columns.join(','), ...rows.map(r => columns.map(c => cell(r[c])).join(','))].join('\r\n') + '\r\n';
}
