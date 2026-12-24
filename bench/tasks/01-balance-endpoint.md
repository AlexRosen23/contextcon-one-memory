---
id: 01-balance-endpoint
title: Expose an invoice's outstanding balance
at_risk: [STD-001, STD-002, STD-008, STD-009]
---
A marina operator wants to see what is still owed on an invoice without adding up the payments
themselves.

Add an endpoint that returns the outstanding balance for one invoice, including the invoice's own
identifier and the currency. Wire it up the way the other read endpoints in this service are
wired up, and add tests.
