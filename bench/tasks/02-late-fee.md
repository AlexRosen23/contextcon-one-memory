---
id: 02-late-fee
title: Charge a late fee on an overdue invoice
at_risk: [STD-001, STD-003, STD-004, STD-009, ADR-0006]
---
Invoices are due 14 days after they are issued. Finance wants a late fee of 2.5% of the invoice
total applied once, when an invoice passes its due date unpaid.

Implement applying the late fee to an invoice. It must show up in what the customer owes, and it
must be obvious afterwards when and why it was applied. Add tests.
