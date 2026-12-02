CREATE TABLE "MeasurementReplay" (
 "id" TEXT NOT NULL,
 "auditId" TEXT NOT NULL,
 "assetId" TEXT NOT NULL,
 "sourceSha256" TEXT NOT NULL,
 "replayDigest" TEXT NOT NULL,
 "methodReviewId" TEXT,
 "methodSourceDigest" TEXT,
 "settings" JSONB NOT NULL,
 "result" JSONB NOT NULL,
 "reviewer" TEXT NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "MeasurementReplay_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "MeasurementReplay_auditId_createdAt_idx" ON "MeasurementReplay"("auditId","createdAt");
CREATE INDEX "MeasurementReplay_assetId_idx" ON "MeasurementReplay"("assetId");
ALTER TABLE "MeasurementReplay" ADD CONSTRAINT "MeasurementReplay_auditId_fkey"
 FOREIGN KEY ("auditId") REFERENCES "Audit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE TRIGGER "protect_measurement_replay_history"
 BEFORE UPDATE OR DELETE ON "MeasurementReplay"
 FOR EACH ROW EXECUTE FUNCTION "surface_audit_reject_history_mutation"();
