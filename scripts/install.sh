#!/bin/sh
# Counterpoint one-command integration installer.
#
# Default and --check/--fake modes are dry: they prepare and validate the
# integration layer from a fresh clone without touching a cluster.
# --apply is the operator step: it merges the host-service block into an
# existing cluster.toml, optionally builds/pushes the proxy image, runs
# virtax-install dry-run/up when given, and bootstraps the named network
# and Node boot disk through the SDK. Secrets are referenced from a
# Virtax secret store, never written as plain values by this script.
set -eu

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cd "$ROOT"

MODE=check
IMAGE=${COUNTERPOINT_PROXY_IMAGE:-counterpoint-proxy:0.1.21}
CLUSTER_TOML=${COUNTERPOINT_CLUSTER_TOML:-}
SECRET_STORE=${COUNTERPOINT_SECRET_STORE:-}
UPSTREAM_URL=${COUNTERPOINT_UPSTREAM_URL:-}
VIRTAX_INSTALL=${VIRTAX_INSTALL:-}
BUILD_IMAGE=0
PUSH_IMAGE=0
BOOTSTRAP=0
SKIP_NPM=0

usage() {
  cat <<'EOF'
Usage: scripts/install.sh [--check|--fake|--apply] [options]

Modes:
  --check          Dry validation from a fresh clone (default)
  --fake           Dry validation plus local proof suite and demo
  --apply          Operator apply against an existing Virtax cluster

Options:
  --image REF      Proxy OCI image reference (default counterpoint-proxy:0.1.21)
  --build-image    Build proxy and guest images with Docker or Podman
  --push-image     Push the proxy image after building (registry login is yours)
  --cluster-toml P Merge host-service block into this cluster.toml
  --secret-store ID  Virtax secret store id (sto_...) for credential/admin refs
  --upstream-url U Optional real upstream URL for the proxy
  --virtax-install P Path to virtax-install; with --apply runs dry-run then up
  --bootstrap      With --apply, create/reuse network and Node disk via SDK
  --skip-npm       Do not run npm ci (offline check with node_modules present)
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --check) MODE=check ;;
    --fake) MODE=fake ;;
    --apply) MODE=apply ;;
    --image) [ $# -ge 2 ] || { echo "--image needs a value" >&2; usage >&2; exit 2; }; IMAGE=$2; shift ;;
    --build-image) BUILD_IMAGE=1 ;;
    --push-image) PUSH_IMAGE=1; BUILD_IMAGE=1 ;;
    --cluster-toml) [ $# -ge 2 ] || { echo "--cluster-toml needs a value" >&2; usage >&2; exit 2; }; CLUSTER_TOML=$2; shift ;;
    --secret-store) [ $# -ge 2 ] || { echo "--secret-store needs a value" >&2; usage >&2; exit 2; }; SECRET_STORE=$2; shift ;;
    --upstream-url) [ $# -ge 2 ] || { echo "--upstream-url needs a value" >&2; usage >&2; exit 2; }; UPSTREAM_URL=$2; shift ;;
    --virtax-install) [ $# -ge 2 ] || { echo "--virtax-install needs a value" >&2; usage >&2; exit 2; }; VIRTAX_INSTALL=$2; shift ;;
    --bootstrap) BOOTSTRAP=1 ;;
    --skip-npm) SKIP_NPM=1 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "unknown option: $1" >&2; usage >&2; exit 2 ;;
  esac
  shift
done

if [ "$MODE" != apply ] && { [ "$BUILD_IMAGE" -eq 1 ] || [ "$PUSH_IMAGE" -eq 1 ] || [ "$BOOTSTRAP" -eq 1 ]; }; then
  echo "--build-image, --push-image and --bootstrap require --apply" >&2; exit 2
fi

need() {
  command -v "$1" >/dev/null 2>&1 || { echo "missing prerequisite: $1" >&2; exit 1; }
}

need node
need npm
need python3
NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
[ "$NODE_MAJOR" -ge 22 ] || { echo "Node 22 or later is required" >&2; exit 1; }

if [ "$SKIP_NPM" -eq 0 ]; then
  npm ci --omit=dev
fi

SDK_VERSION=$(node -p "require('./node_modules/virtax/package.json').version" 2>/dev/null || echo missing)
[ "$SDK_VERSION" = "0.1.21" ] || {
  echo "virtax SDK 0.1.21 is pinned; found $SDK_VERSION. Run without --skip-npm." >&2
  exit 1
}

for f in src/workload.mjs src/harness.mjs src/proxy.mjs src/stats.mjs \
         integration/guest.mjs integration/proxy-host.mjs \
         integration/bootstrap-cluster.mjs scripts/demo.mjs; do
  node --check "$f"
done
python3 -m py_compile scripts/render-cluster-service.py integration/session.py
[ -f scripts/session2.py ] && python3 -m py_compile scripts/session2.py

grep -q '^FROM node:22-bookworm-slim' integration/Dockerfile.proxy || {
  echo "proxy image must use Node glibc (bookworm), not musl/Alpine" >&2; exit 1;
}
grep -q 'npm ci --omit=dev' integration/Dockerfile.proxy || {
  echo "proxy image must carry SDK node_modules" >&2; exit 1;
}
grep -q 'proxy-host.mjs' integration/Dockerfile.proxy || {
  echo "proxy image must carry proxy-host.mjs" >&2; exit 1;
}

if [ "$MODE" = apply ]; then
  [ -n "$CLUSTER_TOML" ] || { echo "--apply needs --cluster-toml PATH" >&2; exit 2; }
  [ -n "$SECRET_STORE" ] || { echo "--apply needs --secret-store sto_..." >&2; exit 2; }
  python3 scripts/render-cluster-service.py --image "$IMAGE" \
    --cluster-toml "$CLUSTER_TOML" --secret-store "$SECRET_STORE" \
    ${UPSTREAM_URL:+--upstream-url "$UPSTREAM_URL"}
else
  python3 scripts/render-cluster-service.py --image "$IMAGE" --demo-secrets --check
  if [ -n "$CLUSTER_TOML" ]; then
    echo "dry mode: cluster.toml not modified: $CLUSTER_TOML"
  fi
fi

node integration/bootstrap-cluster.mjs --check >/dev/null

if [ "$BUILD_IMAGE" -eq 1 ]; then
  if command -v docker >/dev/null 2>&1; then
    BUILDER=docker
  elif command -v podman >/dev/null 2>&1; then
    BUILDER=podman
  else
    echo "missing prerequisite: docker or podman for --build-image" >&2
    exit 1
  fi
  "$BUILDER" build -f integration/Dockerfile.proxy -t "$IMAGE" .
  "$BUILDER" build -f integration/Dockerfile.guest -t counterpoint-guest:0.1.21 .
  if [ "$PUSH_IMAGE" -eq 1 ]; then
    "$BUILDER" push "$IMAGE"
  fi
fi

if [ "$MODE" = fake ]; then
  npm test
  npm run demo >/dev/null
fi

if [ "$MODE" = apply ] && [ -n "$VIRTAX_INSTALL" ]; then
  case "$VIRTAX_INSTALL" in
    /*) ;;
    *) VIRTAX_INSTALL="$ROOT/$VIRTAX_INSTALL" ;;
  esac
  CLUSTER_DIR=$(CDPATH= cd -- "$(dirname -- "$CLUSTER_TOML")" && pwd)
  (cd "$CLUSTER_DIR" && "$VIRTAX_INSTALL" up --dry-run && "$VIRTAX_INSTALL" up)
fi

if [ "$MODE" = apply ] && [ "$BOOTSTRAP" -eq 1 ]; then
  [ -n "${VIRTAX_API:-}" ] || { echo "--bootstrap needs VIRTAX_API" >&2; exit 2; }
  node integration/bootstrap-cluster.mjs
fi

cat <<EOF
Counterpoint install $MODE: ok
  SDK: virtax@$SDK_VERSION
  Proxy image: $IMAGE (Node 22 glibc, SDK node_modules, proxy-host)
  Guest workload: integration/guest.mjs + src/workload.mjs
  Host service: counterpoint-proxy at 169.254.169.254:18080 via cluster.toml
EOF
if [ "$MODE" != apply ]; then
  cat <<'EOF'
Dry mode only: no cluster was touched. Operator apply example:
  COUNTERPOINT_PROXY_IMAGE=ghcr.io/you/counterpoint-proxy:0.1.21 \
  scripts/install.sh --apply --build-image --push-image \
    --cluster-toml /path/to/cluster.toml --secret-store sto_... \
    --virtax-install /path/to/virtax-install --bootstrap
Before apply: hibernate or stop machines on a single-worker cluster,
because changing host services restarts the worker configuration.
EOF
fi
