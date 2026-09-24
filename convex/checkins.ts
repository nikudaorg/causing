import { v } from 'convex/values';
import { internal } from './_generated/api';
import { internalMutation, type MutationCtx } from './_generated/server';
import { authedMutation, authedQuery } from './auth';
import { zonedDayKey, zonedInstant } from './zoned';

export const forDay = authedQuery({
  args: { dayKey: v.string() },
  handler: async (ctx, { dayKey }) =>
    ctx.db.query('checkins').withIndex('by_day', (q) => q.eq('dayKey', dayKey)).collect(),
});

/** Insert the day's check-ins and schedule a push for each. First writer wins. */
const insertDay = async (ctx: MutationCtx, dayKey: string, scheduledAts: readonly number[]) => {
  const existing = await ctx.db.query('checkins').withIndex('by_day', (q) => q.eq('dayKey', dayKey)).first();
  if (existing !== null) return { kind: 'alreadyScheduled' as const };
  for (const scheduledAt of scheduledAts) {
    const id = await ctx.db.insert('checkins', { dayKey, scheduledAt, status: 'pending' });
    const pushJobId = await ctx.scheduler.runAt(scheduledAt, internal.push.sendCheckin, { checkinId: id });
    await ctx.db.patch(id, { pushJobId });
  }
  return { kind: 'scheduled' as const, count: scheduledAts.length };
};

/**
 * Make sure every future pending check-in has a live push job. Heals check-ins
 * created before pushes existed, or whose job was lost or cancelled.
 */
const reconcilePushJobs = async (ctx: MutationCtx): Promise<number> => {
  const now = Date.now();
  const pending = await ctx.db
    .query('checkins')
    .withIndex('by_status_scheduledAt', (q) => q.eq('status', 'pending').gt('scheduledAt', now))
    .collect();
  let fixed = 0;
  for (const c of pending) {
    const job = c.pushJobId === undefined ? null : await ctx.db.system.get(c.pushJobId);
    if (job !== null && job.state.kind === 'pending') continue;
    const pushJobId = await ctx.scheduler.runAt(c.scheduledAt, internal.push.sendCheckin, { checkinId: c._id });
    await ctx.db.patch(c._id, { pushJobId });
    fixed += 1;
  }
  return fixed;
};

/** Random moments inside [start, end], at least 40 minutes apart. */
const randomMoments = (start: number, end: number, n: number): number[] => {
  if (n === 0 || end - start < 30 * 60_000) return [];
  const times: number[] = [];
  for (let i = 0; i < n; i += 1) times.push(start + Math.random() * (end - start));
  times.sort((a, b) => a - b);
  return times.filter((t, i) => i === 0 || t - (times[i - 1] ?? 0) > 40 * 60_000);
};

/** Client-side fallback: the browser proposes times for its local day. */
export const ensureDay = authedMutation({
  args: { dayKey: v.string(), scheduledAts: v.array(v.number()) },
  handler: async (ctx, { dayKey, scheduledAts }) => insertDay(ctx, dayKey, scheduledAts),
});

/** Cron: create today's check-ins in the owner's zone if the app has not done it yet. */
export const ensureToday = internalMutation({
  args: {},
  handler: async (ctx) => {
    const healed = await reconcilePushJobs(ctx);
    const settings = await ctx.db.query('settings').first();
    if (settings === null || settings.timezone === undefined || settings.checkinsPerDay === 0) return { kind: 'notConfigured' as const, healed };
    const now = Date.now();
    const dayKey = zonedDayKey(now, settings.timezone);
    const start = Math.max(now + 5 * 60_000, zonedInstant(dayKey, settings.wakeStartMinutes, settings.timezone));
    const end = zonedInstant(dayKey, settings.wakeEndMinutes, settings.timezone);
    const result = await insertDay(ctx, dayKey, randomMoments(start, end, settings.checkinsPerDay));
    return { ...result, healed };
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

/** CLI helper: one extra check-in shortly from now, with its push, for verifying delivery. */
export const addExtra = internalMutation({
  args: { minutesFromNow: v.number() },
  handler: async (ctx, { minutesFromNow }) => {
    const settings = await ctx.db.query('settings').first();
    const tz = settings?.timezone ?? 'UTC';
    const scheduledAt = Date.now() + minutesFromNow * 60_000;
    const id = await ctx.db.insert('checkins', { dayKey: zonedDayKey(scheduledAt, tz), scheduledAt, status: 'pending' });
    const pushJobId = await ctx.scheduler.runAt(scheduledAt, internal.push.sendCheckin, { checkinId: id });
    await ctx.db.patch(id, { pushJobId });
    return { id, at: new Date(scheduledAt).toISOString() };
  },
});
