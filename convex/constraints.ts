import { v } from 'convex/values';
import { authedMutation, authedQuery } from './auth';

/** "cause cannot affect effect" assertions. Exogenous factors are handled by the factor flag. */
export const list = authedQuery({
  args: {},
  handler: async (ctx) => ctx.db.query('constraints').collect(),
});

export const add = authedMutation({
  args: { causeFactorId: v.id('factors'), effectFactorId: v.id('factors'), note: v.optional(v.string()) },
  handler: async (ctx, args) => {
    if (args.causeFactorId === args.effectFactorId) return { kind: 'sameFactor' as const };
    const existing = (await ctx.db.query('constraints').withIndex('by_cause', (q) => q.eq('causeFactorId', args.causeFactorId)).collect()).find((c) => c.effectFactorId === args.effectFactorId);
    if (existing !== undefined) return { kind: 'exists' as const };
    await ctx.db.insert('constraints', args);
    return { kind: 'added' as const };
  },
});

export const remove = authedMutation({
  args: { id: v.id('constraints') },
  handler: async (ctx, { id }) => {
    await ctx.db.delete(id);
  },
});
