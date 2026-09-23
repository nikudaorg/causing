import type { Aggregation, EntrySource, ExperimentArm, ExperimentStatus, FactorKind, LagBinKey } from '@shared/domain';

export type AnalysisFactor = {
  readonly id: string;
  readonly name: string;
  readonly kind: FactorKind;
  readonly scaleMin: number;
  readonly scaleMax: number;
  readonly unit: string;
  readonly controllable: boolean;
  /** Nothing logged can affect it; it is never tested as an outcome. */
  readonly exogenous: boolean;
  readonly aggregation: Aggregation;
  /** Named quantities that ride on occurrences; each becomes a dose series. */
  readonly amounts: readonly { readonly key: string; readonly label: string; readonly unit: string }[];
};

export type AnalysisEntry = {
  readonly factorId: string;
  readonly at: number;
  readonly endAt?: number;
  readonly value?: number;
  readonly recordedAt: number;
  readonly source: EntrySource;
  readonly amounts?: Readonly<Record<string, number>>;
};

/** "cause cannot affect effect". */
export type Forbidden = { readonly causeFactorId: string; readonly effectFactorId: string };

export type AnalysisExperiment = {
  readonly id: string;
  readonly causeFactorId: string;
  readonly outcomeFactorIds: readonly string[];
  readonly status: ExperimentStatus;
  readonly assignments: readonly { readonly dayKey: string; readonly arm: ExperimentArm }[];
};

export type AnalysisInput = {
  readonly factors: readonly AnalysisFactor[];
  readonly entries: readonly AnalysisEntry[];
  readonly experiments: readonly AnalysisExperiment[];
  readonly forbidden: readonly Forbidden[];
  readonly now: number;
};

export type Alignment = 'at' | 'start' | 'end';

/** A binary cause: a set of moments something happened. */
export type Occurrences = {
  readonly key: string;
  readonly factorId: string;
  readonly label: string;
  readonly alignment: Alignment;
  readonly times: readonly number[]; // sorted, coalesced
};

/** A continuous variable: sorted timestamped values. */
export type Series = {
  readonly key: string;
  readonly factorId: string;
  readonly label: string;
  readonly unit: string;
  readonly derived: 'none' | 'duration' | 'amount' | 'during';
  /** Summed within a window (amount) or averaged (level). */
  readonly aggregation: Aggregation;
  /** Every factor this series draws on, for constraint checks (e.g. temperature during sleep → both). */
  readonly factorIds: readonly string[];
  readonly times: readonly number[];
  readonly values: readonly number[];
  readonly sd: number;
  readonly mean: number;
};

export type Cause =
  | { readonly kind: 'binary'; readonly occ: Occurrences }
  | { readonly kind: 'continuous'; readonly series: Series };

export type BinEstimate = {
  readonly bin: LagBinKey;
  readonly effect: number; // outcome units (per SD of cause when continuous)
  readonly se: number;
  readonly ciLow: number;
  readonly ciHigh: number;
  readonly p: number;
  readonly q: number;
  readonly d: number; // effect / outcome sd
  readonly nTreated: number;
  readonly nControl: number; // 0 for continuous causes
  readonly treatedMean: number;
  readonly controlMean: number;
};

export type ConfoundCheck = {
  readonly factorId: string;
  readonly label: string;
  readonly coOccurrence: number; // fraction of cause occurrences with this factor within ±2h
  readonly verdict: 'holds' | 'weakened' | 'explained' | 'insufficient';
  readonly effectWithout: number | undefined;
  readonly nWithout: number;
};

export type EvidenceGrade = 'randomized' | 'adjusted' | 'correlation' | 'confounded';

export type PairResult = {
  readonly causeKey: string;
  readonly causeFactorId: string;
  readonly causeLabel: string;
  readonly causeKind: 'binary' | 'continuous';
  readonly outcomeKey: string;
  readonly outcomeFactorId: string;
  readonly outcomeLabel: string;
  readonly outcomeUnit: string;
  readonly outcomeSd: number;
  readonly bins: readonly BinEstimate[];
  readonly best: BinEstimate | undefined;
  readonly isFinding: boolean;
  readonly grade: EvidenceGrade;
  readonly confounds: readonly ConfoundCheck[];
  readonly experiment: ExperimentOutcomeResult | undefined;
};

export type ArmSummary = {
  readonly n: number;
  readonly mean: number;
};

export type ExperimentOutcomeResult = {
  readonly experimentId: string;
  readonly outcomeFactorId: string;
  readonly outcomeLabel: string;
  readonly intentionToTreat: EffectSummary | undefined;
  readonly perProtocol: EffectSummary | undefined;
  readonly doArm: ArmSummary;
  readonly dontArm: ArmSummary;
};

export type EffectSummary = {
  readonly effect: number;
  readonly ciLow: number;
  readonly ciHigh: number;
  readonly p: number;
  readonly d: number;
  readonly nA: number;
  readonly nB: number;
};

export type DayAssignmentStatus = {
  readonly dayKey: string;
  readonly arm: ExperimentArm;
  readonly compliance: 'complied' | 'violated' | 'pending';
};

export type ExperimentResult = {
  readonly experimentId: string;
  readonly days: readonly DayAssignmentStatus[];
  readonly complianceRate: number;
  readonly daysElapsed: number;
  readonly outcomes: readonly ExperimentOutcomeResult[];
};

export type Proposal = {
  readonly causeFactorId: string;
  readonly causeLabel: string;
  readonly outcomeFactorId: string;
  readonly outcomeLabel: string;
  readonly reason: string;
  readonly lengthDays: number;
  readonly score: number;
};

export type AnalysisResult = {
  readonly pairs: readonly PairResult[];
  readonly findings: readonly PairResult[];
  readonly experiments: readonly ExperimentResult[];
  readonly proposals: readonly Proposal[];
  readonly totalTests: number;
  readonly outcomeCount: number;
  readonly causeCount: number;
  /** Pairs never tested because background knowledge rules them out. */
  readonly skippedByKnowledge: number;
};
