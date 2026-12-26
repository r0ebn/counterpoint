import { test } from "node:test";
import assert from "node:assert/strict";
import { buildWarmState, buildTape, runFork, stateHash, tapeHash } from "../src/workload.mjs";
import { runPair, experiment, verifyPair, InvariantError } from "../src/harness.mjs";
import { SecretsProxy } from "../src/proxy.mjs";

test("warm state is deterministic per seed and differs across seeds", () => {
  assert.equal(stateHash(buildWarmState(42)), stateHash(buildWarmState(42)));
  assert.notEqual(stateHash(buildWarmState(42)), stateHash(buildWarmState(43)));
});

test("tape is deterministic per seed", () => {
  assert.equal(tapeHash(buildTape(7)), tapeHash(buildTape(7)));
  assert.notEqual(tapeHash(buildTape(7)), tapeHash(buildTape(8)));
});

test("zero treatment gives exactly zero difference", () => {
  for (const seed of [1, 42, 1000, 5555]) {
    const { difference, a, b } = runPair(seed, 1.3, 1.3);
    assert.equal(difference, 0);
    assert.equal(a.finalStateHash, b.finalStateHash);
  }
});

test("one treatment parameter changes the outcome", () => {
  const { difference } = runPair(1000, 1, 1.6);
  assert.notEqual(difference, 0);
});

test("verifier rejects different initial state", () => {
  const meta = { tapeHash: "t" };
  assert.throws(
    () => verifyPair({ ...meta, stateHash: "a" }, { ...meta, stateHash: "b" }),
    InvariantError,
  );
});

test("verifier rejects different tape", () => {
  const meta = { stateHash: "s" };
  assert.throws(
    () => verifyPair({ ...meta, tapeHash: "a" }, { ...meta, tapeHash: "b" }),
    InvariantError,
  );
});

test("paired variance is far below unpaired restart variance", () => {
  const r = experiment(60, 1000);
  assert.ok(r.varianceRatio < 0.5, `ratio ${r.varianceRatio}`);
  assert.ok(r.pairedCorrelation > 0.5, `correlation ${r.pairedCorrelation}`);
});

test("fork does not mutate the warm state it came from", () => {
  const warm = buildWarmState(99);
  const before = stateHash(warm);
  runFork(warm, buildTape(99), 2);
  assert.equal(stateHash(warm), before);
});

function makeProxy() {
  const seen = [];
  const proxy = new SecretsProxy({
    realCredential: "REAL-SECRET-KEY",
    dummy: "dummy-token",
    upstream: async (req) => {
      seen.push(req.headers.authorization);
      return { data: "ok" };
    },
  });
  return { proxy, seen };
}

test("same dummy, different fork identities, different scopes", async () => {
  const { proxy, seen } = makeProxy();
  proxy.setPolicy("fork-a", ["read"]);
  proxy.setPolicy("fork-b", ["read", "write"]);
  const read = await proxy.handle({ identity: "fork-a", dummy: "dummy-token", scope: "read", request: {} });
  const writeDenied = await proxy.handle({ identity: "fork-a", dummy: "dummy-token", scope: "write", request: {} });
  const writeAllowed = await proxy.handle({ identity: "fork-b", dummy: "dummy-token", scope: "write", request: {} });
  assert.equal(read.ok, true);
  assert.equal(writeDenied.ok, false);
  assert.equal(writeAllowed.ok, true);
  assert.deepEqual(seen, ["Bearer REAL-SECRET-KEY", "Bearer REAL-SECRET-KEY"]);
});

test("stolen dummy from unknown identity is rejected", async () => {
  const { proxy, seen } = makeProxy();
  proxy.setPolicy("fork-a", ["read"]);
  const stolen = await proxy.handle({ identity: "attacker", dummy: "dummy-token", scope: "read", request: {} });
  assert.equal(stolen.ok, false);
  assert.equal(seen.length, 0);
});

test("revoked policy rejects the next request, other forks keep working", async () => {
  const { proxy } = makeProxy();
  proxy.setPolicy("fork-a", ["read"]);
  proxy.setPolicy("fork-b", ["read"]);
  assert.equal((await proxy.handle({ identity: "fork-a", dummy: "dummy-token", scope: "read", request: {} })).ok, true);
  proxy.revoke("fork-a");
  assert.equal((await proxy.handle({ identity: "fork-a", dummy: "dummy-token", scope: "read", request: {} })).ok, false);
  assert.equal((await proxy.handle({ identity: "fork-b", dummy: "dummy-token", scope: "read", request: {} })).ok, true);
});

test("real credential never appears in responses or audit", async () => {
  const { proxy } = makeProxy();
  proxy.setPolicy("fork-a", ["read"]);
  const res = await proxy.handle({ identity: "fork-a", dummy: "dummy-token", scope: "read", request: {} });
  assert.ok(!JSON.stringify(res).includes("REAL-SECRET-KEY"));
  assert.ok(!JSON.stringify(proxy.audit()).includes("REAL-SECRET-KEY"));
  assert.equal(proxy.audit().length, 1);
  assert.equal(proxy.audit()[0].identity, "fork-a");
});

test("bad dummy is rejected even for a known identity", async () => {
  const { proxy, seen } = makeProxy();
  proxy.setPolicy("fork-a", ["read"]);
  const res = await proxy.handle({ identity: "fork-a", dummy: "wrong", scope: "read", request: {} });
  assert.equal(res.ok, false);
  assert.equal(seen.length, 0);
});

import { summarizePairs } from "../src/stats.mjs";

test("cluster summary uses cross-seed unpaired baseline and rejects tamper", () => {
  const pairs = [1000, 1131, 1262, 1393].map((seed) => runPair(seed));
  const summary = summarizePairs(pairs);
  assert.equal(summary.pairs, 4);
  assert.equal(summary.pairedDifferences.length, 4);
  assert.equal(summary.unpairedDifferences.length, 4);
  assert.ok(Number.isFinite(summary.varianceRatio));
  const tampered = structuredClone(pairs);
  tampered[0].b.tapeHash = "tampered";
  assert.throws(() => summarizePairs(tampered), /tape hashes differ/);
});
