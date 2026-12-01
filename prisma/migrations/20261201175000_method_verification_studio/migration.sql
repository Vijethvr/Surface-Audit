CREATE TABLE "MethodVerificationReview" (
 "id" TEXT NOT NULL,
 "auditId" TEXT NOT NULL,
 "family" TEXT NOT NULL,
 "sourceDigest" TEXT NOT NULL,
 "content" JSONB NOT NULL,
 "actor" TEXT NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "MethodVerificationReview_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "MethodVerificationReview_auditId_createdAt_idx" ON "MethodVerificationReview"("auditId","createdAt");
ALTER TABLE "MethodVerificationReview" ADD CONSTRAINT "MethodVerificationReview_auditId_fkey"
 FOREIGN KEY ("auditId") REFERENCES "Audit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE TRIGGER "protect_method_verification_review_history"
 BEFORE UPDATE OR DELETE ON "MethodVerificationReview"
 FOR EACH ROW EXECUTE FUNCTION "surface_audit_reject_history_mutation"();
