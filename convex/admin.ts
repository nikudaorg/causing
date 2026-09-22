import { v } from 'convex/values';
import { authedMutation } from './auth';
import { entrySourceValidator, factorKindValidator } from './schema';

/** Delete everything. Used by Settings after an explicit confirmation. */
export const wipe = authedMutation({
  args: {},
  handler: async (ctx) => {
    for (const table of ['entries', 'checkins', 'experiments', 'factors', 'settings'] as const) {
      const rows = await ctx.db.query(table).collect();
      await Promise.all(rows.map((r) => ctx.db.delete(r._id)));
    }
  },
});

/** Bulk insert used by the demo-data loader; entries reference factors by their position in `factors`. */
export const bulkInsert = authedMutation({
  args: {
    factors: v.array(
      v.object({
        name: v.string(),
        kind: factorKindValidator,
        scaleMin: v.number(),
        scaleMax: v.number(),
        lowLabel: v.string(),
        highLabel: v.string(),
        unit: v.string(),
        controllable: v.boolean(),
        askAtCheckin: v.boolean(),
      }),
    ),
    entries: v.array(
      v.object({
        factorIndex: v.number(),
        at: v.number(),
        endAt: v.optional(v.number()),
        value: v.optional(v.number()),
        recordedAt: v.number(),
        source: entrySourceValidator,
      }),
    ),
  },
  handler: async (ctx, { factors, entries }) => {
    const last = await ctx.db.query('factors').withIndex('by_sortOrder').order('desc').first();
    let sortOrder = last?.sortOrder ?? 0;
    const ids = [];
    for (const f of factors) {
      sortOrder += 1;
      ids.push(await ctx.db.insert('factors', { ...f, archived: false, sortOrder }));
    }
    for (const e of entries) {
      const factorId = ids[e.factorIndex];
      if (factorId === undefined) throw new Error(`bad factorIndex ${e.factorIndex}`);
      const { factorIndex: _ignored, ...rest } = e;
      await ctx.db.insert('entries', { ...rest, factorId });
    }
    return ids;
  },
});

/** Append entries to existing factors (used by demo loader in chunks). */
export const bulkInsertEntries = authedMutation({
  args: {
    entries: v.array(
      v.object({
        factorId: v.id('factors'),
        at: v.number(),
        endAt: v.optional(v.number()),
        value: v.optional(v.number()),
        recordedAt: v.number(),
        source: entrySourceValidator,
      }),
    ),
  },
  handler: async (ctx, { entries }) => {
    for (const e of entries) await ctx.db.insert('entries', e);
  },
});

/** Remove all demo-sourced entries and the factors that only had demo data. */
export const clearDemo = authedMutation({
  args: {},
  handler: async (ctx) => {
    const entries = await ctx.db.query('entries').collect();
    const demo = entries.filter((e) => e.source === 'demo');
    await Promise.all(demo.map((e) => ctx.db.delete(e._id)));
    return demo.length;
  },
});

/** Remove everything a device pushed: sample buckets, device-sourced spans, and sync records. Factors stay. */
export const clearDeviceData = authedMutation({
  args: {},
  handler: async (ctx) => {
    const samples = await ctx.db.query('deviceSamples').collect();
    await Promise.all(samples.map((s) => ctx.db.delete(s._id)));
    const entries = (await ctx.db.query('entries').collect()).filter((e) => e.source === 'device');
    await Promise.all(entries.map((e) => ctx.db.delete(e._id)));
    const syncs = await ctx.db.query('deviceSyncs').collect();
    await Promise.all(syncs.map((s) => ctx.db.delete(s._id)));
    return { samples: samples.length, entries: entries.length };
  },
});
