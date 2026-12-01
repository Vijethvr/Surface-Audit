import {NextResponse} from "next/server";
import {z} from "zod";
import {prisma} from "@/lib/db";
import {requireLocalPrototype} from "@/lib/dev-api";
import {getSession} from "@/lib/local-auth";
import {smapPhases,smapStandards,smapVersion,type SmapCriterion} from "@/lib/smap";
export const runtime="nodejs";export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
const decisionInput=z.object({
 expectedRevision:z.number().int().nonnegative(),
 standardId:z.string().min(3).max(60),
 disposition:z.enum(["APPLICABLE","NOT_APPLICABLE","CONTRACTUAL_OVERRIDE"]),
 designation:z.string().trim().min(5).max(150),
 governingDocument:z.string().trim().min(5).max(500),
 rationale:z.string().trim().min(15).max(2000)
}).strict();
async function load(id:string){
 const audit=await prisma.audit.findUnique({where:{id},select:{id:true,title:true,status:true,revision:true,
  templateSnapshot:true,record:{select:{content:true}},client:{select:{name:true}}}});
 if(!audit)return null;
 const template=audit.templateSnapshot as {criteria?:SmapCriterion[];title?:string;revision?:string;methodologyId?:string}|null;
 const criteria=template?.criteria??[];
 if(!template?.methodologyId?.startsWith("standard:smap-")||!Array.isArray(criteria)||!criteria.length||
   !criteria.every(c=>c.source==="ORIGINAL_SMAP_INTERPRETATION"))return {audit,template:null,criteria:[]};
 return {audit,template,criteria};
}
export async function GET(request:Request,ctx:{params:Promise<{id:string}>}){
 const denied=await requireLocalPrototype(request);if(denied)return denied;
 const {id}=await ctx.params;const loaded=await load(id);
 if(!loaded)return NextResponse.json({error:"Audit not found"},{status:404,headers});
 if(!loaded.template)return NextResponse.json({error:"This audit does not use a controlled SMAP blueprint"},{status:409,headers});
 const {audit,criteria}=loaded;
 const used=[...new Set(criteria.flatMap(c=>c.standards))];
 const decisions=await prisma.auditStandardDecision.findMany({where:{auditId:id},
  orderBy:[{createdAt:"desc"},{id:"desc"}],take:500});
 const recent=new Map<string,(typeof decisions)[number]>();
 for(const d of decisions)if(!recent.has(d.standardId))recent.set(d.standardId,d);
 const answers=((audit.record?.content??{}) as {answers?:Record<string,{answer?:string}>}).answers??{};
 const phases=smapPhases.map(phase=>{
  const items=criteria.filter(c=>c.phase===phase.id);
  return {...phase,total:items.length,assessed:items.filter(c=>answers[c.code]?.answer&&answers[c.code]?.answer!=="Not assessed").length,
   criteria:items.map(c=>({...c,assessment:answers[c.code]?.answer??"Not assessed"}))};
 });
 const standards=smapStandards.filter(s=>used.includes(s.id)).map(s=>({
  ...s,decision:recent.get(s.id)??null,
  linkedCriteria:criteria.filter(c=>c.standards.includes(s.id)).map(c=>c.code)
 }));
 const undecided=standards.filter(s=>!s.decision).map(s=>s.id);
 return NextResponse.json({
  audit:{id:audit.id,title:audit.title,client:audit.client.name,status:audit.status,revision:audit.revision},
  protocol:{title:loaded.template.title,revision:loaded.template.revision,release:smapVersion,
   method:loaded.template.methodologyId,mode:criteria[0]?.applicability},
  phases,standards,undecided,decisionCount:decisions.length,
  status:{standardsDecided:standards.length-undecided.length,standardsTotal:standards.length,
   requirementsAssessed:phases.reduce((n,p)=>n+p.assessed,0),requirementsTotal:criteria.length,
   hasUndecidedReferences:undecided.length>0},
  notice:"SMAP is an original consultant-designed audit method. References are potential technical sources, not clause-by-clause ISO requirements or evidence of certification. Confirm licensed standards and customer drawings before recording decisions."
 },{headers});
}
export async function POST(request:Request,ctx:{params:Promise<{id:string}>}){
 const denied=await requireLocalPrototype(request);if(denied)return denied;
 const {id}=await ctx.params;
 const parsed=decisionInput.safeParse(await request.json().catch(()=>null));
 if(!parsed.success)return NextResponse.json({error:"Invalid standards applicability decision",issues:parsed.error.flatten()},{status:400,headers});
 const v=parsed.data;
 const loaded=await load(id);
 if(!loaded)return NextResponse.json({error:"Audit not found"},{status:404,headers});
 if(!loaded.template)return NextResponse.json({error:"Not a SMAP audit"},{status:409,headers});
 const referenced=new Set<string>(loaded.criteria.flatMap(c=>c.standards));
 if(!referenced.has(v.standardId))return NextResponse.json({error:"Standard not referenced by this frozen audit"},{status:400,headers});
 // The published catalog record is never replaced by a contractual override;
 // the auditor must record the alternative edition explicitly.
 if(v.disposition!=="CONTRACTUAL_OVERRIDE"&&v.designation!==smapStandards.find(s=>s.id===v.standardId)?.designation)
  return NextResponse.json({error:"Use CONTRACTUAL_OVERRIDE and a documented governing basis for a different edition"},{status:400,headers});
 const actor=(await getSession(request))!.username;
 try{
  const result=await prisma.$transaction(async tx=>{
   const claimed=await tx.audit.updateMany({where:{id,revision:v.expectedRevision,status:{not:"COMPLETED"}},
    data:{revision:{increment:1}}});
   if(claimed.count!==1)throw Error("SMAP_STALE");
   const decision=await tx.auditStandardDecision.create({data:{auditId:id,
    standardId:v.standardId,designation:v.designation,disposition:v.disposition,
    governingDocument:v.governingDocument,rationale:v.rationale,actor}});
   await tx.auditEvent.create({data:{auditId:id,actor,action:"SMAP_STANDARD_APPLICABILITY_RECORDED",
    details:{decisionId:decision.id,standardId:v.standardId,designation:v.designation,
     disposition:v.disposition,governingDocument:v.governingDocument,revision:v.expectedRevision+1}}});
   return {id:decision.id,revision:v.expectedRevision+1};
  });
  return NextResponse.json({ok:true,...result},{status:201,headers});
 }catch(error){
  if(error instanceof Error&&error.message==="SMAP_STALE")
   return NextResponse.json({error:"Audit changed; refresh the standards register before recording the decision"},{status:409,headers});
  throw error;
 }
}
