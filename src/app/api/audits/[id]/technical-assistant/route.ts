import {NextResponse} from "next/server";
import {prisma} from "@/lib/db";
import {requireLocalPrototype} from "@/lib/dev-api";
import {getSession,canEdit} from "@/lib/local-auth";
import {defaultRequirements} from "@/lib/audit-report";
import {extractPdf} from "@/lib/document-intelligence";
import {textSource} from "@/lib/evidence-intelligence";
import {assistantVersion,configured,requestSchema,hashText,sourceBasis,analyzeSelected,type Source,type Criterion} from "@/lib/technical-assistant-ai";
export const runtime="nodejs";export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
const fail=(error:string,status=409)=>NextResponse.json({error},{status,headers});
const maxChars=24000;
async function context(id:string,pdfAssetId?:string){
 const audit=await prisma.audit.findUnique({where:{id},select:{id:true,revision:true,status:true,templateSnapshot:true,
 dialogue:{include:{turns:{orderBy:{sequence:"asc"},take:31}}}}});
 if(!audit)return null;
 const template=audit.templateSnapshot as {criteria?:Criterion[]}|null;
 const criteria:Criterion[]=Array.isArray(template?.criteria)?template.criteria:defaultRequirements.map(r=>({...r}));
 const assets=await prisma.evidenceAsset.findMany({where:{auditId:id},select:{id:true,filename:true,requirementCode:true,mimeType:true,sha256:true,sizeBytes:true,bytes:true},orderBy:{createdAt:"asc"},take:41});
 const turns=audit.dialogue?.turns??[];
 const sources:Array<Source&{label:string;truncated:boolean}>=turns.map(t=>({id:"note:"+t.id,kind:"NARRATIVE",label:"Procedure note "+t.sequence,text:t.text,sha256:hashText(t.text),requirementCode:t.requirementCode,truncated:false}));
 const excluded:Array<{id:string;label:string;reason:string}>=[];
 const pdfOptions=assets.filter(a=>a.mimeType==="application/pdf").map(a=>({id:a.id,label:a.filename}));
 for(const a of assets){
  if(a.mimeType==="application/pdf"&&a.id===pdfAssetId){
   const doc=await extractPdf(a);
   if(doc.state!=="EXTRACTED"){excluded.push({id:a.id,label:a.filename,reason:doc.reason});continue}
   for(const p of doc.pages.filter(p=>p.text.trim().length>=12))sources.push({id:"pdf:"+a.id+":"+p.page,kind:"PDF_PAGE",label:a.filename+" · physical page "+p.page,text:p.text,sha256:hashText(JSON.stringify([a.sha256,p.page,p.sha256,doc.version])),requirementCode:a.requirementCode,truncated:p.truncated,originalSha256:a.sha256,page:p.page});
   if(doc.partial)excluded.push({id:a.id,label:a.filename,reason:"Partial extraction; omitted, empty or truncated pages require manual review."});
   continue;
  }
  const decoded=textSource(a);
  if(!decoded.integrity||!decoded.readable||decoded.text.trim().length<12){excluded.push({id:a.id,label:a.filename,reason:decoded.reason});continue}
  sources.push({id:"file:"+a.id,kind:"TEXT_EVIDENCE",label:a.filename,text:decoded.text,sha256:a.sha256,requirementCode:a.requirementCode,truncated:decoded.text.length===12000});
 }
 return {audit,criteria:criteria.map(c=>({code:c.code,text:c.text,phase:c.phase,expectedEvidence:c.expectedEvidence,verificationMethod:c.verificationMethod})),sources,excluded,pdfOptions,truncated:turns.length>30||assets.length>40||criteria.length>100};
}
export async function GET(request:Request,ctx:{params:Promise<{id:string}>}){
 const denied=await requireLocalPrototype(request);if(denied)return denied;
 const {id}=await ctx.params;const pdfAssetId=new URL(request.url).searchParams.get("pdfAssetId")??undefined;const data=await context(id,pdfAssetId);if(!data)return fail("Audit not found",404);
 if(pdfAssetId&&!data.pdfOptions.some(a=>a.id===pdfAssetId))return fail("PDF not in audit",404);
 if(data.truncated)return fail("Source history exceeds supported bounds.");
 const latest=await prisma.audit.findUnique({where:{id},select:{revision:true}});
 if(latest?.revision!==data.audit.revision)return fail("Audit changed; reload.");
 const user=await getSession(request);
 return NextResponse.json({version:assistantVersion,enabled:configured(),canAnalyze:Boolean(user&&canEdit(user.role)&&data.audit.status!=="COMPLETED"),
 revision:data.audit.revision,criteria:data.criteria,sources:data.sources,excluded:data.excluded,pdfOptions:data.pdfOptions,
 limits:{maxSources:8,maxRequirements:12,maxCharacters:maxChars},notice:"Local preview only. Nothing is sent to the model until you explicitly authorize the selected text and criteria. No PDF/image bytes or client metadata are sent."},{headers});
}
export async function POST(request:Request,ctx:{params:Promise<{id:string}>}){
 const denied=await requireLocalPrototype(request);if(denied)return denied;
 const parsed=requestSchema.safeParse(await request.json().catch(()=>null));
 if(!parsed.success)return fail("Invalid analysis selection",400);
 const v=parsed.data;
 if(!v.allowExternal)return fail("Explicit consent is required before external analysis.",403);
 const {id}=await ctx.params;const data=await context(id,v.pdfAssetId);if(!data)return fail("Audit not found",404);
 if(v.pdfAssetId&&!data.pdfOptions.some(a=>a.id===v.pdfAssetId))return fail("PDF not in audit",404);
 if(data.truncated||data.audit.status==="COMPLETED"||data.audit.revision!==v.expectedRevision)return fail("Audit changed, sealed, or source limit exceeded; reload.");
 if(new Set(v.requirementCodes).size!==v.requirementCodes.length||new Set(v.sourceIds).size!==v.sourceIds.length)return fail("Duplicate selection",400);
 const criteria=data.criteria.filter(c=>v.requirementCodes.includes(c.code));
 const sources=data.sources.filter(s=>v.sourceIds.includes(s.id)).map(({label:_,truncated:__,...s})=>s);
 if(criteria.length!==v.requirementCodes.length||sources.length!==v.sourceIds.length)return fail("Unknown or unavailable selected source or criterion",400);
 if(sources.reduce((sum,s)=>sum+s.text.length,0)>maxChars)return fail("Selected text exceeds 24,000 characters",400);
 if(Object.keys(v.expectedBasis).length!==sources.length||sources.some(s=>v.expectedBasis[s.id]!==s.sha256))return fail("Selected source differs from preview; reload.");
 const basis=sourceBasis(criteria,sources);
 const before=await prisma.audit.findUnique({where:{id},select:{revision:true}});
 if(before?.revision!==v.expectedRevision)return fail("Audit changed before analysis; reload.");
 if(!configured())return fail("External assistant is disabled; local guide remains available.",503);
 let suggestions:Awaited<ReturnType<typeof analyzeSelected>>;
 try{suggestions=await analyzeSelected(criteria,sources)}catch{return fail("External analysis failed or returned invalid output. No suggestions applied.",502)}
 const after=await context(id,v.pdfAssetId);
 if(!after||after.truncated||after.audit.revision!==v.expectedRevision||after.audit.status==="COMPLETED")return fail("Audit changed during analysis; discard result and reload.");
 const afterCriteria=after.criteria.filter(c=>v.requirementCodes.includes(c.code));
 const afterSources=after.sources.filter(s=>v.sourceIds.includes(s.id)).map(({label:_,truncated:__,...s})=>s);
 if(sourceBasis(afterCriteria,afterSources)!==basis)return fail("Source basis changed during analysis; discard result.");
 return NextResponse.json({version:assistantVersion,mode:"model",revision:v.expectedRevision,basis,suggestions,notice:"Unverified model-generated hypotheses. Exact quotation checks establish source membership only, not the correctness of interpretation. Nothing was written to the audit."},{headers});
}
