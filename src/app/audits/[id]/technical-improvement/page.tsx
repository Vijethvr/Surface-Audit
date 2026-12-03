"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
type Candidate={question:{id:string;phase:string;kind:string;question:string;sourceDigest:string;stepIds:string[];locators:string[]};answer:{id:string;response:string;disposition:string;actor:string};requirements:Array<{code:string;text:string}>};
type Row={id:string;requirementCode:string;state:string;actor:string;rationale:string;sourceCurrent:boolean;finding:{id:string;title:string;status:string;actions:Array<{id:string;description:string;owner:string;status:string}>}|null;closureCandidates:Array<{id:string;filename:string;basisDigest:string;uploadedBy:string}>;latestReview:{disposition:string;rationale:string;actor:string}|null;reviewHistory:Array<{id:string;disposition:string;rationale:string;actor:string;createdAt:string}>};
type Board={audit:{id:string;title:string;revision:number;status:string};candidates:Candidate[];rows:Row[];metrics:{plans:number;accepted:number;unresolved:number;stale:number};contextError:string|null;notice:string};
const initial={title:"",findingDescription:"",severity:"MEDIUM",rationale:"",action:"",owner:"",dueDate:""};
export default function TechnicalImprovement({params}:{params:Promise<{id:string}>}){
 const [id,setId]=useState("");const [board,setBoard]=useState<Board|null>(null);
 const [role,setRole]=useState("");const [selected,setSelected]=useState("");const [req,setReq]=useState("");
 const [form,setForm]=useState(initial);const [reviewPlan,setReviewPlan]=useState("");const [closure,setClosure]=useState("");
 const [reviewNote,setReviewNote]=useState("");const [disposition,setDisposition]=useState("ACCEPTED");
 const [busy,setBusy]=useState(false);const [error,setError]=useState("");const [notice,setNotice]=useState("");
 const endpoint="/api/audits/"+encodeURIComponent(id)+"/technical-improvement";
 useEffect(()=>{void params.then(p=>setId(p.id));void fetch("/api/auth/session",{cache:"no-store"}).then(r=>r.json()).then(d=>setRole(d.role??"")).catch(()=>{})},[params]);
 async function reload(url=endpoint){const r=await fetch(url,{cache:"no-store"});const data=await r.json();if(!r.ok)throw Error(data.error??"Unable to load improvement plan");setBoard(data)}
 useEffect(()=>{if(id)void reload().catch(e=>setError(String(e)))},[id]); // endpoint is derived from id
 const candidate=board?.candidates.find(c=>c.answer.id===selected);
 const row=board?.rows.find(p=>p.id===reviewPlan);
 const file=row?.closureCandidates.find(c=>c.id===closure);
 const editable=(role==="ADMIN"||role==="EDITOR")&&board?.audit.status!=="COMPLETED";
 const reviewer=(role==="ADMIN"||role==="REVIEWER")&&board?.audit.status!=="COMPLETED";
 async function mutate(method:string,payload:unknown){setBusy(true);setError("");setNotice("");try{
  const r=await fetch(endpoint,{method,headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
  const d=await r.json();if(!r.ok)throw Error(d.error??"Unable to save");
  await reload();setNotice(method==="POST"?"Finding and corrective action created with immutable interview provenance.":"Independent closure review recorded.");
  if(method==="POST"){setSelected("");setReq("");setForm(initial)}else{setReviewNote("");setClosure("")}
 }catch(e){setError(e instanceof Error?e.message:String(e))}finally{setBusy(false)}}
 function field(key:keyof typeof initial,label:string,multiline=false){return <label>{label}{multiline?<textarea rows={3} value={form[key]} onChange={e=>setForm(f=>({...f,[key]:e.target.value}))}/>:<input value={form[key]} onChange={e=>setForm(f=>({...f,[key]:e.target.value}))}/>}</label>}
 return <main className="management-shell">
 <header className="management-header"><div><p className="eyebrow">SMAP / TAIP-2026.1</p><h1>Technical Assurance Review & Improvement Plan</h1><p>Connect an investigated gap to a human-confirmed finding, accountable action and independently reviewed closure evidence.</p></div>
 <Link href={"/audits/"+encodeURIComponent(id)+"/technical-interview"}>Technical interview →</Link></header>
 {error&&<p role="alert" className="storage-error">{error}</p>}{notice&&<p role="status" className="storage-banner">{notice}</p>}
 {board&&<><h2>{board.audit.title}</h2><p>{board.notice}</p>{board.contextError&&<p className="storage-error">{board.contextError}</p>}
 <section className="wa-metrics"><div><small>Plans</small><strong>{board.metrics.plans}</strong></div><div><small>Accepted</small><strong>{board.metrics.accepted}</strong></div><div><small>Unresolved</small><strong>{board.metrics.unresolved}</strong></div><div><small>Stale source</small><strong>{board.metrics.stale}</strong></div></section>
 <div className="wa-layout"><section className="wa-main">
 <article className="wa-section"><h2>01 · Confirm an improvement opportunity</h2><p>Only current human interview responses marked open, escalated or evidence requested are eligible. No finding is created until an operator explicitly confirms it.</p>
 <label>Interview response<select value={selected} onChange={e=>{setSelected(e.target.value);setReq("")}}><option value="">Select an investigated gap</option>{board.candidates.map(c=><option key={c.answer.id} value={c.answer.id}>{c.question.phase} · {c.question.kind} · {c.answer.disposition}</option>)}</select></label>
 {!board.candidates.length&&<p>No current, unlinked eligible responses. Record or renew an interview response first.</p>}
 {candidate&&<><p><strong>{candidate.question.question}</strong></p><p>{candidate.answer.response}</p><p>Original step IDs: {candidate.question.stepIds.join(", ")||"Not documented"} · Locators: {candidate.question.locators.join(", ")||"Not documented"}</p>
 <label>Frozen SMAP requirement<select value={req} onChange={e=>setReq(e.target.value)}><option value="">Choose matching requirement</option>{candidate.requirements.map(c=><option key={c.code} value={c.code}>{c.code} · {c.text}</option>)}</select></label>
 {field("title","Finding title")}{field("findingDescription","Human-confirmed observation and technical consequence",true)}
 <label>Human-assigned severity<select value={form.severity} onChange={e=>setForm(f=>({...f,severity:e.target.value}))}>{["LOW","MEDIUM","HIGH","CRITICAL"].map(s=><option key={s}>{s}</option>)}</select></label>
 {field("rationale","Rationale for creating a finding (not an automatic nonconformity)",true)}
 {field("action","Corrective action and intended outcome",true)}{field("owner","Action owner")}
 <label>Due date<input type="date" value={form.dueDate} onChange={e=>setForm(f=>({...f,dueDate:e.target.value}))}/></label>
 {editable&&<button className="primary" disabled={busy||!req||form.title.trim().length<8||form.findingDescription.trim().length<30||form.rationale.trim().length<30||form.action.trim().length<15||form.owner.trim().length<2} onClick={()=>void mutate("POST",{expectedRevision:board.audit.revision,questionId:candidate.question.id,answerId:candidate.answer.id,sourceDigest:candidate.question.sourceDigest,requirementCode:req,...form,dueDate:form.dueDate||null})}>Confirm finding and action</button>}</>}
 </article>
 <article className="wa-section"><h2>02 · Track resolution</h2><p>Manage corrective action execution and verified closure in the existing audit workspace. Upload closure evidence under the matching requirement.</p>
 <Link href={"/?audit="+encodeURIComponent(id)}>Open existing audit workspace →</Link>
 {board.rows.map(p=><div key={p.id} className="wa-history"><strong>{p.requirementCode} · {p.finding?.title??"Missing finding"} · {p.state.replaceAll("_"," ")}</strong><p>{p.rationale}</p>
 {p.finding?.actions.map(a=><p key={a.id}>{a.owner} · {a.status} · {a.description}</p>)}<p>Finding status: {p.finding?.status??"Unavailable"}</p>
 <button className="secondary" onClick={()=>{setReviewPlan(p.id);setClosure("");setReviewNote("")}}>Inspect closure review</button></div>)}
 </article>
 {row&&<article className="wa-section"><h2>03 · Independent closure evidence review</h2><p>{row.finding?.title} · {row.state}</p>
 <p>The reviewer must differ from the plan author and closure evidence uploader. Acceptance requires a closed finding and verified corrective actions; a rejection remains unresolved.</p>
 <label>Integrity-checked closure evidence<select value={closure} onChange={e=>setClosure(e.target.value)}><option value="">Select original closure evidence</option>{row.closureCandidates.map(c=><option key={c.id} value={c.id}>{c.filename} · {c.uploadedBy}</option>)}</select></label>
 {file&&<p><a href={"/api/audits/"+encodeURIComponent(id)+"/assets/"+encodeURIComponent(file.id)}>Download original closure file</a></p>}
 <label>Review disposition<select value={disposition} onChange={e=>setDisposition(e.target.value)}><option value="ACCEPTED">Accept closure evidence</option><option value="REJECTED">Reject closure evidence</option></select></label>
 <label>Technical review rationale<textarea rows={4} value={reviewNote} onChange={e=>setReviewNote(e.target.value)}/></label>
 {reviewer&&<button className="primary" disabled={busy||!file||!row.sourceCurrent||reviewNote.trim().length<30||(disposition==="ACCEPTED"&&!["READY_FOR_REVIEW","REVIEW_REQUIRED","ACCEPTED"].includes(row.state))} onClick={()=>file&&void mutate("PATCH",{expectedRevision:board.audit.revision,planId:row.id,closureAssetId:file.id,basisDigest:file.basisDigest,disposition,rationale:reviewNote})}>Record independent decision</button>}
 {row.reviewHistory.map(v=><div className="wa-history" key={v.id}><strong>{v.disposition} · {v.actor}</strong><p>{v.rationale}</p><small>{new Date(v.createdAt).toLocaleString("en-GB")}</small></div>)}
 </article>}
 </section><aside className="wa-side"><h2>Traceable improvement loop</h2><p>Requirement → documented workflow step → interview response → human-confirmed finding → CAPA → original closure evidence → independent acceptance.</p><p>Acceptance is bound to the exact workflow context, action state and closure-file hash; source changes require re-review. Final audit approval remains separate.</p>
 <Link href={"/reports/"+encodeURIComponent(id)}>Audit report →</Link></aside></div></>}
 </main>;
}
