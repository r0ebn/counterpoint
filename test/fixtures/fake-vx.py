#!/usr/bin/env python3
"""Tiny fake vx for local session2 logic tests. Not a Virtax simulator."""
import base64
import hashlib
import json
import os
import sys
from pathlib import Path
from urllib.parse import parse_qs, urlparse

STATE = Path(os.environ.get("FAKE_VX_STATE", "/tmp/counterpoint-fake-vx.json"))


def load():
    if STATE.exists():
        return json.loads(STATE.read_text())
    return {
        "networks": [{"id": "net_fake", "name": "counterpoint"}],
        "disks": [{"id": "dsk_node", "name": "counterpoint-node", "ready": True}],
        "machines": [],
        "points": {},
        "next": 1,
    }


def save(state):
    STATE.parent.mkdir(parents=True, exist_ok=True)
    STATE.write_text(json.dumps(state))


def emit(obj):
    print(json.dumps(obj))


def digest(text):
    return hashlib.sha256(text.encode()).hexdigest()


def machine(state, ident):
    return next(m for m in state["machines"] if m["id"] == ident)


def guest(state, ident, url):
    m = machine(state, ident)
    parsed = urlparse(url)
    q = parse_qs(parsed.query)
    if parsed.path == "/seed":
        m["seed"] = int(q["seed"][0])
        save(state)
    seed = m.get("seed", 4242)
    base = {
        "seed": seed,
        "counter": 10,
        "stateHash": digest(f"state-{seed}"),
        "tapeHash": digest(f"tape-{seed}"),
    }
    if parsed.path in ["/health", "/seed"]:
        return {"ok": True, **base}
    if parsed.path == "/run":
        treatment = float(q.get("treatment", ["1"])[0])
        tamper = q.get("tamper", ["0"])[0] == "1"
        common = ((seed * 2654435761) % 10000) / 10
        pnl = common + treatment * (100 + (seed % 97))
        return {
            **base,
            "tapeHash": digest(f"tamper-{seed}") if tamper else base["tapeHash"],
            "treatment": treatment,
            "pnl": pnl,
            "approved": 10,
            "rejected": 2,
            "finalStateHash": digest(f"final-{seed}-{treatment}"),
        }
    if parsed.path == "/egress":
        return {"egress": "blocked", "error": "ENOTFOUND"}
    if parsed.path == "/proxy":
        scope = q.get("scope", ["read"])[0]
        dummy = q.get("dummy", ["dummy-counterpoint-test"])[0]
        allowed = dummy == "dummy-counterpoint-test" and (
            (m["name"] == "cp-a" and scope == "read")
            or (m["name"] == "cp-b" and scope in ["read", "write"])
        )
        return {"scope": scope, "upstream": json.dumps({"ok": allowed, "identity": m["name"]})}
    return {"error": "not found"}


def main():
    args = [a for a in sys.argv[1:] if a != "--json"]
    state = load()
    if args[:2] == ["network", "list"]:
        emit({"networks": state["networks"]})
    elif args[:2] == ["network", "create"]:
        emit(state["networks"][0])
    elif args[:2] == ["disk", "list"]:
        emit({"disks": state["disks"]})
    elif args[:2] == ["disk", "copy"]:
        ident = f"dsk_copy{state['next']}"; state["next"] += 1
        disk = {"id": ident, "name": args[args.index("--name") + 1], "ready": True}
        state["disks"].append(disk); save(state); emit(disk)
    elif args[:2] == ["disk", "get"]:
        emit(next(d for d in state["disks"] if d["id"] == args[2]))
    elif args[:2] == ["machine", "list"]:
        emit({"machines": state["machines"]})
    elif args[:2] == ["machine", "create"]:
        name = args[args.index("--name") + 1]
        ident = f"mch_{state['next']}"; state["next"] += 1
        seed = 4242
        if "--point" in args:
            seed = state["points"][args[args.index("--point") + 1]]["seed"]
        m = {"id": ident, "name": name, "phase": "running", "seed": seed}
        state["machines"].append(m); save(state); emit(m)
    elif args[:2] == ["machine", "get"]:
        m = machine(state, args[2])
        emit({**m, "shape": {"devices": [{"kind": "net", "address": "10.64.0.5", "egress": False}]}})
    elif args[:2] == ["machine", "capture"]:
        m = machine(state, args[2])
        ident = f"pnt_{state['next']}"; state["next"] += 1
        state["points"][ident] = {"id": ident, "seed": m.get("seed", 4242), "ready": True,
                                  "disks": [{"disk": "dsk_boot"}]}
        save(state); emit({"id": ident})
    elif args[:2] == ["point", "get"]:
        emit(state["points"][args[2]])
    elif args[:2] == ["point", "remove"]:
        state["points"].pop(args[2], None); save(state); emit({"removed": args[2]})
    elif args[:2] == ["machine", "exec"]:
        url = args[-1]
        body = guest(state, args[2], url)
        emit({"output": base64.b64encode(json.dumps(body).encode()).decode()})
    elif args[:3] == ["machine", "fs", "mkdir"]:
        emit({"ok": True})
    elif args[:3] == ["machine", "fs", "write"]:
        emit({"ok": True})
    elif args[:2] == ["machine", "stop"]:
        machine(state, args[2])["phase"] = "stopped"; save(state); emit({"ok": True})
    elif args[:2] == ["machine", "remove"]:
        state["machines"] = [m for m in state["machines"] if m["id"] != args[2]]
        save(state); emit({"removed": args[2]})
    else:
        print(f"fake vx does not know: {args}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
