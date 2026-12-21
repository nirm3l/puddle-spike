# Puddle Spike

An original blob volleyball game for phone and desktop: play a bot (easy, medium, hard), share one device, or invite a friend online.

Play: https://nirm3l.github.io/puddle-spike/

- Everything is in `index.html`; there is no build step.
- Online matches connect the two browsers directly over WebRTC. The public PeerJS server introduces them.
- Tests: `node --test test/`
