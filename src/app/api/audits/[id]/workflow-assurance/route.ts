import {NextResponse} from "next/server";
import {Prisma} from "@prisma/client";
import {prisma} from "@/lib/db";
import {requireLocalPrototype} from "@/lib/dev-api";
import {getSession} from "@/lib/local-auth";
import {evidenceDigest} from "@/lib/evidence-vault";
import {summarizeMethodReview} from "@/lib/method-studio";
import {assessWorkflow,parseManifest,workflowReviewInput,workflowSourceDigest,workflowVersion,workflowKinds} from "@/lib/workflow-assurance";
import type {SmapCriterion} from "@/lib/smap";
export const runtime="nodejs";export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
async function load(id:string){
 const audit=await prisma.audit.findUnique({where:{id},select:{id:true,title:true,status:true,revision:true,templateSnapshot:true,
  client:{select:{name:true}}}});
 if(!audit)return null;
 const template=audit.templateSnapshot as {criteria?:SmapCriterion[];methodologyId?:string}|null;
 if(!template?.methodologyId?.startsWith("standard:smap-")||!Array.isArray(template.criteria)||
 !template.criteria.length||!template.criteria.every(c=>c.source==="ORIGINAL_SMAP_INTERPRETATION"))
 return {audit,mode:null,assets:[],reviews:[],methods:[],decisions:[],criteria:[]};
 const [assets,reviews,methods,decisions]=await Promise.all([
  prisma.evidenceAsset.findMany({where:{auditId:id},select:{id:true,filename:true,requirementCode:true,mimeType:true,sha256:true,
   sizeBytes:true,bytes:true},take:40,orderBy:{createdAt:"asc"}}),
  prisma.workflowAssuranceReview.findMany({where:{auditId:id},take:100,orderBy:[{createdAt:"desc"},{id:"desc"}]}),
  prisma.methodVerificationReview.findMany({where:{auditId:id},take:100,orderBy:[{createdAt:"desc"},{id:"desc"}]}),
  prisma.auditStandardDecision.findMany({where:{auditId:id},take:500,orderBy:[{createdAt:"desc"},{id:"desc"}]})
 ]);
 return {audit,mode:template.criteria[0].applicability,criteria:template.criteria,assets,reviews,methods,decisions};
}
type Loaded=NonNullable<Awaited<ReturnType<typeof load>>>;
function fileInfo(a:Loaded["assets"][number]){
 const valid=a.sizeBytes===a.bytes.length&&evidenceDigest(Buffer.from(a.bytes))===a.sha256;
 return {id:a.id,filename:a.filename,requirementCode:a.requirementCode,mimeType:a.mimeType,
  sha256:a.sha256,sizeBytes:a.sizeBytes,valid};
}
function governing(data:Loaded){
 const newest=new Map<string,(typeof data.decisions)[number]>();
 for(const d of data.decisions)if(!newest.has(d.standardId))newest.set(d.standardId,d);
 return [...newest.values()].map(d=>({standardId:d.standardId,id:d.id,
  designation:d.designation,disposition:d.disposition})).sort((a,b)=>a.standardId.localeCompare(b.standardId));
}
function currentMethod(data:Loaded){
 const files=data.assets.map(a=>({id:a.id,sha256:a.sha256,
  valid:a.sizeBytes===a.bytes.length&&evidenceDigest(Buffer.from(a.bytes))===a.sha256}));
 return data.methods.length?summarizeMethodReview(data.methods[0],files):null;
}
function basis(data:Loaded,manifestId:string,reportId:string){
 const source=data.assets.find(a=>a.id===manifestId);
 const report=data.assets.find(a=>a.id===reportId);
 if(!source||!report||source.id===report.id||source.mimeType!=="text/plain")throw Error("Select separate manifest TXT and source report records belonging to this audit");
 const manifestMeta=fileInfo(source),reportMeta=fileInfo(report);
 if(!manifestMeta.valid||!reportMeta.valid)throw Error("A source fails SHA-256 or byte-length integrity");
 const manifest=parseManifest(Buffer.from(source.bytes));
 if(manifest.mode!==data.mode)throw Error("Workflow mode differs from the frozen SMAP audit");
 const method=currentMethod(data);
 const sourceDigest=workflowSourceDigest({manifest,manifestId:source.id,manifestSha:source.sha256,
  reportId:report.id,reportSha:report.sha256,
  methodReviewId:method?.id??null,methodReviewDigest:method?.sourceDigest??null,governingDecisions:governing(data)});
 return {manifest,sourceDigest,manifestMeta,reportMeta,method};
}
export async function GET(request:Request,ctx:{params:Promise<{id:string}>}){
 const denied=await requireLocalPrototype(request);if(denied)return denied;
 const {id}=await ctx.params;const data=await load(id);
 if(!data)return NextResponse.json({error:"Audit not found"},{status:404,headers});
 if(!data.mode)return NextResponse.json({error:"Workflow Assurance requires a frozen SMAP audit"},{status:409,headers});
 const files=data.assets.map(fileInfo);
 const reviews=data.reviews.map(r=>{
  try{
   const p=basis(data,r.manifestAssetId,r.reportAssetId);
   const content=workflowReviewInput.omit({expectedRevision:true}).safeParse(r.content);
   return {id:r.id,manifestAssetId:r.manifestAssetId,reportAssetId:r.reportAssetId,
    sourceDigest:r.sourceDigest,actor:r.actor,createdAt:r.createdAt,
    stale:p.sourceDigest!==r.sourceDigest||!content.success,
    disposition:content.success?content.data.disposition:"INVALID_HISTORY",
    reviewerRationale:content.success?content.data.reviewerRationale:"",
    investigationNotes:content.success?content.data.investigationNotes:"",
    concernKinds:content.success?content.data.concernKinds:[],
    measurementId:p.manifest.measurementId,sourceApplication:p.manifest.sourceApplication,
    captureBasis:p.manifest.captureBasis,
    assessment:assessWorkflow(p.manifest)};
  }catch{
   return {id:r.id,manifestAssetId:r.manifestAssetId,reportAssetId:r.reportAssetId,sourceDigest:r.sourceDigest,
    actor:r.actor,createdAt:r.createdAt,stale:true,disposition:"SOURCE_UNAVAILABLE",reviewerRationale:"",
    investigationNotes:"Source integrity or manifest parsing failed",concernKinds:[],measurementId:null,
    sourceApplication:null,captureBasis:null,assessment:null};
  }
 });
 const selections=files.filter(f=>f.valid&&f.mimeType==="text/plain").map(f=>{
  try{const source=data.assets.find(a=>a.id===f.id)!;
   const manifest=parseManifest(Buffer.from(source.bytes));
   return {...f,manifest:{mode:manifest.mode,measurementId:manifest.measurementId,
    sourceApplication:manifest.sourceApplication,captureBasis:manifest.captureBasis,
    assessment:assessWorkflow(manifest)},suitable:manifest.mode===data.mode};
  }catch{return {...f,manifest:null,suitable:false}}
 });
 const outstanding=reviews[0]??null;
 const url=new URL(request.url);
 const manifestId=url.searchParams.get("manifestAssetId");
 const reportId=url.searchParams.get("reportAssetId");
 let preview=null;
 let previewError=null;
 if(manifestId&&reportId){
  try{
   const p=basis(data,manifestId,reportId);
   preview={manifest:p.manifest,assessment:assessWorkflow(p.manifest),
    sourceDigest:p.sourceDigest,manifestSha256:p.manifestMeta.sha256,
    reportSha256:p.reportMeta.sha256,
    methodReviewId:p.method?.id??null,
    methodReviewCurrent:p.method?(!p.method.stale&&!p.method.invalid):null};
  }catch(e){previewError=e instanceof Error?e.message:"Unable to inspect source records"}
 }
 return NextResponse.json({
  audit:{id:data.audit.id,title:data.audit.title,client:data.audit.client.name,
   status:data.audit.status,revision:data.audit.revision},mode:data.mode,
  manifestCandidates:selections,assets:files,
  methods:data.methods.map(m=>({id:m.id,family:m.family})),reviews,
  currentReview:outstanding,preview,previewError,
  workflowAreas:workflowKinds,
  standardsDecisions:governing(data),
  version:workflowVersion,
  limits:{sources:files.length,reviews:reviews.length,methods:data.methods.length,
   standards:data.decisions.length,truncated:files.length===40||reviews.length===100||data.methods.length===100||data.decisions.length===500},
  notice:"This is a human-transcribed analysis workflow audit, not a MountainsMap native document parser, certificate, or automatic verification. A locator is an evidence lead; independent inspection of the original report is required."
 },{headers});
}
export async function POST(request:Request,ctx:{params:Promise<{id:string}>}){
 const denied=await requireLocalPrototype(request);if(denied)return denied;
 const {id}=await ctx.params;
 const parsed=workflowReviewInput.safeParse(await request.json().catch(()=>null));
 if(!parsed.success)return NextResponse.json({error:"Invalid workflow review",issues:parsed.error.flatten()},{status:400,headers});
 const v=parsed.data;const data=await load(id);
 if(!data)return NextResponse.json({error:"Audit not found"},{status:404,headers});
 if(!data.mode)return NextResponse.json({error:"Not a SMAP audit"},{status:409,headers});
 if(data.audit.revision!==v.expectedRevision)return NextResponse.json({error:"Audit changed; refresh the workflow sources"},{status:409,headers});
 if(data.assets.length===40||data.reviews.length===100||data.methods.length===100||data.decisions.length===500)
  return NextResponse.json({error:"History or source limit reached; unable to safely review incomplete data"},{status:409,headers});
 let p:ReturnType<typeof basis>;
 try{p=basis(data,v.manifestAssetId,v.reportAssetId)}
 catch(e){return NextResponse.json({error:e instanceof Error?e.message:"Invalid sources"},{status:422,headers})}
 if(p.manifestMeta.sha256!==v.manifestSha256||p.reportMeta.sha256!==v.reportSha256||p.sourceDigest!==v.sourceDigest)
  return NextResponse.json({error:"Source, referenced method or standards basis changed; refresh and review again"},{status:409,headers});
 if(v.disposition==="REVIEWED_WITH_LIMITATIONS"&&v.concernKinds.length)
  return NextResponse.json({error:"Resolve selected concerns or use NEEDS_CLARIFICATION / TECHNICAL_EXCEPTION"},{status:400,headers});
 const actor=(await getSession(request))!.username;
 const {expectedRevision,...content}=v;
 try{
  const result=await prisma.$transaction(async tx=>{
   const claimed=await tx.audit.updateMany({where:{id,revision:expectedRevision,status:{not:"COMPLETED"}},
    data:{revision:{increment:1}}});
   if(claimed.count!==1)throw Error("WORKFLOW_STALE");
   const row=await tx.workflowAssuranceReview.create({data:{
    auditId:id,manifestAssetId:v.manifestAssetId,manifestSha256:v.manifestSha256,
    reportAssetId:v.reportAssetId,reportSha256:v.reportSha256,
    sourceDigest:v.sourceDigest,content:content as Prisma.InputJsonValue,actor
   }});
   await tx.auditEvent.create({data:{auditId:id,actor,action:"SMAP_WORKFLOW_ASSURANCE_REVIEWED",
    details:{reviewId:row.id,manifestAssetId:v.manifestAssetId,reportAssetId:v.reportAssetId,
     sourceDigest:v.sourceDigest,disposition:v.disposition,
     concernKinds:v.concernKinds,revision:expectedRevision+1}}});
   return {id:row.id,revision:expectedRevision+1};
  });
  return NextResponse.json({ok:true,...result},{status:201,headers});
 }catch(e){
  if(e instanceof Error&&e.message==="WORKFLOW_STALE")
   return NextResponse.json({error:"Audit changed; refresh and reconsider the workflow sources"},{status:409,headers});
  throw e;
 }
}
