# Counterpoint

**Safe counterfactual forks on Virtax.**

Counterpoint answers one question cleanly: *what would have happened if
exactly one decision had been different, and everything else had stayed
the same?*

It forks a warm, running Virtax machine twice from one point. Both forks
start from identical memory: the same book, cache, queue, and userspace
RNG. Both replay the identical event tape. One parameter differs. The
difference in outcome is therefore the effect of that parameter, not the
noise of two independent restarts. This is the common-random-numbers
technique from scientific simulation, moved onto live process state that
only a Virtax point can freeze.

While the experiment runs, the forks may need real APIs. The real
credential never enters a machine. Forks hold a worthless dummy; a
Virtax host service identifies the calling fork through WhoIs, checks a
per-fork policy, and injects the real credential outside the machine.
Identical memory, distinct identity, no secret in the point.

## The invariant

> Two forks start from identical state and an identical tape, differ only
> in treatment, and the real credential never exists in either fork's
> memory, disk, environment, or point.

Every part is checked, not claimed:

- Zero treatment produces exactly zero difference.
- The verifier rejects a pair whose initial-state hash or tape hash differs.
- A stolen dummy from an unknown identity is rejected; identity, not the
  dummy, carries authority.
- Revoking one fork's policy rejects its next request and leaves other
  forks working.
- The real credential never appears in responses or audit records.

## Run it locally

Requires Node 22 or later. No dependencies.

```sh
npm test
npm run demo
```

`npm test` runs the full local proof suite. `npm run demo` prints the
zero-treatment control, the paired-versus-unpaired variance experiment,
and the proxy policy attempts as JSON.

Local numbers from the current fixture, 60 pairs: paired difference
variance is about 7 percent of independent-restart difference variance,
with paired outcome correlation about 0.94. These are local fixture
numbers, kept separate from the cluster numbers below.

## Measured on a real Virtax cluster

Environment: Virtax 0.1.21 single node nested in a boxd machine
(8 vCPU / 32 GiB, Ubuntu 24.04 guest kernel 7.0), measured 26 Dec 2026.
The warm workload ran in an `oci` machine with egress set to none.

- Capture of the warm machine: point ready in 1.26 s.
- Fork creation with wait: 0.096 s and 0.189 s for the two forks.
- Both forks reported identical initial-state hash and tape hash, and
  the in-memory counter continued from the warm machine into both forks.
- Treatment 1.0 versus 1.6 on the identical tape: PnL 1603.79 versus
  1870.21, difference 266.42.
- Zero treatment on both forks: difference exactly 0, final state
  hashes equal.
- A tampered tape produced a different tape hash, which the verifier
  rejects before counting.
- Direct egress from a fork was blocked.
- The secrets proxy host service at 169.254.169.254 identified the two
  identical forks as distinct machines through WhoIs: fork A could
  read but not write, fork B could write, an unregistered machine with
  the same dummy was rejected, a wrong dummy was rejected, and after
  revoking fork A its next request was rejected while fork B kept
  working. The test credential was not found in either fork or in the
  point metadata.

## How it works

1. A pricing/risk workload builds warm state that lives only in memory:
   an existing book, a feature cache, a pending-order queue, and a
   userspace RNG.
2. The state is captured as a Virtax point. Two forks start from it with
   egress closed.
3. Each fork receives the same deterministic event tape and one treatment
   value: the risk-limit multiplier.
4. API calls leave through the secrets proxy host service. WhoIs names
   the fork, policy decides the scope, the real credential is injected
   outside the machine.
5. The verifier hashes initial state and tape, rejects mismatched pairs,
   and reports the paired difference, variance ratio, and correlation
   against independent restarts.

## What is new

Built during the Virtax Holiday Hackathon: the counterfactual pairing
harness, the deterministic warm-state workload and tape, the hash
verifier, the paired statistics, and the WhoIs secrets proxy with
per-fork policy and audit. Virtax itself, its SDK, points, forks, host
services, and WhoIs are the platform this builds on.

## Honest limits

- The local fixture proves the logic and statistics; the cluster run
  above proves one real pair, zero treatment, tamper rejection, egress
  blocking, and the WhoIs proxy. The 30-pair variance run on the
  cluster is still to be measured before claiming it from Virtax forks.
- The workload is a risk/pricing model, not a production trading system.
  The harness is generic: any process whose warm state matters can be
  paired the same way.
- The proxy protects the credential from the point and the forks. It does
  not make an authorized fork's API responses safe to leak; policy scope
  is the control for that.
