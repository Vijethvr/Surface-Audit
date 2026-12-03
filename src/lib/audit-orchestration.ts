import {buildDialogueView,type Turn,type Coverage} from "@/lib/procedure-dialogue";
import type {Requirement} from "@/lib/procedure-intelligence";
import {createHash} from "node:crypto";
export const orchestrationVersion="IAO-2026.1";
type Saved={answer?:string;comment?:string;reference?:string};
type EvidenceState={code:string;evidenceState:string;verified:boolean;documents:Array<{id:string;integrity:boolean}>;sourceDigest:string};
const rank:Record<Coverage,number>={possible_gap:0,documentation_gap:1,possible_exception:2,unmentioned:3,described:4,already_recorded:5};
export function orchestrate(turns:Turn[],requirements:Requirement[],saved:Record<string,Saved>,evidence:EvidenceState[]){
 const view=buildDialogueView(turns,requirements,saved);
 const rows=view.coverage.map(c=>{
  const req=requirements.find(r=>r.code===c.code)!;
  const ev=evidence.find(e=>e.code===c.code);
  const existing=saved[c.code];
  const exactSources=turns.filter(t=>c.sourceTurnIds.includes(t.id)&&c.excerpt&&t.text.includes(c.excerpt));
  const source=exactSources[exactSources.length-1];
  const draftEligible=Boolean(source&&c.excerpt&&!existing?.comment?.trim()&&!existing?.reference?.trim()&&(!existing?.answer||existing.answer==="Not assessed"));
  const state=ev?.evidenceState??"UNKNOWN";
  const evidenceConcern=["INTEGRITY_ALERT","STALE_REVIEW","TECHNICAL_EXCEPTION","NEEDS_MORE_EVIDENCE"].includes(state);
  const followUp=evidenceConcern?"Resolve the recorded technical evidence state ("+state.replaceAll("_"," ")+") for "+req.code+". Review the original records and document the verification performed.":c.followUp;
  const priority=evidenceConcern?0:rank[c.coverage]+1;
  const suggestion=source&&c.excerpt?{turnId:source.id,excerpt:c.excerpt,author:source.author,
   digest:createHash("sha256").update(JSON.stringify([orchestrationVersion,req.code,source.id,c.excerpt])).digest("hex")}:null;
  return {...c,phase:req.phase??null,expectedEvidence:req.expectedEvidence??null,verificationMethod:req.verificationMethod??null,
   evidenceState:state,verified:ev?.verified??false,documentCount:ev?.documents.length??0,priority,followUp,draftEligible,suggestion};
 });
 const queue=rows.filter(r=>r.coverage!=="already_recorded"||(!r.verified&&saved[r.code]?.answer==="Conforms")||r.priority===0)
  .sort((a,b)=>a.priority-b.priority||a.code.localeCompare(b.code));
 return {version:orchestrationVersion,rows,queue,metrics:{mapped:rows.filter(r=>r.suggestion).length,
  draftEligible:rows.filter(r=>r.draftEligible).length,openQuestions:queue.length,
  evidenceAlerts:rows.filter(r=>r.priority===0).length,verified:rows.filter(r=>r.verified).length},
  notice:"Local deterministic narrative mapping. A passage is an operator assertion, not verified evidence. No automatic findings, assessments or conformity decisions."};
}
