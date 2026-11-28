ALTER TABLE "Document" ADD CONSTRAINT document_kind CHECK (kind IN ('INVOICE','QUOTATION','FORM22'));
ALTER TABLE "Document" ADD CONSTRAINT document_nonnegative CHECK (total >= 0);
ALTER TABLE "Payment" ADD CONSTRAINT payment_positive CHECK (amount > 0);
ALTER TABLE "Payment" ADD CONSTRAINT payment_status CHECK (status IN ('POSTED','REVERSED'));
ALTER TABLE "PaymentAllocation" ADD CONSTRAINT allocation_positive CHECK (amount > 0);
ALTER TABLE "Refund" ADD CONSTRAINT refund_positive CHECK (amount > 0);
ALTER TABLE "CreditNote" ADD CONSTRAINT credit_positive CHECK (amount > 0);
CREATE UNIQUE INDEX template_one_default ON "Template" (kind) WHERE "isDefault" = true;
CREATE UNIQUE INDEX issued_vehicle_chassis ON "Document" (chassis) WHERE kind = 'FORM22' AND status = 'ISSUED' AND chassis IS NOT NULL;
CREATE UNIQUE INDEX issued_vehicle_engine ON "Document" (engine) WHERE kind = 'FORM22' AND status = 'ISSUED' AND engine IS NOT NULL;
CREATE FUNCTION protect_document_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP = 'DELETE' THEN
  IF OLD.status <> 'DRAFT' THEN RAISE EXCEPTION 'Issued history cannot be deleted'; END IF;
  RETURN OLD;
 END IF;
 IF OLD.status <> 'DRAFT' AND (NEW.data IS DISTINCT FROM OLD.data OR NEW.snapshot IS DISTINCT FROM OLD.snapshot OR NEW.number IS DISTINCT FROM OLD.number OR NEW.total IS DISTINCT FROM OLD.total OR NEW."customerId" IS DISTINCT FROM OLD."customerId" OR NEW.date IS DISTINCT FROM OLD.date OR NEW."dueDate" IS DISTINCT FROM OLD."dueDate" OR NEW.kind IS DISTINCT FROM OLD.kind OR NEW."templateId" IS DISTINCT FROM OLD."templateId" OR NEW.chassis IS DISTINCT FROM OLD.chassis OR NEW.engine IS DISTINCT FROM OLD.engine OR NEW."sourceId" IS DISTINCT FROM OLD."sourceId") THEN RAISE EXCEPTION 'Issued document data is immutable'; END IF;
 IF OLD.status <> 'DRAFT' AND NEW.status = 'DRAFT' THEN RAISE EXCEPTION 'Issued documents cannot return to draft'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER document_history BEFORE UPDATE OR DELETE ON "Document" FOR EACH ROW EXECUTE FUNCTION protect_document_history();
CREATE FUNCTION protect_audit_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Audit history is append only'; END $$;
CREATE TRIGGER audit_history BEFORE UPDATE OR DELETE ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION protect_audit_history();
CREATE FUNCTION protect_payment_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Posted payments cannot be deleted'; END IF;
 IF NEW.amount IS DISTINCT FROM OLD.amount OR NEW."customerId" IS DISTINCT FROM OLD."customerId" OR NEW.number IS DISTINCT FROM OLD.number OR NEW.date IS DISTINCT FROM OLD.date OR NEW.method IS DISTINCT FROM OLD.method OR NEW.reference IS DISTINCT FROM OLD.reference OR NEW."idempotencyKey" IS DISTINCT FROM OLD."idempotencyKey" OR NEW.data IS DISTINCT FROM OLD.data THEN RAISE EXCEPTION 'Posted payment data is immutable'; END IF;
 IF OLD.status = 'REVERSED' AND NEW.status <> 'REVERSED' THEN RAISE EXCEPTION 'Reversals cannot be undone'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER payment_history BEFORE UPDATE OR DELETE ON "Payment" FOR EACH ROW EXECUTE FUNCTION protect_payment_history();
