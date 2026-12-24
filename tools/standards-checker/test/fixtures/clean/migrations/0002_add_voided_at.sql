-- +up
ALTER TABLE invoices ADD COLUMN voided_at timestamptz;

-- +down
ALTER TABLE invoices DROP COLUMN voided_at; -- reversible
