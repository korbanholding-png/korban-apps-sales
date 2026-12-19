-- Intangibilité (AUDCIF) : mouvements de stock et écritures comptables
-- ne se modifient ni ne se suppriment ; une erreur se corrige par contrepassation.
CREATE OR REPLACE FUNCTION forbid_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'La table % est en ajout seul : % interdit', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'check_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER stock_movement_append_only
  BEFORE UPDATE OR DELETE ON "StockMovement"
  FOR EACH ROW EXECUTE FUNCTION forbid_change();

CREATE TRIGGER journal_entry_append_only
  BEFORE UPDATE OR DELETE ON "JournalEntry"
  FOR EACH ROW EXECUTE FUNCTION forbid_change();

CREATE TRIGGER journal_line_append_only
  BEFORE UPDATE OR DELETE ON "JournalLine"
  FOR EACH ROW EXECUTE FUNCTION forbid_change();

-- Partie double : chaque écriture doit être équilibrée à la fin de la transaction.
CREATE OR REPLACE FUNCTION check_entry_balanced() RETURNS trigger AS $$
DECLARE
  d BIGINT;
  c BIGINT;
BEGIN
  SELECT COALESCE(SUM(debit), 0), COALESCE(SUM(credit), 0) INTO d, c
    FROM "JournalLine" WHERE "entryId" = NEW."entryId";
  IF d <> c OR d = 0 THEN
    RAISE EXCEPTION 'Écriture % déséquilibrée : débit %, crédit %', NEW."entryId", d, c
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER journal_line_balanced
  AFTER INSERT ON "JournalLine"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_entry_balanced();

ALTER TABLE "JournalLine"
  ADD CONSTRAINT journal_line_one_side CHECK (
    debit >= 0 AND credit >= 0 AND (debit = 0 OR credit = 0)
  );
