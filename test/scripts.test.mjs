import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;

test("install check is dry and pins the SDK", () => {
  const out = execFileSync("bash", ["scripts/install.sh", "--check", "--skip-npm"], {
    cwd: root,
    encoding: "utf8",
  });
  assert.match(out, /virtax@0\.1\.21/);
  assert.match(out, /Dry mode only/);
});

test("cluster service merge is idempotent and secret-referenced", () => {
  const dir = mkdtempSync(join(tmpdir(), "counterpoint-install-"));
  const cluster = join(dir, "cluster.toml");
  writeFileSync(cluster, '[cluster]\nname = "demo"\n');
  const args = [
    "scripts/render-cluster-service.py",
    "--image", "ghcr.io/example/counterpoint-proxy:0.1.21",
    "--cluster-toml", cluster,
    "--secret-store", "sto_demo",
  ];
  execFileSync("python3", args, { cwd: root, encoding: "utf8" });
  const first = readFileSync(cluster, "utf8");
  execFileSync("python3", args, { cwd: root, encoding: "utf8" });
  assert.equal(readFileSync(cluster, "utf8"), first);
  assert.match(first, /counterpoint-proxy/);
  assert.match(first, /store = "sto_demo"/);
  assert.doesNotMatch(first, /demo-credential/);
});

test("session2 fake run completes pairs, controls, cleanup, hibernate hook", () => {
  const dir = mkdtempSync(join(tmpdir(), "counterpoint-session2-"));
  const out = join(dir, "result.json");
  const hibernated = join(dir, "hibernated");
  execFileSync("python3", [
    "scripts/session2.py",
    "--pairs", "3",
    "--vx", "test/fixtures/fake-vx.py",
    "--out", out,
    "--hibernate-cmd", `touch ${hibernated}`,
  ], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, FAKE_VX_STATE: join(dir, "state.json") },
  });
  const result = JSON.parse(readFileSync(out, "utf8"));
  assert.equal(result.status, "complete");
  assert.equal(result.pairs.length, 3);
  assert.equal(result.controls.zeroTreatment.difference, 0);
  assert.equal(result.controls.tamperedTape.verifierRejects, true);
  assert.equal(result.controls.egress.egress, "blocked");
  assert.deepEqual(result.cleanupErrors, []);
  assert.ok(Number.isFinite(result.summary.varianceRatio));
  assert.equal(existsSync(hibernated), true);
});
