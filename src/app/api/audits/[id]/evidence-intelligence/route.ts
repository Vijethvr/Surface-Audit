import {NextResponse} from "next/server";
import {prisma} from "@/lib/db";
import {requireLocalPrototype} from "@/lib/dev-api";
import {getSession} from "@/lib/local-auth";
import {defaultRequirements} from "@/lib/audit-report";
import {evidenceMatrix,reviewSchema} from "@/lib/evidence-intelligence";
import {transcript} from "@/lib/procedure-dialogue";
import {digestProcedure} from "@/lib/procedure-intelligence";
export const runtime="nodejs";export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
async function readContext(id:string){
 const audit=await prisma.audit.findUnique({where:{id},select:{id:true,title:true,status:true,revision:true,templateSnapshot:true,
  client:{select:{name:true}},record:{select:{content:true}},
  dialogue:{include:{turns:{orderBy:{sequence:"asc"},take:30}}}}});
 if(!audit)return null;
 const template=audit.templateSnapshot as {criteria?:Array<{code:string;text:string}>}|null;
 const requirements=Array.isArray(template?.criteria)?template.criteria:defaultRequirements.map(r=>({...r}));
 return {audit,requirements:requirements.filter(r=>typeof r.code==="string"&&typeof r.text==="string").slice(0,100)};
}
export async function GET(request:Request,ctx:{params:Promise<{id:string}>}){
 const denied=await requireLocalPrototype(request);if(denied)return denied;
 const {id}=await ctx.params;
 const ctxData=await readContext(id);if(!ctxData)return NextResponse.json({error:"Audit not found"},{status:404,headers});
 const {audit,requirements}=ctxData;
 const [assets,references,reviews]=await Promise.all([
  prisma.evidenceAsset.findMany({where:{auditId:id},select:{id:true,requirementCode:true,filename:true,
   mimeType:true,sha256:true,sizeBytes:true,bytes:true},take:40,orderBy:{createdAt:"asc"}}),
  prisma.evidenceReference.findMany({where:{auditId:id},select:{id:true,requirementCode:true,reference:true,description:true},
   take:500,orderBy:{createdAt:"asc"}}),
  prisma.evidenceReview.findMany({where:{auditId:id},select:{id:true,assetId:true,requirementCode:true,
   assetSha256:true,procedureSha256:true,disposition:true,rationale:true,reviewedBy:true,createdAt:true},
   take:1000,orderBy:{createdAt:"desc"}})
 ]);
 const content=(audit.record?.content??{}) as {answers?:Record<string,{answer?:string;comment?:string;reference?:string}>};
 const matrix=evidenceMatrix({requirements,turns:audit.dialogue?.turns??[],assets:assets.map(a=>({...a,bytes:Buffer.from(a.bytes)})),
  references,reviews,answers:content.answers??{}});
 return NextResponse.json({audit:{id:audit.id,title:audit.title,client:audit.client.name,status:audit.status,
  revision:audit.revision},...matrix,
  scope:{assets:assets.length,references:references.length,reviews:reviews.length,reviewLimitReached:reviews.length===1000}}, {headers});
}
export async function POST(request:Request,ctx:{params:Promise<{id:string}>}){
 const denied=await requireLocalPrototype(request);if(denied)return denied;
 const {id}=await ctx.params;
 const parsed=reviewSchema.safeParse(await request.json().catch(()=>null));
 if(!parsed.success)return NextResponse.json({error:"Invalid evidence assessment",issues:parsed.error.flatten()},{status:400,headers});
 const v=parsed.data;
 const ctxData=await readContext(id);if(!ctxData)return NextResponse.json({error:"Audit not found"},{status:404,headers});
 if(!ctxData.requirements.some(x=>x.code===v.requirementCode))
  return NextResponse.json({error:"Requirement not in frozen audit checklist"},{status:400,headers});
 const actor=(await getSession(request))!.username;
 try{
  const result=await prisma.$transaction(async tx=>{
   const claimed=await tx.audit.updateMany({where:{id,revision:v.expectedRevision,status:{not:"COMPLETED"}},
    data:{revision:{increment:1}}});
   if(claimed.count!==1)throw Error("EVIDENCE_STALE");
   const asset=await tx.evidenceAsset.findFirst({where:{auditId:id,id:v.assetId,requirementCode:v.requirementCode},
    select:{sha256:true}});
   if(!asset||asset.sha256!==v.assetSha256)throw Error("EVIDENCE_CHANGED");
   const dialogue=await tx.procedureDialogue.findUnique({where:{auditId:id},
    include:{turns:{select:{text:true},orderBy:{sequence:"asc"}}}});
   if(digestProcedure(transcript(dialogue?.turns??[]))!==v.procedureSha256)throw Error("EVIDENCE_CHANGED");
   const review=await tx.evidenceReview.create({data:{auditId:id,assetId:v.assetId,requirementCode:v.requirementCode,
    assetSha256:v.assetSha256,procedureSha256:v.procedureSha256,
    disposition:v.disposition,rationale:v.rationale,reviewedBy:actor}});
   await tx.auditEvent.create({data:{auditId:id,actor,action:"EVIDENCE_INTELLIGENCE_REVIEWED",
    details:{reviewId:review.id,assetId:v.assetId,requirementCode:v.requirementCode,
     assetSha256:v.assetSha256,procedureSha256:v.procedureSha256,
     disposition:v.disposition,revision:v.expectedRevision+1}}});
   return {id:review.id,revision:v.expectedRevision+1};
  });
  return NextResponse.json({ok:true,...result},{status:201,headers});
 }catch(error){
  if(error instanceof Error&&error.message==="EVIDENCE_STALE")
   return NextResponse.json({error:"Audit changed while reviewing; refresh the evidence matrix before saving"},{status:409,headers});
  if(error instanceof Error&&error.message==="EVIDENCE_CHANGED")
   return NextResponse.json({error:"Document hash or procedure transcript changed; refresh and review again"},{status:409,headers});
  throw error;
 }
}
