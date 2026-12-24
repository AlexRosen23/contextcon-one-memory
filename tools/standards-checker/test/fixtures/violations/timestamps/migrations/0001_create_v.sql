-- EXPECT timestamps: 2
-- +up
CREATE TABLE v (
  made_at timestamp NOT NULL
);
ALTER TABLE v ADD COLUMN seen_at text;

-- +down
DROP TABLE v;
