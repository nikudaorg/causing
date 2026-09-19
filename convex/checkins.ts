import { v } from 'convex/values';
import { authedMutation, authedQuery } from './auth';

export const forDay = authedQuery({
  args: { dayKey: v.string() },
  handler: async (ctx, { dayKey }) =>
    ctx.db.query('checkins').withIndex('by_day', (q) => q.eq('dayKey', dayKey)).collect(),
});

/** Create the day's random check-in times if none exist yet. First writer wins. */
export const ensureDay = authedMutation({
  args: { dayKey: v.string(), scheduledAts: v.array(v.number()) },
  handler: async (ctx, { dayKey, scheduledAts }) => {
    const existing = await ctx.db.query('checkins').withIndex('by_day', (q) => q.eq('dayKey', dayKey)).first();
    if (existing !== null) return { kind: 'alreadyScheduled' as const };
    await Promise.all(scheduledAts.map((scheduledAt) => ctx.db.insert('checkins', { dayKey, scheduledAt, status: 'pending' })));
    return { kind: 'scheduled' as const, count: scheduledAts.length };
  },
});

export const resolve = authedMutation({
  args: { id: v.id('checkins'), status: v.union(v.literal('done'), v.literal('skipped'), v.literal('missed')) },
  handler: async (ctx, { id, status }) => {
    await ctx.db.patch(id, { status, resolvedAt: Date.now() });
  },
});

/** Mark stale pending check-ins (older than `olderThan`) as missed. */
export const expire = authedMutation({
  args: { olderThan: v.number() },
  handler: async (ctx, { olderThan }) => {
    const stale = await ctx.db
      .query('checkins')
      .withIndex('by_status_scheduledAt', (q) => q.eq('status', 'pending').lt('scheduledAt', olderThan))
      .collect();
    await Promise.all(stale.map((c) => ctx.db.patch(c._id, { status: 'missed', resolvedAt: Date.now() })));
    return stale.length;
  },
});

export const stats = authedQuery({
  args: {},
  handler: async (ctx) => {
    const all = await ctx.db.query('checkins').collect();
    const count = (s: string) => all.filter((c) => c.status === s).length;
    return { done: count('done'), skipped: count('skipped'), missed: count('missed'), pending: count('pending') };
  },
});
