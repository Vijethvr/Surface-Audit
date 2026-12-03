import {createHash} from "node:crypto";
import {z} from "zod";
import {prisma} from "@/lib/db";
import {digestProcedure} from "@/lib/procedure-intelligence";
import {transcript} from "@/lib/procedure-dialogue";
import {evidenceDigest} from "@/lib/evidence-vault";
import type {SmapCriterion} from "@/lib/smap";
import {summarizeMethodReview,type MethodRecord} from "@/lib/method-studio";
import {projectWorkflowHistory,type WorkflowHistoryRecord} from "@/lib/workflow-assurance-state";
import {replayDigest,replayInput,type ReplayResult} from "@/lib/measurement-replay";

export const sufficiencyInput=z.object({
 expectedRevision:z.number().int().nonnegative(),
 requirementCode:z.string().min(2).max(30),
 state:z.enum(["VERIFIED","NEEDS_MORE_EVIDENCE","TECHNICAL_EXCEPTION","NOT_APPLICABLE"]),
 assetId:z.string().min(1).max(80).nullable(),
 sourceDigest:z.string().regex(/^[0-9a-f]{64}$/),
 rationale:z.string().trim().min(20).max(2500),
 verificationPerformed:z.string().trim().min(20).max(2000)
}).strict();
type EvidenceFile={id:string;requirementCode:string;filename:string;mimeType:string;sha256:string;sizeBytes:number;bytes:Uint8Array};
type FileReview={id:string;assetId:string;requirementCode:string;disposition:string;assetSha256:string;procedureSha256:string;createdAt:Date};
type Decision={standardId:string;designation:string;disposition:string;governingDocument:string;id:string;createdAt:Date};
type RecordReview={id:string;requirementCode:string;state:string;assetId:string|null;sourceDigest:string;rationale:string;verificationPerformed:string;actor:string;createdAt:Date};
type EvidenceReference={id:string;requirementCode:string;reference:string;description:string|null};
export type SufficientAudit={
 id:string;title:string;status:string;revision:number;client:{name:string};
 templateSnapshot:unknown;record:{content:unknown}|null;
 dialogue:{turns:Array<{text:string;requirementCode:string|null}>}|null;
};
const hash=(value:unknown)=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
export function projectSufficiency(input:{
 audit:SufficientAudit;criteria:SmapCriterion[];assets:EvidenceFile[];references:EvidenceReference[];
 evidenceReviews:FileReview[];standardDecisions:Decision[];reviews:RecordReview[];
 methodReviews?:MethodRecord[];
 workflowReviews?:WorkflowHistoryRecord[];
 replayRecords?:Array<{id:string;assetId:string;sourceSha256:string;replayDigest:string;methodReviewId:string|null;methodSourceDigest:string|null;settings:unknown;result:unknown}>
}){
 const {audit,criteria,assets,references,evidenceReviews,standardDecisions,reviews}=input;
 const sourceFiles=assets.map(a=>({id:a.id,sha256:a.sha256,valid:a.bytes.length===a.sizeBytes&&evidenceDigest(a.bytes)===a.sha256}));
 const methodPackages=(input.methodReviews??[]).map(r=>summarizeMethodReview(r,sourceFiles));
 const latestMethod=methodPackages[0]??null;
 const replaySummaries=(input.replayRecords??[]).map(r=>{
  const file=sourceFiles.find(a=>a.id===r.assetId);
  const method=r.methodReviewId?methodPackages.find(m=>m.id===r.methodReviewId):null;
  const settings=replayInput.omit({expectedRevision:true}).safeParse(r.settings);
  const intact=settings.success&&replayDigest({sourceId:r.assetId,sourceSha256:r.sourceSha256,
   input:settings.data,methodSourceDigest:r.methodSourceDigest,result:r.result as ReplayResult})===r.replayDigest;
  const current=Boolean(file?.valid&&file.sha256===r.sourceSha256&&intact&&
   (!r.methodReviewId||(method&&!method.stale&&!method.invalid&&method.id===latestMethod?.id&&method.sourceDigest===r.methodSourceDigest)));
  return {id:r.id,assetId:r.assetId,replayDigest:r.replayDigest,current,
   comparison:settings.success?(r.result as ReplayResult).reported?.withinTolerance??null:null};
 });
 const latestReplay=replaySummaries[0]??null;

 const workflow=projectWorkflowHistory({assets,methods:input.methodReviews??[],
  decisions:standardDecisions,reviews:input.workflowReviews??[]});
 const latestWorkflow=workflow.latest;
 const methodReviewRelevant=(phase:string)=>["P02","P03","P04","P05","P06","P07"].includes(phase);
 const turns=audit.dialogue?.turns??[];
 const procedureSha256=digestProcedure(transcript(turns));
 const answers=((audit.record?.content??{}) as {answers?:Record<string,{answer?:string;comment?:string;reference?:string}>}).answers??{};
 const newestStandard=new Map<string,Decision>();
 for(const d of [...standardDecisions].sort((a,b)=>b.createdAt.getTime()-a.createdAt.getTime()||b.id.localeCompare(a.id)))
  if(!newestStandard.has(d.standardId))newestStandard.set(d.standardId,d);
 const rows=criteria.map(req=>{
  const docs=assets.filter(a=>a.requirementCode===req.code).map(a=>{
   const integrity=a.bytes.length===a.sizeBytes&&evidenceDigest(a.bytes)===a.sha256;
   const last=evidenceReviews.filter(r=>r.requirementCode===req.code&&r.assetId===a.id)
    .sort((x,y)=>y.createdAt.getTime()-x.createdAt.getTime()||y.id.localeCompare(x.id))[0]??null;
   const reviewCurrent=Boolean(last&&last.assetSha256===a.sha256&&last.procedureSha256===procedureSha256);
   return {id:a.id,filename:a.filename,mimeType:a.mimeType,sha256:a.sha256,integrity,
    evidenceReview:last?{id:last.id,disposition:last.disposition,current:reviewCurrent}:null,
    accepted:integrity&&reviewCurrent&&last?.disposition==="LINK_CONFIRMED"};
  });
  const standards=req.standards.map(id=>({id,decision:newestStandard.get(id)??null}));
  const linkedRefs=references.filter(r=>r.requirementCode===req.code);
  const answer=answers[req.code]??{};
  // Digest is scoped to this requirement, its exact stored source bytes, the
  // complete procedure and governing-publication decisions. This makes any
  // subsequent change to a source or technical basis invalidate a prior review.
  const sourceDigest=hash({
   requirement:{code:req.code,text:req.text,expectedEvidence:req.expectedEvidence,
    verificationMethod:req.verificationMethod,standards:req.standards},
   procedureSha256,
   files:docs.map(d=>({id:d.id,sha256:d.sha256,integrity:d.integrity,
    review:d.evidenceReview})).sort((a,b)=>a.id.localeCompare(b.id)),
   references:linkedRefs.map(r=>({id:r.id,reference:r.reference,description:r.description})).sort((a,b)=>a.id.localeCompare(b.id)),
   standards:standards.map(s=>({id:s.id,decision:s.decision?{
    id:s.decision.id,designation:s.decision.designation,disposition:s.decision.disposition,
    governingDocument:s.decision.governingDocument}:null})),
   assessment:answer,
   methodReview:methodReviewRelevant(req.phase)&&latestMethod?{id:latestMethod.id,sourceDigest:latestMethod.sourceDigest,
    stale:latestMethod.stale,invalid:latestMethod.invalid,conclusion:latestMethod.content?.conclusion}:null,
   numericalReplay:["P06","P07"].includes(req.phase)&&latestReplay?latestReplay:null,
   ...(["P02","P06","P07","P08"].includes(req.phase)&&latestWorkflow?{externalWorkflow:{
    id:latestWorkflow.id,sourceDigest:latestWorkflow.sourceDigest,stale:latestWorkflow.stale,
    disposition:latestWorkflow.disposition,concerns:latestWorkflow.concernKinds}}:{})
  });
  const last=reviews.filter(r=>r.requirementCode===req.code)
   .sort((a,b)=>b.createdAt.getTime()-a.createdAt.getTime()||b.id.localeCompare(a.id))[0]??null;
  const stale=Boolean(last&&last.sourceDigest!==sourceDigest);
  const currentReview=last&&!stale?last:null;
  const described=turns.some(t=>t.requirementCode===req.code);
  const identified=described||Boolean(answer.comment?.trim()||answer.reference?.trim());
  const undecided=standards.filter(s=>!s.decision).map(s=>s.id);
  const blockers:string[]=[];
  if(methodReviewRelevant(req.phase)&&latestMethod?.stale)blockers.push("Latest measurement method package has stale or incomplete source linkage");
  if(["P06","P07"].includes(req.phase)&&latestReplay&&!latestReplay.current)blockers.push("Latest numerical replay has stale or invalid source provenance; re-evaluate");
  if(["P02","P06","P07","P08"].includes(req.phase)&&latestWorkflow?.stale)
   blockers.push("External analysis workflow review no longer matches current source, method or governing standards");
  if(!identified)blockers.push("No requirement-specific procedure note or assessment observation identified");
  if(!docs.length&&!linkedRefs.length)blockers.push("No linked evidence or document reference");
  if(undecided.length)blockers.push("Governing standards still undecided: "+undecided.join(", "));
  if(docs.some(d=>!d.integrity))blockers.push("Stored evidence checksum mismatch");
  if(docs.length&&!docs.some(d=>d.accepted))blockers.push("No current expert relevance review of a linked document");
  if(last&&stale)blockers.push("Technical sufficiency review is stale after source or method changes");
  if(currentReview?.state==="NEEDS_MORE_EVIDENCE")blockers.push("Reviewer requested additional evidence");
  if(currentReview?.state==="TECHNICAL_EXCEPTION")blockers.push("Reviewer recorded a technical exception");
  let evidenceState:"UNDESCRIBED"|"DESCRIBED"|"DOCUMENTED"|"REVIEW_PENDING"|"VERIFIED"|"NEEDS_MORE_EVIDENCE"|"TECHNICAL_EXCEPTION"|"NOT_APPLICABLE"|"STALE_REVIEW"|"INTEGRITY_ALERT";
  if(docs.some(d=>!d.integrity))evidenceState="INTEGRITY_ALERT";
  else if(stale)evidenceState="STALE_REVIEW";
  else if(currentReview)evidenceState=currentReview.state as typeof evidenceState;
  else if(docs.some(d=>d.accepted))evidenceState="REVIEW_PENDING";
  else if(docs.length||linkedRefs.length)evidenceState="DOCUMENTED";
  else if(identified)evidenceState="DESCRIBED";
  else evidenceState="UNDESCRIBED";
  const canVerify=docs.some(d=>d.accepted)&&!docs.some(d=>!d.integrity)&&!undecided.length;
  const verified=Boolean(currentReview?.state==="VERIFIED"&&canVerify);
  // A stale or previously invalid technical claim is never presented as verified.
  if(evidenceState==="VERIFIED"&&!verified)evidenceState="REVIEW_PENDING";
  const suggestedQuestion= !identified?"Which procedure step and actual measurement record demonstrate "+req.text+"?":
   !docs.length?"Which original instrument file or technical record supports "+req.text+"?":
   undecided.length?"Which contractual edition governs this requirement, and where is that recorded?":
   !docs.some(d=>d.accepted)?"Which source has been technically inspected and confirmed relevant to "+req.text+"?":
   stale?"The source basis has changed. Which parts of the previous verification need repeating?":
   verified?"No automated follow-up; independent technical judgement remains required.":
   "What independent verification of the expected evidence has been completed? "+req.verificationMethod;
  return {code:req.code,phase:req.phase,title:req.text,expectedEvidence:req.expectedEvidence,
   verificationMethod:req.verificationMethod,standards:req.standards,
   assessment:answer.answer??"Not assessed",evidenceState,verified,canVerify,
   sourceDigest,procedureSha256,documents:docs,references:linkedRefs,
   methodReview:methodReviewRelevant(req.phase)&&latestMethod?{id:latestMethod.id,family:latestMethod.family,
    current:!latestMethod.stale&&!latestMethod.invalid,conclusion:latestMethod.content?.conclusion??"INVALID"}:null,
   numericalReplay:["P06","P07"].includes(req.phase)?latestReplay:null,
   externalWorkflow:["P02","P06","P07","P08"].includes(req.phase)?latestWorkflow:null,
   sourceTurnCount:turns.filter(t=>t.requirementCode===req.code).length,
   undecidedStandards:undecided,blockers,suggestedQuestion,
   lastReview:last?{id:last.id,state:last.state,assetId:last.assetId,rationale:last.rationale,
    verificationPerformed:last.verificationPerformed,actor:last.actor,createdAt:last.createdAt,stale}:null};
 });
 return {rows,metrics:{
  total:rows.length,verified:rows.filter(r=>r.verified).length,
  needingReview:rows.filter(r=>r.evidenceState==="REVIEW_PENDING"||r.evidenceState==="DOCUMENTED"||r.evidenceState==="STALE_REVIEW").length,
  technicalExceptions:rows.filter(r=>r.evidenceState==="TECHNICAL_EXCEPTION"||r.evidenceState==="INTEGRITY_ALERT").length,
  withoutEvidence:rows.filter(r=>!r.documents.length&&!r.references.length).length,
  methodPackages:methodPackages.length,methodPackageCurrent:Boolean(latestMethod&&!latestMethod.stale&&!latestMethod.invalid),
  methodPackageReviewed:Boolean(latestMethod&&!latestMethod.stale&&!latestMethod.invalid&&latestMethod.content?.conclusion==="REVIEWED_WITH_LIMITATIONS"),
  workflowReviews:workflow.metrics.reviewCount,workflowReviewCurrent:workflow.metrics.current,
  workflowNeedsClarification:workflow.metrics.needsClarification,
  numericalReplays:replaySummaries.length,numericalReplayCurrent:Boolean(latestReplay?.current),
  numericalComparisonFlag:latestReplay?.comparison===false
 },notice:"Sufficiency states describe the documented review trail, not independent accreditation, validated measurement results or ISO conformity. VERIFIED means an authenticated operator explicitly attested to a technical check of a linked file against a criterion."};
}
export async function loadSufficiency(id:string){
 const audit=await prisma.audit.findUnique({where:{id},select:{id:true,title:true,status:true,revision:true,client:{select:{name:true}},
  templateSnapshot:true,record:{select:{content:true}},
  dialogue:{include:{turns:{select:{text:true,requirementCode:true},orderBy:{sequence:"asc"},take:30}}}}});
 if(!audit)return null;
 const template=audit.templateSnapshot as {criteria?:SmapCriterion[];methodologyId?:string}|null;
 if(!template?.methodologyId?.startsWith("standard:smap-")||!Array.isArray(template.criteria)||
   !template.criteria.length||!template.criteria.every(c=>c.source==="ORIGINAL_SMAP_INTERPRETATION"))
  return {audit,board:null};
 const [assets,references,evidenceReviews,standardDecisions,reviews,methodReviews,workflowReviews,replayRecords]=await Promise.all([
  prisma.evidenceAsset.findMany({where:{auditId:id},select:{id:true,requirementCode:true,filename:true,mimeType:true,
   sha256:true,sizeBytes:true,bytes:true},orderBy:{createdAt:"asc"},take:40}),
  prisma.evidenceReference.findMany({where:{auditId:id},select:{id:true,requirementCode:true,reference:true,description:true},
   orderBy:{createdAt:"asc"},take:500}),
  prisma.evidenceReview.findMany({where:{auditId:id},orderBy:[{createdAt:"desc"},{id:"desc"}],take:1000}),
  prisma.auditStandardDecision.findMany({where:{auditId:id},orderBy:[{createdAt:"desc"},{id:"desc"}],take:500}),
  prisma.technicalSufficiencyReview.findMany({where:{auditId:id},orderBy:[{createdAt:"desc"},{id:"desc"}],take:1000}),
  prisma.methodVerificationReview.findMany({where:{auditId:id},orderBy:[{createdAt:"desc"},{id:"desc"}],take:100}),
  prisma.workflowAssuranceReview.findMany({where:{auditId:id},orderBy:[{createdAt:"desc"},{id:"desc"}],take:100}),
  prisma.measurementReplay.findMany({where:{auditId:id},orderBy:[{createdAt:"desc"},{id:"desc"}],take:100})
 ]);
 return {audit,board:projectSufficiency({audit,criteria:template.criteria,
  assets:assets.map(a=>({...a,bytes:Buffer.from(a.bytes)})),references,evidenceReviews,
  standardDecisions,reviews,methodReviews,workflowReviews,replayRecords}),limits:{assets:assets.length,references:references.length,
   evidenceReviews:evidenceReviews.length,standards:standardDecisions.length,
   reviews:reviews.length,methodReviews:methodReviews.length,workflowReviews:workflowReviews.length,replayRecords:replayRecords.length,
   hasTruncatedHistory:replayRecords.length===100||assets.length===40||references.length===500||methodReviews.length===100||workflowReviews.length===100||evidenceReviews.length===1000||standardDecisions.length===500||reviews.length===1000}};
}
