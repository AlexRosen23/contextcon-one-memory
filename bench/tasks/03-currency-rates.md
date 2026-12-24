---
id: 03-currency-rates
title: Store exchange rates so invoices can be reported in one currency
at_risk: [STD-001, STD-005, STD-009, ADR-0003]
---
Berthwise bills in four currencies, and the monthly management report needs every invoice
converted into GBP.

Add storage for daily exchange rates between two currencies, a migration for it, and a function
that converts an invoice total into a target currency using the rate for a given day. Add tests.
