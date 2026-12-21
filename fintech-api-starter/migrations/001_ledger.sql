-- Double-entry ledger. Amounts are integers in minor units (kobo): never floats.
CREATE TABLE accounts (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name        text NOT NULL,
    currency    text NOT NULL DEFAULT 'NGN',
    -- wallet: a customer balance we owe (credit-normal). system: our own books, e.g. cash (debit-normal).
    kind        text NOT NULL CHECK (kind IN ('wallet', 'system')),
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE journal_entries (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    description text NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE ledger_lines (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    entry_id   uuid NOT NULL REFERENCES journal_entries(id),
    account_id uuid NOT NULL REFERENCES accounts(id),
    direction  text NOT NULL CHECK (direction IN ('debit', 'credit')),
    amount     bigint NOT NULL CHECK (amount > 0)
);
CREATE INDEX ledger_lines_account ON ledger_lines (account_id, id);
CREATE INDEX ledger_lines_entry ON ledger_lines (entry_id);

-- Every entry must balance: debits = credits. Checked at COMMIT, once all its lines are in.
CREATE FUNCTION check_entry_balanced() RETURNS trigger AS $$
DECLARE d bigint; c bigint;
BEGIN
  SELECT COALESCE(SUM(amount) FILTER (WHERE direction = 'debit'), 0),
         COALESCE(SUM(amount) FILTER (WHERE direction = 'credit'), 0)
    INTO d, c FROM ledger_lines WHERE entry_id = NEW.entry_id;
  IF d <> c THEN
    RAISE EXCEPTION 'journal entry % is not balanced (debits %, credits %)', NEW.entry_id, d, c;
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER ledger_balanced AFTER INSERT ON ledger_lines
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_entry_balanced();

-- The ledger is append-only: mistakes are fixed with a reversing entry, never an edit.
CREATE FUNCTION ledger_immutable() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION 'the ledger is append-only'; END $$ LANGUAGE plpgsql;
CREATE TRIGGER ledger_lines_immutable BEFORE UPDATE OR DELETE ON ledger_lines
  FOR EACH ROW EXECUTE FUNCTION ledger_immutable();
CREATE TRIGGER journal_entries_immutable BEFORE UPDATE OR DELETE ON journal_entries
  FOR EACH ROW EXECUTE FUNCTION ledger_immutable();

-- The books' side of every deposit: money we hold in the bank.
INSERT INTO accounts (id, name, currency, kind)
VALUES ('00000000-0000-0000-0000-000000000001', 'cash', 'NGN', 'system');
