-- Local-only, append-only human answers to contextual technical interview questions.
CREATE TABLE "TechnicalInterviewAnswer" (
 "id" TEXT NOT NULL,
 "auditId" TEXT NOT NULL,
 "workflowReviewId" TEXT NOT NULL,
 "questionId" TEXT NOT NULL,
 "sourceDigest" TEXT NOT NULL,
 "disposition" TEXT NOT NULL,
 "response" TEXT NOT NULL,
 "verificationBasis" TEXT NOT NULL,
 "sourceLocator" TEXT,
 "actor" TEXT NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "TechnicalInterviewAnswer_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "TechnicalInterviewAnswer_auditId_createdAt_idx" ON "TechnicalInterviewAnswer"("auditId","createdAt");
CREATE INDEX "TechnicalInterviewAnswer_workflowReviewId_questionId_idx" ON "TechnicalInterviewAnswer"("workflowReviewId","questionId");
ALTER TABLE "TechnicalInterviewAnswer" ADD CONSTRAINT "TechnicalInterviewAnswer_auditId_fkey"
 FOREIGN KEY ("auditId") REFERENCES "Audit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE FUNCTION reject_technical_interview_answer_change() RETURNS trigger AS $$
BEGIN
 RAISE EXCEPTION 'Technical interview answers are immutable';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER technical_interview_answer_immutable BEFORE UPDATE OR DELETE ON "TechnicalInterviewAnswer"
 FOR EACH ROW EXECUTE FUNCTION reject_technical_interview_answer_change();
