import { prisma } from "@/lib/db";
import {evidenceDigest} from "@/lib/evidence-vault";
import {smapPhases,smapStandards,type SmapCriterion} from "@/lib/smap";
import {loadSufficiency} from "@/lib/technical-sufficiency";
import {loadImprovement} from "@/lib/technical-improvement";

export const defaultRequirements=[
  {code:"REQ-01",text:"Drawing and specification requirements identified"},
  {code:"REQ-02",text:"Measurement procedure suitable for intended purpose"},
  {code:"REQ-03",text:"Instrument identity and calibration status verified"},
  {code:"REQ-04",text:"Reference artifact and verification records reviewed"},
  {code:"REQ-05",text:"Operator competence and authorization reviewed"},
  {code:"REQ-06",text:"Measurement environment and sample preparation recorded"},
  {code:"REQ-07",text:"Measurement result linked to the correct part and specification"},
  {code:"REQ-08",text:"Uncertainty and conformity decision rule documented"}
] as const;

type ResponseEntry={answer?:string;comment?:string;reference?:string};
type Assessment={answers?:Record<string,ResponseEntry>;summary?:string;reviewer?:string};
type Criteria={code:string;text:string;phase?:string;expectedEvidence?:string;verificationMethod?:string;standards?:string[];applicability?:string;source?:string};
export async function buildAuditReport(id:string){
 const audit=await prisma.audit.findUnique({where:{id},include:{
  client:true,project:true,record:true,
  equipmentLinks:{include:{equipment:true},orderBy:{assignedAt:"asc"}},
  evidenceReferences:{orderBy:{createdAt:"asc"}},
  evidenceAssets:{orderBy:{createdAt:"asc"}},
  findings:{include:{actions:{orderBy:{createdAt:"asc"}}},orderBy:{createdAt:"asc"}},
  events:{orderBy:{createdAt:"asc"},take:500},
  standardDecisions:{orderBy:[{createdAt:"desc"},{id:"desc"}],take:500}
 }});
 if(!audit)return null;
 const snapshot=audit.templateSnapshot as {title?:string;revision?:string;criteria?:Criteria[]}|null;
 const requirements:Criteria[]=Array.isArray(snapshot?.criteria)?snapshot.criteria:Array.from(defaultRequirements);
 const content=(audit.record?.content??{}) as Assessment;
 const answers=content.answers??{};
 const smap=Boolean(snapshot?.criteria?.length&&requirements.every(r=>r.source==="ORIGINAL_SMAP_INTERPRETATION"));
 const sufficiency=smap?(await loadSufficiency(id))?.board:null;
 const standardsUsed=[...new Set(requirements.flatMap(r=>r.standards??[]))];
 const standardDecisions=new Map<string,(typeof audit.standardDecisions)[number]>();
 for(const d of audit.standardDecisions)if(!standardDecisions.has(d.standardId))standardDecisions.set(d.standardId,d);
 const standardsRegister=smap?smapStandards.filter(st=>standardsUsed.includes(st.id)).map(st=>({
  id:st.id,designation:st.designation,role:st.role,
  decision:standardDecisions.get(st.id)?{disposition:standardDecisions.get(st.id)!.disposition,
   governingDesignation:standardDecisions.get(st.id)!.designation,
   governingDocument:standardDecisions.get(st.id)!.governingDocument,
   rationale:standardDecisions.get(st.id)!.rationale,
   actor:standardDecisions.get(st.id)!.actor,createdAt:standardDecisions.get(st.id)!.createdAt}:null
 })):[];
 const improvement=smap?await loadImprovement(id):null;
 const blockers:string[]=[];
 if(improvement?.valid){if(improvement.truncated)blockers.push("Technical improvement source history is incomplete.");for(const p of improvement.rows)if(!p.accepted)blockers.push("Technical improvement "+p.id+" requires current independent closure acceptance ("+p.state+").");}
 if(smap)for(const standard of standardsRegister)if(!standard.decision)
  blockers.push("SMAP reference "+standard.designation+" requires a documented applicability decision.");
 if(smap&&!sufficiency)blockers.push("SMAP technical sufficiency projection is unavailable.");
 // Method-dependent SMAP positive decisions additionally need a completed
 // source-consistent instrument-family package. This safeguards against a
 // "Conforms" response based on file relevance alone.
 if(smap&&sufficiency&&requirements.some(r=>
  ["P03","P06","P07"].includes(r.phase??"")&&answers[r.code]?.answer==="Conforms")&&
  !sufficiency.metrics.methodPackageReviewed)
  blockers.push("SMAP instrument/method verification package needs a current fully-reviewed, source-consistent record.");
 // External workflow audits are optional: do not require a report if this
 // measurement was not analyzed in a third-party application. But if such
 // a review exists, its unresolved/stale state cannot support a positive
 // processing/conformity assertion.
 if(smap&&sufficiency&&sufficiency.metrics.workflowReviews>0&&
  requirements.some(r=>["P06","P08"].includes(r.phase??"")&&answers[r.code]?.answer==="Conforms")&&
  (!sufficiency.metrics.workflowReviewCurrent||sufficiency.metrics.workflowNeedsClarification))
  blockers.push("External analysis workflow has stale or unresolved technical review; resolve its evidence before positive processing/conformity closure.");
 if(smap&&sufficiency)for(const r of sufficiency.rows){
  // Only a positive conformity claim requires a fresh sufficiency attestation.
  // Nonconformity and Not applicable retain their existing audit review rules.
  if(answers[r.code]?.answer==="Conforms"&&!r.verified)
   blockers.push(r.code+": conformity assessment has no current technical evidence sufficiency verification.");
 }

 for(const asset of audit.evidenceAssets){
  if(evidenceDigest(Buffer.from(asset.bytes))!==asset.sha256 || asset.sizeBytes!==asset.bytes.length)blockers.push("Evidence file "+asset.id+" failed integrity validation.");
 }
 if(!content.reviewer?.trim())blockers.push("Reviewer identifier is missing.");
 if(!content.summary?.trim())blockers.push("Overall assessment summary is missing.");
 for(const requirement of requirements){
  const a=answers[requirement.code];
  if(!a?.answer||a.answer==="Not assessed")blockers.push(requirement.code+": assessment is incomplete.");
  else{
   if(!a.comment?.trim()&&!a.reference?.trim())blockers.push(requirement.code+": record an observation or evidence reference.");
   if(a.answer==="Nonconformity"&&!audit.findings.some(f=>f.requirementCode===requirement.code))blockers.push(requirement.code+": nonconformity requires a structured finding.");
  }
 }
 for(const f of audit.findings){
  if(f.status!=="CLOSED")blockers.push("Finding "+f.id+" is not closed.");
  if(f.status==="CLOSED"&&(!f.actions.length||f.actions.some(a=>a.status!=="VERIFIED"||!a.closureEvidence||!a.verifiedBy)))blockers.push("Finding "+f.id+" lacks verified corrective-action evidence.");
 }
 const assessed=requirements.filter(r=>answers[r.code]?.answer&&answers[r.code].answer!=="Not assessed").length;
 const report={
  reportType:"SURFACE Audit development assessment summary",
  reportStatus:"UNAPPROVED DRAFT — NOT A COMPLIANCE CERTIFICATE",
  generatedAt:new Date().toISOString(),
  audit:{id:audit.id,title:audit.title,status:audit.status,type:audit.type,createdAt:audit.createdAt,updatedAt:audit.updatedAt,
   client:audit.client.name,project:audit.project?.name??null},
  template:{title:snapshot?.title??"Demonstration checklist",revision:snapshot?.revision??"demo-v0.2"},
  reviewer:content.reviewer??"",summary:content.summary??"",
  requirements:requirements.map(r=>({code:r.code,title:r.text,
   ...(smap?{phase:r.phase,expectedEvidence:r.expectedEvidence,verificationMethod:r.verificationMethod,
    candidateStandards:r.standards,applicability:r.applicability,interpretation:"Original SMAP audit question, not an ISO clause"}:{}),
   assessment:answers[r.code]?.answer??"Not assessed",observation:answers[r.code]?.comment??"",reference:answers[r.code]?.reference??"",
   evidenceReferences:audit.evidenceReferences.filter(e=>e.requirementCode===r.code).map(e=>({reference:e.reference,description:e.description})),
   evidenceFiles:audit.evidenceAssets.filter(e=>e.requirementCode===r.code).map(e=>({id:e.id,filename:e.filename,mimeType:e.mimeType,sizeBytes:e.sizeBytes,sha256:e.sha256,createdAt:e.createdAt})),
   findings:audit.findings.filter(f=>f.requirementCode===r.code).map(f=>({id:f.id,title:f.title,description:f.description,severity:f.severity,status:f.status,
    actions:f.actions.map(a=>({description:a.description,owner:a.owner,dueDate:a.dueDate,status:a.status,closureEvidence:a.closureEvidence,verifiedBy:a.verifiedBy,verifiedAt:a.verifiedAt}))}))
  })),
  technicalImprovement:improvement?.valid?{...improvement.metrics,historyTruncated:improvement.truncated,plans:improvement.rows.map(p=>({id:p.id,requirementCode:p.requirementCode,questionId:p.questionId,answerId:p.answerId,workflowReviewId:p.workflowReviewId,sourceDigest:p.sourceDigest,sourceTrail:p.sourceTrail,findingId:p.findingId,actionId:p.actionId,rationale:p.rationale,actor:p.actor,state:p.state,accepted:p.accepted,review:p.latestReview,reviewHistory:p.reviewHistory})),notice:"Human-confirmed improvements and independent closure review; not a conformity certificate."}:null,
  numericalReplay:smap&&sufficiency?{
   recordedReplays:sufficiency.metrics.numericalReplays,
   latestSourceConsistent:sufficiency.metrics.numericalReplayCurrent,
   operatorComparisonFlag:sufficiency.metrics.numericalComparisonFlag,
   notice:"Descriptive height statistics, not ISO Ra/Rq/Sa/Sq or a conformity decision. Differences compare only identical user-declared descriptive metrics."
  }:null,
  workflowAssurance:smap&&sufficiency?{
   originalFramework:"Analysis Workflow Assurance Protocol — WAP-2026.1",
   recordedReviews:sufficiency.metrics.workflowReviews,
   currentSourceContext:sufficiency.metrics.workflowReviewCurrent,
   unresolvedTechnicalQuestions:sufficiency.metrics.workflowNeedsClarification,
   evidenceBoundary:"External software workflow transcription and report are independently reviewed, not machine-verified or recomputed",
   referenceTypes:["User-provided analysis report","Operator-transcribed workflow manifest","Applicable contractual SMAP specification"]
  }:null,
  methodVerification:smap&&sufficiency?{
   recordedPackages:sufficiency.metrics.methodPackages,
   currentSourceConsistent:sufficiency.metrics.methodPackageCurrent,
   fullyReviewedWithLimitations:sufficiency.metrics.methodPackageReviewed,
   status:"Original method-specific technical prompts; does not validate instrument performance or certify conformity",
   scope:"SMAP phases P02–P07; positive P03/P06/P07 assessments require a current fully-reviewed method package for closure readiness"
  }:null,
  technicalSufficiency:smap&&sufficiency?{
   ...sufficiency.metrics,
   evidenceStates:sufficiency.rows.map(r=>({code:r.code,phase:r.phase,state:r.evidenceState,
    verified:r.verified,sourceDigest:r.sourceDigest,sourceDocumentIds:r.documents.map(d=>d.id),
    review:r.lastReview?{id:r.lastReview.id,state:r.lastReview.state,
     actor:r.lastReview.actor,stale:r.lastReview.stale,
     rationale:r.lastReview.rationale,verificationPerformed:r.lastReview.verificationPerformed}:null})),
   notice:sufficiency.notice
  }:null,
  methodologyAssurance:smap?{
   protocol:"Surface Measurement Assurance Protocol",
   edition:snapshot?.revision??"Unspecified",
   mode:(requirements[0] as SmapCriterion).applicability,
   publicationDecisions:standardsRegister,
   phases:smapPhases.map(p=>({id:p.id,title:p.title,
    required:requirements.filter(c=>c.phase===p.id).length,
    assessed:requirements.filter(c=>c.phase===p.id&&answers[c.code]?.answer&&answers[c.code]?.answer!=="Not assessed").length})),
   notice:"Standards are candidate references; individual clause applicability must be verified by a qualified auditor."
  }:null,
  equipment:audit.equipmentLinks.map(l=>({identifier:l.equipment.identifier,name:l.equipment.name,calibrationReference:l.equipment.calibrationReference,calibrationDue:l.equipment.calibrationDue})),
  counts:{assessed,total:requirements.length,findings:audit.findings.length,openFindings:audit.findings.filter(f=>f.status!=="CLOSED").length,evidenceReferences:audit.evidenceReferences.length,evidenceFiles:audit.evidenceAssets.length},
  readiness:{ready:blockers.length===0,blockers},
  activityCount:audit.events.length,
 };
 return report;
}
