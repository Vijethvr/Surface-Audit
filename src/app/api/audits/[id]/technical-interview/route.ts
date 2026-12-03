import {NextResponse} from "next/server";
import {prisma} from "@/lib/db";
import {requireLocalPrototype} from "@/lib/dev-api";
import {getSession} from "@/lib/local-auth";
import {interviewAnswer,questionById} from "@/lib/technical-interview";
import {loadInterview as load,projectInterview as view} from "@/lib/technical-interview-state";
export const runtime="nodejs";export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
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
