import { v } from 'convex/values';
import { internalMutation, internalQuery } from './_generated/server';
import { authedQuery } from './auth';

export const chosenDevice = internalQuery({
  args: {},
  handler: async (ctx) => (await ctx.db.query('settings').first())?.goveeDevice,
});

export const record = internalMutation({
  args: { ok: v.boolean(), message: v.string(), temperatureC: v.optional(v.number()), humidity: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const row = await ctx.db.query('goveeStatus').first();
    const doc = { lastPollAt: Date.now(), ...args };
    if (row === null) await ctx.db.insert('goveeStatus', doc);
    else await ctx.db.replace(row._id, doc);
  },
});

export const status = authedQuery({
  args: {},
  handler: async (ctx) => {
    const row = await ctx.db.query('goveeStatus').first();
    return row === null ? undefined : { lastPollAt: row.lastPollAt, ok: row.ok, message: row.message, temperatureC: row.temperatureC, humidity: row.humidity };
  },
});
