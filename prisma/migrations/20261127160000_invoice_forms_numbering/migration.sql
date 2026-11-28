DROP INDEX "Document_number_key";
CREATE UNIQUE INDEX "Document_kind_number_key" ON "Document"("kind", "number");
ALTER TABLE "Document" ADD COLUMN "invoiceId" TEXT;
CREATE UNIQUE INDEX "Document_invoiceId_key" ON "Document"("invoiceId");
ALTER TABLE "Document" ADD CONSTRAINT "Document_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Document"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION protect_invoice_link() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP = 'UPDATE' AND OLD.status <> 'DRAFT' AND NEW."invoiceId" IS DISTINCT FROM OLD."invoiceId" THEN
  RAISE EXCEPTION 'Issued document invoice link is immutable';
 END IF;
 IF NEW."invoiceId" IS NOT NULL AND (NEW.kind <> 'FORM22' OR NOT EXISTS (SELECT 1 FROM "Document" WHERE id = NEW."invoiceId" AND kind = 'INVOICE')) THEN
  RAISE EXCEPTION 'Form 22 must link to an invoice';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER document_invoice_link BEFORE INSERT OR UPDATE ON "Document" FOR EACH ROW EXECUTE FUNCTION protect_invoice_link();

-- Keep each existing counter's progress when moving to continuous plain numbers.
INSERT INTO "Sequence" (key, value)
SELECT kind || ':plain', GREATEST(
 COALESCE((SELECT MAX(value) FROM "Sequence" WHERE key LIKE kind || ':%'), 0),
 COALESCE((SELECT MAX(number::bigint) FROM "Document" WHERE "Document".kind = kinds.kind AND number ~ '^[0-9]{1,9}$'), 0)
)::integer
FROM (VALUES ('INVOICE'), ('QUOTATION')) kinds(kind)
ON CONFLICT (key) DO UPDATE SET value = GREATEST("Sequence".value, EXCLUDED.value);
