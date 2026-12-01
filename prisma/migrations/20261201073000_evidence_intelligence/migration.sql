-- Evidence intelligence v3.8: append-only operator evidence reviews with immutable source digests.
CREATE TABLE "EvidenceReview" (
 "id" TEXT NOT NULL,
 "auditId" TEXT NOT NULL,
 "assetId" TEXT NOT NULL,
 "requirementCode" TEXT NOT NULL,
 "assetSha256" TEXT NOT NULL,
 "procedureSha256" TEXT NOT NULL,
 "disposition" TEXT NOT NULL,
 "rationale" TEXT NOT NULL,
 "reviewedBy" TEXT NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "EvidenceReview_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "EvidenceReview_auditId_requirementCode_createdAt_idx" ON "EvidenceReview"("auditId","requirementCode","createdAt");
CREATE INDEX "EvidenceReview_assetId_idx" ON "EvidenceReview"("assetId");
ALTER TABLE "EvidenceReview" ADD CONSTRAINT "EvidenceReview_auditId_fkey"
 FOREIGN KEY ("auditId") REFERENCES "Audit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE TRIGGER "protect_evidence_review_history"
 BEFORE UPDATE OR DELETE ON "EvidenceReview"
 FOR EACH ROW EXECUTE FUNCTION "surface_audit_reject_history_mutation"();
