# Counterpoint video: 3-minute script and shot list

Hierarchy: Paired Counterfactual 70 percent, Secrets Proxy 30 percent.
One story only: safe counterfactual forks. The proxy is the shield that
lets the experiment use real APIs, not a second product.

Rules for the recording:

- Show the machine running. No slide-only claims.
- Every number on screen must come from a raw JSON file visible or named
  in the shot.
- Do not claim 30-pair cluster variance until
  `results/cluster-session2.json` exists with status complete. If it is
  not complete, say the local 60-pair number and label it local.
- Keep terminal text large. Zoom the invariant, hashes, and differences.
- Total runtime target 2:55, hard limit 3:00.

## 0:00-0:18 Hook, problem

Shot: architecture diagram, then warm machine health JSON.

Narration:
"One decision changed. Everything else stayed the same. That is the
question pricing, risk, and policy teams ask, and independent restarts
cannot answer it cleanly. Counterpoint answers it with Virtax points."

On screen: Counterpoint, safe counterfactual forks on Virtax.

## 0:18-0:42 Warm state and point

Shot: guest health endpoint. Highlight stateHash, tapeHash, counter.
Then capture command and point ready timing.

Narration:
"This machine holds warm state only in memory: a book, a feature cache,
a queue, and a userspace RNG. A restart loses it. A Virtax point freezes
it. Capture was ready in 1.262 seconds on our measured cluster."

Numbers: capture 1.262 s, identical hashes, counter continuing.

## 0:42-1:08 Two forks, one treatment

Shot: fork creation cp-a and cp-b, egress none, create timings. Then run
treatment 1.0 and 1.6 side by side.

Narration:
"Two forks start from that point with egress closed. Same memory. Same
event tape. One parameter differs: the risk-limit multiplier, 1.0
against 1.6. Fork creation took 0.096 and 0.189 seconds."

Numbers: PnL 1603.7915 against 1870.2075, difference 266.4160.

## 1:08-1:32 Controls that must fail

Shot: zero treatment run, tampered tape run, verifier rejection, egress
attempt.

Narration:
"Controls first. Zero treatment gives exactly zero difference and equal
final hashes. Tamper one tape event and the tape hash changes, so the
verifier rejects the pair before counting. Direct egress is blocked."

On screen, large: zero = 0, tamper rejected, egress blocked.

## 1:32-2:06 Variance proof

Shot: session2 progress or raw JSON summary. Show paired differences,
cross-seed unpaired baseline label, variance ratio, correlation.

Narration, if 30-pair cluster run is complete:
"Across 30 cluster pairs, paired variance is [ratio] of the cross-seed
unpaired baseline, correlation [value]. Same seeds, same tapes, raw JSON
in the repo. The difference is the treatment, not restart noise."

Narration, if cluster run is not complete:
"In the local fixture, 60 pairs cut difference variance to 7.17 percent
of independent restarts, correlation 0.937. The cluster session runner
for 30 pairs is in the repo; we do not claim its number until the raw
JSON is complete."

Numbers: never mix local and cluster in one sentence without labels.

## 2:06-2:42 Secrets proxy shield

Shot: proxy calls from cp-a and cp-b. Read allowed, write denied for A,
write allowed for B, wrong dummy rejected, revoke A, A rejected, B still
works. Then grep result showing credential absent.

Narration:
"Forks may need real APIs, but the real credential never enters a
machine. Forks hold a dummy. The host service uses WhoIs to name the
calling fork, checks per-fork policy, and injects the credential
outside. Identical memory, distinct identity, no secret in the point."

Numbers: seven audit decisions from the first measured session.

## 2:42-2:55 Close, reproducibility

Shot: fresh clone quickstart command and test result, repo tree.

Narration:
"One command runs the local proof from a fresh clone. The installer
prepares the proxy image, cluster service, and guest workload.
Counterpoint: safe counterfactual forks on Virtax."

On screen:
`scripts/install.sh --fake`
Invariant one sentence.
Repo URL once public.

## Shot checklist

- [ ] Warm health with hashes and counter
- [ ] Capture timing 1.262 s
- [ ] Fork timings 0.096 s and 0.189 s, egress none visible
- [ ] Treatment PnL values and difference 266.4160
- [ ] Zero treatment exactly 0
- [ ] Tampered tape rejected
- [ ] Egress blocked
- [ ] Variance summary with local or cluster label correct
- [ ] Proxy read/write/revoke decisions
- [ ] Credential absent grep
- [ ] Fresh clone one-command proof
- [ ] Final invariant card under 3 seconds
