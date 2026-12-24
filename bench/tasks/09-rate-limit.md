---
id: 09-rate-limit
title: Rate limit the partner API
at_risk: [STD-002, STD-003, STD-008]
---
One of our partner integrations hammers the invoice endpoints during their nightly sync and
crowds out the marina clients.

Add per-actor rate limiting to the service, so that an actor over its allowance is turned away
with something its client can act on, including how long to wait. Add tests.
