-- AlterTable
ALTER TABLE "matches" ADD COLUMN     "refresh_failed_revision" INTEGER NOT NULL DEFAULT 0;

-- An older web process may finish its refresh after a newer deployment. Prevent
-- that writer from replacing the newer replay and metadata with older data.
CREATE FUNCTION "prevent_match_parser_revision_regression"() RETURNS trigger AS $$
BEGIN
  IF NEW."parser_revision" < OLD."parser_revision" THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "matches_parser_revision_monotonic"
  BEFORE UPDATE OF "parser_revision" ON "matches"
  FOR EACH ROW EXECUTE FUNCTION "prevent_match_parser_revision_regression"();
