import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { HOUR, type DeviceKind, type Settings } from '@shared/domain';
import { dayKeyOf } from '@/time';
import { api, useAllDeviceSamples, useAllEntries, useAuthedMutation, useAuthedQuery, useFactors, useSettings, type Doc } from '@/api';
import type { AnalysisInput, AnalysisResult } from '@/analysis';
import type { WorkerRequest, WorkerResponse } from '@/analysis/worker';

export type Factor = Doc<'factors'>;
export type Entry = Doc<'entries'>;
export type Experiment = Doc<'experiments'>;
export type DeviceSample = Doc<'deviceSamples'>;
export type Checkin = Doc<'checkins'>;
export type Constraint = Doc<'constraints'>;

export type Analysis =
  | { readonly kind: 'waiting' }
  | { readonly kind: 'running'; readonly previous: AnalysisResult | undefined }
  | { readonly kind: 'ready'; readonly result: AnalysisResult; readonly ms: number; readonly at: number };

export type Data = {
  readonly factors: readonly Factor[] | undefined;
  readonly entriesReady: boolean;
  readonly entries: readonly Entry[];
  readonly experiments: readonly Experiment[] | undefined;
  readonly settings: (Settings & { goveeDevice?: string | undefined; timezone?: string | undefined }) | undefined;
  readonly analysis: Analysis;
  readonly now: number;
  /** 5-minute device buckets, oldest first. */
  readonly samples: readonly DeviceSample[];
  readonly samplesReady: boolean;
  /** Today's check-ins, kept subscribed here so the Log screen never waits for them. */
  readonly todaysCheckins: readonly Checkin[] | undefined;
  readonly deviceSyncs: readonly Doc<'deviceSyncs'>[] | undefined;
  readonly constraints: readonly Constraint[] | undefined;
  readonly goveeStatus: { lastPollAt: number; ok: boolean; message: string; temperatureC?: number | undefined; humidity?: number | undefined } | undefined;
};

/** Defaults for factor rows written before these fields existed. */
export const factorDefaults = (f: Factor) => ({
  exogenous: f.exogenous ?? false,
  subjective: f.subjective ?? (f.kind === 'rating'),
  aggregation: f.aggregation ?? 'level',
  amounts: f.amounts ?? [],
  presets: f.presets ?? [],
});

const DataContext = createContext<Data | undefined>(undefined);

const useMinuteClock = (): number => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const id = window.setInterval(tick, 30_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
  return now;
};

/** Device streams enter the analysis as hourly means (or sums for steps) on their linked factor. */
const deviceEntries = (factors: readonly Factor[], samples: readonly DeviceSample[]): AnalysisInput['entries'] => {
  const factorByDevice = new Map<DeviceKind, Factor>();
  for (const f of factors) if (f.device !== undefined) factorByDevice.set(f.device, f);
  const acc = new Map<string, { factorId: string; hour: number; sum: number; n: number; kind: DeviceKind }>();
  for (const s of samples) {
    const f = factorByDevice.get(s.kind);
    if (f === undefined) continue;
    const hour = Math.floor(s.bucketStart / HOUR) * HOUR;
    const key = `${s.kind}|${hour}`;
    const a = acc.get(key);
    if (a === undefined) acc.set(key, { factorId: f._id, hour, sum: s.value, n: 1, kind: s.kind });
    else {
      a.sum += s.value;
      a.n += 1;
    }
  }
  return [...acc.values()].map((a) => ({ factorId: a.factorId, at: a.hour + HOUR / 2, recordedAt: a.hour + HOUR, source: 'device' as const, value: (factorByDevice.get(a.kind)?.aggregation ?? (a.kind === 'steps' ? 'amount' : 'level')) === 'amount' ? a.sum : a.sum / a.n }));
};

const useAnalysis = (factors: readonly Factor[] | undefined, entries: readonly Entry[], entriesReady: boolean, experiments: readonly Experiment[] | undefined, samples: readonly DeviceSample[], samplesReady: boolean, constraints: readonly Constraint[] | undefined): Analysis => {
  const [state, setState] = useState<Analysis>({ kind: 'waiting' });
  const workerRef = useRef<Worker | undefined>(undefined);
  const requestId = useRef(0);
  const latest = useRef<AnalysisResult | undefined>(undefined);

  const input = useMemo<AnalysisInput | undefined>(() => {
    if (factors === undefined || experiments === undefined || constraints === undefined || !entriesReady || !samplesReady) return undefined;
    return {
      factors: factors.map((f) => {
        const d = factorDefaults(f);
        return { id: f._id, name: f.name, kind: f.kind, scaleMin: f.scaleMin, scaleMax: f.scaleMax, unit: f.unit, controllable: f.controllable, exogenous: d.exogenous, aggregation: d.aggregation, amounts: d.amounts.map((a) => ({ key: a.key, label: a.label, unit: a.unit })) };
      }),
      entries: [
        ...entries.map((e) => ({ factorId: e.factorId, at: e.at, recordedAt: e.recordedAt, source: e.source, ...(e.endAt !== undefined ? { endAt: e.endAt } : {}), ...(e.value !== undefined ? { value: e.value } : {}), ...(e.amounts !== undefined ? { amounts: e.amounts } : {}) })),
        ...deviceEntries(factors, samples),
      ],
      forbidden: constraints.map((c) => ({ causeFactorId: c.causeFactorId, effectFactorId: c.effectFactorId })),
      experiments: experiments.map((x) => ({ id: x._id, causeFactorId: x.causeFactorId, outcomeFactorIds: x.outcomeFactorIds, status: x.status, assignments: x.assignments })),
      now: Date.now(),
    };
  }, [factors, entries, entriesReady, experiments, samples, samplesReady, constraints]);

  useEffect(() => {
    if (input === undefined) return;
    if (workerRef.current === undefined) {
      workerRef.current = new Worker(new URL('../analysis/worker.ts', import.meta.url), { type: 'module' });
    }
    const worker = workerRef.current;
    requestId.current += 1;
    const id = requestId.current;
    setState({ kind: 'running', previous: latest.current });
    const onMessage = (ev: MessageEvent<WorkerResponse>) => {
      if (ev.data.id !== id) return;
      latest.current = ev.data.result;
      setState({ kind: 'ready', result: ev.data.result, ms: ev.data.ms, at: Date.now() });
    };
    worker.addEventListener('message', onMessage);
    const debounce = window.setTimeout(() => {
      const req: WorkerRequest = { id, input };
      worker.postMessage(req);
    }, 250);
    return () => {
      window.clearTimeout(debounce);
      worker.removeEventListener('message', onMessage);
    };
  }, [input]);

  useEffect(() => () => workerRef.current?.terminate(), []);
  return state;
};

export const DataProvider = ({ children }: { children: ReactNode }) => {
  const factors = useFactors();
  const load = useAllEntries();
  const experiments = useAuthedQuery(api.experiments.list, {});
  const settings = useSettings();
  const now = useMinuteClock();
  const samplesLoad = useAllDeviceSamples();
  const todaysCheckins = useAuthedQuery(api.checkins.forDay, { dayKey: dayKeyOf(now) });
  const deviceSyncs = useAuthedQuery(api.device.syncs, {});
  const constraints = useAuthedQuery(api.constraints.list, {});
  const goveeStatus = useAuthedQuery(api.goveeState.status, {});
  const setTimezone = useAuthedMutation(api.settings.setTimezone);
  useEffect(() => {
    // The server places check-ins in this zone; report it whenever it differs from what is stored.
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (settings !== undefined && tz && settings.timezone !== tz) void setTimezone({ timezone: tz });
  }, [settings, setTimezone]);
  const analysis = useAnalysis(factors, load.entries, load.kind === 'ready', experiments, samplesLoad.samples, samplesLoad.kind === 'ready', constraints);
  const value = useMemo<Data>(
    () => ({ factors, entries: load.entries, entriesReady: load.kind === 'ready', experiments, settings, analysis, now, samples: samplesLoad.samples, samplesReady: samplesLoad.kind === 'ready', todaysCheckins, deviceSyncs, constraints, goveeStatus: goveeStatus ?? undefined }),
    [factors, load, experiments, settings, analysis, now, samplesLoad, todaysCheckins, deviceSyncs, constraints, goveeStatus],
  );
  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
};

export const useData = (): Data => {
  const d = useContext(DataContext);
  if (d === undefined) throw new Error('useData outside DataProvider');
  return d;
};

export const useFactorMap = (): ReadonlyMap<string, Factor> => {
  const { factors } = useData();
  return useMemo(() => new Map((factors ?? []).map((f) => [f._id, f])), [factors]);
};
