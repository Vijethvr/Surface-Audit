import {NextResponse} from "next/server";
import {Prisma} from "@prisma/client";
import {prisma} from "@/lib/db";
import {getSession} from "@/lib/local-auth";
import {requireLocalPrototype} from "@/lib/dev-api";
import {evidenceDigest} from "@/lib/evidence-vault";
import {parseDataset,computeReplay,replayDigest,replayInput,type ReplayInput} from "@/lib/measurement-replay";
import {summarizeMethodReview} from "@/lib/method-studio";
import type {SmapCriterion} from "@/lib/smap";
export const runtime="nodejs";export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
async function load(id:string){
 const audit=await prisma.audit.findUnique({where:{id},select:{id:true,title:true,status:true,revision:true,
  templateSnapshot:true,client:{select:{name:true}}}});
 if(!audit)return null;
 const template=audit.templateSnapshot as {criteria?:SmapCriterion[];methodologyId?:string}|null;
 if(!template?.methodologyId?.startsWith("standard:smap-")||!Array.isArray(template.criteria)||
 !template.criteria.length||!template.criteria.every(c=>c.source==="ORIGINAL_SMAP_INTERPRETATION"))
  return {audit,mode:null,assets:[],methods:[],replays:[]};
 const [assets,methods,replays]=await Promise.all([
  prisma.evidenceAsset.findMany({where:{auditId:id},select:{id:true,filename:true,requirementCode:true,
   mimeType:true,sha256:true,sizeBytes:true,bytes:true},take:40,orderBy:{createdAt:"asc"}}),
  prisma.methodVerificationReview.findMany({where:{auditId:id},take:100,orderBy:[{createdAt:"desc"},{id:"desc"}]}),
  prisma.measurementReplay.findMany({where:{auditId:id},take:100,orderBy:[{createdAt:"desc"},{id:"desc"}]})
 ]);
 const fileSummaries=assets.map(a=>({id:a.id,sha256:a.sha256,
  valid:a.sizeBytes===a.bytes.length&&evidenceDigest(Buffer.from(a.bytes))===a.sha256}));
 const methodSummaries=methods.map(m=>summarizeMethodReview(m,fileSummaries));
 return {audit,mode:template.criteria[0].applicability,assets,methods:methodSummaries,replays};
}
function sourceMeta(a:{id:string;filename:string;requirementCode:string;mimeType:string;sha256:string;sizeBytes:number;bytes:Uint8Array}){
 return {id:a.id,filename:a.filename,requirementCode:a.requirementCode,mimeType:a.mimeType,
  sha256:a.sha256,sizeBytes:a.sizeBytes,
  valid:a.sizeBytes===a.bytes.length&&evidenceDigest(Buffer.from(a.bytes))===a.sha256};
}
export async function GET(request:Request,ctx:{params:Promise<{id:string}>}){
 const denied=await requireLocalPrototype(request);if(denied)return denied;
 const {id}=await ctx.params;const data=await load(id);
 if(!data)return NextResponse.json({error:"Audit not found"},{status:404,headers});
 if(!data.mode)return NextResponse.json({error:"Data replay requires a frozen SMAP audit"},{status:409,headers});
 const files=data.assets.map(sourceMeta);
 const latestMethod=data.methods[0]??null;
 const replays=data.replays.map(row=>{
  const file=files.find(a=>a.id===row.assetId);
  const method=row.methodReviewId?data.methods.find(m=>m.id===row.methodReviewId):null;
  const settings=replayInput.omit({expectedRevision:true}).safeParse(row.settings);
  const stale=!file||!file.valid||file.sha256!==row.sourceSha256||
    (Boolean(row.methodReviewId)&&(!method||method.stale||method.invalid||method.sourceDigest!==row.methodSourceDigest||
      latestMethod?.id!==method.id));
  const result=row.result as object;
  const digest=settings.success?replayDigest({sourceId:row.assetId,sourceSha256:row.sourceSha256,
   input:settings.data,methodSourceDigest:row.methodSourceDigest,result:result as ReturnType<typeof computeReplay>}):"";
  return {id:row.id,assetId:row.assetId,sourceSha256:row.sourceSha256,reviewer:row.reviewer,
   createdAt:row.createdAt,methodReviewId:row.methodReviewId,settings:settings.success?settings.data:null,
   result:row.result,stale:stale||!settings.success||digest!==row.replayDigest,
   provenanceIntact:Boolean(settings.success&&digest===row.replayDigest)};
 });
 return NextResponse.json({audit:{id:data.audit.id,title:data.audit.title,client:data.audit.client.name,
  revision:data.audit.revision,status:data.audit.status},mode:data.mode,
  assets:files.filter(x=>x.mimeType==="text/plain"),methods:data.methods.map(m=>({
   id:m.id,family:m.family,stale:m.stale,invalid:m.invalid,sourceDigest:m.sourceDigest,
   measurementId:m.content?.measurementId??null,conclusion:m.content?.conclusion??null})),
  replays,version:"MDR-2026.1",limits:{assets:data.assets.length,replays:data.replays.length,
   methods:data.methods.length,truncated:data.assets.length===40||data.replays.length===100||data.methods.length===100},
  notice:"Numeric replay supports only small regular x,z or x,y,z UTF-8 CSV files and unfiltered descriptive height statistics. It does NOT calculate standardized Ra/Rq/Sa/Sq or claim measurement conformity."},{headers});
}
export async function POST(request:Request,ctx:{params:Promise<{id:string}>}){
 const denied=await requireLocalPrototype(request);if(denied)return denied;
 const {id}=await ctx.params;
 const parsed=replayInput.safeParse(await request.json().catch(()=>null));
 if(!parsed.success)return NextResponse.json({error:"Invalid numerical replay request",issues:parsed.error.flatten()},{status:400,headers});
 const v=parsed.data;const data=await load(id);
 if(!data)return NextResponse.json({error:"Audit not found"},{status:404,headers});
 if(!data.mode)return NextResponse.json({error:"Not a SMAP audit"},{status:409,headers});
 if(data.mode!==v.mode)return NextResponse.json({error:"Source profile/areal mode conflicts with the frozen SMAP scope"},{status:400,headers});
 if(data.audit.revision!==v.expectedRevision)return NextResponse.json({error:"Audit changed; refresh the original source"},{status:409,headers});
 if(data.assets.length===40||data.replays.length===100||data.methods.length===100)
  return NextResponse.json({error:"Source or history limit reached; complete history is required"},{status:409,headers});
 const asset=data.assets.find(a=>a.id===v.assetId);
 if(!asset||asset.mimeType!=="text/plain")return NextResponse.json({error:"Choose an original UTF-8 TXT source from this audit"},{status:400,headers});
 if(asset.sizeBytes!==asset.bytes.length||evidenceDigest(Buffer.from(asset.bytes))!==asset.sha256)
  return NextResponse.json({error:"Original source integrity mismatch"},{status:409,headers});
 const method=v.methodReviewId?data.methods.find(m=>m.id===v.methodReviewId):null;
 if(v.methodReviewId&&(!method||method.stale||method.invalid||data.methods[0]?.id!==method.id))
  return NextResponse.json({error:"Method review is missing, invalid, superseded or stale"},{status:409,headers});
 let result:ReturnType<typeof computeReplay>;
 try{result=computeReplay(parseDataset(Buffer.from(asset.bytes),v.mode),v)}
 catch(e){return NextResponse.json({error:e instanceof Error?e.message:"Unable to parse source dataset"},{status:422,headers})}
 const {expectedRevision,...settings}=v;
 const methodSourceDigest=method?.sourceDigest??null;
 const digest=replayDigest({sourceId:asset.id,sourceSha256:asset.sha256,input:settings,methodSourceDigest,result});
 const actor=(await getSession(request))!.username;
 try{
  const saved=await prisma.$transaction(async tx=>{
   const claimed=await tx.audit.updateMany({where:{id,revision:expectedRevision,status:{not:"COMPLETED"}},
    data:{revision:{increment:1}}});
   if(claimed.count!==1)throw Error("REPLAY_STALE");
   const row=await tx.measurementReplay.create({data:{auditId:id,assetId:asset.id,sourceSha256:asset.sha256,
    replayDigest:digest,methodReviewId:v.methodReviewId,methodSourceDigest,
    settings:settings as Prisma.InputJsonValue,result:result as unknown as Prisma.InputJsonValue,reviewer:actor}});
   await tx.auditEvent.create({data:{auditId:id,actor,action:"MEASUREMENT_DATA_REPLAYED",
    details:{replayId:row.id,sourceId:asset.id,sourceSha256:asset.sha256,
     mode:v.mode,processing:v.processing,points:result.count,
     methodReviewId:v.methodReviewId,replayDigest:digest,revision:expectedRevision+1}}});
   return {id:row.id,revision:expectedRevision+1};
  });
  return NextResponse.json({ok:true,...saved,replayDigest:digest,result},{status:201,headers});
 }catch(e){
  if(e instanceof Error&&e.message==="REPLAY_STALE")
   return NextResponse.json({error:"Audit changed during processing; refresh and repeat the replay"},{status:409,headers});
  throw e;
 }
}
