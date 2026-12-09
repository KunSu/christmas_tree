import { hostOf } from '../routing/hosts';
import type { EventsMode } from './mode';

/**
 * The decisions of `POST /api/sync` (src/app/api/sync/route.ts), apart from
 * Next: which requests may write, what a valid batch is, what the server adds
 * to it, and what it answers. The route only wires the real cookie, session
 * and writer in; the unit specs drive this directly.
 *
 * Nothing here is ever echoed back: a success has no body, a turned-away
 * batch gets only the reason and the retry hint.
 */

/** An Event as a browser sends it. The database keeps only known names and property keys. */
export interface IncomingEvent {
  name: string;
  props?: Record<string, string | number | boolean>;
  slug?: string;
  tree_id?: string;
}

/** What `christmas_tree.log_event` is told about the request (`p_context`). */
export interface EventContext {
  source: 'browser' | 'server';
  visitor_id: string | null;
  user_id: string | null;
  env: string;
  domain_kind: 'main' | 'dedicated' | null;
  device: 'mobile' | 'desktop' | null;
  is_bot: boolean;
  is_internal: boolean;
  is_test: boolean;
}

/** What `log_event` answers. */
export type LogEventAnswer =
  | { ok: true; accepted: number }
  | { ok: false; reason: 'server_busy' | 'too_frequent'; retry_after: number };

export type EventsWrite = (events: IncomingEvent[], context: EventContext) => Promise<LogEventAnswer>;

export interface SyncDeps {
  /** `off`: write nothing (not Production). `e2e`: the fixture build acting as Production, captured writes only. */
  mode: EventsMode;
  /** The `vid` cookie when it holds a valid Visitor ID, else null (the batch is then dropped). */
  visitorId: () => string | null;
  /** The verified session's user id (getClaims `sub`). Read only for a batch that will be written. */
  userId: () => Promise<string | undefined>;
  /** The Dashboard allowlist (src/dashboard/access.ts): these accounts are internal. */
  ownerIds: readonly string[];
  /** Dedicated domains (src/routing/hosts.ts): host -> slug. Only the keys matter. */
  treeHosts: Record<string, string>;
  write: EventsWrite;
}

export const MAX_BODY_BYTES = 32 * 1024;
export const MAX_EVENTS = 50;
const MAX_SLUG = 100;
const NAME = /^[a-z][a-z_]{0,39}$/;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function parseEvent(raw: unknown): IncomingEvent | null {
  if (!isObject(raw)) return null;
  const { name, props, slug, tree_id } = raw;
  if (typeof name !== 'string' || !NAME.test(name)) return null;
  const event: IncomingEvent = { name };
  if (props !== undefined) {
    if (!isObject(props)) return null;
    for (const value of Object.values(props)) {
      const fine = typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value));
      if (!fine) return null;
    }
    event.props = props as IncomingEvent['props'];
  }
  if (slug !== undefined) {
    if (typeof slug !== 'string' || slug.length > MAX_SLUG) return null;
    event.slug = slug;
  }
  if (tree_id !== undefined) {
    if (typeof tree_id !== 'string' || !UUID.test(tree_id)) return null;
    event.tree_id = tree_id;
  }
  return event;
}

/** `{"events": [...]}`, at most 32 KB, 1 to 50 Events. Any bad Event refuses the whole batch. */
export function parseBatch(raw: string): { ok: true; events: IncomingEvent[] } | { ok: false } {
  if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) return { ok: false };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false };
  }
  if (!isObject(parsed) || !Array.isArray(parsed.events)) return { ok: false };
  const list = parsed.events;
  if (list.length < 1 || list.length > MAX_EVENTS) return { ok: false };
  const events: IncomingEvent[] = [];
  for (const raw of list) {
    const event = parseEvent(raw);
    if (!event) return { ok: false };
    events.push(event);
  }
  return { ok: true, events };
}

/** Same origin only: a browser's POST carries Origin, Sec-Fetch-Site, or both; neither may point elsewhere. */
function sameOrigin(headers: Headers): boolean {
  const site = headers.get('sec-fetch-site');
  const origin = headers.get('origin');
  if (site === null && origin === null) return false;
  if (site !== null && site !== 'same-origin') return false;
  if (origin !== null) {
    try {
      return new URL(origin).host.toLowerCase() === (headers.get('host') ?? '').toLowerCase();
    } catch {
      return false;
    }
  }
  return true;
}

const isPrefetch = (headers: Headers) =>
  [headers.get('purpose'), headers.get('sec-purpose')].some((value) => value !== null && /prefetch/i.test(value));

const BOT = /bot|crawl|spider|slurp|preview|externalhit|facebookcatalog|embedly|whatsapp|telegram|discord|skype|vkshare|pinterest|bitly|headless|lighthouse|phantom|curl|wget|python|httpclient|okhttp|go-http|java\//i;
const MOBILE = /mobi|android|iphone|ipad|ipod/i;

export const isBotUserAgent = (ua: string | null) => !ua || BOT.test(ua);
export const deviceOf = (ua: string | null): EventContext['device'] => (ua ? (MOBILE.test(ua) ? 'mobile' : 'desktop') : null);

/** Reads at most MAX_BODY_BYTES + 1 bytes, so an oversized body is refused without reading it all. */
async function readCapped(request: Request): Promise<string | null> {
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return null;
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.byteLength;
  }
  return new TextDecoder().decode(all);
}

const noContent = () => new Response(null, { status: 204 });
const status = (code: number) => new Response(null, { status: code });

/** The whole endpoint: 204, 400, 403, 405, 429 or 503. */
export async function handleSync(request: Request, deps: SyncDeps): Promise<Response> {
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST' } });
  if (!sameOrigin(request.headers)) return status(403);
  if (isPrefetch(request.headers)) return noContent();

  const raw = await readCapped(request);
  const batch = raw === null ? ({ ok: false } as const) : parseBatch(raw);
  if (!batch.ok) return status(400);
  if (deps.mode === 'off') return noContent();
  // A real browser got its Visitor ID with its first page; a batch without
  // one is a script or a cookie-less client. Dropping it keeps the
  // per-visitor limit from being skipped (Kun's decision 2026-12-09).
  const visitorId = deps.visitorId();
  if (visitorId === null) return noContent();

  const ua = request.headers.get('user-agent');
  const userId = (await deps.userId())?.toLowerCase() ?? null;
  const context: EventContext = {
    source: 'browser',
    visitor_id: visitorId,
    user_id: userId,
    env: deps.mode,
    domain_kind: Object.hasOwn(deps.treeHosts, hostOf(request.headers.get('host'))) ? 'dedicated' : 'main',
    device: deviceOf(ua),
    is_bot: isBotUserAgent(ua),
    is_internal: userId !== null && deps.ownerIds.includes(userId),
    is_test: deps.mode === 'e2e',
  };

  let answer: LogEventAnswer;
  try {
    answer = await deps.write(batch.events, context);
  } catch (error) {
    console.error(`[sync] write failed: ${error instanceof Error ? error.message : String(error)}`);
    return status(503);
  }
  if (answer.ok) return noContent();
  const retryAfter = Math.max(1, Math.ceil(answer.retry_after));
  return Response.json(
    { reason: answer.reason, retry_after: retryAfter },
    { status: 429, headers: { 'Retry-After': String(retryAfter), 'Cache-Control': 'no-store' } },
  );
}
