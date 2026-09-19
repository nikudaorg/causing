import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Settings } from '@shared/domain';
import { api, useAllEntries, useAuthedQuery, useFactors, useSettings, type Doc } from '@/api';
import type { AnalysisInput, AnalysisResult } from '@/analysis';
import type { WorkerRequest, WorkerResponse } from '@/analysis/worker';

export type Factor = Doc<'factors'>;
export type Entry = Doc<'entries'>;
export type Experiment = Doc<'experiments'>;

export type Analysis =
  | { readonly kind: 'waiting' }
  | { readonly kind: 'running'; readonly previous: AnalysisResult | undefined }
  | { readonly kind: 'ready'; readonly result: AnalysisResult; readonly ms: number; readonly at: number };

export type Data = {
  readonly factors: readonly Factor[] | undefined;
  readonly entriesReady: boolean;
  readonly entries: readonly Entry[];
  readonly experiments: readonly Experiment[] | undefined;
  readonly settings: Settings | undefined;
  readonly analysis: Analysis;
  readonly now: number;
};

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

const useAnalysis = (factors: readonly Factor[] | undefined, entries: readonly Entry[], entriesReady: boolean, experiments: readonly Experiment[] | undefined): Analysis => {
  const [state, setState] = useState<Analysis>({ kind: 'waiting' });
  const workerRef = useRef<Worker | undefined>(undefined);
  const requestId = useRef(0);
  const latest = useRef<AnalysisResult | undefined>(undefined);

  const input = useMemo<AnalysisInput | undefined>(() => {
    if (factors === undefined || experiments === undefined || !entriesReady) return undefined;
    return {
      factors: factors.map((f) => ({ id: f._id, name: f.name, kind: f.kind, scaleMin: f.scaleMin, scaleMax: f.scaleMax, unit: f.unit, controllable: f.controllable })),
      entries: entries.map((e) => ({ factorId: e.factorId, at: e.at, recordedAt: e.recordedAt, source: e.source, ...(e.endAt !== undefined ? { endAt: e.endAt } : {}), ...(e.value !== undefined ? { value: e.value } : {}) })),
      experiments: experiments.map((x) => ({ id: x._id, causeFactorId: x.causeFactorId, outcomeFactorIds: x.outcomeFactorIds, status: x.status, assignments: x.assignments })),
      now: Date.now(),
    };
  }, [factors, entries, entriesReady, experiments]);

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
  const analysis = useAnalysis(factors, load.entries, load.kind === 'ready', experiments);
  const value = useMemo<Data>(
    () => ({ factors, entries: load.entries, entriesReady: load.kind === 'ready', experiments, settings, analysis, now }),
    [factors, load, experiments, settings, analysis, now],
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
