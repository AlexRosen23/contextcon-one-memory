-- +up
ALTER TABLE invoices ADD COLUMN written_off_at timestamptz;

-- +down
ALTER TABLE invoices DROP COLUMN written_off_at;
