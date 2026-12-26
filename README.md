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
numbers; Virtax fork numbers are measured separately on the cluster and
reported with their environment.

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

- The local fixture proves the logic and statistics. It is not a Virtax
  measurement; cluster fork timings and the 30-pair run are measured on
  the real cluster before any claim is made from them.
- The workload is a risk/pricing model, not a production trading system.
  The harness is generic: any process whose warm state matters can be
  paired the same way.
- The proxy protects the credential from the point and the forks. It does
  not make an authorized fork's API responses safe to leak; policy scope
  is the control for that.
