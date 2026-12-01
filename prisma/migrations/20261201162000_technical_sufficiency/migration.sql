-- v4.1 immutable technical sufficiency attestations, separate from audit answers.
CREATE TABLE "TechnicalSufficiencyReview" (
 "id" TEXT NOT NULL,
 "auditId" TEXT NOT NULL,
 "requirementCode" TEXT NOT NULL,
 "state" TEXT NOT NULL,
 "assetId" TEXT,
 "sourceDigest" TEXT NOT NULL,
 "rationale" TEXT NOT NULL,
 "verificationPerformed" TEXT NOT NULL,
 "actor" TEXT NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "TechnicalSufficiencyReview_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "TechnicalSufficiencyReview_auditId_requirementCode_createdAt_idx"
 ON "TechnicalSufficiencyReview"("auditId","requirementCode","createdAt");
ALTER TABLE "TechnicalSufficiencyReview" ADD CONSTRAINT "TechnicalSufficiencyReview_auditId_fkey"
 FOREIGN KEY ("auditId") REFERENCES "Audit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE TRIGGER "protect_technical_sufficiency_history"
 BEFORE UPDATE OR DELETE ON "TechnicalSufficiencyReview"
 FOR EACH ROW EXECUTE FUNCTION "surface_audit_reject_history_mutation"();
