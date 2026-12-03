"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
type Question={id:string;kind:string;phase:string;priority:string;status:string;question:string;
 observed:string[];hypothesis:string;stepIds:string[];locators:string[];sourceDigest:string};
type Answer={id:string;questionId:string;workflowReviewId:string;disposition:string;response:string;
 verificationBasis:string;sourceLocator:string|null;actor:string;createdAt:string;stale:boolean};
type Board={audit:{id:string;title:string;client:string;revision:number;status:string};
 currentWorkflow:{id:string;sourceDigest:string;stale:boolean;manifestAssetId:string;reportAssetId:string}|null;
 questions:Question[];answers:Answer[];metrics:{total:number;resolved:number;unresolved:number;highPriorityOpen:number}|null;
 contextError:string|null;notice:string};
const label=(v:string)=>v.replaceAll("_"," ").toLowerCase().replace(/^./,x=>x.toUpperCase());
export default function TechnicalInterview({params}:{params:Promise<{id:string}>}){
 const [id,setId]=useState("");const [board,setBoard]=useState<Board|null>(null);
 const [selected,setSelected]=useState("");const [disposition,setDisposition]=useState("EVIDENCE_REQUESTED");
 const [response,setResponse]=useState("");const [basis,setBasis]=useState("");const [locator,setLocator]=useState("");
 const [editable,setEditable]=useState(false);const [busy,setBusy]=useState(false);const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 useEffect(()=>{void params.then(x=>setId(x.id))},[params]);
 useEffect(()=>{void fetch("/api/auth/session",{cache:"no-store"}).then(r=>r.json()).then(d=>
  setEditable(d.role==="ADMIN"||d.role==="EDITOR")).catch(()=>setEditable(false))},[]);
 useEffect(()=>{if(!id)return;void fetch("/api/audits/"+encodeURIComponent(id)+"/technical-interview",
  {cache:"no-store"}).then(async r=>{const d=await r.json();if(!r.ok)throw Error(d.error??"Unable to load interview");
   setBoard(d);setSelected(old=>d.questions.some((q:Question)=>q.id===old)?old:d.questions[0]?.id??"")})
  .catch(e=>setError(String(e)))},[id]);
 const q=board?.questions.find(x=>x.id===selected);
 const latest=board?.answers.find(a=>a.questionId===selected&&!a.stale);
 const save=async()=>{
  if(!board?.currentWorkflow||!q)return;
  setBusy(true);setError("");setNotice("");
  try{
   const res=await fetch("/api/audits/"+encodeURIComponent(id)+"/technical-interview",{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({expectedRevision:board.audit.revision,
     workflowReviewId:board.currentWorkflow.id,sourceDigest:board.currentWorkflow.sourceDigest,
     questionId:q.id,disposition,response,verificationBasis:basis,sourceLocator:locator||undefined})});
   const data=await res.json();if(!res.ok)throw Error(data.error??"Unable to record response");
   const refreshed=await fetch("/api/audits/"+encodeURIComponent(id)+"/technical-interview",{cache:"no-store"});
   const next=await refreshed.json();if(!refreshed.ok)throw Error(next.error??"Unable to refresh");
   setBoard(next);setResponse("");setBasis("");setLocator("");
   setNotice("Immutable technical response saved. It does not change conformity or audit approval.");
  }catch(e){setError(e instanceof Error?e.message:"Unable to save")}
  finally{setBusy(false)}
 };
 const canEdit=editable&&board?.audit.status!=="COMPLETED";
 return <main className="management-shell">
  <div className="management-header"><div><p className="eyebrow">SMAP / CTI-2026.1</p>
   <h1>Contextual Technical Interview</h1>
   <p>Question processing choices, locate original evidence and preserve a technical rationale—without re-running the measurement software.</p></div>
   <Link href={"/audits/"+encodeURIComponent(id)+"/workflow-assurance"}>Workflow Assurance →</Link><Link href={"/audits/"+encodeURIComponent(id)+"/technical-improvement"}>Improvement plan →</Link><Link href={"/audits/"+encodeURIComponent(id)+"/execute"}>Guided audit →</Link></div>
  {error&&<p role="alert" className="storage-error">{error}</p>}
  {notice&&<p role="status" className="storage-banner">{notice}</p>}
  {board&&<><p><strong>{board.audit.client} · {board.audit.title}</strong> · Audit revision {board.audit.revision}</p>
   <p className="wa-disclaimer">{board.notice}</p>
   {board.contextError?<section className="wa-section"><h2>Interview prerequisite</h2>
    <p>{board.contextError}</p><Link href={"/audits/"+encodeURIComponent(id)+"/workflow-assurance"}>
     Inspect or renew the independent workflow review →</Link></section>:<>
    <section className="wa-metrics">
     <div><small>Grounded questions</small><strong>{board.metrics?.total}</strong></div>
     <div><small>Human-dispositioned</small><strong>{board.metrics?.resolved}</strong></div>
     <div><small>Open questions</small><strong>{board.metrics?.unresolved}</strong></div>
     <div><small>High-priority open</small><strong>{board.metrics?.highPriorityOpen}</strong></div>
    </section>
    <div className="wa-layout"><section className="wa-main">
     <article className="wa-section"><h2>01 · Technical questions by workflow area</h2>
      <p>Prioritized by absence or incompleteness of source descriptions, not by a predicted nonconformity. Select any question to record the outcome of an independent interview.</p>
      <div className="wa-area-list">{board.questions.map(x=>{
       const a=board.answers.find(v=>v.questionId===x.id&&!v.stale);
       return <button key={x.id} type="button" className="secondary" onClick={()=>setSelected(x.id)}
        aria-pressed={selected===x.id} style={{textAlign:"left",display:"block",width:"100%",marginBottom:8}}>
        <strong>{x.phase} · {label(x.kind)}</strong> · {x.priority} priority · {a?label(a.disposition):"Unanswered"}
        <span style={{display:"block",fontWeight:400}}>{x.question}</span></button>})}</div>
     </article>
     {q&&<article className="wa-section"><h2>02 · Examine {label(q.kind)}</h2>
      <p><strong>Question:</strong> {q.question}</p>
      <p><strong>Documentation state:</strong> {label(q.status)} · <strong>Priority:</strong> {q.priority}</p>
      <h3>Observed in the transcribed manifest (not independently verified)</h3>
      {q.observed.length?q.observed.map((line,i)=><p key={i}>{line}</p>):<p>No operation of this type is described.</p>}
      <p><strong>Source locators:</strong> {q.locators.join(" · ")||"None supplied"}</p>
      <p><strong>Hypothesis requiring investigation:</strong> {q.hypothesis}</p>
      <p className="wa-disclaimer">No inference here establishes that a step was omitted or technically incorrect. Confirm against the original report and governing contractual context.</p>
      <div className="wa-originals">
       <a href={"/api/audits/"+encodeURIComponent(id)+"/assets/"+encodeURIComponent(board.currentWorkflow!.reportAssetId)}>Download original report</a>
       <a href={"/api/audits/"+encodeURIComponent(id)+"/assets/"+encodeURIComponent(board.currentWorkflow!.manifestAssetId)}>Download source manifest</a>
      </div>
      {latest&&<div className="wa-history"><strong>Latest response: {label(latest.disposition)}</strong>
       <p>{latest.response}</p><p><b>Verification basis:</b> {latest.verificationBasis}</p>
       <small>{latest.actor} · {new Date(latest.createdAt).toLocaleString("en-GB")}</small></div>}
      <h3>Record human response</h3>
      <label>Disposition<select value={disposition} onChange={e=>setDisposition(e.target.value)}>
       <option value="EVIDENCE_REQUESTED">Evidence requested</option>
       <option value="OPEN">Still open</option>
       <option value="ANSWERED">Answered with source locator</option>
       <option value="NOT_APPLICABLE">Not applicable, with rationale</option>
       <option value="ESCALATED">Escalated for technical expert review</option></select></label>
      <label>Interview response<textarea rows={4} value={response} onChange={e=>setResponse(e.target.value)}
       placeholder="What did the engineer explain? Separate stated facts from unconfirmed assumptions."/></label>
      <label>Verification performed and limitations<textarea rows={3} value={basis} onChange={e=>setBasis(e.target.value)}
       placeholder="Specify which original pages, settings, contractual editions and calculations were actually checked."/></label>
      <label>Original source locator (required for Answered)<input value={locator} onChange={e=>setLocator(e.target.value)}
       placeholder="Report p. 4, processing step 6, or referenced original record"/></label>
      {canEdit&&<button className="primary" type="button" disabled={busy||response.trim().length<20||
       basis.trim().length<12||(disposition==="ANSWERED"&&!locator.trim())} onClick={()=>void save()}>
       {busy?"Saving…":"Save immutable interview response"}</button>}
      {!canEdit&&<p>Read-only role or completed audit: no further changes permitted.</p>}
     </article>}
     <section className="wa-section"><h2>03 · Full response history</h2>
      {!board.answers.length&&<p>No responses recorded. Interview questions remain investigation leads.</p>}
      {board.answers.map(a=><div className="wa-history" key={a.id}>
       <strong>{label(a.disposition)} · {board.questions.find(q=>q.id===a.questionId)?.kind??"Previous evidence context"}</strong>
       {a.stale&&<p>STALE — source or governing context no longer matches.</p>}
       <p>{a.response}</p><p><b>Verification:</b> {a.verificationBasis} · {a.sourceLocator||"No locator"}</p>
       <small>{a.actor} · {new Date(a.createdAt).toLocaleString("en-GB")}</small>
      </div>)}
     </section>
    </section><aside className="wa-side">
     <h2>Assurance boundary</h2><p><b>Observation:</b> exactly what is written in the operator-curated source.</p>
     <p><b>Hypothesis:</b> technical uncertainty worth investigating, never an established defect.</p>
     <p><b>Conclusion:</b> an attributed human explanation tied to the exact workflow review and original locator.</p>
     <p>Responses do not independently authenticate a report, calculate standardized texture parameters, change SMAP assessments, or issue conformity decisions.</p>
     <Link href={"/audits/"+encodeURIComponent(id)+"/smap"}>SMAP protocol →</Link>
    </aside></div>
   </>}
  </>}
 </main>;
}
