import { paginationOptsValidator } from 'convex/server';
import { v } from 'convex/values';
import { authedMutation, authedQuery } from './auth';
import { entrySourceValidator } from './schema';

export const page = authedQuery({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, { paginationOpts }) =>
    ctx.db.query('entries').withIndex('by_at').order('asc').paginate(paginationOpts),
});

export const inRange = authedQuery({
  args: { from: v.number(), to: v.number() },
  handler: async (ctx, { from, to }) =>
    ctx.db
      .query('entries')
      .withIndex('by_at', (q) => q.gte('at', from).lt('at', to))
      .collect(),
});

/** Interval entries that have started but not ended. */
export const open = authedQuery({
  args: {},
  handler: async (ctx) => {
    const factors = await ctx.db.query('factors').collect();
    const intervalIds = new Set(factors.filter((f) => f.kind === 'interval').map((f) => f._id));
    const recent = await ctx.db
      .query('entries')
      .withIndex('by_at', (q) => q.gte('at', Date.now() - 48 * 3_600_000))
      .collect();
    return recent.filter((e) => intervalIds.has(e.factorId) && e.endAt === undefined);
  },
});

export const create = authedMutation({
  args: {
    factorId: v.id('factors'),
    at: v.number(),
    endAt: v.optional(v.number()),
    value: v.optional(v.number()),
    note: v.optional(v.string()),
    source: entrySourceValidator,
    checkinId: v.optional(v.id('checkins')),
    amounts: v.optional(v.record(v.string(), v.number())),
  },
  handler: async (ctx, args) => ctx.db.insert('entries', { ...args, recordedAt: Date.now() }),
});

export const update = authedMutation({
  args: {
    id: v.id('entries'),
    at: v.number(),
    endAt: v.optional(v.number()),
    value: v.optional(v.number()),
    note: v.optional(v.string()),
    amounts: v.optional(v.record(v.string(), v.number())),
  },
  handler: async (ctx, { id, ...fields }) => {
    const current = await mustGet(ctx, id);
    const { endAt, value, note, amounts, ...keep } = current;
    await ctx.db.replace(id, { ...keep, ...fields });
  },
});

export const finishInterval = authedMutation({
  args: { id: v.id('entries'), endAt: v.number(), amounts: v.optional(v.record(v.string(), v.number())) },
  handler: async (ctx, { id, endAt, amounts }) => {
    await ctx.db.patch(id, { endAt, ...(amounts !== undefined ? { amounts } : {}) });
  },
});

export const remove = authedMutation({
  args: { id: v.id('entries') },
  handler: async (ctx, { id }) => {
    await ctx.db.delete(id);
  },
});

const mustGet = async (ctx: { db: { get: (id: any) => Promise<any> } }, id: any) => {
  const doc = await ctx.db.get(id);
  if (doc === null) throw new Error('entry not found');
  const { _id, _creationTime, ...rest } = doc;
  return rest;
};
