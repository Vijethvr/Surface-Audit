import {NextResponse} from "next/server";
import {prisma} from "@/lib/db";
import {requireLocalPrototype} from "@/lib/dev-api";
import {defaultRequirements} from "@/lib/audit-report";
import {extractPdf,documentLeads} from "@/lib/document-intelligence";
import type {Requirement} from "@/lib/procedure-intelligence";
export const runtime="nodejs";export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
export async function GET(request:Request,ctx:{params:Promise<{id:string;assetId:string}>}){
 const denied=await requireLocalPrototype(request);if(denied)return denied;
 const {id,assetId}=await ctx.params;
 const audit=await prisma.audit.findUnique({where:{id},select:{revision:true,templateSnapshot:true}});
 const asset=await prisma.evidenceAsset.findFirst({where:{auditId:id,id:assetId},select:{id:true,filename:true,requirementCode:true,mimeType:true,sha256:true,sizeBytes:true,bytes:true}});
 if(!audit||!asset)return NextResponse.json({error:"Evidence not found"},{status:404,headers});
 const projection=await extractPdf(asset);
 const latest=await prisma.audit.findUnique({where:{id},select:{revision:true}});
 if(latest?.revision!==audit.revision)return NextResponse.json({error:"Audit changed; reload document preview."},{status:409,headers});
 const criteria=(audit.templateSnapshot as {criteria?:Requirement[]}|null)?.criteria??defaultRequirements.map(r=>({...r}));
 return NextResponse.json({revision:audit.revision,assetId,filename:asset.filename,requirementCode:asset.requirementCode,...projection,leads:documentLeads(projection.pages,criteria)},{headers});
}
