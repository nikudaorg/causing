import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';

export const factorKindValidator = v.union(
  v.literal('event'),
  v.literal('interval'),
  v.literal('rating'),
  v.literal('measure'),
);

export const entrySourceValidator = v.union(
  v.literal('manual'),
  v.literal('checkin'),
  v.literal('experiment'),
  v.literal('demo'),
);

export const armValidator = v.union(v.literal('do'), v.literal('dont'));

export default defineSchema({
  factors: defineTable({
    name: v.string(),
    kind: factorKindValidator,
    scaleMin: v.number(),
    scaleMax: v.number(),
    lowLabel: v.string(),
    highLabel: v.string(),
    unit: v.string(),
    controllable: v.boolean(),
    askAtCheckin: v.boolean(),
    archived: v.boolean(),
    sortOrder: v.number(),
  }).index('by_sortOrder', ['sortOrder']),

  entries: defineTable({
    factorId: v.id('factors'),
    at: v.number(),
    endAt: v.optional(v.number()),
    value: v.optional(v.number()),
    note: v.optional(v.string()),
    recordedAt: v.number(),
    source: entrySourceValidator,
    checkinId: v.optional(v.id('checkins')),
  })
    .index('by_at', ['at'])
    .index('by_factor_at', ['factorId', 'at']),

  checkins: defineTable({
    dayKey: v.string(),
    scheduledAt: v.number(),
    status: v.union(v.literal('pending'), v.literal('done'), v.literal('skipped'), v.literal('missed')),
    resolvedAt: v.optional(v.number()),
  })
    .index('by_day', ['dayKey'])
    .index('by_status_scheduledAt', ['status', 'scheduledAt']),

  experiments: defineTable({
    causeFactorId: v.id('factors'),
    outcomeFactorIds: v.array(v.id('factors')),
    startDayKey: v.string(),
    lengthDays: v.number(),
    status: v.union(v.literal('active'), v.literal('done'), v.literal('abandoned')),
    assignments: v.array(v.object({ dayKey: v.string(), arm: armValidator })),
    instructions: v.string(),
    createdAt: v.number(),
  }).index('by_status', ['status']),

  settings: defineTable({
    wakeStartMinutes: v.number(),
    wakeEndMinutes: v.number(),
    checkinsPerDay: v.number(),
  }),
});
