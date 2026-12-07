import {spawn} from "node:child_process";
import {createHash} from "node:crypto";
import {evidenceDigest,maxEvidenceBytes} from "@/lib/evidence-vault";
import type {SourceAsset} from "@/lib/evidence-intelligence";
import type {Requirement} from "@/lib/procedure-intelligence";

export const documentVersion="DIP-2026.1";
const maxPages=12,maxPageChars=12000,maxTotalChars=36000,maxOutput=1024*1024;
type Page={page:number;text:string;sha256:string;truncated:boolean};
type Projection={version:string;assetSha256:string;state:"EXTRACTED"|"MANUAL_REVIEW"|"INTEGRITY_ALERT"|"EXTRACTION_UNAVAILABLE"|"EXTRACTION_FAILED";pageCount:number|null;pages:Page[];partial:boolean;reason:string};
const hash=(v:string)=>createHash("sha256").update(v,"utf8").digest("hex");
// One bounded extraction at a time per Node process. Never execute commands supplied by the browser.
let active=false;
async function utility(command:"pdfinfo"|"pdftotext",args:string[],bytes:Uint8Array){
 return new Promise<Buffer>((resolve,reject)=>{
  const child=spawn(command,args,{shell:false,windowsHide:true,stdio:["pipe","pipe","pipe"],env:{...process.env,LC_ALL:"C",LANG:"C"}});
  const chunks:Buffer[]=[];let total=0;let settled=false;
  const finish=(error?:Error)=>{if(settled)return;settled=true;clearTimeout(timer);if(error){child.kill();reject(error)}else resolve(Buffer.concat(chunks))};
  const timer=setTimeout(()=>finish(Error("EXTRACTION_TIMEOUT")),5000);
  child.on("error",e=>finish(Error((e as NodeJS.ErrnoException).code==="ENOENT"?"UTILITY_UNAVAILABLE":"EXTRACTION_FAILED")));
  child.stdout.on("data",(chunk:Buffer)=>{total+=chunk.length;if(total>maxOutput)finish(Error("OUTPUT_LIMIT"));else if(!settled)chunks.push(chunk)});
  child.stderr.resume();child.stdin.on("error",()=>{});
  child.on("close",code=>finish(code===0?undefined:Error("EXTRACTION_FAILED")));
  child.stdin.end(Buffer.from(bytes));
 });
}
export async function extractPdf(asset:SourceAsset):Promise<Projection>{
 const base={version:documentVersion,assetSha256:asset.sha256,pageCount:null,pages:[],partial:false} as const;
 if(asset.bytes.length!==asset.sizeBytes||evidenceDigest(asset.bytes)!==asset.sha256)return {...base,pages:[],state:"INTEGRITY_ALERT",reason:"Original evidence checksum or length mismatch."};
 if(asset.mimeType!=="application/pdf"||asset.bytes.length>maxEvidenceBytes||asset.bytes.length<8)return {...base,pages:[],state:"MANUAL_REVIEW",reason:"Only bounded original PDF files are supported."};
 if(active)return {...base,pages:[],state:"EXTRACTION_UNAVAILABLE",reason:"Another document extraction is active; retry manually."};
 active=true;
 try{
  const info=(await utility("pdfinfo",["-"],asset.bytes)).toString("utf8");
  if(/^Encrypted:\s+yes/im.test(info))return {...base,pages:[],state:"MANUAL_REVIEW",reason:"Encrypted PDF requires manual review."};
  const count=Number(info.match(/^Pages:\s+(\d+)\s*$/m)?.[1]);
  if(!Number.isSafeInteger(count)||count<1)return {...base,pages:[],state:"EXTRACTION_FAILED",reason:"Could not establish physical page count."};
  const limit=Math.min(count,maxPages);
  const raw=(await utility("pdftotext",["-f","1","-l",String(limit),"-layout","-enc","UTF-8","-","-"],asset.bytes)).toString("utf8");
  const segments=raw.split("\f");if(segments[segments.length-1]==="")segments.pop();
  if(segments.length!==limit)return {...base,pages:[],pageCount:count,state:"EXTRACTION_FAILED",reason:"Page boundaries could not be established reliably."};
  const pages:Page[]=[];let remaining=maxTotalChars;
  for(let i=0;i<segments.length;i++){
   const full=segments[i].trim();const text=full.slice(0,Math.min(maxPageChars,remaining));remaining-=text.length;
   pages.push({page:i+1,text,sha256:hash(text),truncated:text.length<full.length});
  }
  const partial=count>limit||pages.some(p=>p.truncated||p.text.length<12);
  return {...base,pageCount:count,pages,state:pages.some(p=>p.text.length>=12)?"EXTRACTED":"MANUAL_REVIEW",partial,
   reason:"Physical PDF page numbers; locally extracted text only. Layout, symbols, tables and reading order may differ from the original. Blank or scanned pages require manual inspection."};
 }catch(e){return {...base,pages:[],state:e instanceof Error&&e.message==="UTILITY_UNAVAILABLE"?"EXTRACTION_UNAVAILABLE":"EXTRACTION_FAILED",reason:e instanceof Error&&e.message==="UTILITY_UNAVAILABLE"?"Install Poppler pdfinfo and pdftotext on the local server PATH.":"PDF extraction failed or exceeded its time/output limits; inspect the original manually."}}
 finally{active=false}
}
const topics=[
 {kind:"CALIBRATION",pattern:/\b(calibrat\w*|certificate|traceab\w*|reference artefact|reference artifact)\b/i,phases:["P03","P04"]},
 {kind:"ACQUISITION",pattern:/\b(stylus|objective|sensor|sampling|resolution|measurement length|field of view|profilometer)\b/i,phases:["P02","P03","P05"]},
 {kind:"PROCESSING",pattern:/\b(filter\w*|cut.off|nesting index|levell?ing|form removal|Gaussian)\b/i,phases:["P06"]},
 {kind:"PARAMETER",pattern:/\b(Ra|Rq|Rz|Rt|Sa|Sq|Sz|Sdr|Sal|Str)\b/,phases:["P01","P06","P08"]},
 {kind:"UNCERTAINTY",pattern:/\b(uncertainty|coverage factor|expanded uncertainty|guard band|decision rule|tolerance)\b/i,phases:["P07","P08"]}
];
export function documentLeads(pages:Page[],requirements:Requirement[]){
 return pages.flatMap(p=>topics.flatMap(t=>{
  const line=p.text.split(/\r?\n/).find(l=>t.pattern.test(l)&&l.trim().length>=12);
  if(!line)return [];
  return [{page:p.page,pageSha256:p.sha256,topic:t.kind,excerpt:line.trim().slice(0,500),candidateCodes:requirements.filter(r=>r.phase&&t.phases.includes(r.phase)).map(r=>r.code),notice:"Text screening lead; confirm original page, context and relevance."}];
 })).slice(0,40);
}
