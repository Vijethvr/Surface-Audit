-- v4.4 standards-informed external workflow assurance, independent of
-- measurement-signal computation and proprietary software project formats.
CREATE TABLE "WorkflowAssuranceReview" (
 "id" TEXT NOT NULL,
 "auditId" TEXT NOT NULL,
 "manifestAssetId" TEXT NOT NULL,
 "manifestSha256" TEXT NOT NULL,
 "reportAssetId" TEXT NOT NULL,
 "reportSha256" TEXT NOT NULL,
 "sourceDigest" TEXT NOT NULL,
 "content" JSONB NOT NULL,
 "actor" TEXT NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "WorkflowAssuranceReview_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "WorkflowAssuranceReview_auditId_createdAt_idx" ON "WorkflowAssuranceReview"("auditId","createdAt");
CREATE INDEX "WorkflowAssuranceReview_manifestAssetId_idx" ON "WorkflowAssuranceReview"("manifestAssetId");
ALTER TABLE "WorkflowAssuranceReview" ADD CONSTRAINT "WorkflowAssuranceReview_auditId_fkey"
 FOREIGN KEY ("auditId") REFERENCES "Audit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE TRIGGER "protect_workflow_assurance_review_history"
 BEFORE UPDATE OR DELETE ON "WorkflowAssuranceReview"
 FOR EACH ROW EXECUTE FUNCTION "surface_audit_reject_history_mutation"();
