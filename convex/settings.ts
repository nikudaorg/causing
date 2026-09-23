import { v } from 'convex/values';
import { authedMutation, authedQuery } from './auth';

const defaults = { wakeStartMinutes: 8 * 60, wakeEndMinutes: 23 * 60, checkinsPerDay: 3 };

export const get = authedQuery({
  args: {},
  handler: async (ctx) => {
    const row = await ctx.db.query('settings').first();
    return row === null ? { ...defaults, goveeDevice: undefined } : { wakeStartMinutes: row.wakeStartMinutes, wakeEndMinutes: row.wakeEndMinutes, checkinsPerDay: row.checkinsPerDay, goveeDevice: row.goveeDevice };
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

export const setGoveeDevice = authedMutation({
  args: { goveeDevice: v.optional(v.string()) },
  handler: async (ctx, { goveeDevice }) => {
    const row = await ctx.db.query('settings').first();
    if (row === null) await ctx.db.insert('settings', { ...defaults, ...(goveeDevice !== undefined ? { goveeDevice } : {}) });
    else {
      const { _id, _creationTime, goveeDevice: _old, ...rest } = row;
      await ctx.db.replace(_id, { ...rest, ...(goveeDevice !== undefined ? { goveeDevice } : {}) });
    }
  },
});
