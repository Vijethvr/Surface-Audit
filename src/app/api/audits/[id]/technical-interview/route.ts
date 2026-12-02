import {NextResponse} from "next/server";
import {prisma} from "@/lib/db";
import {requireLocalPrototype} from "@/lib/dev-api";
import {getSession} from "@/lib/local-auth";
import {evidenceDigest} from "@/lib/evidence-vault";
import {parseManifest} from "@/lib/workflow-assurance";
import {projectWorkflowHistory} from "@/lib/workflow-assurance-state";
import {buildInterview,interviewAnswer,interviewSummary,latestAnswers,questionById} from "@/lib/technical-interview";
export const runtime="nodejs";export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
async function load(id:string){
 const audit=await prisma.audit.findUnique({where:{id},select:{id:true,title:true,status:true,revision:true,templateSnapshot:true,
  client:{select:{name:true}}}});
 if(!audit)return null;
 const template=audit.templateSnapshot as {methodologyId?:string;criteria?:Array<{applicability?:string}>}|null;
 if(!template?.methodologyId?.startsWith("standard:smap-")||!template.criteria?.length)return {audit,valid:false} as const;
 const [assets,methods,decisions,reviews,answers]=await Promise.all([
  prisma.evidenceAsset.findMany({where:{auditId:id},select:{id:true,sha256:true,mimeType:true,sizeBytes:true,bytes:true},take:40}),
  prisma.methodVerificationReview.findMany({where:{auditId:id},orderBy:[{createdAt:"desc"},{id:"desc"}],take:100}),
  prisma.auditStandardDecision.findMany({where:{auditId:id},orderBy:[{createdAt:"desc"},{id:"desc"}],take:500}),
  prisma.workflowAssuranceReview.findMany({where:{auditId:id},orderBy:[{createdAt:"desc"},{id:"desc"}],take:100}),
  prisma.technicalInterviewAnswer.findMany({where:{auditId:id},orderBy:[{createdAt:"desc"},{id:"desc"}],take:300})
 ]);
 return {audit,valid:true as const,assets,methods,decisions,reviews,answers,
  truncated:assets.length===40||methods.length===100||decisions.length===500||reviews.length===100||answers.length===300};
}
type Loaded=NonNullable<Awaited<ReturnType<typeof load>>>;
function view(data:Extract<Loaded,{valid:true}>){
 const history=projectWorkflowHistory({assets:data.assets,methods:data.methods,decisions:data.decisions,reviews:data.reviews});
 const current=history.latest;
 if(!current)return {history,current:null,questions:[],answers:[],metrics:null,error:"Record a source-bound workflow assurance review first."};
 if(current.stale)return {history,current,questions:[],answers:[],metrics:null,error:"Latest workflow review is stale or its original source is unavailable. Re-review before interviewing."};
 const review=data.reviews.find(r=>r.id===current.id)!;
 const file=data.assets.find(a=>a.id===review.manifestAssetId);
 if(!file||file.mimeType!=="text/plain"||file.sizeBytes!==file.bytes.length||
  evidenceDigest(file.bytes)!==file.sha256)
  return {history,current,questions:[],answers:[],metrics:null,error:"Manifest integrity check failed"};
 const manifest=parseManifest(file.bytes);
 const questions=buildInterview(manifest,current.sourceDigest);
 const records=data.answers;
 const newest=latestAnswers(records.filter(a=>a.workflowReviewId===current.id));
 const answerMap=new Map(questions.map(q=>{
  const answer=newest.get(q.id);
  return [q.id,answer?{disposition:answer.disposition,stale:answer.sourceDigest!==current.sourceDigest}:undefined] as const;
 }).filter((x):x is [string,{disposition:string;stale:boolean}]=>Boolean(x[1])));
 const answers=records.map(a=>({id:a.id,questionId:a.questionId,workflowReviewId:a.workflowReviewId,
  sourceDigest:a.sourceDigest,disposition:a.disposition,response:a.response,verificationBasis:a.verificationBasis,
  sourceLocator:a.sourceLocator,actor:a.actor,createdAt:a.createdAt,stale:a.workflowReviewId!==current.id||a.sourceDigest!==current.sourceDigest||
  !questions.some(q=>q.id===a.questionId)}));
 return {history,current,questions,answers,metrics:interviewSummary(questions,answerMap),error:null};
}
export async function GET(request:Request,ctx:{params:Promise<{id:string}>}){
 const denied=await requireLocalPrototype(request);if(denied)return denied;
 const {id}=await ctx.params;const data=await load(id);
 if(!data)return NextResponse.json({error:"Audit not found"},{status:404,headers});
 if(!data.valid)return NextResponse.json({error:"Technical interview requires a frozen SMAP audit"},{status:409,headers});
 if(data.truncated)return NextResponse.json({error:"History limit reached: source completeness cannot be assured"},{status:409,headers});
 const projected=view(data);
 return NextResponse.json({audit:{id:data.audit.id,title:data.audit.title,client:data.audit.client.name,
  revision:data.audit.revision,status:data.audit.status},
  currentWorkflow:projected.current,questions:projected.questions,answers:projected.answers,
  metrics:projected.metrics,contextError:projected.error,
  notice:"Deterministic, local-only prompts from a human-transcribed manifest. Observed text is an assertion, hypotheses are unverified, and a response never certifies compliance."},{headers});
}
export async function POST(request:Request,ctx:{params:Promise<{id:string}>}){
 const denied=await requireLocalPrototype(request);if(denied)return denied;
 const {id}=await ctx.params;
 const parsed=interviewAnswer.safeParse(await request.json().catch(()=>null));
 if(!parsed.success)return NextResponse.json({error:"Invalid technical interview response",issues:parsed.error.flatten()},{status:400,headers});
 const v=parsed.data;const data=await load(id);
 if(!data)return NextResponse.json({error:"Audit not found"},{status:404,headers});
 if(!data.valid)return NextResponse.json({error:"Not a SMAP audit"},{status:409,headers});
 if(data.truncated)return NextResponse.json({error:"History limit reached"},{status:409,headers});
 if(data.audit.revision!==v.expectedRevision||data.audit.status==="COMPLETED")
  return NextResponse.json({error:"Audit changed or is completed; refresh"},{status:409,headers});
 const projected=view(data);
 if(projected.error||!projected.current)return NextResponse.json({error:projected.error??"Workflow review required"},{status:409,headers});
 if(projected.current.id!==v.workflowReviewId||projected.current.sourceDigest!==v.sourceDigest)
  return NextResponse.json({error:"Workflow source or governing context changed; refresh"},{status:409,headers});
 const question=questionById(projected.questions,v.questionId);
 if(!question)return NextResponse.json({error:"Question not present in the current evidence basis"},{status:409,headers});
 if(v.disposition==="ANSWERED"&&!v.sourceLocator)
  return NextResponse.json({error:"An answered technical question requires an original-source locator"},{status:400,headers});
 const actor=(await getSession(request))!.username;
 try{
  const result=await prisma.$transaction(async tx=>{
   const claim=await tx.audit.updateMany({where:{id,revision:v.expectedRevision,status:{not:"COMPLETED"}},
    data:{revision:{increment:1}}});
   if(claim.count!==1)throw Error("INTERVIEW_STALE");
   const row=await tx.technicalInterviewAnswer.create({data:{
    auditId:id,workflowReviewId:v.workflowReviewId,questionId:v.questionId,sourceDigest:v.sourceDigest,
    disposition:v.disposition,response:v.response,verificationBasis:v.verificationBasis,
    sourceLocator:v.sourceLocator||null,actor}});
   await tx.auditEvent.create({data:{auditId:id,actor,action:"SMAP_TECHNICAL_INTERVIEW_RESPONSE",
    details:{answerId:row.id,questionId:v.questionId,workflowReviewId:v.workflowReviewId,
     sourceDigest:v.sourceDigest,disposition:v.disposition,phase:question.phase,kind:question.kind,
     revision:v.expectedRevision+1}}});
   return {id:row.id,revision:v.expectedRevision+1};
  });
  return NextResponse.json({ok:true,...result},{status:201,headers});
 }catch(e){if(e instanceof Error&&e.message==="INTERVIEW_STALE")
  return NextResponse.json({error:"Concurrent audit change; refresh your interview before saving"},{status:409,headers});
  throw e}
}
