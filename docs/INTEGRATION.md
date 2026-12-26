# Counterpoint on Virtax: integration plan

Stack choice, verified 26 Dec 2026: Node 22+ with the official TypeScript
SDK, npm package `virtax` version 0.1.21, which is also the cluster
version already proven on our nested worker. The SDK covers machine,
point, network, secret, guest service, and host service operations with
typed ids. Guest services can be served with `serveGuestService`; host
services are declared in `cluster.toml`, run beside the machines on every
worker, receive `--listen=`, `--config=`, and `--worker=` arguments, and
identify callers through the `WhoIs` call on the worker socket. Sources:
https://docs.virtax.dev/reference/typescript-sdk and
https://docs.virtax.dev/setup/services

The local core has zero dependencies so judges can run the proof suite
from a clean clone with one command. The Virtax integration layer is the
only part that imports the SDK.

## Mapping to Virtax primitives

- Warm workload machine: one `oci` machine running the risk workload,
  building book, cache, queue, and RNG state in memory.
- Point: capture the warm machine. The point freezes memory, processes,
  devices, and disks at one instant.
- Forks: start two machines from the point, each with its own copied boot
  disk, on an isolated network with egress set to none except the proxy
  host service address.
- Treatment injection: guest service hook `after-start-from-point`, or
  exec, sets the single treatment parameter per fork. The hook is not
  trusted for safety; egress stays closed regardless of hook success.
- Tape delivery: exec streaming sends the identical tape to both forks.
  Tape and initial-state hashes are computed before results count.
- Secrets proxy: host service declared in `cluster.toml`. Machines hold
  only the dummy. The service calls `WhoIs` with the source address to
  learn the fork's machine id and name, checks per-fork policy and scope,
  injects the real credential from the Virtax secret store on the host
  side, forwards upstream, and audits every decision.
- Verifier: exec and files read fork results and fingerprints
  independently; the guest's own report is never the only evidence.
- Labels: pair id, treatment, and lineage labels on point and forks so
  every number traces to its pair.

## First machine session, maximum 45 minutes

Preconditions: local suite green, scripts written and dry-reviewed,
balance checked, hibernate command ready before wake.

1. Wake the hibernated boxd machine, confirm nested Virtax 0.1.21 worker
   healthy, record balance and time.
2. Start the warm workload machine, capture a point, fork twice with
   egress none. Record capture and fork timings.
3. Zero treatment on both forks: difference must be exactly zero, final
   state hashes equal.
4. One treatment pair: difference nonzero, hashes of initial state and
   tape equal, verifier accepts.
5. Negative control: tamper one tape byte for one fork, verifier must
   reject before counting.
6. Proxy smoke: dummy from fork A read allowed, write denied; fork B
   write allowed; dummy from an unregistered machine rejected; revoke
   fork A, next request rejected, fork B unaffected. Grep fork memory
   fixture and point metadata for the real credential: must be absent.
7. Egress control: direct outbound attempt from a fork must fail.
8. Hibernate the boxd machine, record ending balance and credit used,
   write numbers into the checklist with environment named.

Any step failing stops the session at that evidence; the failure, exact
error, and next fix are recorded honestly instead of burning credit.

## First session results, 26 Dec 2026

Environment: boxd machine virtax-proof 8 vCPU / 32 GiB Frankfurt, nested
Ubuntu 24.04 kernel 7.0.0-56, Virtax 0.1.21 single node, worker-0 alive.
Session awake about 18 minutes, inside the 45 minute cap. Balance before
wake $4.979330 with $0.000303 accruing; after hibernate $4.979026 with
$0.016165 accruing. Machine hibernated again, active org restored.

Fork pair, raw: warm machine mch_640d56b125f2103501c7 egress none,
health stateHash 8e0a3d93... tapeHash efb1f2ce... counter 437. Capture
point pnt_415cb9112b14a0e757d3 ready in 1.262 s. Fork cp-a
mch_172b8eda4ef804e3e1f4 at 10.64.0.5 egress false, create wait 0.096 s.
Fork cp-b mch_b52335abfa4196ed0a7c at 10.64.0.6 egress false, create
wait 0.189 s. Health hashes identical in both forks, counters 444 and
447 continuing the warm process. Treatment 1.0 PnL 1603.7915 approved 48
rejected 192; treatment 1.6 PnL 1870.2075 approved 59 rejected 181;
difference 266.4160. Zero treatment both forks PnL 1603.7915, difference
exactly 0, final hashes equal. Tampered tape hash 85aee574... differs
from efb1f2ce..., verifier rejects. Direct egress blocked ENOTFOUND.

Proxy, raw: host service counterpoint-proxy at 169.254.169.254:18080.
Adding it required hibernating all machines first because the single
worker had nowhere to move them; virtax-install up then converged in
about 16 s at pinned 0.1.21. Packaging lessons, each proven by an exact
error: the command path is relative to the image files
(usr/local/bin/node), an Alpine musl Node cannot start on the glibc
worker, the script argument is relative (proxy.mjs), bundling breaks
the SDK's import.meta proto lookup, so the image must carry Node, the
SDK node_modules, and the proxy together, see Dockerfile.proxy.
WhoIs identified cp-a and cp-b distinctly despite identical memory:
cp-a read allowed authorizationInjected true, cp-a write 403 scope not
granted, cp-b write allowed, cp-warm with the same dummy 403 unknown
identity, wrong dummy 401, revoke cp-a then read 403 policy revoked
while cp-b read stayed allowed. Audit recorded all seven decisions.
The test credential was absent from both forks and point metadata.
Forks survived hibernate and wake with the guest process and counter
intact, counter 1191 after wake.

Reproduce: integration/session.py on the cluster host with VIRTAX_API
and VIRTAX_API_KEY set, after the node disk exists. Next: 30-pair
cluster variance run, one-command cluster install script including the
proxy image, README screenshots, video, hand-in safe 30 Dec on doom's
word.

## Packaging and session 2 readiness, 26 Dec 2026

One-command integration packaging is ready without touching a cluster:
`scripts/install.sh --fake` from a fresh clone installs pinned
`virtax@0.1.21`, validates Node glibc proxy image contents, guest
workload, bootstrap script, and rendered host-service TOML, then runs
the proof suite and demo. Operator apply merges the host-service block
into an existing `cluster.toml` idempotently with secret-store
references, optionally builds and pushes the proxy image, runs
`virtax-install up --dry-run` then `up`, and bootstraps the named
network and Node boot disk through the SDK.

Docker and shellcheck were not available on the packaging VM, so image
build is scripted and statically checked but not yet proven by a local
build. The proxy image must be pushed to a registry workers can pull
before a fresh worker can run it.

Session 2 is ready in `scripts/session2.py`: 30 seeds, reseed before
capture, paired forks egress none, hash verification, first-pair zero,
tamper, egress and proxy controls, raw JSON checkpoint after every
pair, cleanup of forks and points, cross-seed unpaired summary, wall
clock deadline, and hibernate command in finally. Logic is proven
against a fake vx fixture in the test suite. Cluster numbers remain
unclaimed until the real session writes complete raw JSON.

## Second session results, 26 Dec 2026

Doom explicitly approved running session2 after the execution-risk gate
was explained. The outer boxd machine was awake 03:25:26 to 03:32:40 UTC,
about 7 minutes, inside the 35 minute cap, then hibernated. Balance
before wake $4.969825 with $0.015377 accruing; after hibernate $4.954555.
Active org restored to r0ebn-virtax.

The 30-pair run completed 30 of 30 with zero cleanup errors, raw JSON in
`results/cluster-session2.json`. Paired difference variance 227,304.09,
cross-seed unpaired variance 2,829,790.79, variance ratio 0.0803,
variance reduction 91.97 percent, paired correlation 0.9241, mean
difference 414.97, median 373.11. Point ready median 0.214 s and p95
0.220 s. Fork create-with-wait median 0.123 s and p95 0.169 s across 60
forks. Pair elapsed median 2.852 s.

Controls: zero treatment difference exactly 0 with equal final hashes,
tampered tape hash differed and verifier rejected, direct egress blocked
ENOTFOUND, cp-a read allowed and write denied 403, cp-b write allowed,
wrong dummy rejected 401. Separate revoke control in
`results/cluster-revoke-control.json`: cp-a read allowed, admin revoke,
cp-a next read rejected 403 policy revoked, cp-b read still allowed.

Two session defects were found and fixed honestly. The guest proxy
endpoint returned the upstream 403 as its own HTTP status, so wget in
the harness failed on an expected denial; the guest now wraps
upstreamStatus in a 200 response. The running proxy still held the
first session's revoked cp-a policy and had no admin policy endpoint;
restarting the host-service process restored configured policies, and
the revoke endpoint already present in the bundle proved revoke again.

Proxy image build is now proven with Docker on the outer machine:
`counterpoint-proxy:0.1.21`, image id sha256:2d6a044a..., 86,467,626
bytes, amd64 linux, Node v22.24.0, SDK virtax 0.1.21 present with proxy
files. Push to a worker-pullable registry remains an operator step.
