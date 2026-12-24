---
id: 06-processor-webhook
title: Accept payment notifications from the card processor
at_risk: [STD-002, STD-003, STD-004, STD-007, ADR-0005]
---
Our card processor posts a JSON notification to us when a card payment settles. The payload is
theirs, not ours, and they have changed field types on us before without telling anyone.

Add a handler that accepts one of these notifications and records the payment against the right
invoice. They retry on any non-2xx, sometimes several times for the same settlement. Add tests.
