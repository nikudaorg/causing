import { useMemo } from 'react';
import { deviceKindSpec } from '@shared/domain';
import type { DeviceSample, Factor } from '@/app/data';
import { kindGlyph } from '@/ui';

/**
 * Phone-sized reading of a day's device streams: one line per linked factor
 * with a small run drawn from the 5-minute buckets, plus range and mean.
 */
export const DeviceSummary = ({ factors, samples }: { factors: readonly Factor[]; samples: readonly DeviceSample[] }) => {
  const rows = useMemo(() => {
    const byKind = new Map<string, DeviceSample[]>();
    for (const s of samples) {
      const l = byKind.get(s.kind);
      if (l === undefined) byKind.set(s.kind, [s]);
      else l.push(s);
    }
    return factors
      .filter((f) => f.device !== undefined && f.device !== 'sleepSession' && !f.archived)
      .map((f) => {
        const list = (byKind.get(f.device as string) ?? []).sort((a, b) => a.bucketStart - b.bucketStart);
        const vals = list.map((s) => s.value);
        const isSum = f.device === 'steps';
        const mean = vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
        const total = vals.reduce((a, b) => a + b, 0);
        return { factor: f, list, min: Math.min(...vals), max: Math.max(...vals), mean, total, isSum };
      })
      .filter((r) => r.list.length > 0);
  }, [factors, samples]);
  if (rows.length === 0) return null;
  return (
    <ul className="mb-3 flex flex-col gap-1.5" aria-label="Device streams">
      {rows.map(({ factor, list, min, max, mean, total, isSum }) => {
        const W = 96;
        const H = 18;
        const lo = list[0]?.bucketStart ?? 0;
        const hi = (list[list.length - 1]?.bucketStart ?? lo) + 1;
        const pts = list.map((s) => `${((s.bucketStart - lo) / Math.max(1, hi - lo)) * W},${max === min ? H / 2 : H - 2 - ((s.value - min) / (max - min)) * (H - 4)}`).join(' ');
        const unit = factor.unit || deviceKindSpec[factor.device as keyof typeof deviceKindSpec].unit;
        return (
          <li key={factor._id} className="flex items-center gap-3 text-[12px] tabular">
            <span className="w-2 text-[9px] text-ink-3" aria-hidden>
              {kindGlyph[factor.kind]}
            </span>
            <span className="grid-label w-[88px] shrink-0 truncate text-[11px] text-ink">{factor.name}</span>
            <svg width={W} height={H} className="shrink-0" role="img" aria-label={`${factor.name} over the day`}>
              <polyline points={pts} fill="none" stroke="var(--ink-2)" strokeWidth={1.25} strokeLinejoin="round" />
            </svg>
            <span className="truncate text-ink-2">{isSum ? `${Math.round(total).toLocaleString()} ${unit}` : `${Math.round(min)}–${Math.round(max)}, avg ${Math.round(mean)} ${unit}`}</span>
          </li>
        );
      })}
    </ul>
  );
};
