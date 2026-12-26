import { createServer } from "node:http";
import { buildWarmState, buildTape, runFork, stateHash, tapeHash } from "../src/workload.mjs";

// Warm state lives only in this process's memory. A Virtax point freezes
// it; forks continue with identical book, cache, queue, and RNG.
let seed = Number(process.env.COUNTERPOINT_SEED ?? 4242);
let warm = buildWarmState(seed);
let tape = buildTape(seed);
const dummy = process.env.COUNTERPOINT_DUMMY ?? "dummy-not-a-secret";
const proxyUrl = process.env.COUNTERPOINT_PROXY ?? "http://169.254.169.254:18080";
let counter = 0;
setInterval(() => counter++, 100);

const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const json = (code, body) => {
    res.writeHead(code, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  try {
    if (url.pathname === "/health") {
      return json(200, { ok: true, seed, counter, stateHash: stateHash(warm), tapeHash: tapeHash(tape) });
    }
    if (url.pathname === "/seed") {
      const next = Number(url.searchParams.get("seed"));
      if (!Number.isSafeInteger(next) || next < 0) return json(400, { error: "seed must be a non-negative integer" });
      seed = next;
      warm = buildWarmState(seed);
      tape = buildTape(seed);
      counter = 0;
      return json(200, { ok: true, seed, counter, stateHash: stateHash(warm), tapeHash: tapeHash(tape) });
    }
    if (url.pathname === "/run") {
      const treatment = Number(url.searchParams.get("treatment") ?? 1);
      if (!Number.isFinite(treatment) || treatment <= 0) return json(400, { error: "treatment must be positive" });
      const tamper = url.searchParams.get("tamper") === "1";
      const usedTape = tamper ? tape.map((e, i) => i === 0 ? { ...e, shock: e.shock + 1 } : e) : tape;
      const result = runFork(warm, usedTape, treatment);
      return json(200, {
        seed,
        treatment,
        stateHash: stateHash(warm),
        tapeHash: tapeHash(usedTape),
        counter,
        ...result,
      });
    }
    if (url.pathname === "/proxy") {
      const scope = url.searchParams.get("scope") ?? "read";
      const useDummy = url.searchParams.get("dummy") ?? dummy;
      const upstream = await fetch(`${proxyUrl}/call?scope=${encodeURIComponent(scope)}`, {
        headers: { "x-counterpoint-dummy": useDummy },
        signal: AbortSignal.timeout(5000),
      });
      const body = await upstream.text();
      return json(200, { scope, upstreamStatus: upstream.status, upstream: body });
    }
    if (url.pathname === "/egress") {
      try {
        const r = await fetch("https://example.com/", { signal: AbortSignal.timeout(4000) });
        return json(200, { egress: "allowed", status: r.status });
      } catch (e) {
        return json(200, { egress: "blocked", error: String(e.cause?.code ?? e.name) });
      }
    }
    return json(404, { error: "not found" });
  } catch (e) {
    return json(500, { error: String(e) });
  }
});
server.listen(8080, "0.0.0.0", () => console.log("counterpoint guest listening 8080"));
