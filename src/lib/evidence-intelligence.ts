import {createHash} from "node:crypto";
import {z} from "zod";
import {evidenceDigest} from "@/lib/evidence-vault";
import {localAnalyze,type Requirement} from "@/lib/procedure-intelligence";
import {transcript,type Turn} from "@/lib/procedure-dialogue";

export type SourceAsset={
 id:string;requirementCode:string;filename:string;mimeType:string;sha256:string;sizeBytes:number;
 bytes:Uint8Array;
};
export type SourceReference={id:string;requirementCode:string;reference:string;description:string|null};
export type SourceReview={id:string;assetId:string;requirementCode:string;assetSha256:string;procedureSha256:string;
 disposition:string;rationale:string;reviewedBy:string;createdAt:Date};
export const reviewSchema=z.object({
 expectedRevision:z.number().int().nonnegative(),
 assetId:z.string().min(1).max(80),requirementCode:z.string().min(1).max(30),
 assetSha256:z.string().regex(/^[a-f0-9]{64}$/),procedureSha256:z.string().regex(/^[a-f0-9]{64}$/),
 disposition:z.enum(["LINK_CONFIRMED","MORE_EVIDENCE_NEEDED","POTENTIAL_DISCREPANCY","NOT_RELEVANT"]),
 rationale:z.string().trim().min(12).max(2500)
}).strict();
const wordRefs=/\b(?:[A-Z]{2,12}[-_/]\d{2,}[A-Z0-9-_/]*|[A-Z]{2,12}\d{4,}[A-Z0-9-_/]*)\b/g;
const adverse=/\b(expired|overdue|out.of.tolerance|invalid|rejected|failed|not traceable|not calibrated|no calibration|nonconforming|missing certificate)\b/i;
const positive=/\b(valid|current|within limits|accepted|calibrated|traceable|passed|compliant)\b/i;
const whitespace=(s:string)=>s.replace(/\s+/g," ").trim();
const limited=(s:string,n=300)=>s.length>n?s.slice(0,n-1)+"…":s;
export function identifiers(s:string){return [...new Set((s.match(wordRefs)||[]).map(x=>x.toUpperCase()))].slice(0,40)}
export function textSource(asset:SourceAsset){
 const integrity=asset.bytes.length===asset.sizeBytes&&evidenceDigest(asset.bytes)===asset.sha256;
 if(!integrity)return {integrity:false,readable:false,text:"",reason:"Checksum or byte-length mismatch"};
 if(asset.mimeType!=="text/plain")return {integrity:true,readable:false,text:"",reason:"PDF/images require manual review; text extraction is currently available only for UTF-8 TXT"};
 try{
  const value=new TextDecoder("utf-8",{fatal:true}).decode(asset.bytes);
  if(value.includes("\u0000"))return {integrity:false,readable:false,text:"",reason:"Invalid text evidence"};
  return {integrity:true,readable:true,text:value.slice(0,12000),reason:"UTF-8 text preview (up to 12,000 characters)"};
 }catch{return {integrity:false,readable:false,text:"",reason:"Invalid UTF-8 source"}}
}
export function evidenceMatrix(input:{
 requirements:Requirement[];turns:Turn[];assets:SourceAsset[];references:SourceReference[];
 reviews:SourceReview[];answers:Record<string,{answer?:string;comment?:string;reference?:string}>
}){
 const narrative=transcript(input.turns);
 const procedureSha256=createHash("sha256").update(narrative).digest("hex");
 const matched=localAnalyze(narrative,input.requirements).proposals;
 const rows=input.requirements.map(req=>{
  const direct=input.turns.filter(t=>t.requirementCode===req.code);
  const local=matched.find(p=>p.code===req.code);
  const procedurePassage=direct.length?direct[direct.length-1].text:local?.excerpt??"";
  const answer=input.answers[req.code];
  // Assessment references are included as unverified claims, never evidence of their validity.
  const sourceClaims=[procedurePassage,answer?.reference??"",answer?.comment??""].filter(Boolean).join(" ");
  const tokens=identifiers(sourceClaims);
  const files=input.assets.filter(a=>a.requirementCode===req.code);
  const evidenceRefs=input.references.filter(r=>r.requirementCode===req.code);
  const documents=files.map(a=>{
   const decoded=textSource(a);
   const ids=decoded.readable?identifiers(decoded.text):[];
   const same=tokens.filter(t=>ids.includes(t));
   const citedInNarrative=tokens.filter(t=>a.filename.toUpperCase().includes(t));
   const adjacentRefs=evidenceRefs.filter(r=>decoded.readable&&decoded.text.toUpperCase().includes(r.reference.toUpperCase()));
   const lines=decoded.readable?decoded.text.split(/\r?\n/).map(x=>x.trim()).filter(x=>x.length>=10).slice(0,300):[];
   const salient=lines.find(line=>same.some(t=>line.toUpperCase().includes(t)))??lines.find(line=>adverse.test(line))??"";
   const caution=decoded.readable&&adverse.test(decoded.text)&&positive.test(sourceClaims);
   const reviews=input.reviews.filter(r=>r.assetId===a.id&&r.requirementCode===req.code).sort((x,y)=>y.createdAt.getTime()-x.createdAt.getTime());
   const last=reviews[0]??null;
   const stale=Boolean(last&&(last.assetSha256!==a.sha256||last.procedureSha256!==procedureSha256));
   const status=!decoded.integrity?"INTEGRITY_ALERT":
    !decoded.readable?"MANUAL_DOCUMENT_REVIEW":
    caution?"POSSIBLE_CONTRADICTION":
    same.length?"IDENTIFIER_OVERLAP":
    citedInNarrative.length||adjacentRefs.length?"REFERENCE_LEAD":"TEXT_REVIEW_NEEDED";
   return {id:a.id,filename:a.filename,mimeType:a.mimeType,sizeBytes:a.sizeBytes,sha256:a.sha256,
    status,reason:decoded.reason,integrity:decoded.integrity,readable:decoded.readable,
    matchedIdentifiers:same,mentionedFilenameIdentifiers:citedInNarrative,
    excerpt:limited(whitespace(salient),400),possibleContradiction:caution,
    lastReview:last?{id:last.id,disposition:last.disposition,rationale:last.rationale,reviewedBy:last.reviewedBy,
     createdAt:last.createdAt,stale}:null};
  });
  const alerts:string[]=[];
  if(!procedurePassage)alerts.push("No procedure step identified for this requirement");
  if(!files.length&&!evidenceRefs.length)alerts.push("No evidence files or references linked to requirement");
  if(documents.some(d=>d.status==="POSSIBLE_CONTRADICTION"))alerts.push("Potential conflict: procedure claims a positive outcome but linked text contains adverse wording");
  if(documents.some(d=>d.status==="INTEGRITY_ALERT"))alerts.push("Integrity mismatch: evidence cannot be relied on");
  if(documents.some(d=>d.status==="MANUAL_DOCUMENT_REVIEW"))alerts.push("Non-text evidence must be inspected manually; filename and hash do not establish technical content");
  if(documents.some(d=>d.status==="TEXT_REVIEW_NEEDED"))alerts.push("Linked text has no matching reference identifier; verify document relevance");
  if(documents.some(d=>d.lastReview?.stale))alerts.push("Previous review used an older procedure version; review again");
  if(answer?.answer==="Conforms"&&(!documents.length||documents.every(d=>!d.lastReview||d.lastReview.stale)))
   alerts.push("Conformity recorded without a current operator evidence review in this workspace");
  return {code:req.code,title:req.text,procedurePassage:limited(procedurePassage,600),
   sourceTurnIds:direct.length?direct.map(t=>t.id):input.turns.filter(t=>local?.excerpt&&t.text.includes(local.excerpt)).map(t=>t.id),
   recordedAssessment:answer?.answer??"Not assessed",
   references:evidenceRefs.map(r=>({id:r.id,reference:r.reference,description:r.description})),
   documents,alerts};
 });
 return {procedureSha256,rows,metrics:{
  requirements:rows.length,withEvidence:rows.filter(r=>r.documents.length||r.references.length).length,
  needingAttention:rows.filter(r=>r.alerts.length).length,
  potentialContradictions:rows.reduce((n,r)=>n+r.documents.filter(d=>d.possibleContradiction).length,0),
  reviews:input.reviews.length
 },notice:"Document overlap and flagged language are screening leads, not proof of authenticity, contradiction, completeness or conformity. Every assessment requires technical review."};
}
