import {createHash} from "node:crypto";
import {z} from "zod";

export const replayVersion="MDR-2026.1";
export const replayInput=z.object({
 expectedRevision:z.number().int().nonnegative(),
 assetId:z.string().min(1).max(80),
 mode:z.enum(["PROFILE","AREAL"]),
 processing:z.enum(["MEAN_CENTER","LEAST_SQUARES"]),
 xUnit:z.enum(["mm","µm"]),
 heightUnit:z.enum(["mm","µm","nm"]),
 measurementId:z.string().trim().min(3).max(140),
 methodReviewId:z.string().min(1).max(80).nullable(),
 reportedMeanAbsolute:z.number().finite().nonnegative().max(1e12).nullable(),
 reportedRms:z.number().finite().nonnegative().max(1e12).nullable(),
 absoluteTolerance:z.number().finite().nonnegative().max(1e6),
 reviewerNote:z.string().trim().min(20).max(2000)
}).strict();
export type ReplayInput=z.infer<typeof replayInput>;
export type ParsedDataset={mode:"PROFILE"|"AREAL";points:Array<{x:number;y:number;z:number}>;
 xCount:number;yCount:number;spacingX:number|null;spacingY:number|null};
export type ReplayResult={version:string;mode:"PROFILE"|"AREAL";processing:"MEAN_CENTER"|"LEAST_SQUARES";
 count:number;grid:{x:number;y:number;spacingX:number|null;spacingY:number|null};
 coefficients:{intercept:number;slopeX:number;slopeY:number};
 meanAbsolute:number;rms:number;peakToValley:number;removedMean:number;
 preview:Array<{x:number;y:number;h:number}>;
 reported:{meanAbsolute:number|null;rms:number|null;tolerance:number;absoluteDeltaMean:number|null;
  absoluteDeltaRms:number|null;withinTolerance:boolean|null};caveat:string};
const MAX_POINTS=5000;
const number=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
function positiveFinite(value:number){return Number.isFinite(value)&&Math.abs(value)<=1e12}
function distinct(values:number[]){return [...new Set(values)].sort((a,b)=>a-b)}
function regular(values:number[]){if(values.length<2)return null;const increments=values.slice(1).map((x,i)=>x-values[i]);
 const step=increments[0];if(!(step>0))throw Error("Nonpositive sample interval");
 if(increments.some(d=>Math.abs(d-step)>Math.max(Math.abs(step)*1e-6,1e-12)))
  throw Error("Coordinates are not a regular grid/spacing");
 return step;
}
/** Strict, intentionally small numeric CSV exchange format. No metadata columns,
 * interpolation, missing points, unit guesses, decimal commas, or spreadsheet formula evaluation.
 */
export function parseDataset(bytes:Uint8Array,mode:"PROFILE"|"AREAL"):ParsedDataset{
 if(bytes.byteLength<3||bytes.byteLength>1024*1024)throw Error("TXT source size unsupported");
 let text:string;try{text=new TextDecoder("utf-8",{fatal:true}).decode(bytes)}catch{throw Error("Source must be valid UTF-8")}
 if(text.includes("\u0000"))throw Error("NUL byte is not allowed");
 const lines=text.replace(/^\uFEFF/,"").split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
 if(lines.length<3||lines.length>MAX_POINTS+1)throw Error("Requires 2–5000 numeric samples");
 const required=mode==="PROFILE"?["x","z"]:["x","y","z"];
 const header=lines.shift()!.split(",").map(x=>x.trim().toLowerCase());
 if(header.join(",")!==required.join(","))throw Error("Expected CSV header: "+required.join(","));
 const points=lines.map((line,i)=>{
  const cells=line.split(",").map(s=>s.trim());
  if(cells.length!==required.length||cells.some(s=>!number.test(s)))
   throw Error("Invalid numeric CSV row "+(i+2));
  const coords=cells.map(Number);
  if(!coords.every(positiveFinite))throw Error("Out-of-range or nonfinite value at row "+(i+2));
  return {x:coords[0],y:mode==="PROFILE"?0:coords[1],z:coords[mode==="PROFILE"?1:2]};
 });
 const xx=distinct(points.map(p=>p.x)),yy=distinct(points.map(p=>p.y));
 if(xx.length<2)throw Error("At least two independent x coordinates required");
 if(mode==="PROFILE"){
  if(xx.length!==points.length)throw Error("Duplicate profile coordinates");
  const spacingX=regular(xx);
  return {mode,points,xCount:xx.length,yCount:1,spacingX,spacingY:null};
 }
 if(yy.length<2||xx.length*yy.length!==points.length)throw Error("Areal grid must be complete and at least 2 × 2");
 const coords=new Set(points.map(p=>p.x+"|"+p.y));
 if(coords.size!==points.length)throw Error("Areal grid contains duplicate or missing locations");
 return {mode,points,xCount:xx.length,yCount:yy.length,spacingX:regular(xx),spacingY:regular(yy)};
}
const mean=(x:number[])=>x.reduce((s,n)=>s+n,0)/x.length;
function solve3(matrix:number[][],rhs:number[]){
 const A=matrix.map((row,i)=>[...row,rhs[i]]);
 for(let j=0;j<3;j++){
  let pivot=j;for(let i=j+1;i<3;i++)if(Math.abs(A[i][j])>Math.abs(A[pivot][j]))pivot=i;
  if(Math.abs(A[pivot][j])<1e-11)throw Error("Ill-conditioned areal plane fit");
  [A[j],A[pivot]]=[A[pivot],A[j]];
  const scale=A[j][j];for(let k=j;k<=3;k++)A[j][k]/=scale;
  for(let i=0;i<3;i++)if(i!==j){const factor=A[i][j];for(let k=j;k<=3;k++)A[i][k]-=factor*A[j][k]}
 }
 return A.map(row=>row[3]);
}
/** Elementary descriptive height statistics after user-selected centering or
 * least-squares geometric trend removal. Not ISO 21920/25178 parameter operators.
 */
export function computeReplay(dataset:ParsedDataset,params:Pick<ReplayInput,"processing"|"reportedMeanAbsolute"|"reportedRms"|"absoluteTolerance">):ReplayResult{
 const p=dataset.points;const n=p.length;
 const cx=mean(p.map(q=>q.x)),cy=mean(p.map(q=>q.y)),cz=mean(p.map(q=>q.z));
 const x=p.map(q=>q.x-cx),y=p.map(q=>q.y-cy),z=p.map(q=>q.z-cz);
 let slopeX=0,slopeY=0;
 if(params.processing==="LEAST_SQUARES"){
  // Normalize centered coordinates to avoid position-offset induced ill-conditioning.
  const scaleX=Math.max(...x.map(Math.abs)),scaleY=Math.max(...y.map(Math.abs));
  if(!scaleX)throw Error("Cannot fit profile without a horizontal span");
  const X=x.map(v=>v/scaleX);
  if(dataset.mode==="PROFILE"){
   const denominator=X.reduce((s,v)=>s+v*v,0);
   if(denominator<1e-12)throw Error("Ill-conditioned profile fit");
   slopeX=X.reduce((s,v,i)=>s+v*z[i],0)/denominator/scaleX;
  }else{
   if(!scaleY)throw Error("Cannot fit plane without a vertical grid span");
   const Y=y.map(v=>v/scaleY);
   const dot=(a:number[],b:number[])=>a.reduce((s,v,i)=>s+v*b[i],0);
   const N=Array(n).fill(1) as number[];
   const [intercept,a,b]=solve3([
    [n,dot(N,X),dot(N,Y)],
    [dot(N,X),dot(X,X),dot(X,Y)],
    [dot(N,Y),dot(X,Y),dot(Y,Y)]
   ],[z.reduce((s,v)=>s+v,0),dot(X,z),dot(Y,z)]);
   slopeX=a/scaleX;slopeY=b/scaleY;
   if(Math.abs(intercept)>1e-7*Math.max(1,Math.abs(cz)))throw Error("Unexpected plane offset");
  }
 }
 const residual=p.map((q,i)=>z[i]-slopeX*x[i]-slopeY*y[i]);
 const residualMean=mean(residual);
 const centered=residual.map(v=>v-residualMean);
 const ma=mean(centered.map(Math.abs)),rms=Math.sqrt(mean(centered.map(v=>v*v)));
 const pv=Math.max(...centered)-Math.min(...centered);
 if(![ma,rms,pv,slopeX,slopeY].every(Number.isFinite))throw Error("Numerically unstable processing");
 const deltaMa=params.reportedMeanAbsolute===null?null:Math.abs(params.reportedMeanAbsolute-ma);
 const deltaRms=params.reportedRms===null?null:Math.abs(params.reportedRms-rms);
 const both=[deltaMa,deltaRms].filter((v):v is number=>v!==null);
 return {version:replayVersion,mode:dataset.mode,processing:params.processing,count:n,
  grid:{x:dataset.xCount,y:dataset.yCount,spacingX:dataset.spacingX,spacingY:dataset.spacingY},
  coefficients:{intercept:cz-residualMean-slopeX*cx-slopeY*cy,slopeX,slopeY},
  meanAbsolute:ma,rms,peakToValley:pv,removedMean:cz,
  preview:p.filter((_,i)=>i%Math.max(1,Math.ceil(n/180))===0).slice(0,180).map(q=>{
   const i=p.indexOf(q);return {x:q.x,y:q.y,h:centered[i]};
  }),
  reported:{meanAbsolute:params.reportedMeanAbsolute,rms:params.reportedRms,tolerance:params.absoluteTolerance,
   absoluteDeltaMean:deltaMa,absoluteDeltaRms:deltaRms,
   withinTolerance:both.length?both.every(v=>v<=params.absoluteTolerance):null},
  caveat:"Demonstration descriptive amplitude metrics from an unfiltered height sample; NOT standardized Ra/Rq/Sa/Sq. Does not implement ISO profile/areal specification operators, instrument corrections, missing-point interpolation, uncertainty or a conformity decision."};
}
function canonical(value:unknown):unknown{
 if(Array.isArray(value))return value.map(canonical);
 if(value!==null&&typeof value==="object"){
  const obj=value as Record<string,unknown>;
  return Object.fromEntries(Object.keys(obj).sort().map(key=>[key,canonical(obj[key])]));
 }
 return value;
}
export function replayDigest(input:{sourceId:string;sourceSha256:string;input:Omit<ReplayInput,"expectedRevision">;
 methodSourceDigest:string|null;result:ReplayResult}){
 return createHash("sha256").update(JSON.stringify(canonical(input))).digest("hex");
}
