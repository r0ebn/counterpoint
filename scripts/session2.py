#!/usr/bin/env python3
"""Counterpoint second cluster session: 30 paired forks plus controls.

Runs on the Virtax cluster host (or anywhere vx can reach the cluster).
It reuses one warm machine, reseeds its in-memory state before each
capture, forks cp-a/cp-b from the point with egress none, runs the two
treatments, verifies hashes, removes forks and point, and repeats.
Raw pair data and the statistical summary are written as one JSON file.

The unpaired baseline cross-pairs treatment A from one seed with
treatment B from the next seed: independent warm states, no extra forks.
It is labelled cross-seed unpaired in the output, never as paired data.

Safety: a wall-clock deadline stops new pairs, cleanup runs in finally,
and --hibernate-cmd (or COUNTERPOINT_HIBERNATE_CMD) is executed in
finally so the outer machine can be hibernated even on failure. The
command is operator-supplied because hibernating the outer boxd machine
is not a Virtax cluster operation.
"""
import argparse
import base64
import json
import os
import statistics
import subprocess
import sys
import time
from pathlib import Path


class SessionError(RuntimeError):
    pass


class Vx:
    def __init__(self, binary: str, deadline: float):
        self.binary = binary
        self.deadline = deadline

    def run(self, args, check=True, input_path=None):
        remaining = self.deadline - time.monotonic()
        if remaining <= 0:
            raise SessionError("session deadline exceeded")
        # A .py vx (the test fixture) runs through python3 so the suite does
        # not depend on the executable bit surviving every clone or upload.
        prefix = ["python3", self.binary] if self.binary.endswith(".py") else [self.binary]
        cmd = [*prefix, "--json", *args]
        stdin = open(input_path, "rb") if input_path else None
        try:
            proc = subprocess.run(
                cmd,
                stdin=stdin,
                capture_output=True,
                text=True,
                timeout=max(1, min(120, remaining)),
            )
        finally:
            if stdin:
                stdin.close()
        if check and proc.returncode != 0:
            raise SessionError(
                f"vx {' '.join(args)} failed rc={proc.returncode}\n{proc.stdout}\n{proc.stderr}"
            )
        return proc

    def json(self, args, input_path=None):
        started = time.monotonic()
        proc = self.run(args, input_path=input_path)
        try:
            return json.loads(proc.stdout), time.monotonic() - started
        except json.JSONDecodeError as exc:
            raise SessionError(f"vx {' '.join(args)} did not return JSON: {proc.stdout[:500]}") from exc

    def exec_json(self, machine: str, url: str):
        proc = self.run(["machine", "exec", machine, "--", "wget", "-qO-", url])
        first = json.loads(proc.stdout.strip().splitlines()[0])
        output = first.get("output", "")
        try:
            decoded = base64.b64decode(output).decode()
        except Exception:
            decoded = output
        return json.loads(decoded)


def wait_ready(vx: Vx, kind: str, ident: str, timeout_s=90):
    started = time.monotonic()
    while True:
        obj, _ = vx.json([kind, "get", ident])
        if obj.get("ready") or obj.get("state") == "ready":
            return obj, time.monotonic() - started
        if time.monotonic() - started > timeout_s:
            raise SessionError(f"{kind} {ident} not ready in {timeout_s}s")
        time.sleep(0.2)


def ensure_warm(vx: Vx, root: Path, dummy: str):
    nets, _ = vx.json(["network", "list"])
    network = next((n for n in nets.get("networks", []) if n.get("name") == "counterpoint"), None)
    if not network:
        network, _ = vx.json(["network", "create", "--name", "counterpoint"])

    disks, _ = vx.json(["disk", "list"])
    node_disk = next((d for d in disks.get("disks", []) if d.get("name") == "counterpoint-node"), None)
    if not node_disk:
        raise SessionError(
            "counterpoint-node disk missing; run scripts/install.sh --apply --bootstrap first"
        )

    machines, _ = vx.json(["machine", "list"])
    warm = next(
        (m for m in machines.get("machines", []) if m.get("name") == "cp-warm" and m.get("phase") == "running"),
        None,
    )
    created = False
    if not warm:
        warm, _ = vx.json([
            "machine", "create", node_disk["id"], "--name", "cp-warm",
            "--net", f"eth0={network['id']}", "--egress", "eth0=none",
            "--env", f"COUNTERPOINT_DUMMY={dummy}",
            "--command", "sleep", "--command", "infinity", "--wait",
        ])
        created = True
        for directory in ["/app", "/app/src", "/app/integration"]:
            vx.run(["machine", "fs", "mkdir", warm["id"], directory])
        for src, dst in [
            ("src/workload.mjs", "/app/src/workload.mjs"),
            ("integration/guest.mjs", "/app/integration/guest.mjs"),
        ]:
            vx.run(["machine", "fs", "write", warm["id"], dst, "--input", str(root / src)])
        vx.run([
            "machine", "exec", warm["id"], "--", "sh", "-c",
            "nohup node /app/integration/guest.mjs >/tmp/guest.log 2>&1 & echo started",
        ])
        time.sleep(2)
    health = vx.exec_json(warm["id"], "http://127.0.0.1:8080/health")
    return network, warm, health, created


def cleanup_pair(vx: Vx, forks: dict, point_id: str | None, keep: bool):
    errors = []
    if keep:
        return errors
    for fork in forks.values():
        ident = fork.get("id")
        if not ident:
            continue
        for args in [
            ["machine", "stop", ident, "--force", "--wait"],
            ["machine", "remove", ident, "--disks", "all"],
        ]:
            proc = vx.run(args, check=False)
            if proc.returncode != 0:
                errors.append({"command": args, "stderr": proc.stderr.strip()[-500:]})
    if point_id:
        proc = vx.run(["point", "remove", point_id], check=False)
        if proc.returncode != 0:
            errors.append({"command": ["point", "remove", point_id], "stderr": proc.stderr.strip()[-500:]})
    return errors


def summarize(pairs):
    if len(pairs) < 2:
        raise SessionError("at least two completed pairs are required for statistics")
    paired = [p["difference"] for p in pairs]
    unpaired = [pairs[(i + 1) % len(pairs)]["b"]["pnl"] - pairs[i]["a"]["pnl"] for i in range(len(pairs))]
    paired_var = statistics.variance(paired)
    unpaired_var = statistics.variance(unpaired)
    a = [p["a"]["pnl"] for p in pairs]
    b = [p["b"]["pnl"] for p in pairs]
    corr = statistics.correlation(a, b) if statistics.pstdev(a) and statistics.pstdev(b) else 0.0
    return {
        "pairs": len(pairs),
        "pairedDifferences": paired,
        "unpairedDifferencesCrossSeed": unpaired,
        "pairedVariance": paired_var,
        "unpairedVarianceCrossSeed": unpaired_var,
        "varianceRatio": paired_var / unpaired_var,
        "varianceReductionPercent": (1 - paired_var / unpaired_var) * 100,
        "pairedCorrelation": corr,
        "meanDifference": statistics.mean(paired),
        "medianDifference": statistics.median(paired),
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--pairs", type=int, default=30)
    parser.add_argument("--base-seed", type=int, default=1000)
    parser.add_argument("--seed-step", type=int, default=131)
    parser.add_argument("--treatment-a", type=float, default=1.0)
    parser.add_argument("--treatment-b", type=float, default=1.6)
    parser.add_argument("--out", default="results/cluster-session2.json")
    parser.add_argument("--timeout-minutes", type=float, default=35)
    parser.add_argument("--vx", default=os.environ.get("VX_BIN", os.path.expanduser("~/.local/bin/vx")))
    parser.add_argument("--root", default=str(Path(__file__).resolve().parent.parent))
    parser.add_argument("--dummy", default=os.environ.get("COUNTERPOINT_DUMMY", "dummy-counterpoint-test"))
    parser.add_argument("--hibernate-cmd", default=os.environ.get("COUNTERPOINT_HIBERNATE_CMD", ""))
    parser.add_argument("--keep-resources", action="store_true")
    parser.add_argument("--dry-run", action="store_true", help="print the plan and exit")
    args = parser.parse_args()

    if args.pairs < 2:
        parser.error("--pairs must be at least 2")
    plan = {
        "pairs": args.pairs,
        "seeds": [args.base_seed + i * args.seed_step for i in range(args.pairs)],
        "treatmentA": args.treatment_a,
        "treatmentB": args.treatment_b,
        "timeoutMinutes": args.timeout_minutes,
        "out": args.out,
        "hibernateCmdConfigured": bool(args.hibernate_cmd),
    }
    if args.dry_run:
        print(json.dumps({"dryRun": True, "plan": plan}, indent=2))
        return 0

    started_wall = time.time()
    deadline = time.monotonic() + args.timeout_minutes * 60
    vx = Vx(args.vx, deadline)
    root = Path(args.root)
    result = {
        "product": "Counterpoint",
        "session": "cluster-session2",
        "startedAtUnix": started_wall,
        "plan": plan,
        "pairs": [],
        "controls": {},
        "cleanupErrors": [],
        "status": "running",
    }
    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)

    def checkpoint():
        result["elapsedSeconds"] = time.time() - started_wall
        out_path.write_text(json.dumps(result, indent=2) + "\n")

    try:
        network, warm, health, created = ensure_warm(vx, root, args.dummy)
        result["network"] = network["id"]
        result["warm"] = {"id": warm["id"], "created": created, "health": health}
        checkpoint()

        for index in range(args.pairs):
            seed = args.base_seed + index * args.seed_step
            forks = {}
            point_id = None
            pair_started = time.monotonic()
            try:
                seeded = vx.exec_json(warm["id"], f"http://127.0.0.1:8080/seed?seed={seed}")
                point, capture_call_s = vx.json([
                    "machine", "capture", warm["id"], "--name", f"counterpoint-{index:02d}",
                ])
                point_id = point["id"]
                point_obj, point_ready_s = wait_ready(vx, "point", point_id)
                boot_disk = point_obj["disks"][0]["disk"]

                for name in ["cp-a", "cp-b"]:
                    copy, copy_call_s = vx.json(["disk", "copy", boot_disk, "--name", f"{name}-boot-{index:02d}"])
                    _, copy_ready_s = wait_ready(vx, "disk", copy["id"])
                    fork, create_wait_s = vx.json([
                        "machine", "create", copy["id"], "--point", point_id,
                        "--name", name, "--net", f"eth0={network['id']}",
                        "--egress", "eth0=none", "--wait",
                    ])
                    got, _ = vx.json(["machine", "get", fork["id"]])
                    devices = got.get("shape", {}).get("devices", [])
                    forks[name] = {
                        "id": fork["id"],
                        "diskCopyCallSeconds": copy_call_s,
                        "diskCopyReadySeconds": copy_ready_s,
                        "createWaitSeconds": create_wait_s,
                        "phase": fork.get("phase"),
                        "addresses": [d.get("address") for d in devices if d.get("kind") == "net"],
                        "egress": [d.get("egress") for d in devices if d.get("kind") == "net"],
                    }

                a_id, b_id = forks["cp-a"]["id"], forks["cp-b"]["id"]
                health_a = vx.exec_json(a_id, "http://127.0.0.1:8080/health")
                health_b = vx.exec_json(b_id, "http://127.0.0.1:8080/health")
                if health_a["stateHash"] != health_b["stateHash"] or health_a["tapeHash"] != health_b["tapeHash"]:
                    raise SessionError(f"pair {index}: fork hashes differ before treatment")
                if health_a["stateHash"] != seeded["stateHash"] or health_a["tapeHash"] != seeded["tapeHash"]:
                    raise SessionError(f"pair {index}: fork hashes differ from seeded warm state")

                run_a = vx.exec_json(a_id, f"http://127.0.0.1:8080/run?treatment={args.treatment_a}")
                run_b = vx.exec_json(b_id, f"http://127.0.0.1:8080/run?treatment={args.treatment_b}")
                if run_a["stateHash"] != run_b["stateHash"] or run_a["tapeHash"] != run_b["tapeHash"]:
                    raise SessionError(f"pair {index}: run hashes differ")

                pair = {
                    "index": index,
                    "seed": seed,
                    "point": point_id,
                    "captureCallSeconds": capture_call_s,
                    "pointReadySeconds": point_ready_s,
                    "seeded": seeded,
                    "forks": forks,
                    "healthA": health_a,
                    "healthB": health_b,
                    "a": run_a,
                    "b": run_b,
                    "difference": run_b["pnl"] - run_a["pnl"],
                    "elapsedSeconds": time.monotonic() - pair_started,
                }
                result["pairs"].append(pair)
                checkpoint()
                print(f"pair {index + 1}/{args.pairs} seed={seed} difference={pair['difference']:.4f}", flush=True)

                if index == 0:
                    zero_a = vx.exec_json(a_id, f"http://127.0.0.1:8080/run?treatment={args.treatment_a}")
                    zero_b = vx.exec_json(b_id, f"http://127.0.0.1:8080/run?treatment={args.treatment_a}")
                    tamper = vx.exec_json(b_id, f"http://127.0.0.1:8080/run?treatment={args.treatment_b}&tamper=1")
                    egress = vx.exec_json(a_id, "http://127.0.0.1:8080/egress")
                    proxy_read = vx.exec_json(a_id, "http://127.0.0.1:8080/proxy?scope=read")
                    proxy_write_denied = vx.exec_json(a_id, "http://127.0.0.1:8080/proxy?scope=write")
                    proxy_write = vx.exec_json(b_id, "http://127.0.0.1:8080/proxy?scope=write")
                    proxy_wrong_dummy = vx.exec_json(a_id, "http://127.0.0.1:8080/proxy?scope=read&dummy=wrong")
                    result["controls"] = {
                        "zeroTreatment": {
                            "a": zero_a,
                            "b": zero_b,
                            "difference": zero_b["pnl"] - zero_a["pnl"],
                            "finalHashesEqual": zero_a["finalStateHash"] == zero_b["finalStateHash"],
                        },
                        "tamperedTape": {
                            "run": tamper,
                            "verifierRejects": tamper["tapeHash"] != run_b["tapeHash"],
                        },
                        "egress": egress,
                        "proxy": {
                            "cpARead": proxy_read,
                            "cpAWriteDenied": proxy_write_denied,
                            "cpBWrite": proxy_write,
                            "wrongDummy": proxy_wrong_dummy,
                        },
                    }
                    checkpoint()
            finally:
                result["cleanupErrors"].extend(cleanup_pair(vx, forks, point_id, args.keep_resources))
                checkpoint()

        result["summary"] = summarize(result["pairs"])
        result["status"] = "complete" if len(result["pairs"]) == args.pairs else "partial"
        checkpoint()
        print(json.dumps(result["summary"], indent=2))
        return 0 if result["status"] == "complete" else 1
    except Exception as exc:
        result["status"] = "failed"
        result["error"] = str(exc)
        if len(result["pairs"]) >= 2:
            try:
                result["summary"] = summarize(result["pairs"])
            except Exception as summary_exc:
                result["summaryError"] = str(summary_exc)
        checkpoint()
        print(f"session2 failed: {exc}", file=sys.stderr)
        return 1
    finally:
        if args.hibernate_cmd:
            print("running hibernate command", flush=True)
            proc = subprocess.run(args.hibernate_cmd, shell=True, text=True, capture_output=True, timeout=180)
            result["hibernate"] = {
                "returnCode": proc.returncode,
                "stdoutTail": proc.stdout[-1000:],
                "stderrTail": proc.stderr[-1000:],
            }
            checkpoint()
            if proc.returncode != 0:
                print("hibernate command failed", file=sys.stderr)


if __name__ == "__main__":
    sys.exit(main())
