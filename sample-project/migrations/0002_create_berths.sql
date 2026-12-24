-- +up
CREATE TABLE berths (
  id text PRIMARY KEY,
  marina_id text NOT NULL REFERENCES marinas (id),
  label text NOT NULL,
  created_at timestamptz NOT NULL
);

-- +down
DROP TABLE berths;
