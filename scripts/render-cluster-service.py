#!/usr/bin/env python3
"""Render or merge the Counterpoint host-service table into cluster.toml.

The merge is deliberately small and idempotent: if a host service named
counterpoint-proxy already exists, the file is left unchanged unless
--force is given, in which case the marked Counterpoint block is replaced.
Secrets are never written as plain values by this script. For a real
cluster, pass a Virtax secret-store reference for the credential and the
admin token. --demo-secrets writes clearly named demo values for a local
dry run only.
"""
import argparse
import json
import re
import shutil
import sys
import tomllib
from pathlib import Path

BEGIN = "# BEGIN counterpoint-proxy (managed by Counterpoint install.sh)"
END = "# END counterpoint-proxy"


def toml_string(value: str) -> str:
    return json.dumps(value)


def render(args) -> str:
    if args.demo_secrets:
        credential = toml_string("demo-credential-not-a-secret")
        admin = toml_string("demo-admin-not-a-secret")
    else:
        if not args.secret_store:
            raise SystemExit("--secret-store sto_... is required unless --demo-secrets is used")
        credential = (
            "{ store = " + toml_string(args.secret_store)
            + ", name = " + toml_string(args.credential_secret_name) + " }"
        )
        admin = (
            "{ store = " + toml_string(args.secret_store)
            + ", name = " + toml_string(args.admin_secret_name) + " }"
        )
    upstream = ""
    if args.upstream_url:
        upstream = f", COUNTERPOINT_UPSTREAM_URL = {toml_string(args.upstream_url)}"
    return f"""{BEGIN}
[[cluster.host_services]]
name = "counterpoint-proxy"
at = "169.254.169.254"
image = {toml_string(args.image)}
command = ["usr/local/bin/node", "proxy.mjs"]
config = {{ policies = {{ "cp-a" = ["read"], "cp-b" = ["read", "write"] }} }}
variables = {{ COUNTERPOINT_DUMMY = {toml_string(args.dummy)}, COUNTERPOINT_REAL_CREDENTIAL = {credential}, COUNTERPOINT_ADMIN = {admin}{upstream} }}
{END}
"""


def has_service(text: str) -> bool:
    try:
        data = tomllib.loads(text)
    except tomllib.TOMLDecodeError as exc:
        raise SystemExit(f"cluster.toml is not valid TOML: {exc}") from exc
    services = data.get("cluster", {}).get("host_services", [])
    return any(isinstance(s, dict) and s.get("name") == "counterpoint-proxy" for s in services)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--image", required=True, help="OCI image reference for the proxy host service")
    parser.add_argument("--cluster-toml", help="merge into this cluster.toml instead of printing")
    parser.add_argument("--dummy", default="dummy-counterpoint-test")
    parser.add_argument("--secret-store", help="Virtax secret store id, sto_...")
    parser.add_argument("--credential-secret-name", default="counterpoint-real-credential")
    parser.add_argument("--admin-secret-name", default="counterpoint-admin")
    parser.add_argument("--upstream-url", default="")
    parser.add_argument("--demo-secrets", action="store_true", help="dry-run demo values only")
    parser.add_argument("--force", action="store_true", help="replace the marked Counterpoint block")
    parser.add_argument("--check", action="store_true", help="validate the rendered block as TOML and exit")
    args = parser.parse_args()

    block = render(args)
    # Validate the block in isolation inside a minimal cluster table.
    tomllib.loads("[cluster]\n" + block)
    if args.check and not args.cluster_toml:
        print("counterpoint cluster service block: valid TOML")
        return 0
    if not args.cluster_toml:
        print(block, end="")
        return 0

    path = Path(args.cluster_toml)
    text = path.read_text() if path.exists() else ""
    if has_service(text):
        if not args.force:
            print(f"{path}: counterpoint-proxy already present, unchanged")
            return 0
        pattern = re.compile(re.escape(BEGIN) + r".*?" + re.escape(END) + r"\n?", re.S)
        if not pattern.search(text):
            raise SystemExit(
                "counterpoint-proxy exists but was not written by this script; "
                "refusing to replace an unmanaged block"
            )
        text = pattern.sub(block, text)
    else:
        if text and not text.endswith("\n"):
            text += "\n"
        text += "\n" + block
    tomllib.loads(text)
    if path.exists():
        shutil.copy2(path, path.with_suffix(path.suffix + ".counterpoint.bak"))
    path.write_text(text)
    print(f"{path}: counterpoint-proxy host service written")
    return 0


if __name__ == "__main__":
    sys.exit(main())
