import {createHash} from "node:crypto";
import {z} from "zod";

/**
 * Vendor-neutral, manually curated workflow evidence.
 * This is NOT a native MountainsMap project parser or verification
 * that text copied from an export is complete or authentic.
 */
export const workflowVersion="WAP-2026.1";
export const workflowKinds=[
 {kind:"SPECIFICATION",title:"Specification & parameter intent",phase:"P01",expected:"Part/drawing revision, specified parameters, tolerance and applicable editions"},
 {kind:"ACQUISITION",title:"Data acquisition and sampling",phase:"P02",expected:"Measurement mode, instrument, field/length, locations, direction and acquisition settings"},
 {kind:"INSTRUMENT",title:"Instrument configuration",phase:"P03",expected:"Instrument/sensor identity, objective/tip, metrological suitability and limitations"},
 {kind:"CALIBRATION",title:"Calibration & reference checks",phase:"P04",expected:"Calibration references, verification status at time of use and reference-artifact identities"},
 {kind:"SAMPLING",title:"Workpiece and sampling context",phase:"P05",expected:"Part identity, locations, preparation, repetitions and environment"},
 {kind:"FORM_REMOVAL",title:"Form removal / leveling",phase:"P06",expected:"Selected association/leveling method, settings and why it was chosen"},
 {kind:"FILTERING",title:"Filtering and scale selection",phase:"P06",expected:"Filter types, nesting indices/scale limits, treatment of endpoints and settings"},
 {kind:"PARAMETERS",title:"Parameter calculation",phase:"P06",expected:"Parameter names, definitions, software settings and result identifiers"},
 {kind:"UNCERTAINTY",title:"Uncertainty evaluation",phase:"P07",expected:"Uncertainty model, budget, sensitivity assumptions and suitability for the result"},
 {kind:"DECISION",title:"Conformity/decision logic",phase:"P08",expected:"Tolerance, specified rule, uncertainty treatment and accept/reject/indeterminate outcome"}
] as const;
export type WorkflowKind=(typeof workflowKinds)[number]["kind"];
const str=(min:number,max:number)=>z.string().trim().min(min).max(max);
const stepSchema=z.object({
 id:str(1,40),
 kind:z.enum(["SPECIFICATION","ACQUISITION","INSTRUMENT","CALIBRATION","SAMPLING","FORM_REMOVAL","FILTERING","PARAMETERS","UNCERTAINTY","DECISION"]),
 description:str(5,500),
 settings:z.record(z.string().max(80),z.string().max(400)).default({}),
 locator:str(3,240).optional(),
 sequence:z.number().int().min(1).max(100)
}).strict();
export const manifestSchema=z.object({
 schemaVersion:z.literal(workflowVersion),
 sourceApplication:str(2,80),
 applicationVersion:str(1,80).optional(),
 captureBasis:z.enum(["OPERATOR_TRANSCRIPTION","REPORT_TRANSCRIPTION","STRUCTURED_EXPORT"]),
 mode:z.enum(["PROFILE","AREAL"]),
 measurementId:str(3,140),
 reportIdentifier:str(3,140),
 measurementDate:str(4,60).optional(),
 steps:z.array(stepSchema).min(1).max(70),
 reportedResults:z.array(z.object({
  symbol:str(1,35),value:str(1,80),unit:str(1,30),locator:str(3,240)
 }).strict()).max(50).default([])
}).strict().superRefine((m,ctx)=>{
 const ids=new Set<string>(),seq=new Set<number>();
 for(const [i,s] of m.steps.entries()){
  if(ids.has(s.id)||seq.has(s.sequence))ctx.addIssue({code:"custom",path:["steps",i],message:"Step ID and sequence must be unique"});
  ids.add(s.id);seq.add(s.sequence);
 }
});
export type WorkflowManifest=z.infer<typeof manifestSchema>;
export const workflowReviewInput=z.object({
 expectedRevision:z.number().int().nonnegative(),
 manifestAssetId:str(1,80),
 reportAssetId:str(1,80),
 manifestSha256:z.string().regex(/^[a-f0-9]{64}$/),
 reportSha256:z.string().regex(/^[a-f0-9]{64}$/),
 sourceDigest:z.string().regex(/^[a-f0-9]{64}$/),
 disposition:z.enum(["REVIEWED_WITH_LIMITATIONS","NEEDS_CLARIFICATION","TECHNICAL_EXCEPTION"]),
 reviewerRationale:str(30,3000),
 investigationNotes:str(20,2500),
 concernKinds:z.array(z.enum(["SPECIFICATION","ACQUISITION","INSTRUMENT","CALIBRATION","SAMPLING","FORM_REMOVAL","FILTERING","PARAMETERS","UNCERTAINTY","DECISION"])).max(10)
}).strict();
export type WorkflowReviewInput=z.infer<typeof workflowReviewInput>;
const stable=(v:unknown):unknown=>Array.isArray(v)?v.map(stable):
 v!==null&&typeof v==="object"?Object.fromEntries(Object.entries(v as Record<string,unknown>).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,stable(x)])):v;
export const workflowDigest=(v:unknown)=>createHash("sha256").update(JSON.stringify(stable(v))).digest("hex");
export function parseManifest(bytes:Uint8Array){
 if(bytes.length>250000)throw Error("Workflow manifest exceeds 250 kB");
 let raw:string;try{raw=new TextDecoder("utf-8",{fatal:true}).decode(bytes)}catch{throw Error("Workflow manifest must be valid UTF-8")}
 if(raw.includes("\u0000"))throw Error("Invalid control byte in workflow manifest");
 let obj:unknown;try{obj=JSON.parse(raw)}catch{throw Error("Workflow manifest must contain valid JSON text")}
 const result=manifestSchema.safeParse(obj);
 if(!result.success)throw Error("Workflow manifest has invalid structure: "+result.error.issues[0]?.message);
 return result.data;
}
/** Unobserved steps are investigation prompts, NEVER automatically nonconformities.
 * A transcribed step with no source locator or meaningful settings remains
 * insufficient to establish the operation was actually performed.
 */
export function assessWorkflow(manifest:WorkflowManifest){
 const ordered=[...manifest.steps].sort((a,b)=>a.sequence-b.sequence);
 const rows=workflowKinds.map(def=>{
  const steps=ordered.filter(s=>s.kind===def.kind);
  const located=steps.filter(s=>Boolean(s.locator));
  const populated=steps.filter(s=>Object.keys(s.settings).length>0);
  const status=steps.length===0?"NOT_DESCRIBED":
    located.length===steps.length&&populated.length===steps.length?"DOCUMENTED_LEAD":"PARTIAL_DESCRIPTION";
  const prompt=!steps.length?"Which records demonstrate "+def.title.toLowerCase()+"? If this step is inapplicable, document why.":
    !located.length?"Where exactly in the source report or processing history can this activity be confirmed?":
    !populated.length?"Which settings or numerical choices were actually used, and why?":
    "Does a qualified reviewer agree the documented choice is suitable for the contractual specification?";
  return {kind:def.kind,title:def.title,phase:def.phase,expected:def.expected,status,
   steps,sourceLocators:located.map(s=>s.locator!),prompt};
 });
 const evidenceLeads=rows.filter(r=>r.status==="DOCUMENTED_LEAD").length;
 return {rows,metrics:{areas:rows.length,documentedLeads:evidenceLeads,
  partial:rows.filter(r=>r.status==="PARTIAL_DESCRIPTION").length,
  notDescribed:rows.filter(r=>r.status==="NOT_DESCRIBED").length,
  reportedParameters:manifest.reportedResults.length},
  limitations:"These are operator-supplied workflow assertions and location hints, not authenticated or machine-parsed evidence. Missing steps are questions, not established nonconformities. No surface parameters are recalculated."};
}
export function workflowSourceDigest(args:{manifest:WorkflowManifest;manifestId:string;manifestSha:string;
 reportId:string;reportSha:string;methodReviewId:string|null;methodReviewDigest:string|null;
 governingDecisions:Array<{standardId:string;id:string;designation:string;disposition:string}>}){
 return workflowDigest(args);
}
export const exampleWorkflow=(mode:"PROFILE"|"AREAL")=>JSON.stringify({
 schemaVersion:workflowVersion,sourceApplication:"MountainsMap (illustrative transcription)",
 applicationVersion:"Operator to verify",captureBasis:"REPORT_TRANSCRIPTION",mode,
 measurementId:"SYN-MEAS-001",reportIdentifier:"SYN-REPORT-001",
 steps:[
  {id:"a1",kind:"SPECIFICATION",sequence:1,description:"Synthetic drawing requirement selected",settings:{parameter:mode==="PROFILE"?"Ra":"Sa"},locator:"Synthetic report p. 1"},
  {id:"a2",kind:"ACQUISITION",sequence:2,description:"Synthetic acquisition description",settings:{locations:"3"},locator:"Synthetic report p. 2"},
  {id:"a3",kind:"FORM_REMOVAL",sequence:3,description:"Form removal reported, operator not stated",settings:{},locator:"Synthetic report p. 3"},
  {id:"a4",kind:"PARAMETERS",sequence:4,description:"Synthetic parameter table",settings:{unit:"µm"},locator:"Synthetic report p. 4"}
 ],reportedResults:[{symbol:mode==="PROFILE"?"Ra":"Sa",value:"0.42",unit:"µm",locator:"Synthetic report p. 4"}]
},null,2)+"\n";
