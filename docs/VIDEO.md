# Counterpoint demo video

Final video: 2:01, 1280x720, 30 fps, H.264 + AAC 48 kHz stereo.
English Fish Audio narration (free model `s3-pro-free`, no `reference_id`,
so no locked Dunia Sahabat character voice) and burned-in English subtitles
timed from Whisper word timestamps, each phrase appearing on its first
spoken word.

It is a live demo recording, not a slideshow: the production website is
driven on screen (Treatment B slider moved, fork stage, results chart,
WhoIs proxy, and Blood guest sections scrolled through), then a terminal
runs the test suite and the raw-data verifier, and the optional Blood
guest binary runs twice with bit-identical output. Scroll and slider
motion is animated at a real 30 fps; measured unique frames are 28.0 to
29.7 fps across hero, slider, terminal, Blood, and closing samples.

Honest scope on screen: the 30-pair cluster session was measured earlier
on Virtax 0.1.21 and its raw JSON is in this repository; the recording
shows the website, tests, verifier, and guest, and does not claim a live
cluster during recording. Blood is pre-alpha and optional, never required
to run the entry. The WhoIs proxy is a supporting safety pattern, not a
claim to be the first WhoIs secrets proxy.

Shown evidence: identical memory and tape, one treatment difference,
hash verification, 30/30 cluster pairs, variance ratio 0.0803, variance
reduction 91.97 percent, correlation 0.9241, zero treatment exactly
zero, tampered tape rejected, egress blocked, same dummy with different
WhoIs scopes, wrong dummy rejected, revoke rejected while the other fork
keeps working, and the test credential absent from forks and point
metadata. Hierarchy: paired counterfactual estimator 70 percent,
supporting WhoIs secrets layer 30 percent.

The video is published as a GitHub release asset:
https://github.com/r0ebn/counterpoint/releases/download/v0.1.0-demo/counterpoint-demo.mp4
