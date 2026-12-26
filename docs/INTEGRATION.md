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
