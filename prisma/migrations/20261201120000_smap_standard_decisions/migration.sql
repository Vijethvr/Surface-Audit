-- SMAP v4.0: append-only publication applicability decisions for each audit.
CREATE TABLE "AuditStandardDecision" (
 "id" TEXT NOT NULL,
 "auditId" TEXT NOT NULL,
 "standardId" TEXT NOT NULL,
 "designation" TEXT NOT NULL,
 "disposition" TEXT NOT NULL,
 "governingDocument" TEXT NOT NULL,
 "rationale" TEXT NOT NULL,
 "actor" TEXT NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "AuditStandardDecision_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AuditStandardDecision_auditId_standardId_createdAt_idx" ON "AuditStandardDecision"("auditId","standardId","createdAt");
ALTER TABLE "AuditStandardDecision" ADD CONSTRAINT "AuditStandardDecision_auditId_fkey"
 FOREIGN KEY ("auditId") REFERENCES "Audit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE TRIGGER "protect_audit_standard_decision_history"
 BEFORE UPDATE OR DELETE ON "AuditStandardDecision"
 FOR EACH ROW EXECUTE FUNCTION "surface_audit_reject_history_mutation"();
