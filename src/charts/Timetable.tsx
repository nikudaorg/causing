import { useId, useMemo, useState } from 'react';
import { HOUR, formatAmounts } from '@shared/domain';
import type { DeviceSample, Entry, Factor } from '@/app/data';
import { formatDuration, formatTime } from '@/time';
import { cx, kindGlyph } from '@/ui';
import { useMeasure } from './useMeasure';

const ROW = 30;
const LABEL_W = 156;
const TOP = 26;

/**
 * The Marey sheet: factors as stations down the left, time across, ten-minute
 * rules faint, hour rules heavier, noon and midnight heaviest. Moments are
 * ticks, spans are runs, ratings are dots joined into a line within their row.
 * Used on wide screens; phones get the vertical DayStrip.
 */
export const Timetable = ({
  from,
  to,
  entries,
  factors,
  now,
  onSelect,
  selectedId,
  highlightId,
  maskValues,
  samples = [],
}: {
  from: number;
  to: number;
  entries: readonly Entry[];
  factors: readonly Factor[];
  /** Device buckets inside [from, to]; drawn as a run on the linked factor's row. */
  samples?: readonly DeviceSample[];
  now: number;
  onSelect?: (entry: Entry) => void;
  selectedId?: string;
  highlightId?: string;
  maskValues?: ReadonlySet<string>;
}) => {
  const [ref, width] = useMeasure<HTMLDivElement>();
  const clipId = useId();
  const [hover, setHover] = useState<string | undefined>(undefined);
  const plotW = Math.max(200, width - LABEL_W - 8);
  const x = (t: number) => LABEL_W + ((t - from) / (to - from)) * plotW;
  const rows = useMemo(() => {
    const byFactor = new Map<string, Entry[]>();
    for (const e of entries) {
      const list = byFactor.get(e.factorId);
      if (list === undefined) byFactor.set(e.factorId, [e]);
      else list.push(e);
    }
    const byDevice = new Map<string, DeviceSample[]>();
    for (const smp of samples) {
      const list = byDevice.get(smp.kind);
      if (list === undefined) byDevice.set(smp.kind, [smp]);
      else list.push(smp);
    }
    return factors
      .filter((f) => !f.archived || byFactor.has(f._id))
      .map((f) => ({ factor: f, entries: (byFactor.get(f._id) ?? []).sort((a, b) => a.at - b.at), series: f.device === undefined ? [] : (byDevice.get(f.device) ?? []).sort((a, b) => a.bucketStart - b.bucketStart) }));
  }, [entries, factors, samples]);
  const height = TOP + rows.length * ROW + 8;
  const hours: number[] = [];
  for (let t = Math.ceil(from / HOUR) * HOUR; t <= to; t += HOUR) hours.push(t);
  const tens: number[] = [];
  const span = to - from;
  if (span <= 26 * HOUR && plotW / (span / HOUR) >= 36) {
    for (let t = Math.ceil(from / 600_000) * 600_000; t <= to; t += 600_000) if (t % HOUR !== 0) tens.push(t);
  }
  const hovered = hover === undefined ? undefined : entries.find((e) => e._id === hover);
  const hoveredFactor = hovered === undefined ? undefined : factors.find((f) => f._id === hovered.factorId);

  return (
    <div ref={ref} className="relative w-full select-none">
      {width === 0 ? (
        <div style={{ height }} />
      ) : (
        <svg width={width} height={height} className="block" role="img" aria-label={`Timetable from ${formatTime(from)} to ${formatTime(to)}`}>
          <defs>
            <clipPath id={clipId}>
              <rect x={LABEL_W} y={0} width={Math.max(0, width - LABEL_W)} height={height} />
            </clipPath>
          </defs>
          {tens.map((t) => (
            <line key={t} x1={x(t)} x2={x(t)} y1={TOP} y2={height - 8} stroke="var(--rule)" strokeWidth={1} />
          ))}
          {hours.map((t) => {
            const h = new Date(t).getHours();
            const major = h === 0 || h === 12;
            return (
              <g key={t}>
                <line x1={x(t)} x2={x(t)} y1={TOP - 6} y2={height - 8} stroke={major ? 'var(--rule-day)' : 'var(--rule-hour)'} strokeWidth={1} />
                <text x={x(t)} y={TOP - 10} textAnchor="middle" fontSize={11} fontFamily="var(--font-grid)" fontWeight={600} fill="var(--ink-3)" className="tabular">
                  {String(h).padStart(2, '0')}
                </text>
              </g>
            );
          })}
          {rows.map(({ factor, entries: es, series }, i) => {
            const y0 = TOP + i * ROW;
            const yMid = y0 + ROW / 2;
            const isNumeric = factor.kind === 'rating' || factor.kind === 'measure';
            const masked = maskValues?.has(factor._id) ?? false;
            const vals = [...es.flatMap((e) => (e.value === undefined ? [] : [e.value])), ...series.map((smp) => smp.value)];
            const lo = factor.kind === 'rating' ? factor.scaleMin : Math.min(...vals);
            const hi = factor.kind === 'rating' ? factor.scaleMax : Math.max(...vals);
            const yOf = (v: number) => (hi === lo ? yMid : y0 + ROW - 6 - ((v - lo) / (hi - lo)) * (ROW - 12));
            const pts = isNumeric && !masked ? es.flatMap((e) => (e.value === undefined ? [] : [{ e, px: x(e.at), py: yOf(e.value) }])) : [];
            return (
              <g key={factor._id}>
                <line x1={LABEL_W} x2={width} y1={y0 + ROW} y2={y0 + ROW} stroke="var(--rule)" strokeWidth={1} />
                <text x={LABEL_W - 10} y={yMid + 4} textAnchor="end" fontSize={12} fontFamily="var(--font-grid)" fontWeight={600} letterSpacing="0.05em" fill="var(--ink)" style={{ textTransform: 'uppercase' }}>
                  {factor.name.length > 18 ? `${factor.name.slice(0, 17)}…` : factor.name}
                </text>
                <text x={8} y={yMid + 4} fontSize={9} fill="var(--ink-3)">
                  {kindGlyph[factor.kind]}
                </text>
                {series.length > 1 && !masked ? (
                  <polyline
                    clipPath={`url(#${clipId})`}
                    points={series.map((smp) => `${x(smp.bucketStart + 150_000)},${yOf(smp.value)}`).join(' ')}
                    fill="none"
                    stroke="var(--ink-2)"
                    strokeWidth={1.25}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    opacity={0.9}
                  />
                ) : null}
                {pts.length > 1 ? <polyline clipPath={`url(#${clipId})`} points={pts.map((p) => `${p.px},${p.py}`).join(' ')} fill="none" stroke="var(--ink-2)" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" /> : null}
                {es.map((e) => {
                  const rawPx = x(e.at);
                  const endPx = factor.kind === 'interval' ? x(e.endAt ?? now) : rawPx;
                  if (endPx < LABEL_W - 2 || rawPx > width + 2) return null;
                  const px = Math.max(rawPx, LABEL_W);
                  const selected = selectedId === e._id;
                  const isHover = hover === e._id;
                  const common = {
                    onPointerEnter: () => setHover(e._id),
                    onPointerLeave: () => setHover(undefined),
                    onClick: onSelect === undefined ? undefined : () => onSelect(e),
                    style: { cursor: onSelect === undefined ? 'default' : 'pointer' },
                    className: cx(highlightId === e._id ? 'anim-land' : ''),
                  };
                  if (factor.kind === 'interval') {
                    const end = e.endAt ?? now;
                    const open = e.endAt === undefined;
                    const x2 = Math.min(x(end), width);
                    return (
                      <g key={e._id} {...common}>
                        <rect x={px} y={yMid - 3} width={Math.max(3, x2 - px)} height={6} rx={2} fill={open ? 'var(--express)' : 'var(--ink-2)'} className={open ? 'express-live' : ''} />
                        <rect x={px - 4} y={y0 + 2} width={Math.max(12, x2 - px + 8)} height={ROW - 4} fill={isHover || selected ? 'var(--wash)' : 'transparent'} opacity={0.6} />
                      </g>
                    );
                  }
                  if (isNumeric) {
                    const py = masked || e.value === undefined ? yMid : yOf(e.value);
                    return (
                      <g key={e._id} {...common}>
                        <circle cx={px} cy={py} r={12} fill={isHover || selected ? 'var(--wash)' : 'transparent'} />
                        {masked ? <rect x={px - 3} y={yMid - 3} width={6} height={6} fill="var(--ink-3)" /> : <circle cx={px} cy={py} r={4} fill="var(--ink)" stroke="var(--sheet)" strokeWidth={2} />}
                      </g>
                    );
                  }
                  return (
                    <g key={e._id} {...common}>
                      <rect x={px - 10} y={y0 + 2} width={20} height={ROW - 4} fill={isHover || selected ? 'var(--wash)' : 'transparent'} />
                      <line x1={px} x2={px} y1={y0 + 6} y2={y0 + ROW - 6} stroke="var(--ink)" strokeWidth={2.5} strokeLinecap="round" />
                    </g>
                  );
                })}
              </g>
            );
          })}
          {now >= from && now <= to ? (
            <g>
              <line x1={x(now)} x2={x(now)} y1={TOP - 4} y2={height - 8} stroke="var(--express)" strokeWidth={2} />
              <path d={`M ${x(now) - 4} ${TOP - 4} L ${x(now) + 4} ${TOP - 4} L ${x(now)} ${TOP + 2} Z`} fill="var(--express)" />
            </g>
          ) : null}
        </svg>
      )}
      {hovered !== undefined && hoveredFactor !== undefined ? (
        <div className="pointer-events-none absolute z-10 rounded-sm border border-rule-hour bg-sheet px-2.5 py-1.5 text-[12px] shadow-(--shadow-float)" style={{ left: Math.min(Math.max(LABEL_W, x(hovered.at) - 60), width - 180), top: TOP + rows.findIndex((r) => r.factor._id === hovered.factorId) * ROW + ROW + 4 }}>
          <div className="font-medium">
            {hoveredFactor.name}
            {hovered.value !== undefined && !(maskValues?.has(hoveredFactor._id) ?? false) ? ` ${hovered.value}${hoveredFactor.unit ? ` ${hoveredFactor.unit}` : hoveredFactor.kind === 'rating' ? `/${hoveredFactor.scaleMax}` : ''}` : ''}
          </div>
          <div className="text-ink-2 tabular">
            {formatTime(hovered.at)}
            {hovered.endAt !== undefined ? ` – ${formatTime(hovered.endAt)} · ${formatDuration(hovered.endAt - hovered.at)}` : hoveredFactor.kind === 'interval' ? ' · running' : ''}
          </div>
          {hovered.amounts !== undefined ? (
            <div className="text-ink-2 tabular">{formatAmounts(hovered.amounts, hoveredFactor.amounts)}</div>
          ) : null}
          {hovered.note ? <div className="mt-0.5 max-w-[220px] text-ink-3">{hovered.note}</div> : null}
        </div>
      ) : null}
      {rows.length === 0 ? <p className="absolute left-[140px] top-8 text-[12px] text-ink-3">No factors yet.</p> : null}
    </div>
  );
};
