import {z} from "zod";
import {workflowDigest,assessWorkflow,type WorkflowManifest,type WorkflowKind,workflowKinds} from "@/lib/workflow-assurance";

/** Deterministic interview prompts, grounded in operator-supplied workflow assertions.
 * These are questions, never generated findings, ISO interpretations or verified facts.
 */
export const interviewVersion="CTI-2026.1";
export const interviewAnswer=z.object({
 expectedRevision:z.number().int().nonnegative(),
 workflowReviewId:z.string().min(1).max(80),
 sourceDigest:z.string().regex(/^[a-f0-9]{64}$/),
 questionId:z.string().regex(/^[a-f0-9]{64}$/),
 disposition:z.enum(["OPEN","ANSWERED","EVIDENCE_REQUESTED","NOT_APPLICABLE","ESCALATED"]),
 response:z.string().trim().min(20).max(3000),
 verificationBasis:z.string().trim().min(12).max(2000),
 sourceLocator:z.string().trim().max(240).optional(),
}).strict();
export type InterviewAnswer=z.infer<typeof interviewAnswer>;
export type InterviewQuestion={id:string;kind:WorkflowKind;phase:string;priority:"HIGH"|"MEDIUM"|"LOW";
 status:string;question:string;observed:string[];hypothesis:string;stepIds:string[];locators:string[];sourceDigest:string};
const tailored:Record<WorkflowKind,{why:string;missing:string;assumption:string}>={
 SPECIFICATION:{why:"Which drawing revision, contractual edition and parameter definitions govern this decision?",missing:"Where are the agreed surface specifications, units, tolerances and governing editions recorded?",assumption:"The transcribed specification may not fully describe the governing acceptance requirement"},
 ACQUISITION:{why:"Why were this acquisition mode, measurement length/field and acquisition settings selected for the feature?",missing:"How was the acquisition strategy established, including measuring range and field/length?",assumption:"The acquisition conditions may not represent the intended measurand"},
 INSTRUMENT:{why:"What demonstrated suitability of this sensor/tip/objective and its resolution, range and limitations?",missing:"Which instrument, probe/objective and suitability check produced the data?",assumption:"The chosen measurement technology may have undiscussed limitations"},
 CALIBRATION:{why:"What traceable calibration and intermediate checks were valid at the time of this measurement?",missing:"Which calibration and reference artefact records cover this measurement date?",assumption:"The measurement may lack a demonstrated calibration basis"},
 SAMPLING:{why:"Why are these locations, directions, repetitions and environmental controls representative?",missing:"Which part locations, preparation steps and repeat measurements were used?",assumption:"The selected sampling may not represent the feature as specified"},
 FORM_REMOVAL:{why:"Why was this form/levelling operator selected and how did you check its effect on the intended texture?",missing:"Was form removed, and what operator and settings were applied?",assumption:"Unspecified levelling may materially change the reported texture"},
 FILTERING:{why:"Which filter family, nesting indices/scale limits, endpoint strategy and rationale were used?",missing:"Was any filtering applied, and how were cutoff/nesting indices and end effects handled?",assumption:"An undocumented filter choice may change the parameter value"},
 PARAMETERS:{why:"How were the reported parameters defined and calculated in the software, including units and settings?",missing:"Which exact calculation settings and parameter definitions support each reported result?",assumption:"The reported symbol alone does not establish a correctly specified evaluation"},
 UNCERTAINTY:{why:"Which uncertainty contributors, assumptions and decision-relevant coverage calculation support this result?",missing:"Where is the uncertainty budget and its link to this measurement recorded?",assumption:"Decision uncertainty may not be sufficiently documented"},
 DECISION:{why:"Which decision rule, tolerance and uncertainty treatment justify the reported outcome?",missing:"What explicit conformity decision rule was agreed, and how was it applied?",assumption:"A measured number alone does not establish an accept/reject decision"}
};
export function buildInterview(manifest:WorkflowManifest,sourceDigest:string){
 const projection=assessWorkflow(manifest);
 const result=projection.rows.map(row=>{
  const specific=tailored[row.kind];
  const steps=row.steps;
  const observed=steps.map(s=>"Operator-transcribed step "+s.id+": "+s.description+
   (Object.keys(s.settings).length?" [settings: "+Object.entries(s.settings).map(([k,v])=>k+"="+v).join("; ")+"]":" [settings absent]"));
  const incomplete=row.status!=="DOCUMENTED_LEAD";
  const question=incomplete?specific.missing:specific.why;
  const priority:InterviewQuestion["priority"]=row.status==="NOT_DESCRIBED"?"HIGH":
    row.status==="PARTIAL_DESCRIPTION"?"HIGH":"MEDIUM";
  const id=workflowDigest({interviewVersion,sourceDigest,kind:row.kind,question,stepIds:steps.map(s=>s.id)});
  return {id,kind:row.kind,phase:row.phase,priority,status:row.status,question,
   observed,hypothesis:specific.assumption,stepIds:steps.map(s=>s.id),
   locators:row.sourceLocators,sourceDigest} satisfies InterviewQuestion;
 });
 // Missing/partial context first; stable ordering within equal priorities.
 return result.sort((a,b)=>(a.priority==="HIGH"?0:1)-(b.priority==="HIGH"?0:1));
}
export function questionById(questions:InterviewQuestion[],id:string){return questions.find(q=>q.id===id)??null}
export function latestAnswers<T extends {questionId:string;createdAt:Date;id:string}>(records:T[]){
 const ordered=[...records].sort((a,b)=>b.createdAt.getTime()-a.createdAt.getTime()||b.id.localeCompare(a.id));
 const current=new Map<string,T>();for(const x of ordered)if(!current.has(x.questionId))current.set(x.questionId,x);
 return current;
}
export function interviewSummary(questions:InterviewQuestion[],answers:Map<string,{disposition:string;stale:boolean}>){
 const unresolved=questions.filter(q=>{const a=answers.get(q.id);return !a||a.stale||
 ["OPEN","EVIDENCE_REQUESTED","ESCALATED"].includes(a.disposition)});
 return {total:questions.length,resolved:questions.length-unresolved.length,unresolved:unresolved.length,
  highPriorityOpen:unresolved.filter(q=>q.priority==="HIGH").length};
}
