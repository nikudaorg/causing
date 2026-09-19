import { v } from 'convex/values';
import { authedMutation, authedQuery } from './auth';
import { factorKindValidator } from './schema';

const factorFields = {
  name: v.string(),
  kind: factorKindValidator,
  scaleMin: v.number(),
  scaleMax: v.number(),
  lowLabel: v.string(),
  highLabel: v.string(),
  unit: v.string(),
  controllable: v.boolean(),
  askAtCheckin: v.boolean(),
} as const;

export const list = authedQuery({
  args: {},
  handler: async (ctx) => ctx.db.query('factors').withIndex('by_sortOrder').collect(),
});

export const create = authedMutation({
  args: factorFields,
  handler: async (ctx, args) => {
    const last = await ctx.db.query('factors').withIndex('by_sortOrder').order('desc').first();
    const sortOrder = (last?.sortOrder ?? 0) + 1;
    return ctx.db.insert('factors', { ...args, archived: false, sortOrder });
  },
});

export const update = authedMutation({
  args: { id: v.id('factors'), ...factorFields },
  handler: async (ctx, { id, ...fields }) => {
    await ctx.db.patch(id, fields);
  },
});

export const setArchived = authedMutation({
  args: { id: v.id('factors'), archived: v.boolean() },
  handler: async (ctx, { id, archived }) => {
    await ctx.db.patch(id, { archived });
  },
});

export const reorder = authedMutation({
  args: { ids: v.array(v.id('factors')) },
  handler: async (ctx, { ids }) => {
    await Promise.all(ids.map((id, i) => ctx.db.patch(id, { sortOrder: i + 1 })));
  },
});

/** Permanently delete a factor and every entry that references it. */
export const remove = authedMutation({
  args: { id: v.id('factors') },
  handler: async (ctx, { id }) => {
    const entries = await ctx.db
      .query('entries')
      .withIndex('by_factor_at', (q) => q.eq('factorId', id))
      .collect();
    await Promise.all(entries.map((e) => ctx.db.delete(e._id)));
    const experiments = await ctx.db.query('experiments').collect();
    await Promise.all(
      experiments
        .filter((x) => x.causeFactorId === id || x.outcomeFactorIds.includes(id))
        .map((x) => ctx.db.delete(x._id)),
    );
    await ctx.db.delete(id);
  },
});
