# Counterpoint

**Safe counterfactual forks on Virtax.**

[Visit the live website](https://counterpoint-eta.vercel.app) ·
[Watch the 2:01 live demo video](https://github.com/r0ebn/counterpoint/releases/download/v0.1.0-demo/counterpoint-demo.mp4)

What would have happened if exactly one decision had been different, and
everything else had stayed the same?

Counterpoint forks a warm, running Virtax machine twice from one point.
Both forks inherit identical memory: the same book, feature cache,
pending-order queue, and userspace RNG. Both replay the identical event
tape. One parameter differs. The outcome difference is therefore the
effect of that parameter, not the noise of two independent restarts.

This is common random numbers from scientific simulation, moved onto
live process state that only a Virtax point can freeze. A Docker restart
or a disk snapshot loses the warm state and confounds the comparison.

While the experiment runs, forks may need real APIs. The real credential
never enters a machine. Forks hold a worthless dummy; a Virtax host
service identifies the calling fork through WhoIs, checks per-fork
policy, and injects the real credential outside the machine.

**Identical memory. Distinct identity. No secret in the point.**

![Counterpoint architecture](docs/architecture.svg)

## Judges: five-minute path

1. Verify in under 60 seconds from a fresh clone. The proof suite and
   verifier use only the Node standard library, so no install step and
   no cluster are needed:

   ```sh
   git clone https://github.com/r0ebn/counterpoint
   cd counterpoint
   npm ci
   npm run verify
   npm test
   ```

   Expected: `npm run verify` prints the mean paired difference with
   its 95 percent confidence interval, the variance ratio with its
   bootstrap interval, then PASS lines for 30 pairs, ratio 0.0803,
   correlation 0.9241, zero treatment exactly 0, and the revoke
   control. `npm test` reports 17 tests passing, 0 failing. The full
   installer proof, `bash scripts/install.sh --fake`, additionally
   installs the pinned SDK and validates the cluster packaging.

2. Read the one number that matters. Across 30 real Virtax cluster
   pairs, paired difference variance was 227,304 against 2,829,791 for
   a labelled cross-seed unpaired baseline: **variance ratio 0.0803**,
   91.97 percent lower, correlation 0.9241. `npm run verify` recomputes
   it from the raw data in `results/cluster-session2.json`. Zero
   treatment differed by exactly zero.
3. Why a plain fork is not enough: forking a machine gives you two
   copies, but a copy alone does not estimate anything. Counterpoint
   turns the fork into an estimator by holding three things fixed and
   verifying them by hash before counting: identical live memory,
   identical event tape, and exactly one treatment difference. The
   zero-treatment control returning exactly zero is the proof that the
   measured difference is treatment, not fork noise.
4. Honest bounds, up front: the workload is a synthetic pricing/risk
   model, not a production system; cluster evidence was measured on
   Virtax 0.1.21, the version pinned throughout this repo; and the
   secrets-proxy image still needs an operator to push it to a
   worker-pullable registry. Details in
   [Limits and failure modes](#limits-and-failure-modes).

## How this differs from neighbouring fork projects

Other entries copy a machine to test a migration, inject a crash,
clone a classroom, or scale a live workload. Those are valuable, and
several go deeper into the platform than Counterpoint does.
Counterpoint asks a different question of the same primitive: not
"can I copy this machine?" but "what did this one change cause?"

| Approach | What the fork is for | What is held fixed | What you learn |
| --- | --- | --- | --- |
| Database fork (Dryfork, WarmBranch style) | Test a migration or branch on a copy of a running database | The database state at fork time | Whether the migration survives real data, locks, and warm buffers |
| Fault injection (Aftershock style) | Crash the system at each step and check recovery | The workload and crash schedule | Whether recovery holds at every failure point |
| Live autoscaling (Headroom style) | Give a running machine more memory and CPU, then take it back | The running process itself | Whether capacity can follow demand without a restart |
| **Counterpoint** | **Measure the effect of one changed parameter** | **Identical memory, identical tape, hash-verified, one treatment differs** | **The treatment effect itself, with a zero control and 0.0803 variance ratio** |

They copy the machine. Counterpoint measures one change against a
control that must return exactly zero.

## The invariant

> Two forks start from identical state and an identical tape, differ only
> in treatment, and the real credential never exists in either fork's
> memory, disk, environment, or point.

Every clause is checked, not claimed:

- Zero treatment produces exactly zero difference and equal final hashes.
- The verifier rejects a pair whose initial-state hash or tape hash differs.
- Direct egress from a fork is blocked.
- A stolen dummy from an unknown identity is rejected. Identity, not the
  dummy, carries authority.
- Revoking one fork's policy rejects its next request and leaves other
  forks working.
- The real credential never appears in responses, audit records, forks,
  or point metadata.

## Common random numbers, deliberately

Both forks inherit the same userspace RNG state, so they draw the same
random numbers. That is intentional and is the point of the estimator:
common random numbers, a standard variance-reduction technique in
simulation, so the only remaining difference is the treatment. It is
not a secret-randomness leak, because the two kinds of randomness are
kept apart. Experiment randomness lives in the seeded userspace RNG
and the deterministic tape, shared by design and hash-verified. Secret
randomness never enters the machine at all: the real credential stays
outside the fork behind the WhoIs proxy, forks hold only a worthless
dummy, and no token, key, or nonce is generated from the shared RNG.
Anything that must be unpredictable per fork must be minted outside
the point or reseeded after fork; Counterpoint's proxy design does
exactly that by keeping authority in fork identity, not in fork
memory.

## Measured on a real Virtax cluster

Environment: Virtax 0.1.21, single node nested in a boxd machine
(8 vCPU / 32 GiB, Ubuntu 24.04 guest kernel 7.0), measured 26 Dec 2026.
The warm workload ran in an `oci` machine with egress set to none.

| Measurement | Result |
| --- | ---: |
| Capture warm machine, point ready | 1.262 s |
| Fork A create with wait | 0.096 s |
| Fork B create with wait | 0.189 s |
| Treatment 1.0 PnL | 1603.7915 |
| Treatment 1.6 PnL, identical tape | 1870.2075 |
| Paired difference | 266.4160 |
| Zero-treatment difference | exactly 0 |
| Tampered tape | different hash, verifier rejects |
| Direct egress | blocked, ENOTFOUND |

Both forks reported identical initial-state and tape hashes, and the
in-memory counter continued from the warm machine into both forks.

The secrets proxy host service at `169.254.169.254:18080` identified the
two memory-identical forks as distinct machines through WhoIs:

- Fork A could read but not write.
- Fork B could write.
- An unregistered machine with the same dummy was rejected.
- A wrong dummy was rejected.
- After revoking fork A, its next request was rejected while fork B kept
  working.
- The test credential was not found in either fork or point metadata.

The 30-pair cluster variance run completed on the same cluster, raw data
in `results/cluster-session2.json`:

| Measurement | Result |
| --- | ---: |
| Completed pairs | 30 of 30 |
| Paired difference variance | 227,304 |
| Cross-seed unpaired difference variance | 2,829,791 |
| Variance ratio | 0.0803, about 92 percent lower paired variance |
| Paired outcome correlation | 0.9241 |
| Mean paired difference | 414.97, 95% t CI [236.94, 593.00] |
| Variance ratio 95% bootstrap CI | [0.0299, 0.1651], 20,000 pair resamples |
| Median paired difference | 373.11 |
| Point ready, median / p95 | 0.214 s / 0.220 s |
| Fork create with wait, median / p95 | 0.123 s / 0.169 s |
| Pair elapsed, median | 2.852 s |
| Cleanup errors | 0 |

First-pair controls in the same run: zero treatment difference exactly
0 with equal final hashes, tampered tape rejected by hash, direct egress
blocked, fork A read allowed and write denied, fork B write allowed,
wrong dummy rejected. A separate revoke control
(`results/cluster-revoke-control.json`) revoked fork A after a successful
read; its next read was rejected with policy revoked while fork B kept
working.

## Local proof numbers

The local fixture is separate from cluster measurements. It proves the
logic and statistics without a cluster:

- 60 local pairs.
- Paired difference variance: 183,547.
- Independent-restart difference variance: 2,559,794.
- Variance ratio: 0.0717, about 93 percent lower paired variance.
- Paired outcome correlation: 0.937.
- Mean paired difference: 350.69.
- Zero treatment: difference exactly 0.

## Optional Blood guest workload

`blood-guest/` is an optional native port of the deterministic workload
to [Blood](https://github.com/anomalyco/blood), pinned to compiler
0.0.25. It is not required by the quickstart below and changes no
measured cluster claim. The port uses scaled integers only, so its
output is bit-identical across runs: seed 42 gives pnl 1070522 at
treatment 1.0 and 1498926 at treatment 1.6, matching an independent
Node implementation of the same integer algorithm exactly. A tampered
tape is rejected by checksum before counting, and zero treatment
differs by exactly zero. Four Blood tests cover determinism, zero
treatment, tamper rejection, and treatment effect.

Why it exists: a fork guest does not need a 122 MB Node runtime to run
the paired workload. The Blood binary measured 160,416 bytes, linked
only against libc, started 20 runs in 0.031 s against 1.800 s for Node,
and ran 20,000 forks in 0.176 s against 0.474 s for Node on the build
machine. Blood is early pre-alpha with no compatibility promise before
1.0, so this stays an optional guest beside the Node path, never a
requirement for judges. Its checksum is FNV-1a tamper evidence for the
experiment tape, not cryptography; Blood crypto and TLS are unaudited
and are not used here.

```sh
cd blood-guest
blood test
blood build -o /tmp/counterpoint-blood
/tmp/counterpoint-blood 42 1600
```

## Quickstart, local, one command

Requires Node 22 or later and Python 3.11 or later for the installer
checks. From a fresh clone:

```sh
bash scripts/install.sh --fake
```

That installs the pinned `virtax@0.1.21` SDK with `npm ci`, validates
the guest workload, proxy host service, cluster-service TOML, and
bootstrap script, then runs the proof suite and demo. It touches no
cluster.

Individual commands:

```sh
npm test
npm run demo
bash scripts/install.sh --check
python3 scripts/session2.py --dry-run
```

## Quickstart, cluster

Prerequisites, honestly:

- An existing Virtax 0.1.21 cluster and operator access to its
  `cluster.toml` and `.virtax-state/`.
- A worker with KVM and kernel 6.17 or later, as Virtax itself requires.
- Docker or Podman to build the proxy image, and a registry the workers
  can pull from. The image carries Node 22 glibc, the pinned SDK
  `node_modules`, and the proxy. Alpine/musl Node does not start on the
  glibc worker; that failure was measured, not guessed.
- A Virtax secret store containing the real credential and admin token.
  The installer writes secret references into `cluster.toml`, never
  plain secret values.
- On a single-worker cluster, hibernate or stop machines before apply:
  changing host services updates worker configuration and machines have
  nowhere to move.

Operator apply, one command:

```sh
COUNTERPOINT_PROXY_IMAGE=ghcr.io/you/counterpoint-proxy:0.1.21 \
bash scripts/install.sh --apply --build-image --push-image \
  --cluster-toml /path/to/cluster.toml \
  --secret-store sto_your_store \
  --virtax-install /path/to/virtax-install \
  --bootstrap
```

This builds and pushes the proxy image, merges the
`counterpoint-proxy` host-service block into `cluster.toml`
idempotently with a backup, runs `virtax-install up --dry-run` then
`up` from the cluster directory, and creates or reuses the
`counterpoint` network and `counterpoint-node` Node boot disk through
the SDK.

Then run the 30-pair session from the cluster host:

```sh
VIRTAX_API=... VIRTAX_API_KEY=... \
COUNTERPOINT_HIBERNATE_CMD='your-outer-machine-hibernate-command' \
python3 scripts/session2.py --pairs 30 \
  --out results/cluster-session2.json --timeout-minutes 35
```

Session 2 reseeds the warm machine before each capture, forks `cp-a`
and `cp-b` with egress none, verifies hashes before counting, records
raw JSON for every pair, runs zero-treatment, tampered-tape, egress, and
proxy controls on the first pair, removes forks and points, computes
paired and cross-seed unpaired variance, and runs the hibernate command
in `finally`, including on failure.

## How it works

1. A pricing/risk workload builds warm state that lives only in memory:
   an existing book, a feature cache, a pending-order queue, and a
   userspace RNG.
2. The warm machine is captured as a Virtax point.
3. Two forks start from the point on an isolated network, egress none.
4. Each fork replays the same deterministic event tape. Fork A receives
   treatment 1.0, fork B treatment 1.6: the risk-limit multiplier.
5. The verifier compares initial-state and tape hashes before any result
   counts, then reports the paired difference.
6. API calls leave through the secrets proxy host service. WhoIs names
   the fork from its source address, policy decides scope, and the real
   credential is injected outside the machine.
7. Across seeds, paired differences are compared with a cross-seed
   unpaired baseline: treatment A from one seed against treatment B
   from the next seed, independent warm states, labelled as such.

Virtax primitives doing real work: machines, points, disk copies,
networks, egress rules, exec, host services, WhoIs, and secret-store
references. This is not a wrapper around one API call.

## Repository map

- `src/workload.mjs`: deterministic warm state, tape, fork run.
- `src/harness.mjs`: pair verifier and local paired experiment.
- `src/stats.mjs`: shared variance, correlation, pair summary.
- `src/proxy.mjs`: secrets proxy core, policy, audit.
- `integration/guest.mjs`: guest workload HTTP service.
- `integration/proxy-host.mjs`: WhoIs host service.
- `integration/bootstrap-cluster.mjs`: idempotent network and disk setup.
- `integration/Dockerfile.proxy`: Node glibc proxy image with SDK.
- `integration/Dockerfile.guest`: packaged guest workload image.
- `scripts/install.sh`: one-command check, fake, and operator apply.
- `scripts/render-cluster-service.py`: idempotent `cluster.toml` merge.
- `scripts/session2.py`: 30-pair cluster session with controls.
- `docs/INTEGRATION.md`: public integration and operator notes.
- `docs/VIDEO.md`: final three-minute demo script and shot list.
- `blood-guest/`: optional Blood 0.0.25 native guest workload port.

## Prior art and the narrow claim

Counterfactual forking itself is not claimed as empty ground. Multiverse
explores live counterfactual forking and debugging, Twin compares machine
copies that differ by a key, MITOSIS searches speculative futures from
one point, RewindLens replays event subsets on forks to isolate which
events a failure needs, and mutfork forks a seeded machine per mutation
test, and xorath forks eight VMs from one point and publishes the
winning branch. None of those estimates a treatment effect from paired forks with
identical state and tape. WhoIs-bound secret proxying also has prior art
in vx-branch and kiln, and egress proxies that hold the real key outside
the machine exist too, such as Viltrum. Among fellow hackathon entries,
Keygate builds a more mature dummy-credential WhoIs proxy than
Counterpoint's, with route and method allowlists, rate and spend caps,
audit, and streaming secret scanning; Porta and Cordon fence fork
identity and secrets, and Sentry hardens fork egress policy. We
acknowledge all of them: Counterpoint's proxy is a supporting safety
layer integrated with the estimator, not a claim to be the first or
the best secrets proxy.

The narrow, measured claim is the paired estimator: identical live memory,
identical event tape, exactly one treatment difference, hash verification
before counting, zero treatment giving exactly zero difference, and a
30-pair real-cluster variance ratio of 0.0803 against a labelled cross-seed
unpaired baseline. The same dummy yielding different scopes on two
memory-identical forks is integrated with that experiment so real APIs can
be used without placing the real credential in the point.

Verify the published numbers from raw data in one command:

```sh
npm run verify
```

## What is new

Built during the Virtax Holiday Hackathon: the counterfactual pairing
harness, deterministic warm-state workload and tape, hash verifier,
paired statistics, WhoIs secrets proxy with per-fork policy and audit,
one-command integration installer, and the 30-pair cluster session
runner, and the optional Blood native guest port. Virtax itself, its SDK, points, forks, host services, and WhoIs
are the platform this builds on.

## Limits and failure modes

What is measured, and what is not claimed:

- Thirty real cluster pairs, zero treatment, tamper rejection, egress
  blocking, WhoIs scope, wrong-dummy rejection, and policy revoke are
  measured on Virtax 0.1.21, with raw JSON in `results/`. Later Virtax
  releases exist; compatibility with them is not claimed until a new
  cluster session measures it. The SDK, installer, and evidence stay
  pinned to 0.1.21 so the published numbers remain reproducible.
- The workload is a synthetic risk/pricing model, not a production
  trading system and not a production database. The harness is generic,
  any process whose warm state matters can be paired the same way, but
  the 0.0803 ratio belongs to this workload and this tape. A workload
  whose outcome barely depends on warm state would show a ratio near 1,
  and Counterpoint would report that honestly rather than hide it.
- Counterfactual forking, WhoIs secret proxying, and egress proxies all
  have prior art, listed above. Counterpoint claims none of them first.
  The claim is only the measured paired estimator integrated with the
  safety layer.

When the paired estimator does not apply:

- If the treatment cannot be expressed as one parameter change on an
  identical tape, for example when the two arms must receive different
  inputs, the pairing breaks and the verifier rejects mismatched tape
  hashes instead of counting a confounded pair.
- If the process reads wall-clock time, unseeded randomness, or live
  external state that differs between forks, identical memory is not
  enough. The tape and userspace RNG must capture every input, or the
  zero-treatment control will expose the leak by returning non-zero.
- If forks can reach the network directly, outside state re-enters the
  experiment. That is why forks run with egress none and API access
  goes only through the WhoIs proxy.
- A single pair proves the mechanism, not the effect size. The variance
  claim needs the 30-pair run and the labelled cross-seed baseline;
  with fewer pairs the ratio is an anecdote.

Operator steps that remain manual:

- The proxy image build is proven: Node 22 glibc, pinned SDK 0.1.21,
  86,467,626 bytes. Pushing that image to a registry the workers can
  pull from remains an operator step; a local-only tag is enough for
  dry checks, not for a fresh worker. The installer does it in one
  command when given registry credentials, see Quickstart, cluster.
- Host-service installation edits `cluster.toml` and is an operator
  action. Counterpoint does not pretend a developer API key can change
  cluster configuration.
- The proxy protects the credential from the point and forks. It does
  not make an authorized fork's API responses safe to leak; per-fork
  policy scope is the control for that, and revoking a fork is the
  kill switch.

## License

MIT. See [LICENSE](LICENSE).
