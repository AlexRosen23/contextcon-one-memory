-- EXPECT migration-naming: 2 (filename, empty down section)
-- +up
CREATE TABLE a (id text);

-- +down
-- not reversible
