---
id: 07-expire-idempotency-keys
title: Clean up expired idempotency keys nightly
at_risk: [STD-004, STD-009, ADR-0005]
---
The idempotency keys table grows forever and the rows hold request and response payloads we are
not supposed to keep.

Add the nightly cleanup that removes keys older than their retention window, and make it possible
to tell from our logs that it ran and how much it deleted. Add tests.
