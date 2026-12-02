import {evidenceDigest} from "@/lib/evidence-vault";
import {parseManifest,workflowReviewInput,workflowSourceDigest} from "@/lib/workflow-assurance";
import {summarizeMethodReview,type MethodRecord} from "@/lib/method-studio";
export type WorkflowEvidenceFile={id:string;sha256:string;sizeBytes:number;mimeType:string;bytes:Uint8Array};
export type WorkflowGoverningDecision={id:string;standardId:string;designation:string;disposition:string;createdAt:Date};
export type WorkflowHistoryRecord={id:string;manifestAssetId:string;manifestSha256:string;reportAssetId:string;reportSha256:string;
 sourceDigest:string;content:unknown;actor:string;createdAt:Date};
export function projectWorkflowHistory(input:{assets:WorkflowEvidenceFile[];methods:MethodRecord[];
 decisions:WorkflowGoverningDecision[];reviews:WorkflowHistoryRecord[]}){
 const sourceFiles=input.assets.map(a=>({id:a.id,sha256:a.sha256,
  valid:a.sizeBytes===a.bytes.length&&evidenceDigest(a.bytes)===a.sha256}));
 const method=input.methods.length?summarizeMethodReview(input.methods[0],sourceFiles):null;
 const sortedDecisions=[...input.decisions].sort((a,b)=>b.createdAt.getTime()-a.createdAt.getTime()||b.id.localeCompare(a.id));
 const current=new Map<string,WorkflowGoverningDecision>();
 for(const d of sortedDecisions)if(!current.has(d.standardId))current.set(d.standardId,d);
 const governingDecisions=[...current.values()].map(d=>({standardId:d.standardId,id:d.id,
  designation:d.designation,disposition:d.disposition})).sort((a,b)=>a.standardId.localeCompare(b.standardId));
 const ordered=[...input.reviews].sort((a,b)=>b.createdAt.getTime()-a.createdAt.getTime()||b.id.localeCompare(a.id));
 const projected=ordered.map(r=>{
  const manifest=input.assets.find(a=>a.id===r.manifestAssetId);
  const report=input.assets.find(a=>a.id===r.reportAssetId);
  let currentDigest="";
  let reason="";
  if(!manifest||!report||manifest.id===report.id)reason="Original report or manifest no longer available";
  else if(manifest.mimeType!=="text/plain")reason="Manifest source is not TXT";
  else if(!sourceFiles.find(a=>a.id===manifest.id)?.valid||!sourceFiles.find(a=>a.id===report.id)?.valid)
   reason="Source integrity mismatch";
  else{
   try{const parsed=parseManifest(manifest.bytes);
    currentDigest=workflowSourceDigest({manifest:parsed,manifestId:manifest.id,manifestSha:manifest.sha256,
     reportId:report.id,reportSha:report.sha256,
     methodReviewId:method?.id??null,methodReviewDigest:method?.sourceDigest??null,governingDecisions});
   }catch{reason="Manifest no longer parses under controlled schema"}
  }
  const content=workflowReviewInput.omit({expectedRevision:true}).safeParse(r.content);
  if(!content.success)reason="Review content is invalid";
  if(r.manifestSha256!==manifest?.sha256||r.reportSha256!==report?.sha256)
   reason="Source hash mismatch";
  const stale=Boolean(reason||!currentDigest||currentDigest!==r.sourceDigest);
  return {id:r.id,manifestAssetId:r.manifestAssetId,reportAssetId:r.reportAssetId,
   actor:r.actor,createdAt:r.createdAt,sourceDigest:r.sourceDigest,
   disposition:content.success?content.data.disposition:"INVALID_HISTORY",
   concernKinds:content.success?content.data.concernKinds:[],
   reviewerRationale:content.success?content.data.reviewerRationale:"",
   stale,reason:reason||(stale?"Governing standards, method review or source context changed":"Source basis unchanged")};
 });
 return {reviews:projected,latest:projected[0]??null,
  metrics:{reviewCount:projected.length,current:Boolean(projected[0]&&!projected[0].stale),
   needsClarification:Boolean(projected[0]&&(!projected[0].stale&&projected[0].disposition!=="REVIEWED_WITH_LIMITATIONS")),
   sourceChanged:Boolean(projected[0]?.stale)}};
}
