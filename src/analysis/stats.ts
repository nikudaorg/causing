// Small, dependency-free statistics helpers. Everything here is pure.

export const mean = (xs: readonly number[]): number => {
  let s = 0;
  for (const x of xs) s += x;
  return s / xs.length;
};

export const variance = (xs: readonly number[]): number => {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  let s = 0;
  for (const x of xs) s += (x - m) * (x - m);
  return s / (xs.length - 1);
};

export const sd = (xs: readonly number[]): number => Math.sqrt(variance(xs));

const lnGamma = (z: number): number => {
  // Lanczos approximation.
  const g = 7;
  const c = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
    12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - lnGamma(1 - z);
  z -= 1;
  let x = c[0] ?? 0;
  for (let i = 1; i < g + 2; i += 1) x += (c[i] ?? 0) / (z + i);
  const t = z + g + 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x);
};

const betacf = (a: number, b: number, x: number): number => {
  const maxIter = 200;
  const eps = 3e-12;
  const fpmin = 1e-300;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < fpmin) d = fpmin;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= maxIter; m += 1) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < fpmin) d = fpmin;
    c = 1 + aa / c;
    if (Math.abs(c) < fpmin) c = fpmin;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < fpmin) d = fpmin;
    c = 1 + aa / c;
    if (Math.abs(c) < fpmin) c = fpmin;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < eps) break;
  }
  return h;
};

/** Regularized incomplete beta I_x(a, b). */
export const regularizedIncompleteBeta = (x: number, a: number, b: number): number => {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  if (x < (a + 1) / (a + b + 2)) return (bt * betacf(a, b, x)) / a;
  return 1 - (bt * betacf(b, a, 1 - x)) / b;
};

/** Two-sided p-value for a t statistic with `df` degrees of freedom. */
export const tTestPValue = (t: number, df: number): number => {
  if (!Number.isFinite(t) || df <= 0) return 1;
  const x = df / (df + t * t);
  return Math.min(1, regularizedIncompleteBeta(x, df / 2, 0.5));
};

/** Critical t value for a two-sided interval at `level` (e.g. 0.95). Bisection on the CDF. */
export const tCritical = (df: number, level = 0.95): number => {
  if (df <= 0) return Infinity;
  const alpha = 1 - level;
  let lo = 0;
  let hi = 50;
  for (let i = 0; i < 60; i += 1) {
    const mid = (lo + hi) / 2;
    if (tTestPValue(mid, df) > alpha) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
};

export type WelchResult = {
  readonly diff: number;
  readonly se: number;
  readonly t: number;
  readonly df: number;
  readonly p: number;
  readonly ciLow: number;
  readonly ciHigh: number;
};

/** Welch's t-test for a difference in means (a − b). */
export const welch = (a: readonly number[], b: readonly number[]): WelchResult | undefined => {
  if (a.length < 2 || b.length < 2) return undefined;
  const va = variance(a) / a.length;
  const vb = variance(b) / b.length;
  const se = Math.sqrt(va + vb);
  const diff = mean(a) - mean(b);
  if (se === 0) return { diff, se, t: diff === 0 ? 0 : Infinity, df: a.length + b.length - 2, p: diff === 0 ? 1 : 0, ciLow: diff, ciHigh: diff };
  const df = (va + vb) ** 2 / (va ** 2 / (a.length - 1) + vb ** 2 / (b.length - 1));
  const t = diff / se;
  const crit = tCritical(df);
  return { diff, se, t, df, p: tTestPValue(t, df), ciLow: diff - crit * se, ciHigh: diff + crit * se };
};

export type OlsResult = {
  readonly coef: readonly number[];
  readonly se: readonly number[];
  readonly df: number;
  readonly residualSd: number;
};

/**
 * Ordinary least squares with an intercept added automatically.
 * `rows[i]` is the vector of predictors for observation i. Returns coefficients
 * [intercept, ...predictors] with standard errors, or undefined when the design
 * matrix is singular or there are too few observations.
 */
export const ols = (rows: readonly (readonly number[])[], y: readonly number[]): OlsResult | undefined => {
  const n = rows.length;
  if (n === 0) return undefined;
  const k = (rows[0]?.length ?? 0) + 1;
  if (n <= k) return undefined;
  // Build X'X and X'y.
  const xtx: number[][] = Array.from({ length: k }, () => Array<number>(k).fill(0));
  const xty: number[] = Array<number>(k).fill(0);
  for (let i = 0; i < n; i += 1) {
    const r = rows[i] ?? [];
    const yi = y[i] ?? 0;
    for (let a = 0; a < k; a += 1) {
      const xa = a === 0 ? 1 : (r[a - 1] ?? 0);
      xty[a] = (xty[a] ?? 0) + xa * yi;
      const rowA = xtx[a] ?? [];
      for (let b = 0; b < k; b += 1) {
        const xb = b === 0 ? 1 : (r[b - 1] ?? 0);
        rowA[b] = (rowA[b] ?? 0) + xa * xb;
      }
    }
  }
  const inv = invert(xtx);
  if (inv === undefined) return undefined;
  const coef = inv.map((row) => row.reduce((s, v, j) => s + v * (xty[j] ?? 0), 0));
  let rss = 0;
  for (let i = 0; i < n; i += 1) {
    const r = rows[i] ?? [];
    let pred = coef[0] ?? 0;
    for (let a = 1; a < k; a += 1) pred += (coef[a] ?? 0) * (r[a - 1] ?? 0);
    const e = (y[i] ?? 0) - pred;
    rss += e * e;
  }
  const df = n - k;
  const sigma2 = rss / df;
  const se = inv.map((row, j) => Math.sqrt(Math.max(0, sigma2 * (row[j] ?? 0))));
  return { coef, se, df, residualSd: Math.sqrt(sigma2) };
};

const invert = (m: readonly (readonly number[])[]): number[][] | undefined => {
  const n = m.length;
  const a = m.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let col = 0; col < n; col += 1) {
    let pivot = col;
    for (let r = col + 1; r < n; r += 1) {
      if (Math.abs(a[r]?.[col] ?? 0) > Math.abs(a[pivot]?.[col] ?? 0)) pivot = r;
    }
    const pivotRow = a[pivot];
    const colRow = a[col];
    if (pivotRow === undefined || colRow === undefined) return undefined;
    if (Math.abs(pivotRow[col] ?? 0) < 1e-12) return undefined;
    a[pivot] = colRow;
    a[col] = pivotRow;
    const p = pivotRow[col] ?? 1;
    for (let j = 0; j < 2 * n; j += 1) pivotRow[j] = (pivotRow[j] ?? 0) / p;
    for (let r = 0; r < n; r += 1) {
      if (r === col) continue;
      const row = a[r];
      if (row === undefined) continue;
      const f = row[col] ?? 0;
      if (f === 0) continue;
      for (let j = 0; j < 2 * n; j += 1) row[j] = (row[j] ?? 0) - f * (pivotRow[j] ?? 0);
    }
  }
  return a.map((row) => row.slice(n));
};

/** Benjamini–Hochberg adjusted p-values (q-values), in the input order. */
export const benjaminiHochberg = (ps: readonly number[]): number[] => {
  const n = ps.length;
  const order = ps.map((p, i) => ({ p, i })).sort((x, y) => x.p - y.p);
  const q = Array<number>(n).fill(1);
  let running = 1;
  for (let rank = n; rank >= 1; rank -= 1) {
    const item = order[rank - 1];
    if (item === undefined) continue;
    running = Math.min(running, (item.p * n) / rank);
    q[item.i] = Math.min(1, running);
  }
  return q;
};

/** Deterministic PRNG (mulberry32). */
export const createRng = (seed: number) => {
  let a = seed >>> 0;
  return (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

export const pearson = (xs: readonly number[], ys: readonly number[]): number => {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return 0;
  const mx = mean(xs);
  const my = mean(ys);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = (xs[i] ?? 0) - mx;
    const dy = (ys[i] ?? 0) - my;
    sxy += dx * dy;
    sxx += dx * dx;
    syy += dy * dy;
  }
  if (sxx === 0 || syy === 0) return 0;
  return sxy / Math.sqrt(sxx * syy);
};
