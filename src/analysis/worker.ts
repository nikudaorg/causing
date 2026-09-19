import { analyze } from './engine';
import type { AnalysisInput, AnalysisResult } from './types';

export type WorkerRequest = { readonly id: number; readonly input: AnalysisInput };
export type WorkerResponse = { readonly id: number; readonly result: AnalysisResult; readonly ms: number };

self.onmessage = (ev: MessageEvent<WorkerRequest>) => {
  const t0 = performance.now();
  const result = analyze(ev.data.input);
  const response: WorkerResponse = { id: ev.data.id, result, ms: Math.round(performance.now() - t0) };
  self.postMessage(response);
};
