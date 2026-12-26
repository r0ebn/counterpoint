export function mean(xs) {
  if (!xs.length) throw new Error("mean of empty sample");
  return xs.reduce((s, x) => s + x, 0) / xs.length;
}

export function variance(xs) {
  if (xs.length < 2) throw new Error("variance needs at least two samples");
  const m = mean(xs);
  return xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1);
}

export function correlation(xs, ys) {
  if (xs.length !== ys.length || xs.length < 2) {
    throw new Error("correlation needs two equal samples of at least two");
  }
  const mx = mean(xs);
  const my = mean(ys);
  let cov = 0;
  let vx = 0;
  let vy = 0;
  for (let i = 0; i < xs.length; i++) {
    cov += (xs[i] - mx) * (ys[i] - my);
    vx += (xs[i] - mx) ** 2;
    vy += (ys[i] - my) ** 2;
  }
  if (vx === 0 || vy === 0) return 0;
  return cov / Math.sqrt(vx * vy);
}

export function quantile(xs, q) {
  if (!xs.length || q < 0 || q > 1) throw new Error("bad quantile input");
  const sorted = [...xs].sort((a, b) => a - b);
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/**
 * Summarize paired fork outcomes. The unpaired baseline cross-pairs each
 * treatment-A outcome with the treatment-B outcome from the next seed, so
 * its two sides come from independent warm states. This is the same
 * estimator family as the local restart baseline and needs no extra forks
 * on the cluster. Callers must label it as cross-seed unpaired.
 */
export function summarizePairs(pairs) {
  if (!Array.isArray(pairs) || pairs.length < 2) {
    throw new Error("at least two pairs are required");
  }
  for (const p of pairs) {
    if (!Number.isFinite(p.a?.pnl) || !Number.isFinite(p.b?.pnl)) {
      throw new Error("each pair needs finite a.pnl and b.pnl");
    }
    if (p.a.stateHash !== p.b.stateHash) throw new Error("initial state hashes differ");
    if (p.a.tapeHash !== p.b.tapeHash) throw new Error("tape hashes differ");
  }
  const pairedDiffs = pairs.map((p) => p.b.pnl - p.a.pnl);
  const unpairedDiffs = pairs.map((p, i) => pairs[(i + 1) % pairs.length].b.pnl - p.a.pnl);
  const pairedVariance = variance(pairedDiffs);
  const unpairedVariance = variance(unpairedDiffs);
  return {
    pairs: pairs.length,
    pairedDifferences: pairedDiffs,
    unpairedDifferences: unpairedDiffs,
    pairedVariance,
    unpairedVariance,
    varianceRatio: pairedVariance / unpairedVariance,
    varianceReductionPercent: (1 - pairedVariance / unpairedVariance) * 100,
    pairedCorrelation: correlation(
      pairs.map((p) => p.a.pnl),
      pairs.map((p) => p.b.pnl),
    ),
    meanDifference: mean(pairedDiffs),
    medianDifference: quantile(pairedDiffs, 0.5),
    differenceP10: quantile(pairedDiffs, 0.1),
    differenceP90: quantile(pairedDiffs, 0.9),
  };
}
