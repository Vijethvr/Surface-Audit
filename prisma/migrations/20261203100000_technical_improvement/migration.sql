CREATE TABLE "TechnicalImprovementPlan" (
 "id" TEXT NOT NULL PRIMARY KEY, "auditId" TEXT NOT NULL REFERENCES "Audit"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "questionId" TEXT NOT NULL, "answerId" TEXT NOT NULL, "workflowReviewId" TEXT NOT NULL, "sourceDigest" TEXT NOT NULL,
 "requirementCode" TEXT NOT NULL, "findingId" TEXT NOT NULL, "actionId" TEXT NOT NULL,
 "sourceTrail" JSONB NOT NULL, "rationale" TEXT NOT NULL, "actor" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "TechnicalImprovementPlan_findingId_key" ON "TechnicalImprovementPlan"("findingId");
CREATE UNIQUE INDEX "TechnicalImprovementPlan_actionId_key" ON "TechnicalImprovementPlan"("actionId");
CREATE UNIQUE INDEX "TechnicalImprovementPlan_auditId_answerId_key" ON "TechnicalImprovementPlan"("auditId","answerId");
CREATE INDEX "TechnicalImprovementPlan_auditId_createdAt_idx" ON "TechnicalImprovementPlan"("auditId","createdAt");
CREATE TABLE "TechnicalImprovementReview" (
 "id" TEXT NOT NULL PRIMARY KEY, "auditId" TEXT NOT NULL REFERENCES "Audit"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "planId" TEXT NOT NULL, "basisDigest" TEXT NOT NULL, "closureAssetId" TEXT NOT NULL, "closureSha256" TEXT NOT NULL,
 "disposition" TEXT NOT NULL, "rationale" TEXT NOT NULL, "actor" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "TechnicalImprovementReview_auditId_createdAt_idx" ON "TechnicalImprovementReview"("auditId","createdAt");
CREATE INDEX "TechnicalImprovementReview_planId_createdAt_idx" ON "TechnicalImprovementReview"("planId","createdAt");
CREATE FUNCTION reject_technical_improvement_change() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION 'Technical improvement history is immutable'; END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER technical_improvement_plan_immutable BEFORE UPDATE OR DELETE ON "TechnicalImprovementPlan"
 FOR EACH ROW EXECUTE FUNCTION reject_technical_improvement_change();
CREATE TRIGGER technical_improvement_review_immutable BEFORE UPDATE OR DELETE ON "TechnicalImprovementReview"
 FOR EACH ROW EXECUTE FUNCTION reject_technical_improvement_change();
