-- Handover dates are separately audited invoice metadata. They do not rewrite
-- issued invoice data, amounts, numbers or frozen PDFs.
ALTER TABLE "Document" ADD COLUMN "receivedDate" DATE;
ALTER TABLE "Document" ADD COLUMN "deliveryDate" DATE;
