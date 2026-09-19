import { v } from 'convex/values';
import { authedMutation, authedQuery } from './auth';

const defaults = { wakeStartMinutes: 8 * 60, wakeEndMinutes: 23 * 60, checkinsPerDay: 3 };

export const get = authedQuery({
  args: {},
  handler: async (ctx) => {
    const row = await ctx.db.query('settings').first();
    return row === null ? defaults : { wakeStartMinutes: row.wakeStartMinutes, wakeEndMinutes: row.wakeEndMinutes, checkinsPerDay: row.checkinsPerDay };
  },
});

export const save = authedMutation({
  args: { wakeStartMinutes: v.number(), wakeEndMinutes: v.number(), checkinsPerDay: v.number() },
  handler: async (ctx, args) => {
    const row = await ctx.db.query('settings').first();
    if (row === null) await ctx.db.insert('settings', args);
    else await ctx.db.patch(row._id, args);
  },
});
