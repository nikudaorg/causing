import { v } from 'convex/values';
import { internalMutation, internalQuery } from './_generated/server';
import { authedMutation, authedQuery } from './auth';

/** VAPID public key the browser needs to subscribe. */
export const publicKey = authedQuery({
  args: {},
  handler: async () => process.env.VAPID_PUBLIC_KEY ?? '',
});

export const mine = authedQuery({
  args: { endpoint: v.string() },
  handler: async (ctx, { endpoint }) => {
    const row = await ctx.db.query('pushSubscriptions').withIndex('by_endpoint', (q) => q.eq('endpoint', endpoint)).first();
    return row === null ? undefined : { createdAt: row.createdAt, lastUsedAt: row.lastUsedAt, failures: row.failures };
  },
});

export const count = authedQuery({
  args: {},
  handler: async (ctx) => (await ctx.db.query('pushSubscriptions').collect()).length,
});

export const subscribe = authedMutation({
  args: { endpoint: v.string(), p256dh: v.string(), auth: v.string(), userAgent: v.string() },
  handler: async (ctx, args) => {
    const existing = await ctx.db.query('pushSubscriptions').withIndex('by_endpoint', (q) => q.eq('endpoint', args.endpoint)).first();
    if (existing === null) await ctx.db.insert('pushSubscriptions', { ...args, createdAt: Date.now(), lastUsedAt: Date.now(), failures: 0 });
    else await ctx.db.patch(existing._id, { p256dh: args.p256dh, auth: args.auth, userAgent: args.userAgent, failures: 0 });
  },
});

export const unsubscribe = authedMutation({
  args: { endpoint: v.string() },
  handler: async (ctx, { endpoint }) => {
    const existing = await ctx.db.query('pushSubscriptions').withIndex('by_endpoint', (q) => q.eq('endpoint', endpoint)).first();
    if (existing !== null) await ctx.db.delete(existing._id);
  },
});

export const all = internalQuery({
  args: {},
  handler: async (ctx) => ctx.db.query('pushSubscriptions').collect(),
});

export const markResult = internalMutation({
  args: { endpoint: v.string(), ok: v.boolean(), gone: v.boolean() },
  handler: async (ctx, { endpoint, ok, gone }) => {
    const row = await ctx.db.query('pushSubscriptions').withIndex('by_endpoint', (q) => q.eq('endpoint', endpoint)).first();
    if (row === null) return;
    if (gone || row.failures >= 5) {
      await ctx.db.delete(row._id);
      return;
    }
    await ctx.db.patch(row._id, ok ? { lastUsedAt: Date.now(), failures: 0 } : { failures: row.failures + 1 });
  },
});

export const checkinIsPending = internalQuery({
  args: { checkinId: v.id('checkins') },
  handler: async (ctx, { checkinId }) => {
    const c = await ctx.db.get(checkinId);
    return c !== null && c.status === 'pending';
  },
});

/** Diagnostics for the CLI: check-ins around now and what the scheduler holds for them. */
export const debugState = internalQuery({
  args: {},
  handler: async (ctx) => {
    const settings = await ctx.db.query('settings').first();
    const now = Date.now();
    const checkins = (await ctx.db.query('checkins').withIndex('by_status_scheduledAt').collect())
      .filter((c) => c.scheduledAt > now - 2 * 86_400_000)
      .map((c) => ({ id: c._id, dayKey: c.dayKey, status: c.status, scheduledAt: new Date(c.scheduledAt).toISOString() }));
    const jobs = (await ctx.db.system.query('_scheduled_functions').collect()).map((j) => ({ name: j.name, at: new Date(j.scheduledTime).toISOString(), state: j.state.kind, args: JSON.stringify(j.args).slice(0, 80), completed: j.completedTime === undefined ? undefined : new Date(j.completedTime).toISOString() }));
    const subs = (await ctx.db.query('pushSubscriptions').collect()).map((s) => ({ ua: s.userAgent.slice(0, 40), failures: s.failures, lastUsedAt: new Date(s.lastUsedAt).toISOString() }));
    return { now: new Date(now).toISOString(), timezone: settings?.timezone, checkinsPerDay: settings?.checkinsPerDay, wake: [settings?.wakeStartMinutes, settings?.wakeEndMinutes], checkins, jobs, subs };
  },
});
