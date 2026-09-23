import { v } from 'convex/values';
import { authedMutation, authedQuery } from './auth';

const defaults = { wakeStartMinutes: 8 * 60, wakeEndMinutes: 23 * 60, checkinsPerDay: 3 };

export const get = authedQuery({
  args: {},
  handler: async (ctx) => {
    const row = await ctx.db.query('settings').first();
    return row === null ? { ...defaults, goveeDevice: undefined, timezone: undefined } : { wakeStartMinutes: row.wakeStartMinutes, wakeEndMinutes: row.wakeEndMinutes, checkinsPerDay: row.checkinsPerDay, goveeDevice: row.goveeDevice, timezone: row.timezone };
  },
});

export const save = authedMutation({
  args: { wakeStartMinutes: v.number(), wakeEndMinutes: v.number(), checkinsPerDay: v.number(), timezone: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const row = await ctx.db.query('settings').first();
    if (row === null) await ctx.db.insert('settings', args);
    else await ctx.db.patch(row._id, args);
  },
});

/** The browser reports its zone on load; the server needs it to place check-ins. */
export const setTimezone = authedMutation({
  args: { timezone: v.string() },
  handler: async (ctx, { timezone }) => {
    const row = await ctx.db.query('settings').first();
    if (row === null) await ctx.db.insert('settings', { ...defaults, timezone });
    else if (row.timezone !== timezone) await ctx.db.patch(row._id, { timezone });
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
