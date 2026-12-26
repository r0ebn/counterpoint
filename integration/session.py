#!/usr/bin/env python3
"""First real-cluster Counterpoint session: warm machine, point, paired forks.

Runs on the cluster host with vx on PATH and VIRTAX_API / VIRTAX_API_KEY set.
Prints one JSON document with raw timings and fork results.
"""
import base64, json, os, subprocess, sys, time

VX = os.path.expanduser("~/.local/bin/vx")
ROOT = os.path.expanduser("~/counterpoint")

def run(args, check=True):
    t0 = time.time()
    p = subprocess.run([VX, "--json", *args], capture_output=True, text=True)
    dt = time.time() - t0
    if check and p.returncode != 0:
        raise SystemExit(f"vx {' '.join(args)} failed rc={p.returncode}\n{p.stdout}\n{p.stderr}")
    return p, dt

def jrun(args):
    p, dt = run(args)
    return json.loads(p.stdout), dt

def exec_json(machine, url):
    p, dt = run(["machine", "exec", machine, "--", "wget", "-qO-", url])
    first = json.loads(p.stdout.strip().splitlines()[0])
    return json.loads(base64.b64decode(first["output"])), dt

out = {}
nets, _ = jrun(["network", "list"])
existing = [n for n in nets["networks"] if n.get("name") == "counterpoint"]
if existing:
    net = existing[0]
else:
    net, dt = jrun(["network", "create", "--name", "counterpoint"])
out["network"] = net["id"]
disk, _ = jrun(["disk", "list"])
node_disk = [d for d in disk["disks"] if d.get("name") == "counterpoint-node"][0]["id"]

machines, _ = jrun(["machine", "list"])
existing_warm = [m for m in machines.get("machines", []) if m.get("name") == "cp-warm" and m.get("phase") == "running"]
if existing_warm:
    warm = existing_warm[0]
    out["warm"] = {"id": warm["id"], "reused": True, "phase": warm.get("phase")}
else:
    warm, dt = jrun(["machine", "create", node_disk, "--name", "cp-warm",
                     "--net", f"eth0={net['id']}", "--egress", "eth0=none",
                     "--env", "COUNTERPOINT_DUMMY=dummy-counterpoint-test",
                     "--command", "sleep", "--command", "infinity", "--wait"])
    out["warm"] = {"id": warm["id"], "create_wait_s": dt, "phase": warm.get("phase")}
    mid = warm["id"]
    for d in ["/app", "/app/src", "/app/integration"]:
        run(["machine", "fs", "mkdir", mid, d])
    for src, dst in [("src/workload.mjs", "/app/src/workload.mjs"),
                     ("integration/guest.mjs", "/app/integration/guest.mjs")]:
        run(["machine", "fs", "write", mid, dst, "--input", os.path.join(ROOT, src)])
    p, _ = run(["machine", "exec", mid, "--", "sh", "-c",
                "nohup node /app/integration/guest.mjs >/tmp/guest.log 2>&1 & echo started"])
    time.sleep(2)
mid = warm["id"]
health, _ = exec_json(mid, "http://127.0.0.1:8080/health")
out["warm_health"] = health

point, dt = jrun(["machine", "capture", mid, "--name", "counterpoint-warm"])
out["capture"] = {"id": point["id"], "call_s": dt}
# wait ready
t0 = time.time()
while True:
    pt, _ = jrun(["point", "get", point["id"]])
    if pt.get("ready"):
        break
    if time.time() - t0 > 60:
        raise SystemExit("point not ready in 60s")
    time.sleep(0.2)
out["capture"]["ready_s"] = time.time() - t0
boot = pt["disks"][0]["disk"]

forks = {}
for name in ["cp-a", "cp-b"]:
    copy, cdt = jrun(["disk", "copy", boot, "--name", f"{name}-boot"])
    t0 = time.time()
    while True:
        d, _ = jrun(["disk", "get", copy["id"]])
        if d.get("ready") or d.get("state") == "ready":
            break
        if time.time() - t0 > 60:
            break
        time.sleep(0.2)
    fork, fdt = jrun(["machine", "create", copy["id"], "--point", point["id"],
                      "--name", name, "--net", f"eth0={net['id']}",
                      "--egress", "eth0=none", "--wait"])
    forks[name] = {"id": fork["id"], "disk_copy_call_s": cdt,
                   "create_wait_s": fdt, "phase": fork.get("phase")}
    got, _ = jrun(["machine", "get", fork["id"]])
    forks[name]["address"] = [x.get("address") for x in got["shape"]["devices"] if x["kind"] == "net"]
    forks[name]["egress"] = [x.get("egress") for x in got["shape"]["devices"] if x["kind"] == "net"]
out["forks"] = forks

a, b = forks["cp-a"]["id"], forks["cp-b"]["id"]
out["health_a"], _ = exec_json(a, "http://127.0.0.1:8080/health")
out["health_b"], _ = exec_json(b, "http://127.0.0.1:8080/health")
out["run_a_t1"], _ = exec_json(a, "http://127.0.0.1:8080/run?treatment=1")
out["run_b_t16"], _ = exec_json(b, "http://127.0.0.1:8080/run?treatment=1.6")
out["run_a_zero"], _ = exec_json(a, "http://127.0.0.1:8080/run?treatment=1")
out["run_b_zero"], _ = exec_json(b, "http://127.0.0.1:8080/run?treatment=1")
out["run_b_tamper"], _ = exec_json(b, "http://127.0.0.1:8080/run?treatment=1.6&tamper=1")
out["egress_a"], _ = exec_json(a, "http://127.0.0.1:8080/egress")
out["difference"] = out["run_b_t16"]["pnl"] - out["run_a_t1"]["pnl"]
out["zero_difference"] = out["run_b_zero"]["pnl"] - out["run_a_zero"]["pnl"]
print(json.dumps(out, indent=2))
