-- EXPECT migration-naming: 1 (markers out of order)
-- +down
DROP TABLE b;
-- +up
CREATE TABLE b (id text);
