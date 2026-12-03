"use client";
import {useCallback,useEffect,useState} from "react";
import Link from "next/link";
type Document={id:string;filename:string;mimeType:string;sha256:string;integrity:boolean;accepted:boolean;
 evidenceReview:{id:string;disposition:string;current:boolean}|null};
type Row={code:string;phase:string;title:string;expectedEvidence:string;verificationMethod:string;
 standards:string[];assessment:string;evidenceState:string;verified:boolean;canVerify:boolean;
 sourceDigest:string;procedureSha256:string;documents:Document[];references:Array<{id:string;reference:string}>;
 sourceTurnCount:number;undecidedStandards:string[];blockers:string[];suggestedQuestion:string;
 lastReview:{id:string;state:string;assetId:string|null;rationale:string;verificationPerformed:string;actor:string;
 createdAt:string;stale:boolean}|null};
type Board={audit:{id:string;title:string;status:string;revision:number;client:string};
 rows:Row[];metrics:{total:number;verified:number;needingReview:number;technicalExceptions:number;withoutEvidence:number};
 limits:{hasTruncatedHistory:boolean};notice:string};
const dispositions=[
 {value:"VERIFIED",label:"Technically verified — expert attestation"},
 {value:"NEEDS_MORE_EVIDENCE",label:"Additional evidence required"},
 {value:"TECHNICAL_EXCEPTION",label:"Technical exception / discrepancy"},
 {value:"NOT_APPLICABLE",label:"Not applicable — documented rationale"}
] as const;
const pretty=(s:string)=>s.toLowerCase().replaceAll("_"," ").replace(/^./,x=>x.toUpperCase());
export default function Sufficiency({params}:{params:Promise<{id:string}>}){
 const [id,setId]=useState("");const [board,setBoard]=useState<Board|null>(null);
 const [phase,setPhase]=useState("ALL");const [filter,setFilter]=useState("ALL");const [picked,setPicked]=useState<Row|null>(null);
 const [state,setState]=useState<string>("NEEDS_MORE_EVIDENCE");const [assetId,setAssetId]=useState("");
 const [rationale,setRationale]=useState("");const [verificationPerformed,setVerificationPerformed]=useState("");
 const [editable,setEditable]=useState(false);const [busy,setBusy]=useState(false);const [error,setError]=useState("");const [notice,setNotice]=useState("");
 useEffect(()=>{void params.then(v=>setId(v.id))},[params]);
 useEffect(()=>{void fetch("/api/auth/session",{cache:"no-store"}).then(r=>r.json()).then(v=>setEditable(v.role==="ADMIN"||v.role==="EDITOR")).catch(()=>setEditable(false))},[]);
 const load=useCallback(async()=>{if(!id)return;const r=await fetch("/api/audits/"+encodeURIComponent(id)+"/sufficiency",{cache:"no-store"});
  const data=await r.json();if(!r.ok)throw Error(data.error??"Unable to load evidence sufficiency");setBoard(data);},[id]);
 useEffect(()=>{void load().catch(e=>setError(String(e)))},[load]);
 const choose=(row:Row)=>{
  setPicked(row);setState(row.lastReview?.stale?"NEEDS_MORE_EVIDENCE":row.lastReview?.state??"NEEDS_MORE_EVIDENCE");
  setAssetId(row.lastReview?.assetId??row.documents.find(d=>d.accepted)?.id??"");
  setRationale(row.lastReview?.rationale??"");setVerificationPerformed(row.lastReview?.verificationPerformed??"");
  setError("");setNotice("");
 };
 const save=async()=>{if(!board||!picked)return;setBusy(true);setError("");setNotice("");
  try{const r=await fetch("/api/audits/"+encodeURIComponent(id)+"/sufficiency",{
   method:"POST",headers:{"Content-Type":"application/json"},
   body:JSON.stringify({expectedRevision:board.audit.revision,requirementCode:picked.code,
    state,assetId:assetId||null,sourceDigest:picked.sourceDigest,rationale,verificationPerformed})});
   const data=await r.json();if(!r.ok)throw Error(data.error??"Unable to record technical assessment");
   setPicked(null);await load();setNotice("Source-bound technical review recorded. This did not change the audit's conformity assessment.");
  }catch(e){setError(e instanceof Error?e.message:"Unable to save technical review")}finally{setBusy(false)}
 };
 const visible=board?.rows.filter(r=>(phase==="ALL"||r.phase===phase)&&
  (filter==="ALL"||filter==="UNVERIFIED"&&!r.verified||filter==="STALE"&&r.evidenceState==="STALE_REVIEW"||
   filter==="EXCEPTIONS"&&["TECHNICAL_EXCEPTION","INTEGRITY_ALERT"].includes(r.evidenceState)))??[];
 const canEdit=editable&&board?.audit.status!=="COMPLETED"&&!board?.limits.hasTruncatedHistory;
 return <main className="suff-page">
  <header className="suff-head"><div><Link href={"/audits/"+encodeURIComponent(id)+"/smap"} className="management-return">Back to SMAP technical protocol</Link>
   <p className="eyebrow">SURFACE AUDIT · EVIDENCE SUFFICIENCY & TECHNICAL VERIFICATION</p>
   <h1>What is actually supported?</h1>
   <p>{board?.audit.title??"Technical review"} · {board?.audit.client??"Client"} · audit revision {board?.audit.revision??"—"}</p></div>
   <div className="suff-links"><Link href={"/audits/"+encodeURIComponent(id)+"/workflow-assurance"}>Analysis workflow assurance</Link><Link href={"/audits/"+encodeURIComponent(id)+"/data-replay"}>Numerical data replay</Link><Link href={"/audits/"+encodeURIComponent(id)+"/method-studio"}>Measurement Method Studio</Link><Link href={"/audits/"+encodeURIComponent(id)+"/evidence-intelligence"}>Inspect original evidence</Link>
    <Link href={"/audits/"+encodeURIComponent(id)+"/copilot"}>Procedure dialogue</Link>
    <Link href={"/audits/"+encodeURIComponent(id)+"/execute"}>Guided execution</Link></div></header>
  <div className="storage-banner">An uploaded file is not proof of performance. VERIFIED is a documented expert attestation of the specific technical check, not an automatic compliance claim, accredited measurement or certificate. Source changes invalidate earlier conclusions.</div>
  {error&&<p role="alert" className="storage-error">{error}</p>}
  {notice&&<p role="status" className="storage-banner">{notice}</p>}
  {board&&<><section className="suff-metrics">
   <div><small>Frozen criteria</small><strong>{board.metrics.total}</strong></div>
   <div><small>Expert-verified evidence</small><strong>{board.metrics.verified}</strong></div>
   <div><small>Pending / stale review</small><strong>{board.metrics.needingReview}</strong></div>
   <div><small>Exceptions / integrity alerts</small><strong>{board.metrics.technicalExceptions}</strong></div>
   <div><small>Without linked evidence</small><strong>{board.metrics.withoutEvidence}</strong></div></section>
   <div className="suff-filters"><label>Assurance phase<select value={phase} onChange={e=>setPhase(e.target.value)}>
    <option value="ALL">All 10 phases</option>{Array.from(new Set(board.rows.map(r=>r.phase))).map(p=><option key={p}>{p}</option>)}</select></label>
    <label>Evidence maturity<select value={filter} onChange={e=>setFilter(e.target.value)}>
     <option value="ALL">All evidence states</option><option value="UNVERIFIED">Not verified</option>
     <option value="STALE">Stale reviews</option><option value="EXCEPTIONS">Technical exceptions</option></select></label>
    <button className="secondary" type="button" disabled={busy} onClick={()=>void load().catch(e=>setError(String(e)))}>Refresh source basis</button>
   </div>
   <div className="suff-layout"><section className="suff-list">
    {visible.map(row=><article key={row.code} className="suff-criterion">
     <header><div><span className="suff-code">{row.phase} · {row.code}</span><h2>{row.title}</h2></div>
      <span className={"suff-status "+(row.verified?"verified":row.evidenceState==="TECHNICAL_EXCEPTION"||row.evidenceState==="INTEGRITY_ALERT"?"caution":"")}>{pretty(row.evidenceState)}</span></header>
     <div className="suff-criterion-context"><div><b>EXPECTED TECHNICAL EVIDENCE</b><p>{row.expectedEvidence}</p></div>
      <div><b>VERIFICATION APPROACH</b><p>{row.verificationMethod}</p></div></div>
     <p className="suff-sources">{row.sourceTurnCount} requirement-specific procedure note(s) · {row.documents.length} file(s) · {row.references.length} document reference(s) · Audit answer: {row.assessment}</p>
     {row.documents.length>0&&<div className="suff-docs">{row.documents.map(doc=><div key={doc.id}><span>{doc.filename}</span>
      <small>{doc.accepted?"Current expert relevance review":doc.integrity?"Expert source review missing":"Integrity mismatch"}</small>
      <a href={"/api/audits/"+encodeURIComponent(id)+"/assets/"+encodeURIComponent(doc.id)}>Original source</a></div>)}</div>}
     {row.blockers.length>0&&<div className="suff-blockers"><strong>Open evidence questions</strong>
      <ul>{row.blockers.map((b,i)=><li key={i}>{b}</li>)}</ul></div>}
     <p className="suff-next"><b>Next useful question:</b> {row.suggestedQuestion}</p>
     {row.lastReview&&<div className="suff-review"><b>{row.lastReview.stale?"Prior review — source basis changed":"Current technical review"} · {pretty(row.lastReview.state)}</b>
      <p>{row.lastReview.rationale}</p><small>Reviewed by {row.lastReview.actor} · {new Date(row.lastReview.createdAt).toLocaleString("en-GB")}</small></div>}
     {canEdit&&<button className="secondary" type="button" onClick={()=>choose(row)}>Document technical sufficiency review</button>}
    </article>)}
    {visible.length===0&&<p>No criteria match the selected filters.</p>}
   </section><aside className="suff-side"><h2>Four different questions</h2>
    <p><b>Described:</b> Did the operator say what they did?</p>
    <p><b>Documented:</b> Can we locate a relevant original source?</p>
    <p><b>Reviewed:</b> Did someone examine and confirm the source is relevant?</p>
    <p><b>Technically verified:</b> Did the auditor record exactly what was checked against the criterion, and is that conclusion still supported by the current source basis?</p>
    <h3>Not a compliance engine</h3><p>Evidence sufficiency is not a conformity or calibration decision. Surface parameters, limits, uncertainty and applicable contractual rules must still be evaluated by a competent assessor.</p>
    <Link href={"/audits/"+encodeURIComponent(id)+"/smap"}>SMAP methodology & standards →</Link></aside></div>
   <footer className="management-footer">{board.notice}</footer></>}
  {picked&&board&&<div className="suff-modal-wrap"><section className="suff-modal" role="dialog" aria-modal="true" aria-labelledby="suff-modal-title">
   <header><h2 id="suff-modal-title">{picked.code} · Technical evidence review</h2>
    <button type="button" className="secondary" onClick={()=>setPicked(null)}>Close</button></header>
   <p>{picked.title}</p>
   <label>Evidence disposition<select value={state} onChange={e=>setState(e.target.value)}>
    {dispositions.map(d=><option key={d.value} value={d.value}>{d.label}</option>)}</select></label>
   <label>Linked source document<select value={assetId} onChange={e=>setAssetId(e.target.value)}>
    <option value="">No selected file</option>{picked.documents.map(d=><option value={d.id} key={d.id}>{d.filename}{d.accepted?" · expert-reviewed":""}</option>)}</select></label>
   {state==="VERIFIED"&&!picked.canVerify&&<p className="suff-warning">Verification is blocked until at least one linked source has a current positive expert relevance review, valid file integrity and resolved standards applicability. Record the source review and governing edition first.</p>}
   <label>Technical verification performed<textarea rows={4} maxLength={2000} value={verificationPerformed}
    onChange={e=>setVerificationPerformed(e.target.value)} placeholder="Specify what was independently examined (method, instrument data, values, units, uncertainty, acceptance rule, dates, source pages) and the verification performed."/></label>
   <label>Rationale, limitations and required follow-up<textarea rows={4} maxLength={2500} value={rationale}
    onChange={e=>setRationale(e.target.value)} placeholder="Explain what is supported, what remains unproven, and the next required action."/></label>
   <p>Saving appends a source-bound, time-stamped operator record. It does not update the conformity decision. Any subsequent procedure, evidence or applicability change can mark this review stale.</p>
   <button className="primary" type="button" disabled={busy||verificationPerformed.trim().length<20||rationale.trim().length<20||state==="VERIFIED"&&(!picked.canVerify||!assetId||!picked.documents.some(d=>d.id===assetId&&d.accepted))}
    onClick={()=>void save()}>{busy?"Saving…":"Save technical review"}</button>
  </section></div>}
 </main>;
}
