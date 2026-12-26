import { runPair, experiment } from "../src/harness.mjs";
import { SecretsProxy } from "../src/proxy.mjs";

const zero = runPair(1000, 1.3, 1.3);
const stats = experiment(60, 1000);

const proxy = new SecretsProxy({
  realCredential: "REAL-SECRET-KEY",
  dummy: "dummy-token",
  upstream: async () => ({ data: "market-data" }),
});
proxy.setPolicy("fork-a", ["read"]);
proxy.setPolicy("fork-b", ["read", "write"]);
const attempts = [];
for (const [identity, scope] of [["fork-a", "read"], ["fork-a", "write"], ["fork-b", "write"], ["attacker", "read"]]) {
  const r = await proxy.handle({ identity, dummy: "dummy-token", scope, request: {} });
  attempts.push({ identity, scope, ok: r.ok });
}

console.log(JSON.stringify({
  product: "Counterpoint",
  tagline: "Safe counterfactual forks on Virtax",
  zeroTreatmentDifference: zero.difference,
  experiment: stats,
  proxyAttempts: attempts,
  auditEntries: proxy.audit().length,
}, null, 2));
