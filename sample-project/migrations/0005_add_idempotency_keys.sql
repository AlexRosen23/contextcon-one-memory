-- +up
CREATE TABLE idempotency_keys (
  key text NOT NULL,
  actor_id text NOT NULL,
  endpoint text NOT NULL,
  request_fingerprint text NOT NULL,
  response_status int NOT NULL,
  response_body jsonb NOT NULL,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (actor_id, endpoint, key)
);
CREATE INDEX idempotency_keys_created_at_idx ON idempotency_keys (created_at);

-- +down
DROP TABLE idempotency_keys;
