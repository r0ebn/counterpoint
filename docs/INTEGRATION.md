# Counterpoint integration

Counterpoint runs on Virtax 0.1.21. The paired experiment uses machines,
points, disk copies, an isolated network with egress disabled, and exec.
The supporting secrets layer uses a host service: WhoIs identifies the
calling fork, policy grants scope, and the real credential is injected
outside the machine from a secret-store reference.

## Local verification

```sh
bash scripts/install.sh --fake
npm run verify
```

The fake mode installs the pinned SDK, validates the guest and proxy
packaging, renders the host-service block in check mode, runs tests and
the demo, and touches no cluster. `npm run verify` checks the published
30-pair cluster summary against the raw JSON in `results/`.

## Operator apply

Prerequisites: an existing Virtax 0.1.21 cluster, KVM worker with kernel
6.17 or later, Docker or Podman, a worker-pullable registry, and a Virtax
secret store. On a single-worker cluster, hibernate or stop machines
before changing host services.

```sh
COUNTERPOINT_PROXY_IMAGE=ghcr.io/you/counterpoint-proxy:0.1.21 \
bash scripts/install.sh --apply --build-image --push-image \
  --cluster-toml /path/to/cluster.toml \
  --secret-store sto_your_store \
  --virtax-install /path/to/virtax-install \
  --bootstrap
```

Dry modes refuse image build, push, and bootstrap flags. The installer
writes secret references, never plain secret values.

## Measured cluster evidence

Thirty of thirty pairs completed. Variance ratio 0.0803, correlation
0.9241, point-ready median 0.214 s, fork-create median 0.123 s. Zero
treatment differed by exactly zero, a tampered tape was rejected, direct
egress was blocked, WhoIs scopes differed for memory-identical forks, a
wrong dummy was rejected, and revoking one fork did not stop the other.
Raw evidence is in `results/cluster-session2.json` and
`results/cluster-revoke-control.json`.

Packaging lesson measured on the cluster: the proxy image must carry Node
22 glibc, the SDK `node_modules`, and the proxy together. Alpine/musl Node
does not start on the glibc worker.
