import {createHash} from "node:crypto";
import {z} from "zod";
import type {MeasurementMode} from "@/lib/smap";

/** Original method-verification questions. These are engineering screening
 * prompts, not quoted ISO requirements or a replacement for validated SOPs.
 */
export const methodStudioRevision="MVS-2026.1";
export const methodFamilies={
 STYLUS:{title:"Contact stylus profilometry",mode:"PROFILE",description:"Physical tip/profile interaction, traverse strategy, force and tip geometry.",
  standards:["ISO-21920-2","ISO-21920-3"],
  checks:[
   ["TIP","Stylus tip radius and geometry","Tip identity, radius, certification/condition and feature accessibility","Compare effective lateral accessibility with the actual texture geometry"],
   ["FORCE","Contact force and surface interaction","Measuring force settings and surface material/susceptibility","Challenge possible plastic deformation, scratching or contact-induced bias"],
   ["TRAVERSE","Traverse speed and orientation","Direction, speed, sampling spacing and evaluation length","Check anisotropy, scan dynamics and evaluation length against the required operator"],
   ["PROFILE","Profile bandwidth and filtering","Raw profile, sampling interval and filter/nesting settings","Reproduce applicable profile operator from original data"],
   ["PERFORMANCE","Vertical response and instrument checks","Calibration, verification artifact and instrument performance logs","Relate verified performance to texture scale and decision need"]
  ]},
 CONFOCAL:{title:"Confocal optical profilometry",mode:"AREAL",description:"Objective optics, axial sectioning, reflectance and lateral/vertical fidelity.",
  standards:["ISO-25178-600","ISO-25178-700"],
  checks:[
   ["OBJECTIVE","Objective and effective field","Objective ID, NA/magnification and working distance","Check resolution, field size and topography access for intended surface"],
   ["SIGNAL","Signal adequacy and reflectance","Reflectance, saturation, low signal/missing points and surface material","Review unreliable regions, optical artifacts and missing data policy"],
   ["LATERAL","Lateral scale and grid","Pixel pitch, field geometry, lateral calibration and sampling grid","Review lateral spacing and scale evidence against required features"],
   ["VERTICAL","Axial response and vertical verification","Z calibration/verification, scanning settings and reference results","Confirm axial performance in the range and on the surface class"],
   ["PROCESSING","Optical map processing","Raw heights, threshold, leveling, filters, missing points, version","Recreate map transformations and compare effects on reported parameters"]
  ]},
 INTERFEROMETRY:{title:"Coherence-scanning interferometry",mode:"AREAL",description:"Coherence signal, optical artifacts, height reconstruction and scanning conditions.",
  standards:["ISO-25178-600","ISO-25178-700"],
  checks:[
   ["OPTICS","Objective and interferometric configuration","Objective, magnification, NA and illumination/configuration","Confirm field, slope access and optical response appropriate to surface"],
   ["COHERENCE","Fringe/coherence signal quality","Signal quality map, fringe contrast, multiple scattering/missing points","Inspect ambiguous heights, optical interference and reconstruction failures"],
   ["SCAN","Vertical scanning conditions","Z-step/scan range, vibration sensitivity and acquisition log","Confirm repeatability under environmental and instrument conditions"],
   ["REFERENCE","Height scale and reference verification","Reference steps/artifacts and calibration/verification logs","Check traceability and measurement-period vertical performance"],
   ["RECONSTRUCTION","Height reconstruction and processing","Algorithm/software version, thresholds, outliers, form/filter settings","Reprocess representative raw signal/maps with identical settings"]
  ]},
 FOCUS_VARIATION:{title:"Focus-variation microscopy",mode:"AREAL",description:"Focus contrast, texture dependence, steep slopes and image-stack reconstruction.",
  standards:["ISO-25178-600","ISO-25178-700"],
  checks:[
   ["CONTRAST","Surface texture and focus contrast","Illumination, contrast assessment, material and local image quality","Identify missing/ambiguous height regions caused by inadequate texture or glare"],
   ["OBJECTIVE","Objective, slope and field suitability","Objective NA, working distance, accessible slope, field selection","Compare accessible geometry and field with the actual surface topography"],
   ["STACK","Z-stack and scanning configuration","Z-step, scan range, stacking/stitching and motion logs","Check height sampling and stitching artifacts for target features"],
   ["REFERENCE","Lateral/vertical verification","Traceable length/height references, performance checks","Review verified characteristics and their applicability to the surface"],
   ["ALGORITHM","Focus metric and processing","Software version, reconstruction settings, missing point policy, filters","Compare reconstruction with representative raw image stacks and results"]
  ]}
} as const;
export type MethodFamily=keyof typeof methodFamilies;
export const studioCheckSchema=z.object({
 code:z.string().regex(/^[A-Z_]{3,30}$/),
 status:z.enum(["NOT_CHECKED","DOCUMENTED","REVIEWED","EXCEPTION","NOT_APPLICABLE"]),
 observation:z.string().trim().max(1200),
 evidenceReference:z.string().trim().max(200)
}).strict();
const positiveNumber=z.number().finite().nonnegative().max(1e12);
export const uncertaintyComponent=z.object({
 label:z.string().trim().min(2).max(100),
 standardUncertainty:positiveNumber,
 sensitivity:z.number().finite().min(-1e9).max(1e9),
 basis:z.string().trim().min(5).max(500),
 kind:z.enum(["TYPE_A","TYPE_B"])
}).strict();
export const methodInput=z.object({
 expectedRevision:z.number().int().nonnegative(),
 family:z.enum(["STYLUS","CONFOCAL","INTERFEROMETRY","FOCUS_VARIATION"]),
 measurementId:z.string().trim().min(3).max(140),
 instrumentId:z.string().trim().min(2).max(140),
 procedureId:z.string().trim().min(3).max(140),
 acquisitionSettings:z.string().trim().min(20).max(3000),
 processingSettings:z.string().trim().min(20).max(3000),
 limitations:z.string().trim().min(20).max(2500),
 sourceFileIds:z.array(z.string().min(1).max(80)).max(30),
 checks:z.array(studioCheckSchema).min(5).max(5),
 uncertainty:z.object({
  measurand:z.string().trim().min(2).max(120),
  unit:z.string().trim().min(1).max(30),
  independenceAssumed:z.literal(true),
  assumptionRationale:z.string().trim().min(20).max(1000),
  components:z.array(uncertaintyComponent).min(2).max(20),
  coverageFactor:z.number().finite().min(1).max(5)
 }).strict(),
 conclusion:z.enum(["PENDING_REVIEW","TECHNICAL_EXCEPTION","REVIEWED_WITH_LIMITATIONS"]),
 reviewerRationale:z.string().trim().min(20).max(2500)
}).strict().superRefine((v,ctx)=>{
 const defs=methodFamilies[v.family].checks.map(c=>c[0]);
 if(v.checks.map(c=>c.code).join("|")!==defs.join("|"))
  ctx.addIssue({code:"custom",path:["checks"],message:"Checks must follow the exact chosen method package definitions"});
 for(const [index,c] of v.checks.entries()){
  if(c.status!=="NOT_CHECKED"&&(!c.observation||!c.evidenceReference))
   ctx.addIssue({code:"custom",path:["checks",index],message:"Document observation and a traceable source reference for completed checks"});
 }
 if(v.conclusion==="REVIEWED_WITH_LIMITATIONS"&&v.checks.some(c=>!["REVIEWED","NOT_APPLICABLE"].includes(c.status)))
  ctx.addIssue({code:"custom",path:["conclusion"],message:"Reviewed conclusion requires all checks reviewed or explicitly not applicable"});
});
export type MethodInput=z.infer<typeof methodInput>;
export type MethodRecord={id:string;family:string;sourceDigest:string;content:unknown;actor:string;createdAt:Date};
/** Only the uncorrelated, linearized GUM RSS special case is implemented.
 * No confidence interval, degrees of freedom, nonlinear propagation,
 * covariance or claimed calibrated uncertainty is inferred.
 */
export function uncertaintyWorksheet(value:MethodInput["uncertainty"]){
 const variance=value.components.reduce((s,c)=>s+(c.sensitivity*c.standardUncertainty)**2,0);
 const uc=Math.sqrt(variance);
 const U=uc*value.coverageFactor;
 if(!Number.isFinite(uc)||!Number.isFinite(U))throw Error("Nonfinite uncertainty worksheet result");
 return {combinedStandardUncertainty:uc,expandedUncertainty:U,coverageFactor:value.coverageFactor,
  unit:value.unit,contributions:value.components.map(c=>({
   label:c.label,variance:(c.sensitivity*c.standardUncertainty)**2,kind:c.kind
  })),model:"Uncorrelated linearized RSS, independent input quantities; coverage factor chosen by operator",
  caveat:"Illustrative worksheet only. Does not evaluate correlations, systematic model bias, nonlinear propagation, effective degrees of freedom or statistical coverage."};
}
function canonical(value:unknown):unknown{
 if(Array.isArray(value))return value.map(canonical);
 if(value!==null&&typeof value==="object"){
  const obj=value as Record<string,unknown>;
  return Object.fromEntries(Object.keys(obj).sort().map(key=>[key,canonical(obj[key])]));
 }
 return value;
}
export function methodDigest(value:{family:string;content:unknown;assetDigests:Array<{id:string;sha256:string;valid:boolean}>}){
 return createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");
}
export function summarizeMethodReview(record:MethodRecord,assets:Array<{id:string;sha256:string;valid:boolean}>){
 const content=methodInput.safeParse({...record.content as object,expectedRevision:0});
 if(!content.success)return {id:record.id,family:record.family,stale:true,invalid:true,
  reason:"Stored review does not satisfy current package schema",actor:record.actor,createdAt:record.createdAt,
  sourceDigest:record.sourceDigest,content:null,worksheet:null};
 const v=content.data;
 const source=v.sourceFileIds.map(id=>assets.find(a=>a.id===id)).filter((a):a is typeof assets[number]=>Boolean(a));
 const missing=source.length!==v.sourceFileIds.length;
 const digest=methodDigest({family:record.family,content:record.content,assetDigests:source.map(a=>({id:a.id,sha256:a.sha256,valid:a.valid})).sort((a,b)=>a.id.localeCompare(b.id))});
 return {id:record.id,family:record.family,stale:missing||record.sourceDigest!==digest,invalid:false,
  reason:missing?"Source file unavailable":record.sourceDigest===digest?"Source fingerprint unchanged":"Source fingerprint differs",
  actor:record.actor,createdAt:record.createdAt,sourceDigest:record.sourceDigest,
  content:v,worksheet:uncertaintyWorksheet(v.uncertainty)};
}
export function methodScope(mode:MeasurementMode,family:MethodFamily){return methodFamilies[family].mode===mode}
