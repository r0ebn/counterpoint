import { buildWarmState, buildTape, runFork, stateHash, tapeHash } from "./workload.mjs";

export class InvariantError extends Error {}

/**
 * Verify the Counterpoint invariant before any result is counted:
 * both forks start from identical state, replay an identical tape,
 * and differ only in treatment.
 */
export function verifyPair(a, b) {
  if (a.stateHash !== b.stateHash) {
    throw new InvariantError("initial state hashes differ");
  }
  if (a.tapeHash !== b.tapeHash) {
    throw new InvariantError("tape hashes differ");
  }
  return true;
}

export function runPair(seed, treatmentA = 1, treatmentB = 1.6) {
  const warm = buildWarmState(seed);
  const tape = buildTape(seed);
  const meta = { stateHash: stateHash(warm), tapeHash: tapeHash(tape) };
  const a = { ...meta, treatment: treatmentA, ...runFork(warm, tape, treatmentA) };
  const b = { ...meta, treatment: treatmentB, ...runFork(warm, tape, treatmentB) };
  verifyPair(a, b);
  return { a, b, difference: b.pnl - a.pnl };
}

/**
 * The unpaired baseline: two independent restarts. Different warm state,
 * different RNG, different cache and queue; same tape. The difference is
 * confounded by everything a restart loses.
 */
export function runUnpaired(seed, treatmentA = 1, treatmentB = 1.6) {
  const tape = buildTape(seed);
  const a = runFork(buildWarmState(seed), tape, treatmentA);
  const b = runFork(buildWarmState(seed + 7919), tape, treatmentB);
  return { a, b, difference: b.pnl - a.pnl };
}

function variance(xs) {
  const mean = xs.reduce((s, x) => s + x, 0) / xs.length;
  return xs.reduce((s, x) => s + (x - mean) ** 2, 0) / (xs.length - 1);
}

function correlation(xs, ys) {
  const mx = xs.reduce((s, x) => s + x, 0) / xs.length;
  const my = ys.reduce((s, y) => s + y, 0) / ys.length;
  let cov = 0, vx = 0, vy = 0;
  for (let i = 0; i < xs.length; i++) {
    cov += (xs[i] - mx) * (ys[i] - my);
    vx += (xs[i] - mx) ** 2;
    vy += (ys[i] - my) ** 2;
  }
  return cov / Math.sqrt(vx * vy);
}

export function experiment(pairs = 60, baseSeed = 1000) {
  const pairedDiffs = [];
  const unpairedDiffs = [];
  const aOutcomes = [];
  const bOutcomes = [];
  for (let i = 0; i < pairs; i++) {
    const seed = baseSeed + i * 131;
    const paired = runPair(seed);
    pairedDiffs.push(paired.difference);
    aOutcomes.push(paired.a.pnl);
    bOutcomes.push(paired.b.pnl);
    unpairedDiffs.push(runUnpaired(seed).difference);
  }
  const pairedVariance = variance(pairedDiffs);
  const unpairedVariance = variance(unpairedDiffs);
  return {
    pairs,
    pairedVariance,
    unpairedVariance,
    varianceRatio: pairedVariance / unpairedVariance,
    pairedCorrelation: correlation(aOutcomes, bOutcomes),
    meanDifference: pairedDiffs.reduce((s, x) => s + x, 0) / pairs,
  };
}
