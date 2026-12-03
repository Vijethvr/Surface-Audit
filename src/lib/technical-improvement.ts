import {prisma} from "@/lib/db";
import {evidenceDigest} from "@/lib/evidence-vault";
import {workflowDigest} from "@/lib/workflow-assurance";
import {loadInterview,projectInterview} from "@/lib/technical-interview-state";
import {z} from "zod";

export const improvementVersion="TAIP-2026.1";
const id=z.string().min(1).max(100);
const digest=z.string().regex(/^[a-f0-9]{64}$/);
export const createImprovement=z.object({
 expectedRevision:z.number().int().nonnegative(),
 questionId:digest,answerId:id,sourceDigest:digest,requirementCode:z.string().min(1).max(30),
 title:z.string().trim().min(8).max(200),findingDescription:z.string().trim().min(30).max(3000),
 severity:z.enum(["LOW","MEDIUM","HIGH","CRITICAL"]),
 rationale:z.string().trim().min(30).max(2500),
 action:z.string().trim().min(15).max(2000),owner:z.string().trim().min(2).max(160),
 dueDate:z.string().date().nullable()
}).strict();
export const reviewImprovement=z.object({
 expectedRevision:z.number().int().nonnegative(),planId:id,closureAssetId:id,basisDigest:digest,
 disposition:z.enum(["ACCEPTED","REJECTED"]),rationale:z.string().trim().min(30).max(2500)
}).strict();
export async function loadImprovement(id:string){
 const interview=await loadInterview(id);
 if(!interview||!interview.valid)return interview;
 const [plans,reviews,findings,assets]=await Promise.all([
  prisma.technicalImprovementPlan.findMany({where:{auditId:id},orderBy:[{createdAt:"desc"},{id:"desc"}],take:100}),
  prisma.technicalImprovementReview.findMany({where:{auditId:id},orderBy:[{createdAt:"desc"},{id:"desc"}],take:500}),
  prisma.finding.findMany({where:{auditId:id},include:{actions:{orderBy:{id:"asc"}}},take:250}),
  prisma.evidenceAsset.findMany({where:{auditId:id},select:{id:true,filename:true,requirementCode:true,sha256:true,sizeBytes:true,bytes:true,uploadedBy:true,createdAt:true},take:40})
 ]);
 const projected=projectInterview(interview);
 const template=interview.audit.templateSnapshot as {criteria?:Array<{code:string;text:string;phase:string;standards?:string[]}>};
 const criteria=template.criteria??[];
 const files=assets.map(({bytes,...a})=>({...a,integrity:bytes.length===a.sizeBytes&&evidenceDigest(bytes)===a.sha256}));
 const candidates=projected.questions.flatMap(q=>{
  const answer=projected.answers.find(a=>a.questionId===q.id&&!a.stale);
  if(!answer||!["OPEN","EVIDENCE_REQUESTED","ESCALATED"].includes(answer.disposition)||plans.some(p=>p.answerId===answer.id))return [];
  return [{question:q,answer,requirements:criteria.filter(c=>c.phase===q.phase)}];
 });
 const rows=plans.map(plan=>{
  const finding=findings.find(f=>f.id===plan.findingId&&f.requirementCode===plan.requirementCode);
  const action=finding?.actions.find(a=>a.id===plan.actionId);
  const question=projected.questions.find(q=>q.id===plan.questionId);
  const answer=interview.answers.find(a=>a.id===plan.answerId&&a.questionId===plan.questionId);
  const sourceCurrent=Boolean(!projected.error&&projected.current?.id===plan.workflowReviewId&&projected.current?.sourceDigest===plan.sourceDigest&&question&&answer?.sourceDigest===plan.sourceDigest);
  const evidence=files.filter(a=>a.requirementCode===plan.requirementCode&&a.integrity&&a.createdAt>=plan.createdAt&&
   a.id!==projected.current?.manifestAssetId&&a.id!==projected.current?.reportAssetId);
  const history=reviews.filter(v=>v.planId===plan.id);
  // Fingerprint technical action state and closure evidence, not the audit revision,
  // so unrelated edits do not invalidate acceptance.
  const closureCandidates=evidence.map(file=>({id:file.id,filename:file.filename,sha256:file.sha256,
   uploadedBy:file.uploadedBy,basisDigest:workflowDigest({version:improvementVersion,planId:plan.id,
    sourceDigest:plan.sourceDigest,sourceCurrent,finding:finding?{id:finding.id,status:finding.status,title:finding.title,
    description:finding.description,severity:finding.severity}:null,
    actions:finding?.actions.map(a=>({id:a.id,description:a.description,owner:a.owner,dueDate:a.dueDate?.toISOString()??null,
      status:a.status,closureEvidence:a.closureEvidence,verifiedBy:a.verifiedBy,verifiedAt:a.verifiedAt?.toISOString()??null}))??[],
    evidence:{id:file.id,sha256:file.sha256}})}));
  const latest=history[0]??null;
  const matching=latest?closureCandidates.find(c=>c.id===latest.closureAssetId&&c.sha256===latest.closureSha256&&c.basisDigest===latest.basisDigest):null;
  const actionsComplete=Boolean(action&&finding?.actions.length&&finding.actions.every(a=>a.status==="VERIFIED"&&a.closureEvidence&&a.verifiedBy));
  const accepted=Boolean(sourceCurrent&&actionsComplete&&finding?.status==="CLOSED"&&latest?.disposition==="ACCEPTED"&&matching);
  const state=!sourceCurrent?"STALE_SOURCE":!finding||!action?"BROKEN_LINK":accepted?"ACCEPTED":
   !actionsComplete||finding.status!=="CLOSED"?"ACTION_OPEN":latest?"REVIEW_REQUIRED":"READY_FOR_REVIEW";
  return {...plan,finding:finding??null,action:action??null,sourceCurrent,actionsComplete,state,accepted,
   closureCandidates,latestReview:latest,reviewHistory:history};
 });
 return {audit:interview.audit,valid:true as const,projected,candidates,rows,
  truncated:interview.truncated||plans.length===100||reviews.length===500||findings.length===250||assets.length===40,
  metrics:{plans:rows.length,accepted:rows.filter(r=>r.accepted).length,unresolved:rows.filter(r=>!r.accepted).length,
   stale:rows.filter(r=>!r.sourceCurrent).length}};
}
