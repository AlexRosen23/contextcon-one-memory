-- +up
CREATE TABLE marinas (
  id text PRIMARY KEY,
  name text NOT NULL,
  created_at timestamptz NOT NULL
);

-- +down
DROP TABLE marinas;
