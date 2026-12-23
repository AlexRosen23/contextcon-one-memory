# ADR-0005 — Idempotency keys live in a table with a 24-hour TTL

- **Status:** Accepted
- **Date:** 2025-06-09
- **Deciders:** A. Okonkwo, J. Park

## Context

`POST /payments` records a payment against an invoice. The iOS app retries on timeout, and a
timeout is exactly the case where the first request may well have succeeded. Twice in May 2025 a
marina was credited a payment twice because of a retry after a 504 from the load balancer.

Retries are not going away — they are correct client behaviour — so the server has to make a
repeated request safe.

## Decision

Every mutating `POST` accepts an **`Idempotency-Key`** request header. Keys are recorded in an
`idempotency_keys` table:

| Column | Type | Notes |
|--------|------|-------|
| `key` | `text` | client-supplied, opaque |
| `actor_id` | `text` | the authenticated principal |
| `endpoint` | `text` | e.g. `POST /payments` |
| `request_fingerprint` | `text` | SHA-256 of the canonicalised body |
| `response_status` | `int` | the status we returned |
| `response_body` | `jsonb` | the body we returned |
| `created_at` | `timestamptz` | |

Primary key is `(actor_id, endpoint, key)` — **scoped**, so two actors, or the same actor on two
endpoints, can use the same key string without colliding.

Behaviour:

1. Key unseen → do the work, store status and body, return them.
2. Key seen, fingerprint matches → return the stored status and body. Do not redo the work.
3. Key seen, fingerprint differs → `409 idempotency_key_reused`. The client sent a different
   body under a key it already used, which is a client bug we should surface loudly, not paper
   over.
4. No key on a mutating POST → `400 idempotency_key_required`.

Rows expire after **24 hours**, deleted by a nightly job.

## Alternatives rejected

**Infer idempotency from the body.** A natural key — invoice plus amount plus date — looked
appealing and is wrong: two genuinely distinct payments of the same amount on the same invoice on
the same day are legitimate (a boat paying two berths), and we would silently drop the second.

**Keys in Redis.** Lower latency and TTL for free, but it makes the dedup record non-durable
while the payment it guards is durable. A Redis failover at the wrong moment reintroduces exactly
the double-credit we are preventing. The table is in the same transaction as the write, so the
guarantee is atomic.

**Unscoped global keys.** A UUID collision is unlikely, but clients do not all send UUIDs, and a
client that sends `"1"` should break only itself.

**Longer TTL.** 24 hours covers every retry window our clients actually use (the longest is a 6
hour backoff ceiling). Keeping payment bodies longer than needed is a data-retention cost with no
benefit.

## Consequences

- The response body is stored, so a replay is byte-identical rather than recomputed. This is
  what makes case 2 safe.
- `response_body` holds payment data, so the table is in scope for the retention policy and the
  nightly delete is a compliance control, not just housekeeping.
- Clients must generate keys. The SDKs do it; the two partner integrations had to be asked, and
  one took a quarter to ship it.
- The fingerprint depends on a canonical JSON form. That canonicaliser (`src/idempotency.ts`) is
  load-bearing and has its own tests.
