import {NextResponse} from "next/server";
import {prisma} from "@/lib/db";
import {requireLocalPrototype} from "@/lib/dev-api";
import {getSession} from "@/lib/local-auth";
import {defaultRequirements} from "@/lib/audit-report";
import {loadSufficiency} from "@/lib/technical-sufficiency";
import {orchestrate} from "@/lib/audit-orchestration";
import {engineeringReview} from "@/lib/engineering-review";
import {loadImprovement} from "@/lib/technical-improvement";
import {parseManifest} from "@/lib/workflow-assurance";
import {evidenceDigest} from "@/lib/evidence-vault";
import {MAX_TURNS,MAX_TRANSCRIPT,transcript} from "@/lib/procedure-dialogue";
import type {Requirement} from "@/lib/procedure-intelligence";
import type {Prisma} from "@prisma/client";
import {z} from "zod";
export const runtime="nodejs";export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
const fail=(error:string,status=409)=>NextResponse.json({error},{status,headers});
const input=z.discriminatedUnion("kind",[
 z.object({kind:z.literal("NARRATIVE"),expectedRevision:z.number().int().nonnegative(),text:z.string().trim().min(12).max(1800),requirementCode:z.string().max(30).nullable()}).strict(),
 z.object({kind:z.literal("ACCEPT_DRAFT"),expectedRevision:z.number().int().nonnegative(),requirementCode:z.string().min(1).max(30),sourceTurnId:z.string().min(1).max(100),suggestionDigest:z.string().regex(/^[a-f0-9]{64}$/)}).strict()
]);
async function load(id:string){
 const audit=await prisma.audit.findUnique({where:{id},select:{id:true,title:true,status:true,revision:true,templateSnapshot:true,
 record:{select:{content:true}},dialogue:{include:{turns:{orderBy:{sequence:"asc"},take:MAX_TURNS+1}}}}});
 if(!audit)return null;
 const template=audit.templateSnapshot as {criteria?:Requirement[];methodologyId?:string}|null;
 const requirements:Requirement[]=Array.isArray(template?.criteria)?template.criteria.map(x=>({...x})):defaultRequirements.map(x=>({...x}));
 const raw=(audit.record?.content??{}) as {answers?:Record<string,{answer?:string;comment?:string;reference?:string}>;summary?:string;reviewer?:string};
 const turns=audit.dialogue?.turns??[];
 const suff=await loadSufficiency(id);
 const board=orchestrate(turns,requirements,raw.answers??{},suff?.board?.rows??[]);
 return {audit,requirements,raw,turns,board,technicalHistoryTruncated:Boolean(suff?.limits?.hasTruncatedHistory),truncated:turns.length>MAX_TURNS||requirements.length>100};
}
export async function GET(request:Request,ctx:{params:Promise<{id:string}>}){
 const denied=await requireLocalPrototype(request);if(denied)return denied;
 const {id}=await ctx.params;const data=await load(id);if(!data)return fail("Audit not found",404);
 if(data.truncated)return fail("Narrative history exceeds supported bounds.");
 const {audit,turns,board}=data;
 const template=audit.templateSnapshot as {methodologyId?:string}|null;
 const mode=template?.methodologyId==="standard:smap-profile"?"PROFILE":template?.methodologyId==="standard:smap-areal"?"AREAL":null;
 let engineering:null|ReturnType<typeof engineeringReview>=null;
 if(mode){
  const improvement=await loadImprovement(id);
  const current=improvement?.valid?improvement.projected.current:null;
  let manifest=null;
  if(current&&!current.stale){
   const file=await prisma.evidenceAsset.findFirst({where:{id:current.manifestAssetId,auditId:id},select:{bytes:true,mimeType:true,sha256:true,sizeBytes:true}});
   if(file&&file.mimeType==="text/plain"&&file.bytes.length===file.sizeBytes&&evidenceDigest(file.bytes)===file.sha256){try{manifest=parseManifest(file.bytes)}catch{/* suppress unsupported manifest rather than invent context */}}
  }
  engineering=engineeringReview({mode,rows:board.rows,manifest,interview:improvement?.valid?improvement.projected:null,plans:improvement?.valid?improvement.rows:[],truncated:data.technicalHistoryTruncated||Boolean(improvement?.valid&&improvement.truncated)});
  const latest=await prisma.audit.findUnique({where:{id},select:{revision:true}});
  if(latest?.revision!==audit.revision)return fail("Audit changed during engineering projection; reload.");
 }
 return NextResponse.json({audit:{id:audit.id,title:audit.title,status:audit.status,revision:audit.revision},turns,...board,engineering,
  limits:{maxTurns:MAX_TURNS,maxCharacters:MAX_TRANSCRIPT,usedCharacters:transcript(turns).length}},{headers});
}
export async function POST(request:Request,ctx:{params:Promise<{id:string}>}){
 const denied=await requireLocalPrototype(request);if(denied)return denied;
 const {id}=await ctx.params;const parsed=input.safeParse(await request.json().catch(()=>null));
 if(!parsed.success)return fail("Invalid orchestration input",400);
 const v=parsed.data;const data=await load(id);if(!data)return fail("Audit not found",404);
 if(data.truncated||data.audit.status==="COMPLETED"||data.audit.revision!==v.expectedRevision)return fail("Audit changed, sealed, or history limit reached; reload.");
 if(v.requirementCode&&!data.requirements.some(r=>r.code===v.requirementCode))return fail("Requirement not in frozen audit",400);
 const row=v.kind==="ACCEPT_DRAFT"?data.board.rows.find(r=>r.code===v.requirementCode):null;
 if(v.kind==="ACCEPT_DRAFT"&&(!row?.draftEligible||row.suggestion?.turnId!==v.sourceTurnId||row.suggestion.digest!==v.suggestionDigest))
  return fail("Suggestion is stale, unsupported or would overwrite an existing assessment.");
 if(v.kind==="NARRATIVE"&&(data.turns.length>=MAX_TURNS||transcript([...data.turns,{text:v.text}]).length>MAX_TRANSCRIPT))return fail("Narrative limit reached.");
 const actor=(await getSession(request))!.username;
 try{
 const result=await prisma.$transaction(async tx=>{
  const claim=await tx.audit.updateMany({where:{id,revision:v.expectedRevision,status:{not:"COMPLETED"}},data:{revision:{increment:1}}});
  if(claim.count!==1)throw Error("ORCHESTRATION_STALE");
  if(v.kind==="NARRATIVE"){
   const dialogue=await tx.procedureDialogue.upsert({where:{auditId:id},create:{auditId:id,revision:0},update:{}});
   const turn=await tx.procedureDialogueTurn.create({data:{dialogueId:dialogue.id,sequence:data.turns.length+1,kind:v.requirementCode?"CLARIFICATION":"PROCEDURE",
    requirementCode:v.requirementCode,text:v.text,author:actor}});
   await tx.procedureDialogue.update({where:{id:dialogue.id},data:{revision:{increment:1}}});
   await tx.auditEvent.create({data:{auditId:id,actor,action:"PROCEDURE_DIALOGUE_TURN_ADDED",details:{turnId:turn.id,sequence:turn.sequence,requirementCode:v.requirementCode,revision:v.expectedRevision+1}}});
   return {turnId:turn.id,revision:v.expectedRevision+1};
  }
  const current=await tx.auditRecord.findUnique({where:{auditId:id}});
  const raw=(current?.content??{}) as typeof data.raw;
  const old=raw.answers?.[v.requirementCode];
  if(old?.comment?.trim()||old?.reference?.trim()||(old?.answer&&old.answer!=="Not assessed"))throw Error("ORCHESTRATION_STALE");
  const suggestion=row!.suggestion!;
  const comment="Operator narrative (unverified) · turn "+suggestion.turnId+": "+suggestion.excerpt;
  const content={...raw,answers:{...raw.answers,[v.requirementCode]:{answer:"Not assessed",comment,reference:""}},summary:raw.summary??"",reviewer:raw.reviewer??""};
  await tx.auditRecord.upsert({where:{auditId:id},create:{auditId:id,preparedBy:actor,content:content as Prisma.InputJsonValue},update:{preparedBy:actor,content:content as Prisma.InputJsonValue}});
  await tx.auditEvent.create({data:{auditId:id,actor,action:"ORCHESTRATION_DRAFT_ACCEPTED",details:{requirementCode:v.requirementCode,sourceTurnId:suggestion.turnId,sourceDigest:suggestion.digest,revision:v.expectedRevision+1}}});
  return {requirementCode:v.requirementCode,revision:v.expectedRevision+1};
 });
 return NextResponse.json({ok:true,...result},{status:201,headers});
 }catch(e){if(e instanceof Error&&e.message==="ORCHESTRATION_STALE")return fail("Concurrent audit change; refresh.");throw e}
}
