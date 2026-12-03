import {prisma} from "@/lib/db";
import {evidenceDigest} from "@/lib/evidence-vault";
import {parseManifest} from "@/lib/workflow-assurance";
import {projectWorkflowHistory} from "@/lib/workflow-assurance-state";
import {buildInterview,interviewSummary,latestAnswers} from "@/lib/technical-interview";
export async function loadInterview(id:string){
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
type Loaded=NonNullable<Awaited<ReturnType<typeof loadInterview>>>;
export function projectInterview(data:Extract<Loaded,{valid:true}>){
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
 const answerMap=new Map<string,{disposition:string;stale:boolean}>();
 for(const q of questions){const answer=newest.get(q.id);
  if(answer)answerMap.set(q.id,{disposition:answer.disposition,
   stale:answer.sourceDigest!==current.sourceDigest});
 }
 const answers=records.map(a=>({id:a.id,questionId:a.questionId,workflowReviewId:a.workflowReviewId,
  sourceDigest:a.sourceDigest,disposition:a.disposition,response:a.response,verificationBasis:a.verificationBasis,
  sourceLocator:a.sourceLocator,actor:a.actor,createdAt:a.createdAt,stale:a.workflowReviewId!==current.id||a.sourceDigest!==current.sourceDigest||
  !questions.some(q=>q.id===a.questionId)}));
 return {history,current,questions,answers,metrics:interviewSummary(questions,answerMap),error:null};
}
