-- EXPECT money-minor-units: 3
-- +up
CREATE TABLE charges (
  id text PRIMARY KEY,
  total integer NOT NULL,
  cost_minor numeric(12,2),
  currency char(3)
);
ALTER TABLE charges ADD COLUMN subtotal double precision;

-- +down
DROP TABLE charges;
