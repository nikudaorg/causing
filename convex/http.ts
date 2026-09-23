import { httpRouter } from 'convex/server';
import { httpAction } from './_generated/server';
import { internal } from './_generated/api';

const http = httpRouter();

const constantTimeEqual = (a: string, b: string): boolean => {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  let diff = ab.length ^ bb.length;
  for (let i = 0; i < Math.max(ab.length, bb.length); i += 1) diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  return diff === 0;
};

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

type Sample = { kind: 'heartRate' | 'steps' | 'hrv' | 'spo2' | 'sleepSession' | 'temperature' | 'humidity'; bucketStart: number; value: number; count: number };
type Session = { externalId: string; kind: 'sleepSession'; start: number; end: number; note?: string };

const kinds = new Set(['sleepSession', 'heartRate', 'steps', 'hrv', 'spo2', 'temperature', 'humidity']);
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

const parseBody = (raw: unknown): { ok: true; deviceName: string; samples: Sample[]; sessions: Session[]; coveredUntil: number } | { ok: false; error: string } => {
  if (typeof raw !== 'object' || raw === null) return { ok: false, error: 'body must be an object' };
  const b = raw as Record<string, unknown>;
  const deviceName = typeof b.deviceName === 'string' && b.deviceName.length > 0 ? b.deviceName.slice(0, 60) : 'device';
  const samples: Sample[] = [];
  for (const s of Array.isArray(b.samples) ? b.samples : []) {
    const r = s as Record<string, unknown>;
    if (typeof r.kind !== 'string' || !kinds.has(r.kind) || !isNum(r.bucketStart) || !isNum(r.value)) return { ok: false, error: 'bad sample' };
    samples.push({ kind: r.kind as Sample['kind'], bucketStart: r.bucketStart, value: r.value, count: isNum(r.count) ? r.count : 1 });
  }
  const sessions: Session[] = [];
  for (const s of Array.isArray(b.sessions) ? b.sessions : []) {
    const r = s as Record<string, unknown>;
    if (typeof r.externalId !== 'string' || r.kind !== 'sleepSession' || !isNum(r.start) || !isNum(r.end)) return { ok: false, error: 'bad session' };
    sessions.push({ externalId: r.externalId.slice(0, 120), kind: 'sleepSession', start: r.start, end: r.end, ...(typeof r.note === 'string' ? { note: r.note.slice(0, 200) } : {}) });
  }
  if (samples.length > 5000 || sessions.length > 500) return { ok: false, error: 'batch too large (max 5000 samples, 500 sessions)' };
  const coveredUntil = isNum(b.coveredUntil) ? b.coveredUntil : Date.now();
  return { ok: true, deviceName, samples, sessions, coveredUntil };
};

/**
 * POST /ingest
 * Authorization: Bearer <APP_PASSPHRASE>
 * { deviceName, samples: [{kind, bucketStart, value, count}], sessions: [{externalId, kind:'sleepSession', start, end}], coveredUntil }
 */
http.route({
  path: '/ingest',
  method: 'POST',
  handler: httpAction(async (ctx, req) => {
    const secret = process.env.APP_PASSPHRASE ?? '';
    const auth = req.headers.get('authorization') ?? '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    if (secret.length === 0 || !constantTimeEqual(token, secret)) return json(401, { error: 'unauthorized' });
    let raw: unknown;
    try {
      raw = await req.json();
    } catch {
      return json(400, { error: 'invalid json' });
    }
    const parsed = parseBody(raw);
    if (!parsed.ok) return json(400, { error: parsed.error });
    const { deviceName, samples, sessions, coveredUntil } = parsed;
    let totals = { samples: 0, sessions: 0 };
    // Chunk so a single mutation stays well inside Convex limits.
    const CHUNK = 500;
    for (let i = 0; i < Math.max(1, Math.ceil(Math.max(samples.length, sessions.length) / CHUNK)); i += 1) {
      const r = await ctx.runMutation(internal.device.ingest, {
        deviceName,
        samples: samples.slice(i * CHUNK, (i + 1) * CHUNK),
        sessions: sessions.slice(i * CHUNK, (i + 1) * CHUNK),
        coveredUntil,
      });
      totals = { samples: totals.samples + r.samples, sessions: totals.sessions + r.sessions };
    }
    return json(200, { ok: true, ...totals });
  }),
});

/** GET /ingest/cursor: latest bucket per stream, so a device can resume incrementally. */
http.route({
  path: '/ingest/cursor',
  method: 'GET',
  handler: httpAction(async (ctx, req) => {
    const secret = process.env.APP_PASSPHRASE ?? '';
    const auth = req.headers.get('authorization') ?? '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    if (secret.length === 0 || !constantTimeEqual(token, secret)) return json(401, { error: 'unauthorized' });
    const out = await ctx.runQuery(internal.device.cursorInternal, {});
    return json(200, out);
  }),
});

export default http;
