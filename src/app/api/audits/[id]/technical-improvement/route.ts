import {NextResponse} from "next/server";
import {prisma} from "@/lib/db";
import {requireLocalPrototype} from "@/lib/dev-api";
import {authConfigured,canReview,getSession,validMutationOrigin} from "@/lib/local-auth";
import {createImprovement,reviewImprovement,loadImprovement,improvementVersion} from "@/lib/technical-improvement";
import type {Prisma} from "@prisma/client";
export const runtime="nodejs";export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
const fail=(error:string,status=409)=>NextResponse.json({error},{status,headers});
export async function GET(request:Request,ctx:{params:Promise<{id:string}>}){
 const denied=await requireLocalPrototype(request);if(denied)return denied;
 const {id}=await ctx.params;const data=await loadImprovement(id);
 if(!data)return fail("Audit not found",404);
 if(!data.valid)return fail("Improvement planning requires a frozen SMAP audit");
 if(data.truncated)return fail("History limit reached; complete source projection unavailable");
 const {audit,projected,candidates,rows,metrics}=data;
 return NextResponse.json({audit:{id:audit.id,title:audit.title,client:audit.client.name,revision:audit.revision,status:audit.status},
  contextError:projected.error,candidates,rows,metrics,version:improvementVersion,
  notice:"Internal engineering improvement tracking. Human-confirmed findings only; closure acceptance is not ISO certification or final audit approval."},{headers});
}
export async function POST(request:Request,ctx:{params:Promise<{id:string}>}){
 const denied=await requireLocalPrototype(request);if(denied)return denied;
 const {id}=await ctx.params;const parsed=createImprovement.safeParse(await request.json().catch(()=>null));
 if(!parsed.success)return fail("Invalid technical improvement proposal",400);
 const v=parsed.data;const data=await loadImprovement(id);
 if(!data)return fail("Audit not found",404);
 if(!data.valid||data.truncated)return fail("Complete SMAP evidence projection required");
 if(data.audit.revision!==v.expectedRevision||data.audit.status==="COMPLETED")return fail("Audit changed or is completed");
 const candidate=data.candidates.find(c=>c.question.id===v.questionId&&c.answer.id===v.answerId);
 const requirement=candidate?.requirements.find(c=>c.code===v.requirementCode);
 if(!candidate||!requirement||!data.projected.current||data.projected.current.sourceDigest!==v.sourceDigest)
  return fail("Current unresolved interview answer and a matching frozen phase requirement are required");
 const actor=(await getSession(request))!.username;
 const sourceTrail={version:improvementVersion,requirement,question:candidate.question,answer:candidate.answer,
  workflow:{id:data.projected.current.id,manifestAssetId:data.projected.current.manifestAssetId,
   reportAssetId:data.projected.current.reportAssetId,sourceDigest:v.sourceDigest}};
 try{
 const saved=await prisma.$transaction(async tx=>{
  const claim=await tx.audit.updateMany({where:{id,revision:v.expectedRevision,status:{not:"COMPLETED"}},data:{revision:{increment:1}}});
  if(claim.count!==1)throw Error("IMPROVEMENT_STALE");
  const finding=await tx.finding.create({data:{auditId:id,requirementCode:v.requirementCode,title:v.title,
   description:v.findingDescription,severity:v.severity}});
  const action=await tx.correctiveAction.create({data:{findingId:finding.id,description:v.action,owner:v.owner,
   dueDate:v.dueDate?new Date(v.dueDate+"T00:00:00Z"):null}});
  const plan=await tx.technicalImprovementPlan.create({data:{auditId:id,questionId:v.questionId,answerId:v.answerId,
   workflowReviewId:data.projected.current!.id,sourceDigest:v.sourceDigest,requirementCode:v.requirementCode,
   findingId:finding.id,actionId:action.id,sourceTrail:JSON.parse(JSON.stringify(sourceTrail)) as Prisma.InputJsonValue,
   rationale:v.rationale,actor}});
  await tx.auditEvent.create({data:{auditId:id,actor,action:"SMAP_TECHNICAL_IMPROVEMENT_CREATED",details:{
   planId:plan.id,answerId:v.answerId,questionId:v.questionId,findingId:finding.id,actionId:action.id,
   requirementCode:v.requirementCode,sourceDigest:v.sourceDigest,revision:v.expectedRevision+1}}});
  return {planId:plan.id,findingId:finding.id,actionId:action.id,revision:v.expectedRevision+1};
 });
 return NextResponse.json({ok:true,...saved},{status:201,headers});
 }catch(e){if(e instanceof Error&&e.message==="IMPROVEMENT_STALE")return fail("Concurrent audit change; refresh");throw e}
}
// Separate reviewer authorization mirrors the existing independent audit-review route.
// This operation never marks CAPA verified or closes the audit.
export async function PATCH(request:Request,ctx:{params:Promise<{id:string}>}){
 if(!authConfigured())return fail("Local access disabled",403);
 const user=await getSession(request);if(!user)return fail("Authentication required",401);
 if(!validMutationOrigin(request)||!canReview(user.role))return fail("Independent reviewer role and valid origin required",403);
 const {id}=await ctx.params;const parsed=reviewImprovement.safeParse(await request.json().catch(()=>null));
 if(!parsed.success)return fail("Invalid improvement review",400);
 const v=parsed.data;const data=await loadImprovement(id);
 if(!data)return fail("Audit not found",404);
 if(!data.valid||data.truncated||data.audit.revision!==v.expectedRevision||data.audit.status==="COMPLETED")
  return fail("Audit changed, completed or source projection unavailable");
 const row=data.rows.find(p=>p.id===v.planId);
 if(!row)return fail("Improvement plan not found",404);
 if(user.username===row.actor)return fail("Plan author cannot independently accept or reject their own improvement",403);
 const file=row.closureCandidates.find(f=>f.id===v.closureAssetId&&f.basisDigest===v.basisDigest);
 if(!row.sourceCurrent||!file)return fail("Source or closure evidence changed; refresh");
 if(file.uploadedBy===user.username)return fail("Reviewer cannot independently review their own closure evidence",403);
 if(v.disposition==="ACCEPTED"&&(!row.actionsComplete||row.finding?.status!=="CLOSED"))
  return fail("All corrective actions must be verified and the finding closed before acceptance");
 try{
 const saved=await prisma.$transaction(async tx=>{
  const claim=await tx.audit.updateMany({where:{id,revision:v.expectedRevision,status:{not:"COMPLETED"}},data:{revision:{increment:1}}});
  if(claim.count!==1)throw Error("IMPROVEMENT_STALE");
  const review=await tx.technicalImprovementReview.create({data:{auditId:id,planId:row.id,basisDigest:v.basisDigest,
   closureAssetId:file.id,closureSha256:file.sha256,disposition:v.disposition,rationale:v.rationale,actor:user.username}});
  await tx.auditEvent.create({data:{auditId:id,actor:user.username,action:"SMAP_TECHNICAL_IMPROVEMENT_REVIEWED",
   details:{planId:row.id,reviewId:review.id,disposition:v.disposition,closureAssetId:file.id,
    basisDigest:v.basisDigest,revision:v.expectedRevision+1}}});
  return {reviewId:review.id,revision:v.expectedRevision+1};
 });
 return NextResponse.json({ok:true,...saved},{status:201,headers});
 }catch(e){if(e instanceof Error&&e.message==="IMPROVEMENT_STALE")return fail("Concurrent audit change; refresh");throw e}
}
