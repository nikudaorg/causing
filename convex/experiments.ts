import { v } from 'convex/values';
import { authedMutation, authedQuery } from './auth';
import { armValidator } from './schema';

export const list = authedQuery({
  args: {},
  handler: async (ctx) => ctx.db.query('experiments').order('desc').collect(),
});

export const create = authedMutation({
  args: {
    causeFactorId: v.id('factors'),
    outcomeFactorIds: v.array(v.id('factors')),
    startDayKey: v.string(),
    lengthDays: v.number(),
    assignments: v.array(v.object({ dayKey: v.string(), arm: armValidator })),
    instructions: v.string(),
  },
  handler: async (ctx, args) =>
    ctx.db.insert('experiments', { ...args, status: 'active', createdAt: Date.now() }),
});

export const setStatus = authedMutation({
  args: { id: v.id('experiments'), status: v.union(v.literal('active'), v.literal('done'), v.literal('abandoned')) },
  handler: async (ctx, { id, status }) => {
    await ctx.db.patch(id, { status });
  },
});

export const remove = authedMutation({
  args: { id: v.id('experiments') },
  handler: async (ctx, { id }) => {
    await ctx.db.delete(id);
  },
});
