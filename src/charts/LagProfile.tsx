import { useId, useState } from 'react';
import { lagBins } from '@shared/domain';
import type { BinEstimate } from '@/analysis';
import { cx } from '@/ui';
import { useMeasure } from './useMeasure';

const edgeLabels = ['0', '30m', '1h', '2h', '4h', '8h', '16h', '24h', '2d', '3d'];

export const LagLegend = () => (
  <span className="text-[11px] text-ink-3">
    <span className="inline-block size-2 rounded-[2px] align-middle" style={{ background: 'var(--viz-up)' }} /> increase · <span className="inline-block size-2 rounded-[2px] align-middle" style={{ background: 'var(--viz-down)' }} /> decrease · faint = uncertain · whisker = 95% CI · dot = strongest window
  </span>
);

/**
 * Effect by lag bin: bars from zero with 95% CI whiskers, on a ruled sheet.
 * Increases are blue, decreases orange (diverging, neutral zero). Hover or focus
 * a bin for its numbers; a table twin sits below for the WCAG-clean reading.
 */
export const LagProfile = ({ bins, best, unit, title, showLegend = true }: { bins: readonly BinEstimate[]; best: BinEstimate | undefined; unit: string; title: string; showLegend?: boolean }) => {
  const [hover, setHover] = useState<string | undefined>(undefined);
  const [table, setTable] = useState(false);
  const id = useId();
  const [ref, measured] = useMeasure<HTMLDivElement>();
  const W = Math.max(280, measured || 360);
  const H = 132;
  const padL = 38;
  const padR = 8;
  const padT = 14;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const colW = plotW / lagBins.length;
  const byKey = new Map(bins.map((b) => [b.bin, b]));
  const maxAbs = Math.max(0.5, ...bins.flatMap((b) => [Math.abs(b.ciLow), Math.abs(b.ciHigh)]));
  const y = (v: number) => padT + plotH / 2 - (v / maxAbs) * (plotH / 2);
  const zero = y(0);
  const fmt = (v: number) => `${v > 0 ? '+' : ''}${Math.abs(v) >= 10 ? v.toFixed(0) : v.toFixed(2)}`;
  const hovered = hover === undefined ? undefined : byKey.get(hover as BinEstimate['bin']);

  return (
    <figure className="m-0">
      <figcaption className="sr-only">{title}</figcaption>
      <div className="relative" ref={ref}>
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block" role="img" aria-labelledby={`${id}-t`}>
          <title id={`${id}-t`}>{title}: effect by lag after the cause, with 95% confidence intervals</title>
          {[1, 0.5, -0.5, -1].map((k) => (
            <line key={k} x1={padL} x2={W - padR} y1={y(k * maxAbs)} y2={y(k * maxAbs)} stroke="var(--rule)" strokeWidth={1} />
          ))}
          <line x1={padL} x2={W - padR} y1={zero} y2={zero} stroke="var(--rule-day)" strokeWidth={1} />
          {[1, -1].map((k) => (
            <text key={k} x={padL - 6} y={y(k * maxAbs) + 3.5} textAnchor="end" fontSize={11} fill="var(--ink-3)" className="tabular">
              {fmt(k * maxAbs)}
            </text>
          ))}
          <text x={padL - 6} y={zero + 3.5} textAnchor="end" fontSize={11} fill="var(--ink-3)">
            0
          </text>
          {lagBins.map((bin, i) => {
            const est = byKey.get(bin.key);
            const x0 = padL + i * colW;
            const isBest = best?.bin === bin.key;
            const isHover = hover === bin.key;
            const barW = Math.min(18, colW - 8);
            const bx = x0 + (colW - barW) / 2;
            const cxm = x0 + colW / 2;
            return (
              <g
                key={bin.key}
                tabIndex={0}
                role="group"
                aria-label={est === undefined ? `${bin.label}: not estimable` : `${bin.label}: ${fmt(est.effect)} ${unit}, CI ${fmt(est.ciLow)} to ${fmt(est.ciHigh)}`}
                onPointerEnter={() => setHover(bin.key)}
                onPointerLeave={() => setHover(undefined)}
                onFocus={() => setHover(bin.key)}
                onBlur={() => setHover(undefined)}
                className="outline-none"
              >
                <rect x={x0} y={padT} width={colW} height={plotH} fill={isHover ? 'var(--wash)' : 'transparent'} />
                {i > 0 ? <line x1={x0} x2={x0} y1={padT} y2={H - padB + 4} stroke="var(--rule-hour)" strokeWidth={1} /> : null}
                {est !== undefined ? (
                  <>
                    <rect
                      x={bx}
                      y={Math.min(zero, y(est.effect))}
                      width={barW}
                      height={Math.max(1, Math.abs(zero - y(est.effect)))}
                      fill={est.effect >= 0 ? 'var(--viz-up)' : 'var(--viz-down)'}
                      opacity={est.q <= 0.1 ? 1 : est.q <= 0.3 ? 0.55 : 0.28}
                      rx={2}
                    />
                    <line x1={cxm} x2={cxm} y1={y(est.ciHigh)} y2={y(est.ciLow)} stroke="var(--viz-ci)" strokeWidth={1.5} strokeLinecap="round" />
                    {isBest ? <circle cx={cxm} cy={y(est.effect) + (est.effect >= 0 ? -6 : 6)} r={2.4} fill="var(--ink)" /> : null}
                  </>
                ) : (
                  <text x={cxm} y={zero + 3.5} textAnchor="middle" fontSize={9} fill="var(--ink-3)">
                    –
                  </text>
                )}
              </g>
            );
          })}
          {edgeLabels.map((l, i) => (
            <text key={l} x={padL + i * colW} y={H - 8} textAnchor={i === 0 ? 'start' : i === edgeLabels.length - 1 ? 'end' : 'middle'} fontSize={11} fontWeight={600} fill="var(--ink-2)" fontFamily="var(--font-grid)" className="tabular">
              {l}
            </text>
          ))}
        </svg>
        {hovered !== undefined ? (
          <div className="pointer-events-none absolute right-0 top-0 rounded-sm border border-rule-hour bg-sheet px-2.5 py-1.5 text-[12px] shadow-(--shadow-float)">
            <div className="font-semibold tabular">
              {fmt(hovered.effect)} {unit}
            </div>
            <div className="text-ink-2 tabular">
              {lagBins.find((b) => b.key === hovered.bin)?.label} · CI {fmt(hovered.ciLow)} to {fmt(hovered.ciHigh)}
            </div>
            <div className="text-ink-3 tabular">
              n {hovered.nTreated}
              {hovered.nControl > 0 ? ` vs ${hovered.nControl}` : ''} · q {hovered.q < 0.001 ? '<0.001' : hovered.q.toFixed(2)}
            </div>
          </div>
        ) : null}
      </div>
      <div className="mt-1 flex items-center justify-between text-[11px] text-ink-3">
        {showLegend ? <LagLegend /> : <span />}
        <button type="button" className={cx('kicker text-[10px] underline-offset-2 hover:underline', table ? 'text-ink' : '')} onClick={() => setTable((t) => !t)}>
          {table ? 'Hide table' : 'Table'}
        </button>
      </div>
      {table ? (
        <table className="mt-2 w-full text-[12px] tabular">
          <thead>
            <tr className="kicker text-[10px]">
              <th className="py-1 text-left font-semibold">Lag</th>
              <th className="py-1 text-right font-semibold">Effect</th>
              <th className="py-1 text-right font-semibold">95% CI</th>
              <th className="py-1 text-right font-semibold">n</th>
              <th className="py-1 text-right font-semibold">q</th>
            </tr>
          </thead>
          <tbody>
            {lagBins.map((bin) => {
              const est = byKey.get(bin.key);
              return (
                <tr key={bin.key} className="hairline-b">
                  <td className="py-1">{bin.label}</td>
                  <td className="py-1 text-right">{est === undefined ? '–' : fmt(est.effect)}</td>
                  <td className="py-1 text-right">{est === undefined ? '–' : `${fmt(est.ciLow)} to ${fmt(est.ciHigh)}`}</td>
                  <td className="py-1 text-right">{est === undefined ? '–' : est.nControl > 0 ? `${est.nTreated} vs ${est.nControl}` : est.nTreated}</td>
                  <td className="py-1 text-right">{est === undefined ? '–' : est.q < 0.001 ? '<0.001' : est.q.toFixed(3)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : null}
    </figure>
  );
};
