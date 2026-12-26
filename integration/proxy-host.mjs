import { createServer } from "node:http";
import { hostServiceRuntime } from "virtax";
import { SecretsProxy } from "../src/proxy.mjs";

// Host service: runs beside the machines on every worker. Machines hold
// only a dummy. WhoIs names the calling fork from its source address, so
// forks with identical memory still get distinct policy. The real
// credential exists only here, injected outside the machine.
async function main() {
  const runtime = await hostServiceRuntime();
  const config = runtime.config ?? {};
  const proxy = new SecretsProxy({
    realCredential: process.env.COUNTERPOINT_REAL_CREDENTIAL,
    dummy: process.env.COUNTERPOINT_DUMMY ?? "dummy-counterpoint-test",
    upstream: async (request) => {
      const upstreamUrl = process.env.COUNTERPOINT_UPSTREAM_URL;
      if (!upstreamUrl) {
        return {
          scope: request.scope,
          authorizationInjected: Boolean(request.headers?.authorization),
          upstream: "echo-fixture",
        };
      }
      const target = new URL(upstreamUrl);
      target.searchParams.set("scope", request.scope);
      const response = await fetch(target, {
        headers: { authorization: request.headers.authorization },
        signal: AbortSignal.timeout(10000),
      });
      const body = (await response.text()).slice(0, 8192);
      return { scope: request.scope, upstreamStatus: response.status, body };
    },
  });
  for (const [identity, scopes] of Object.entries(config.policies ?? {})) {
    proxy.setPolicy(identity, scopes);
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    const json = (code, body) => {
      res.writeHead(code, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    try {
      if (url.pathname === "/health") {
        return json(200, { ok: true, service: "counterpoint-proxy" });
      }
      if (url.pathname === "/admin/policy") {
        if (req.headers["x-counterpoint-admin"] !== process.env.COUNTERPOINT_ADMIN) {
          return json(403, { ok: false, reason: "bad admin" });
        }
        const identity = url.searchParams.get("identity");
        const scopes = (url.searchParams.get("scopes") ?? "").split(",").filter(Boolean);
        if (!identity || !scopes.length) return json(400, { ok: false, reason: "identity and scopes required" });
        proxy.setPolicy(identity, scopes);
        return json(200, { ok: true, identity, scopes });
      }
      if (url.pathname === "/admin/revoke") {
        if (req.headers["x-counterpoint-admin"] !== process.env.COUNTERPOINT_ADMIN) {
          return json(403, { ok: false, reason: "bad admin" });
        }
        proxy.revoke(url.searchParams.get("identity"));
        return json(200, { ok: true, revoked: url.searchParams.get("identity") });
      }
      if (url.pathname === "/audit") {
        if (req.headers["x-counterpoint-admin"] !== process.env.COUNTERPOINT_ADMIN) {
          return json(403, { ok: false, reason: "bad admin" });
        }
        return json(200, { audit: proxy.audit() });
      }
      const address = req.socket.remoteAddress?.replace(/^::ffff:/, "");
      const machine = await runtime.whoIs(address);
      const identity = machine?.name ?? `unknown:${address}`;
      const result = await proxy.handle({
        identity,
        dummy: req.headers["x-counterpoint-dummy"],
        scope: url.searchParams.get("scope") ?? "read",
        request: { scope: url.searchParams.get("scope") ?? "read", headers: {} },
      });
      return json(result.status, { identity, machineId: machine?.id ?? null, ...result });
    } catch (e) {
      return json(500, { ok: false, error: String(e) });
    }
  });
  server.listen(18080, runtime.listen, () => {
    console.log(`counterpoint proxy listening ${runtime.listen}:18080`);
  });
}
main().catch((e) => { console.error(e); process.exit(1); });
