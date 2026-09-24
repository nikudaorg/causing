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
  v.literal('device'),
);

export const deviceKindValidator = v.union(
  v.literal('sleepSession'),
  v.literal('heartRate'),
  v.literal('steps'),
  v.literal('hrv'),
  v.literal('spo2'),
  v.literal('temperature'),
  v.literal('humidity'),
);

export const aggregationValidator = v.union(v.literal('level'), v.literal('amount'));

export const amountSpecValidator = v.object({ key: v.string(), label: v.string(), unit: v.string(), presets: v.array(v.number()) });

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
    device: v.optional(deviceKindValidator),
    // Optional so rows written before these existed stay valid; code applies defaults.
    exogenous: v.optional(v.boolean()),
    subjective: v.optional(v.boolean()),
    aggregation: v.optional(aggregationValidator),
    amounts: v.optional(v.array(amountSpecValidator)),
    presets: v.optional(v.array(v.number())),
  }).index('by_sortOrder', ['sortOrder']),

  /** Background knowledge: "cause cannot affect effect". */
  constraints: defineTable({
    causeFactorId: v.id('factors'),
    effectFactorId: v.id('factors'),
    note: v.optional(v.string()),
  }).index('by_cause', ['causeFactorId']),

  entries: defineTable({
    factorId: v.id('factors'),
    at: v.number(),
    endAt: v.optional(v.number()),
    value: v.optional(v.number()),
    note: v.optional(v.string()),
    recordedAt: v.number(),
    source: entrySourceValidator,
    checkinId: v.optional(v.id('checkins')),
    externalId: v.optional(v.string()),
    amounts: v.optional(v.record(v.string(), v.number())),
  })
    .index('by_at', ['at'])
    .index('by_factor_at', ['factorId', 'at'])
    .index('by_externalId', ['externalId']),

  /** Continuous device streams, bucketed to 5 minutes. One row per (kind, bucket). */
  deviceSamples: defineTable({
    kind: deviceKindValidator,
    bucketStart: v.number(),
    value: v.number(),
    count: v.number(),
  }).index('by_kind_bucket', ['kind', 'bucketStart']),

  /** Last successful push per device, for the Settings screen. */
  deviceSyncs: defineTable({
    deviceName: v.string(),
    lastSeenAt: v.number(),
    lastPayload: v.object({ samples: v.number(), sessions: v.number() }),
    coveredUntil: v.number(),
  }).index('by_deviceName', ['deviceName']),

  checkins: defineTable({
    dayKey: v.string(),
    scheduledAt: v.number(),
    status: v.union(v.literal('pending'), v.literal('done'), v.literal('skipped'), v.literal('missed')),
    resolvedAt: v.optional(v.number()),
    /** The scheduled push for this check-in, so the cron can tell a queued one from a lost one. */
    pushJobId: v.optional(v.id('_scheduled_functions')),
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
    /** Govee device to poll, as "sku|deviceId". */
    goveeDevice: v.optional(v.string()),
    /** IANA time zone of the owner, so the server can place check-ins inside the waking window. */
    timezone: v.optional(v.string()),
  }),

  /** Web Push subscriptions, one per browser/device. */
  pushSubscriptions: defineTable({
    endpoint: v.string(),
    p256dh: v.string(),
    auth: v.string(),
    userAgent: v.string(),
    createdAt: v.number(),
    lastUsedAt: v.number(),
    failures: v.number(),
  }).index('by_endpoint', ['endpoint']),

  /** Status of the Govee poller, for the Settings screen. */
  goveeStatus: defineTable({
    lastPollAt: v.number(),
    ok: v.boolean(),
    message: v.string(),
    temperatureC: v.optional(v.number()),
    humidity: v.optional(v.number()),
  }),
});
