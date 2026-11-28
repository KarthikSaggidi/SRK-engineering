ALTER TABLE "Upload"
  ADD COLUMN "storedSize" INTEGER,
  ADD COLUMN "encoding" TEXT NOT NULL DEFAULT 'identity',
  ADD COLUMN "sha256" TEXT;

DROP INDEX "Upload_key_key";
CREATE INDEX "Upload_key_idx" ON "Upload"("key");
