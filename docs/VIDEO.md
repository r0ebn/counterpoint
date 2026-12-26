# Counterpoint demo video

Final local video: 2:23.445, 1280x720, 30 fps, H.264 + AAC 48 kHz stereo.
English Fish Audio narration (free model `s3-pro-free`, no `reference_id`,
so no locked Dunia Sahabat character voice) and burned-in English subtitles.
It is not uploaded by this repository.

Synchronization was corrected after measuring the previous render. That
render added a 0.45 s fade after every narration segment, so narration drifted
0.45 s earlier per scene and was 3.6 s ahead of the visual by the close.
The corrected render uses the exact padded narration duration for every
scene, starts each key visual half a fade before its spoken anchor word so it
reaches half opacity on that word, and time-stretches each rendered scene by
at most 1.6 percent to land scene boundaries on the narration boundaries.
Burned subtitles are phrase-timed from Whisper word timestamps, corrected to
the narration script for names and numbers. The bottom 110 px are reserved
for subtitles; scene captions sit under the title.

Hierarchy: paired counterfactual estimator 70 percent, supporting WhoIs
secrets layer 30 percent.

Shown evidence: identical memory and tape, one treatment difference,
hash verification, 30/30 cluster pairs, variance ratio 0.0803, variance
reduction 91.97 percent, correlation 0.9241, point median 0.214 s, fork
median 0.123 s, treatment difference 266.4160, zero treatment exactly
zero, tampered tape rejected, egress blocked, same dummy with different
WhoIs scopes, wrong dummy rejected, revoke rejected while the other fork
keeps working, and the test credential absent from forks and point
metadata.

Honest scope on screen: the proxy is a supporting safety pattern, not a
claim to be the first WhoIs secrets proxy.
