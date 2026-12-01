import {NextResponse} from "next/server";
import {Prisma} from "@prisma/client";
import {prisma} from "@/lib/db";
import {getSession} from "@/lib/local-auth";
import {requireLocalPrototype} from "@/lib/dev-api";
import {methodFamilies,methodInput,methodDigest,methodScope,summarizeMethodReview,uncertaintyWorksheet,type MethodFamily} from "@/lib/method-studio";
import {evidenceDigest} from "@/lib/evidence-vault";
import type {SmapCriterion} from "@/lib/smap";
export const runtime="nodejs";export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
async function load(id:string){
 const audit=await prisma.audit.findUnique({where:{id},select:{id:true,title:true,status:true,revision:true,templateSnapshot:true,
  client:{select:{name:true}}}});
 if(!audit)return null;
 const template=audit.templateSnapshot as {criteria?:SmapCriterion[];methodologyId?:string;revision?:string}|null;
 if(!template?.methodologyId?.startsWith("standard:smap-")||!Array.isArray(template.criteria)||
 !template.criteria.length||!template.criteria.every(c=>c.source==="ORIGINAL_SMAP_INTERPRETATION"))
 return {audit,mode:null,assets:[],reviews:[]};
 const mode=template.criteria[0].applicability;
 const [assets,reviews]=await Promise.all([
  prisma.evidenceAsset.findMany({where:{auditId:id},select:{id:true,filename:true,requirementCode:true,
   sizeBytes:true,sha256:true,bytes:true},orderBy:{createdAt:"asc"},take:40}),
  prisma.methodVerificationReview.findMany({where:{auditId:id},orderBy:[{createdAt:"desc"},{id:"desc"}],take:100})
 ]);
 return {audit,mode,assets:assets.map(a=>({
   id:a.id,filename:a.filename,requirementCode:a.requirementCode,sha256:a.sha256,
   valid:a.bytes.length===a.sizeBytes&&evidenceDigest(Buffer.from(a.bytes))===a.sha256
  })),reviews};
}
export async function GET(request:Request,ctx:{params:Promise<{id:string}>}){
 const denied=await requireLocalPrototype(request);if(denied)return denied;
 const {id}=await ctx.params;const data=await load(id);
 if(!data)return NextResponse.json({error:"Audit not found"},{status:404,headers});
 if(!data.mode)return NextResponse.json({error:"Method Studio requires a frozen SMAP audit"},{status:409,headers});
 const families=Object.entries(methodFamilies).filter(([key])=>methodScope(data.mode!,key as MethodFamily))
  .map(([key,v])=>({key,...v,checks:v.checks.map(([code,title,evidence,verify])=>({code,title,evidence,verify}))}));
 const reviews=data.reviews.map(r=>summarizeMethodReview(r,data.assets));
 return NextResponse.json({audit:{id:data.audit.id,title:data.audit.title,client:data.audit.client.name,
  revision:data.audit.revision,status:data.audit.status},mode:data.mode,
  families,assets:data.assets,revision:"MVS-2026.1",reviews,
  notice:"Original method-specific technical prompts. Uncertainty is the uncorrelated linearized RSS special case only. Review instrument data and licensed technical references; no automatic measurement conformity is inferred."},{headers});
}
export async function POST(request:Request,ctx:{params:Promise<{id:string}>}){
 const denied=await requireLocalPrototype(request);if(denied)return denied;
 const {id}=await ctx.params;
 const parsed=methodInput.safeParse(await request.json().catch(()=>null));
 if(!parsed.success)return NextResponse.json({error:"Invalid method-verification worksheet",issues:parsed.error.flatten()},{status:400,headers});
 const v=parsed.data;const data=await load(id);
 if(!data)return NextResponse.json({error:"Audit not found"},{status:404,headers});
 if(!data.mode)return NextResponse.json({error:"Not a SMAP audit"},{status:409,headers});
 if(!methodScope(data.mode,v.family))
  return NextResponse.json({error:"Instrument family is incompatible with the frozen SMAP measurement mode"},{status:400,headers});
 if(v.expectedRevision!==data.audit.revision)return NextResponse.json({error:"Audit changed; refresh method worksheet"},{status:409,headers});
 if(!v.sourceFileIds.length||new Set(v.sourceFileIds).size!==v.sourceFileIds.length)
  return NextResponse.json({error:"At least one unique original source file is required"},{status:400,headers});
 const selected=data.assets.filter(a=>v.sourceFileIds.includes(a.id));
 if(selected.length!==v.sourceFileIds.length||selected.some(a=>!a.valid))
  return NextResponse.json({error:"Selected original evidence is missing or fails SHA-256 integrity"},{status:409,headers});
 if(data.assets.length===40||data.reviews.length===100)
  return NextResponse.json({error:"Source/history limits reached; cannot safely save a complete method review"},{status:409,headers});
 const worksheet=uncertaintyWorksheet(v.uncertainty);
 const {expectedRevision,...content}=v;
 const sourceDigest=methodDigest({family:v.family,content,
  assetDigests:selected.map(a=>({id:a.id,sha256:a.sha256,valid:a.valid})).sort((a,b)=>a.id.localeCompare(b.id))});
 const actor=(await getSession(request))!.username;
 try{
  const result=await prisma.$transaction(async tx=>{
   const claimed=await tx.audit.updateMany({where:{id,revision:expectedRevision,status:{not:"COMPLETED"}},
    data:{revision:{increment:1}}});
   if(claimed.count!==1)throw Error("METHOD_STALE");
   const row=await tx.methodVerificationReview.create({data:{
    auditId:id,family:v.family,sourceDigest,content:content as Prisma.InputJsonValue,actor
   }});
   await tx.auditEvent.create({data:{auditId:id,actor,action:"METHOD_VERIFICATION_REVIEWED",
    details:{methodReviewId:row.id,family:v.family,sourceDigest,
     sourceFileIds:v.sourceFileIds,conclusion:v.conclusion,revision:expectedRevision+1}}});
   return {id:row.id,revision:expectedRevision+1};
  });
  return NextResponse.json({ok:true,...result,sourceDigest,worksheet},{status:201,headers});
 }catch(e){
  if(e instanceof Error&&e.message==="METHOD_STALE")
   return NextResponse.json({error:"Audit revision changed; refresh and repeat the method review"},{status:409,headers});
  throw e;
 }
}
