import { z } from 'zod';

// Canonical domain definitions shared by the Convex backend and the client.

export const factorKinds = ['event', 'interval', 'rating', 'measure'] as const;
export type FactorKind = (typeof factorKinds)[number];

export const entrySources = ['manual', 'checkin', 'experiment', 'demo', 'device'] as const;
export type EntrySource = (typeof entrySources)[number];

export const experimentArms = ['do', 'dont'] as const;
export type ExperimentArm = (typeof experimentArms)[number];

export const experimentStatuses = ['active', 'done', 'abandoned'] as const;
export type ExperimentStatus = (typeof experimentStatuses)[number];

export const checkinStatuses = ['pending', 'done', 'skipped', 'missed'] as const;
export type CheckinStatus = (typeof checkinStatuses)[number];

/** Data streams a companion app can push. Each maps onto one factor. */
export const deviceKinds = ['sleepSession', 'heartRate', 'steps', 'hrv', 'spo2', 'temperature', 'humidity'] as const;
export type DeviceKind = (typeof deviceKinds)[number];

export const deviceKindSpec: Record<DeviceKind, { label: string; factorKind: FactorKind; unit: string; description: string; aggregation: 'level' | 'amount'; exogenous: boolean }> = {
  sleepSession: { label: 'Sleep sessions', factorKind: 'interval', unit: '', description: 'Each session becomes one span.', aggregation: 'level', exogenous: false },
  heartRate: { label: 'Heart rate', factorKind: 'measure', unit: 'bpm', description: 'Mean per 5 minutes.', aggregation: 'level', exogenous: false },
  steps: { label: 'Steps', factorKind: 'measure', unit: 'steps', description: 'Sum per 5 minutes.', aggregation: 'amount', exogenous: false },
  hrv: { label: 'Heart rate variability', factorKind: 'measure', unit: 'ms', description: 'RMSSD, mean per 5 minutes.', aggregation: 'level', exogenous: false },
  spo2: { label: 'Blood oxygen', factorKind: 'measure', unit: '%', description: 'Mean per 5 minutes.', aggregation: 'level', exogenous: false },
  temperature: { label: 'Room temperature', factorKind: 'measure', unit: '°C', description: 'From a Govee hygrometer, polled every 10 minutes.', aggregation: 'level', exogenous: true },
  humidity: { label: 'Room humidity', factorKind: 'measure', unit: '%', description: 'From a Govee hygrometer, polled every 10 minutes.', aggregation: 'level', exogenous: true },
};

/** How a numeric series combines within a time window: a level is averaged, an amount is summed. */
export const aggregations = ['level', 'amount'] as const;
export type Aggregation = (typeof aggregations)[number];

/** A named quantity that can ride on an occurrence (cups on a coffee, grams of protein on a meal). */
export const amountSpecSchema = z.object({
  key: z.string().trim().min(1).max(24),
  label: z.string().trim().min(1).max(24),
  unit: z.string().trim().max(12),
  presets: z.array(z.number()).max(8),
});
export type AmountSpec = z.infer<typeof amountSpecSchema>;

/** Width of one device-sample bucket. */
export const SAMPLE_BUCKET_MS = 5 * 60_000;

export const factorInputSchema = z.object({
  name: z.string().trim().min(1).max(60),
  kind: z.enum(factorKinds),
  scaleMin: z.number().int().min(0).max(10),
  scaleMax: z.number().int().min(1).max(10),
  lowLabel: z.string().trim().max(24),
  highLabel: z.string().trim().max(24),
  unit: z.string().trim().max(12),
  controllable: z.boolean(),
  askAtCheckin: z.boolean(),
  device: z.enum(deviceKinds).optional(),
  /** Nothing I log can affect this (weather, room temperature, day of week). */
  exogenous: z.boolean(),
  /** Self-reported rather than measured by an instrument. */
  subjective: z.boolean(),
  aggregation: z.enum(aggregations),
  amounts: z.array(amountSpecSchema).max(6),
  /** Quick values offered when entering a measure. */
  presets: z.array(z.number()).max(8),
});
export type FactorInput = z.infer<typeof factorInputSchema>;

export const defaultFactorInput = (kind: FactorKind): FactorInput => ({
  name: '',
  kind,
  scaleMin: kind === 'rating' ? 1 : 0,
  scaleMax: kind === 'rating' ? 7 : 1,
  lowLabel: '',
  highLabel: '',
  unit: '',
  controllable: kind === 'event' || kind === 'interval',
  askAtCheckin: kind === 'rating',
  exogenous: false,
  subjective: kind === 'rating',
  aggregation: 'level',
  amounts: [],
  presets: [],
});

export const settingsSchema = z.object({
  wakeStartMinutes: z.number().int().min(0).max(1439),
  wakeEndMinutes: z.number().int().min(1).max(1440),
  checkinsPerDay: z.number().int().min(0).max(8),
});
export type Settings = z.infer<typeof settingsSchema>;

export const defaultSettings: Settings = {
  wakeStartMinutes: 8 * 60,
  wakeEndMinutes: 23 * 60,
  checkinsPerDay: 3,
};

/** Lag bins (hours) used everywhere an effect is estimated or displayed. */
export const lagBins = [
  { key: '0-30m', start: 0, end: 0.5, label: '0–30m' },
  { key: '30m-1h', start: 0.5, end: 1, label: '30m–1h' },
  { key: '1-2h', start: 1, end: 2, label: '1–2h' },
  { key: '2-4h', start: 2, end: 4, label: '2–4h' },
  { key: '4-8h', start: 4, end: 8, label: '4–8h' },
  { key: '8-16h', start: 8, end: 16, label: '8–16h' },
  { key: '16-24h', start: 16, end: 24, label: '16–24h' },
  { key: '1-2d', start: 24, end: 48, label: '1–2d' },
  { key: '2-3d', start: 48, end: 72, label: '2–3d' },
] as const;
export type LagBin = (typeof lagBins)[number];
export type LagBinKey = LagBin['key'];

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;

/** "700 kcal", "40 g protein", "2 cups": unit and label are not repeated when they coincide. */
export const formatAmount = (value: number, spec: { label: string; unit: string } | undefined, key: string): string => {
  if (spec === undefined) return `${value} ${key}`;
  const unit = spec.unit.trim();
  const label = spec.label.trim();
  if (unit.length === 0) return `${value} ${label}`;
  if (unit.toLowerCase() === label.toLowerCase()) return `${value} ${unit}`;
  return `${value} ${unit} ${label}`;
};

export const formatAmounts = (amounts: Readonly<Record<string, number>> | undefined, specs: readonly { key: string; label: string; unit: string }[] | undefined): string =>
  Object.entries(amounts ?? {})
    .map(([k, v]) => formatAmount(v, specs?.find((a) => a.key === k), k))
    .join(', ');
