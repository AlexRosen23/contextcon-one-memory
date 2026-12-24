-- +up
CREATE INDEX invoices_marina_id_created_at_id_idx
  ON invoices (marina_id, created_at DESC, id DESC);

-- +down
DROP INDEX invoices_marina_id_created_at_id_idx;
