import type {WorkflowManifest} from "@/lib/workflow-assurance";
import {assessWorkflow,workflowDigest} from "@/lib/workflow-assurance";
import type {InterviewQuestion} from "@/lib/technical-interview";
export const engineeringVersion="EIR-2026.1";
type Ref={id:string;label:string;locator?:string};
type Lead={id:string;kind:string;title:string;phases:string[];priority:"INVESTIGATE"|"REVIEW";reason:string;question:string;refs:Ref[];tool:string};
type Row={code:string;phase:string|null;verified:boolean;evidenceState:string;savedAnswer:string};
type Interview={questions:InterviewQuestion[];answers:Array<{id:string;questionId:string;disposition:string;stale:boolean}>;current:{id:string;sourceDigest:string;manifestAssetId:string;reportAssetId:string;stale:boolean}|null;error:string|null};
type Plan={id:string;requirementCode:string;state:string;accepted:boolean;findingId:string;actionId:string};
type Context={mode:"PROFILE"|"AREAL";rows:Row[];manifest:WorkflowManifest|null;interview:Interview|null;plans:Plan[];truncated:boolean};
const dependencies=[
 {kind:"SPECIFICATION_ACQUISITION",title:"Specified measurand versus acquisition",phases:["P01","P02","P05"],prerequisites:["P01","P02","P05"],downstream:["P06","P08"],question:"Does the actual measurement length or field, direction, location and repetition strategy represent the specified surface feature and parameter?",tool:"method-studio"},
 {kind:"INSTRUMENT_CALIBRATION",title:"Instrument suitability versus calibration",phases:["P03","P04"],prerequisites:["P03","P04"],downstream:["P06","P08"],question:"Do calibration and reference artefact records cover the actual sensor, objective or stylus, range, scale and measurement date? What limitations remain?",tool:"method-studio"},
 {kind:"PROCESSING_PARAMETER",title:"Processing settings versus reported parameter",phases:["P01","P06"],prerequisites:["P01","P06"],downstream:["P08"],question:"Are form removal, filter family, scale limits, edge handling and parameter definitions consistent with the governing specification and intended measurand?",tool:"workflow-assurance"},
 {kind:"UNCERTAINTY_DECISION",title:"Uncertainty versus conformity decision",phases:["P07","P08"],prerequisites:["P07"],downstream:["P08"],question:"Which uncertainty contributions, coverage and agreed decision rule justify the acceptance or rejection at the stated tolerance boundary?",tool:"method-studio"}
] as const;
export function engineeringReview(c:Context){
 const leads:Lead[]=[];
 const add=(v:Omit<Lead,"id">)=>{const id=workflowDigest({engineeringVersion,kind:v.kind,refs:v.refs,phases:v.phases});if(!leads.some(l=>l.id===id))leads.push({...v,id})};
 for(const d of dependencies){
  const downstream=c.rows.filter(r=>d.downstream.some(p=>p===r.phase)&&r.savedAnswer==="Conforms");
  // An upstream N/A is a human assessment, not an asserted missing technical check.
  const upstream=c.rows.filter(r=>d.prerequisites.some(p=>p===r.phase)&&r.savedAnswer!=="Not applicable"&&!r.verified);
  if(downstream.length&&upstream.length)add({kind:d.kind,title:d.title,phases:[...d.phases],priority:"REVIEW",
   reason:downstream.length+" downstream positive assessment(s) coexist with "+upstream.length+" upstream requirement(s) without current technical verification. Applicability and relevance must be confirmed by the assessor.",
   question:d.question,refs:[...upstream,...downstream].filter((r,i,a)=>a.findIndex(x=>x.code===r.code)===i).map(r=>({id:r.code,label:r.code+" · "+r.savedAnswer+" · "+r.evidenceState})),tool:d.tool});
 }
 const w=c.interview?.current;
 if(w?.stale)add({kind:"STALE_WORKFLOW",title:"External workflow review no longer current",phases:["P06","P07","P08"],priority:"INVESTIGATE",reason:c.interview?.error??"Original source basis changed.",question:"Re-establish the governing source, method review and standards context before relying on the analysis workflow.",refs:[{id:w.id,label:"Workflow review"},{id:w.manifestAssetId,label:"Manifest"},{id:w.reportAssetId,label:"Original report"}],tool:"workflow-assurance"});
 if(w&&!w.stale&&c.manifest){
  const m=c.manifest;const assessment=assessWorkflow(m);
  const base=[{id:w.id,label:"Workflow review"},{id:w.manifestAssetId,label:"Workflow manifest"},{id:w.reportAssetId,label:"Original report"}];
  if(m.mode!==c.mode)add({kind:"MODE_MISMATCH",title:"Measurement mode mismatch",phases:["P01","P02","P06"],priority:"INVESTIGATE",reason:"Frozen audit mode "+c.mode+" differs from transcribed workflow mode "+m.mode+".",question:"Confirm the original measurement dimensionality and applicable parameter definitions.",refs:base,tool:"workflow-assurance"});
  const profileSymbols=new Set(["Ra","Rq","Rz","Rt","Rp","Rv","Rsk","Rku","RSm","Pa","Pq","Wa","Wq"]);
  const arealSymbols=new Set(["Sa","Sq","Sz","Sp","Sv","Ssk","Sku","Sal","Str","Sdr","Sdq","Spd","Spc","Vmp","Vmc","Vvc","Vvv"]);
  for(const result of m.reportedResults){
   if((c.mode==="PROFILE"?arealSymbols:profileSymbols).has(result.symbol))add({kind:"PARAMETER_MODE",title:"Parameter dimensionality requires review",phases:["P01","P06","P08"],priority:"INVESTIGATE",reason:"Transcribed result "+result.symbol+" ("+result.unit+") is commonly associated with the other measurement mode. Mixed reports can legitimately contain both.",question:"Confirm whether this parameter belongs to the audited measurand or a separate evaluation, and verify its definition against the governing specification.",refs:[...base,{id:result.symbol,label:"Transcribed result "+result.symbol,locator:result.locator}],tool:"technical-interview"});
  }
  const filters=assessment.rows.find(r=>r.kind==="FILTERING");
  const parameters=assessment.rows.find(r=>r.kind==="PARAMETERS");
  if(m.reportedResults.length&&filters?.status!=="DOCUMENTED_LEAD")add({kind:"FILTER_CONTEXT",title:"Reported results without complete filter context",phases:["P06"],priority:"REVIEW",reason:m.reportedResults.length+" transcribed result(s); filter settings or source locators are incomplete. An unfiltered evaluation may be valid.",question:"Was filtering required or intentionally omitted? Confirm the scale limits, nesting indices, filter family and endpoint handling from the original processing record.",refs:[...base,...(filters?.steps??[]).map(s=>({id:s.id,label:"Filter step",locator:s.locator}))],tool:"technical-interview"});
  if(m.reportedResults.length&&parameters?.status!=="DOCUMENTED_LEAD")add({kind:"PARAMETER_CONTEXT",title:"Reported results without complete calculation context",phases:["P06","P08"],priority:"REVIEW",reason:"Parameter calculation settings or source locators are incomplete in the transcribed workflow.",question:"Identify software version, parameter definition, units, evaluation area or length and any invalid-point handling.",refs:base,tool:"technical-interview"});
 }
 for(const q of c.interview?.questions??[]){
  const a=c.interview?.answers.find(a=>a.questionId===q.id&&!a.stale);
  if(a&&!["OPEN","EVIDENCE_REQUESTED","ESCALATED"].includes(a.disposition))continue;
  add({kind:"INTERVIEW_"+q.kind,title:"Workflow interview · "+q.kind.replaceAll("_"," ").toLowerCase(),phases:[q.phase],priority:q.priority==="HIGH"?"INVESTIGATE":"REVIEW",
   reason:a?"Recorded disposition: "+a.disposition:"No current interview response.",question:q.question,refs:[{id:q.id,label:"Source-bound interview question"},...(a?[{id:a.id,label:"Latest current response"}]:[]),...q.locators.map((locator,i)=>({id:q.id+":"+i,label:"Source locator",locator}))],tool:"technical-interview"});
 }
 for(const p of c.plans.filter(p=>!p.accepted))add({kind:"IMPROVEMENT_CLOSURE",title:"Independent improvement closure outstanding",phases:["P09","P10",...c.rows.filter(r=>r.code===p.requirementCode&&r.phase).map(r=>r.phase!)],priority:"INVESTIGATE",reason:p.requirementCode+" · "+p.state,question:"Review current source linkage, corrective action verification and independent closure evidence. A stale plan cannot be treated as accepted.",refs:[{id:p.id,label:"Improvement plan"},{id:p.findingId,label:"Finding"},{id:p.actionId,label:"Corrective action"}],tool:"technical-improvement"});
 return {version:engineeringVersion,leads:leads.sort((a,b)=>Number(b.priority==="INVESTIGATE")-Number(a.priority==="INVESTIGATE")||a.kind.localeCompare(b.kind)),truncated:c.truncated,
  counts:{requirements:c.rows.length,assessed:c.rows.filter(r=>r.savedAnswer!=="Not assessed").length,verified:c.rows.filter(r=>r.verified).length,evidenceGaps:c.rows.filter(r=>["UNDESCRIBED","NEEDS_MORE_EVIDENCE"].includes(r.evidenceState)).length,technicalExceptions:c.rows.filter(r=>["TECHNICAL_EXCEPTION","INTEGRITY_ALERT"].includes(r.evidenceState)).length,investigations:leads.length,unresolvedImprovements:c.plans.filter(p=>!p.accepted).length},notice:"Engineering investigation leads, not findings or conformity decisions. Source transcriptions and human assessments require review; absent metadata is not proof of missing work."};
}
