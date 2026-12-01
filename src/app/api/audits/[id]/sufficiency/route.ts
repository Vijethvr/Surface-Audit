import {NextResponse} from "next/server";
import {prisma} from "@/lib/db";
import {getSession} from "@/lib/local-auth";
import {requireLocalPrototype} from "@/lib/dev-api";
import {loadSufficiency,sufficiencyInput} from "@/lib/technical-sufficiency";
export const runtime="nodejs";export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
export async function GET(request:Request,ctx:{params:Promise<{id:string}>}){
 const denied=await requireLocalPrototype(request);if(denied)return denied;
 const {id}=await ctx.params;
 const result=await loadSufficiency(id);
 if(!result)return NextResponse.json({error:"Audit not found"},{status:404,headers});
 if(!result.board)return NextResponse.json({error:"Technical sufficiency is available only on frozen SMAP audits"},{status:409,headers});
 return NextResponse.json({audit:{id:result.audit.id,title:result.audit.title,status:result.audit.status,
  revision:result.audit.revision,client:result.audit.client.name},...result.board,limits:result.limits},{headers});
}
export async function POST(request:Request,ctx:{params:Promise<{id:string}>}){
 const denied=await requireLocalPrototype(request);if(denied)return denied;
 const {id}=await ctx.params;
 const parsed=sufficiencyInput.safeParse(await request.json().catch(()=>null));
 if(!parsed.success)return NextResponse.json({error:"Invalid sufficiency decision",issues:parsed.error.flatten()},{status:400,headers});
 const v=parsed.data;
 const result=await loadSufficiency(id);
 if(!result)return NextResponse.json({error:"Audit not found"},{status:404,headers});
 if(!result.board)return NextResponse.json({error:"Not a SMAP audit"},{status:409,headers});
 const row=result.board.rows.find(r=>r.code===v.requirementCode);
 if(!row)return NextResponse.json({error:"Requirement not in frozen SMAP audit"},{status:400,headers});
 if(result.limits?.hasTruncatedHistory)return NextResponse.json({error:"Review history exceeded safe display limits; operator decisions are blocked until complete history can be examined"},{status:409,headers});
 if(result.audit.revision!==v.expectedRevision||row.sourceDigest!==v.sourceDigest)
  return NextResponse.json({error:"The source basis has changed; reload and review before submitting"},{status:409,headers});
 if(v.state==="VERIFIED"){
  if(!v.assetId||!row.canVerify||!row.documents.some(d=>d.id===v.assetId&&d.accepted))
   return NextResponse.json({error:"Verification requires a current expert-reviewed, checksum-valid document and resolved standards basis"},{status:409,headers});
 }else if(v.assetId&&!row.documents.some(d=>d.id===v.assetId))
  return NextResponse.json({error:"Evidence does not belong to this audit requirement"},{status:400,headers});
 const actor=(await getSession(request))!.username;
 try{
  const saved=await prisma.$transaction(async tx=>{
   const claimed=await tx.audit.updateMany({where:{id,revision:v.expectedRevision,status:{not:"COMPLETED"}},
    data:{revision:{increment:1}}});
   if(claimed.count!==1)throw Error("SUFFICIENCY_STALE");
   const review=await tx.technicalSufficiencyReview.create({data:{
    auditId:id,requirementCode:v.requirementCode,state:v.state,assetId:v.assetId,
    sourceDigest:v.sourceDigest,rationale:v.rationale,verificationPerformed:v.verificationPerformed,actor}});
   await tx.auditEvent.create({data:{auditId:id,actor,action:"SMAP_TECHNICAL_SUFFICIENCY_REVIEWED",
    details:{reviewId:review.id,requirementCode:v.requirementCode,state:v.state,
     assetId:v.assetId,sourceDigest:v.sourceDigest,revision:v.expectedRevision+1}}});
   return {id:review.id,revision:v.expectedRevision+1};
  });
  return NextResponse.json({ok:true,...saved},{status:201,headers});
 }catch(e){
  if(e instanceof Error&&e.message==="SUFFICIENCY_STALE")
   return NextResponse.json({error:"Audit changed; review the new technical evidence basis before saving"},{status:409,headers});
  throw e;
 }
}
