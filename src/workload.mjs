import { createHash } from "node:crypto";

/** Deterministic userspace RNG (mulberry32). State lives only in memory. */
export function nextRandom(state) {
  state.rngState = (state.rngState + 0x6d2b79f5) >>> 0;
  let t = state.rngState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function seedRng(seed) {
  return { rngState: seed >>> 0 };
}

/**
 * Build the warm in-memory state a Virtax point would freeze: RNG state,
 * a feature cache, a pending-order queue, inventory and cash. Nothing here
 * is persisted; a process restart loses it, a point fork preserves it.
 */
export function buildWarmState(seed) {
  const s = seedRng(seed);
  const cache = {};
  for (let asset = 0; asset < 24; asset++) {
    cache[`asset-${asset}`] = {
      volatility: 0.5 + nextRandom(s),
      liquidity: 0.2 + nextRandom(s),
      drift: nextRandom(s) - 0.5,
    };
  }
  const queue = [];
  for (let i = 0; i < 40; i++) {
    queue.push({
      asset: Math.floor(nextRandom(s) * 24),
      size: 1 + Math.floor(nextRandom(s) * 9),
      side: nextRandom(s) < 0.5 ? -1 : 1,
    });
  }
  return {
    rngState: s.rngState,
    cache,
    queue,
    cash: 10000,
    // Existing book built before the point: large, warm, memory-only.
    book: Array.from({ length: 24 }, () => Math.round((nextRandom(s) - 0.5) * 60)),
    inventory: Array(24).fill(0),
    approved: 0,
    rejected: 0,
    pnl: 0,
  };
}

/** Deterministic public event tape: price shocks arriving over time. */
export function buildTape(seed, length = 240) {
  const s = seedRng(seed ^ 0x9e3779b9);
  const tape = [];
  for (let i = 0; i < length; i++) {
    tape.push({
      asset: Math.floor(nextRandom(s) * 24),
      shock: (nextRandom(s) - 0.5) * 2,
      demand: nextRandom(s),
    });
  }
  return tape;
}

export function canonicalHash(value) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export function stateHash(state) {
  return canonicalHash(state);
}

export function tapeHash(tape) {
  return canonicalHash(tape);
}

/**
 * Run one fork: clone the warm state, apply exactly one treatment
 * (the risk limit multiplier), then replay the tape. Every random draw
 * comes from the cloned userspace RNG, so paired forks share common
 * random numbers.
 */
export function runFork(warmState, tape, treatment) {
  const state = structuredClone(warmState);
  const riskLimit = 6 * treatment;
  for (const event of tape) {
    const f = state.cache[`asset-${event.asset}`];
    const noise = nextRandom(state) - 0.5;
    const order = state.queue.shift() ?? { asset: event.asset, size: 3, side: 1 };
    state.queue.push({
      asset: Math.floor(nextRandom(state) * 24),
      size: 1 + Math.floor(nextRandom(state) * 9),
      side: nextRandom(state) < 0.5 ? -1 : 1,
    });
    // Mark existing inventory to market: a large common component both
    // paired forks share exactly, and independent restarts do not.
    state.pnl += (state.book[event.asset] + state.inventory[event.asset]) * event.shock * 8;
    const exposure = Math.abs(state.inventory[order.asset]) + order.size;
    const score = f.drift + event.shock * f.volatility + noise;
    if (exposure <= riskLimit && score * order.side > -0.4) {
      state.approved++;
      state.inventory[order.asset] += order.side * order.size;
      state.cash -= order.side * order.size * 10;
      state.pnl += order.side * order.size * score * 10 * f.liquidity;
    } else {
      state.rejected++;
      state.pnl -= 0.35; // missed-trade cost
    }
  }
  return {
    pnl: state.pnl,
    approved: state.approved,
    rejected: state.rejected,
    finalStateHash: stateHash(state),
  };
}
