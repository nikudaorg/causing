import { v } from 'convex/values';
import { paginationOptsValidator } from 'convex/server';
import { internalMutation, internalQuery } from './_generated/server';
import { authedQuery } from './auth';
import { deviceKindValidator } from './schema';
import type { Doc, Id } from './_generated/dataModel';
import type { MutationCtx } from './_generated/server';

type DeviceKind = Doc<'factors'>['device'] & string;

const canonical: Record<DeviceKind, { name: string; kind: Doc<'factors'>['kind']; unit: string; aggregation: 'level' | 'amount'; exogenous: boolean }> = {
  sleepSession: { name: 'Sleep', kind: 'interval', unit: '', aggregation: 'level', exogenous: false },
  heartRate: { name: 'Heart rate', kind: 'measure', unit: 'bpm', aggregation: 'level', exogenous: false },
  steps: { name: 'Steps', kind: 'measure', unit: 'steps', aggregation: 'amount', exogenous: false },
  hrv: { name: 'HRV', kind: 'measure', unit: 'ms', aggregation: 'level', exogenous: false },
  spo2: { name: 'Blood oxygen', kind: 'measure', unit: '%', aggregation: 'level', exogenous: false },
  temperature: { name: 'Room temperature', kind: 'measure', unit: '°C', aggregation: 'level', exogenous: true },
  humidity: { name: 'Room humidity', kind: 'measure', unit: '%', aggregation: 'level', exogenous: true },
};

/** Find the factor linked to a device stream, adopting a same-named unlinked factor or creating one. */
const factorFor = async (ctx: MutationCtx, device: DeviceKind): Promise<Id<'factors'>> => {
  const all = await ctx.db.query('factors').collect();
  const linked = all.find((f) => f.device === device);
  if (linked !== undefined) return linked._id;
  const spec = canonical[device];
  const sameName = all.find((f) => f.device === undefined && f.kind === spec.kind && f.name.toLowerCase() === spec.name.toLowerCase());
  if (sameName !== undefined) {
    await ctx.db.patch(sameName._id, { device, aggregation: spec.aggregation, subjective: false, ...(spec.exogenous ? { exogenous: true } : {}) });
    return sameName._id;
  }
  const last = await ctx.db.query('factors').withIndex('by_sortOrder').order('desc').first();
  return ctx.db.insert('factors', {
    name: spec.name,
    kind: spec.kind,
    scaleMin: 0,
    scaleMax: 1,
    lowLabel: '',
    highLabel: '',
    unit: spec.unit,
    controllable: false,
    askAtCheckin: false,
    archived: false,
    sortOrder: (last?.sortOrder ?? 0) + 1,
    device,
    exogenous: spec.exogenous,
    subjective: false,
    aggregation: spec.aggregation,
    amounts: [],
    presets: [],
  });
};

const sampleValidator = v.object({ kind: deviceKindValidator, bucketStart: v.number(), value: v.number(), count: v.number() });
const sessionValidator = v.object({ externalId: v.string(), kind: deviceKindValidator, start: v.number(), end: v.number(), note: v.optional(v.string()) });

/** Idempotent upsert of a batch pushed by the companion app. Called from the HTTP action. */
export const ingest = internalMutation({
  args: {
    deviceName: v.string(),
    samples: v.array(sampleValidator),
    sessions: v.array(sessionValidator),
    coveredUntil: v.number(),
  },
  handler: async (ctx, { deviceName, samples, sessions, coveredUntil }) => {
    let upserted = 0;
    for (const s of samples) {
      const existing = await ctx.db
        .query('deviceSamples')
        .withIndex('by_kind_bucket', (q) => q.eq('kind', s.kind).eq('bucketStart', s.bucketStart))
        .first();
      if (existing === null) await ctx.db.insert('deviceSamples', s);
      else if (existing.value !== s.value || existing.count !== s.count) await ctx.db.patch(existing._id, { value: s.value, count: s.count });
      upserted += 1;
    }
    let sessionsWritten = 0;
    for (const sess of sessions) {
      if (sess.end <= sess.start) continue;
      const factorId = await factorFor(ctx, sess.kind);
      const existing = await ctx.db.query('entries').withIndex('by_externalId', (q) => q.eq('externalId', sess.externalId)).first();
      const fields = { factorId, at: sess.start, endAt: sess.end, source: 'device' as const, externalId: sess.externalId, ...(sess.note !== undefined ? { note: sess.note } : {}) };
      // Health Connect is the source of truth for device spans: a session that overlaps an older device
      // span with a different record id supersedes it (the exporter re-wrote the night).
      const overlapping = (await ctx.db.query('entries').withIndex('by_factor_at', (q) => q.eq('factorId', factorId).gte('at', sess.start - 24 * 3_600_000).lte('at', sess.end)).collect()).filter(
        (e) => e.source === 'device' && e.externalId !== sess.externalId && e.endAt !== undefined && e.endAt > sess.start && e.at < sess.end,
      );
      await Promise.all(overlapping.map((e) => ctx.db.delete(e._id)));
      if (existing === null) await ctx.db.insert('entries', { ...fields, recordedAt: Date.now() });
      else if (existing.at !== sess.start || existing.endAt !== sess.end || existing.note !== sess.note) await ctx.db.patch(existing._id, { at: sess.start, endAt: sess.end, ...(sess.note !== undefined ? { note: sess.note } : {}) });
      sessionsWritten += 1;
    }
    // Make sure every continuous stream has its factor, so the analysis can pick it up.
    for (const kind of new Set(samples.map((s) => s.kind))) await factorFor(ctx, kind);
    const sync = await ctx.db.query('deviceSyncs').withIndex('by_deviceName', (q) => q.eq('deviceName', deviceName)).first();
    const record = { deviceName, lastSeenAt: Date.now(), lastPayload: { samples: samples.length, sessions: sessions.length }, coveredUntil };
    if (sync === null) await ctx.db.insert('deviceSyncs', record);
    else await ctx.db.patch(sync._id, record);
    return { samples: upserted, sessions: sessionsWritten };
  },
});

export const samplesPage = authedQuery({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, { paginationOpts }) => ctx.db.query('deviceSamples').withIndex('by_kind_bucket').order('asc').paginate(paginationOpts),
});

export const syncs = authedQuery({
  args: {},
  handler: async (ctx) => ctx.db.query('deviceSyncs').collect(),
});

/** Latest bucket per stream, so the companion app can resume where it left off. */
export const cursor = authedQuery({
  args: {},
  handler: async (ctx) => {
    const out: Record<string, number> = {};
    for (const kind of ['heartRate', 'steps', 'hrv', 'spo2', 'temperature', 'humidity'] as const) {
      const last = await ctx.db
        .query('deviceSamples')
        .withIndex('by_kind_bucket', (q) => q.eq('kind', kind))
        .order('desc')
        .first();
      if (last !== null) out[kind] = last.bucketStart;
    }
    return out;
  },
});

export const cursorInternal = internalQuery({
  args: {},
  handler: async (ctx) => {
    const out: Record<string, number> = {};
    for (const kind of ['heartRate', 'steps', 'hrv', 'spo2', 'temperature', 'humidity'] as const) {
      const last = await ctx.db
        .query('deviceSamples')
        .withIndex('by_kind_bucket', (q) => q.eq('kind', kind))
        .order('desc')
        .first();
      if (last !== null) out[kind] = last.bucketStart;
    }
    let latestEnd = 0;
    for await (const e of ctx.db.query('entries').withIndex('by_externalId', (q) => q.gte('externalId', 'hc:'))) {
      if (e.source === 'device' && e.endAt !== undefined && e.endAt > latestEnd) latestEnd = e.endAt;
    }
    if (latestEnd > 0) out.sleepSession = latestEnd;
    return out;
  },
});
