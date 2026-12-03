"use client";
import {useCallback,useEffect,useMemo,useState} from "react";
import Link from "next/link";
type Criterion={code:string;text:string;phase:string;expectedEvidence:string;verificationMethod:string;
 standards:string[];applicability:"PROFILE"|"AREAL";assessment:string};
type Phase={id:string;title:string;purpose:string;total:number;assessed:number;criteria:Criterion[]};
type Standard={id:string;designation:string;title:string;role:string;url:string;
 linkedCriteria:string[];decision:{disposition:string;designation:string;governingDocument:string;rationale:string;actor:string;createdAt:string}|null};
type Board={audit:{id:string;title:string;client:string;status:string;revision:number};
 protocol:{title:string;revision:string;release:string;method:string;mode:"PROFILE"|"AREAL"};
 phases:Phase[];standards:Standard[];undecided:string[];decisionCount:number;status:{
 standardsDecided:number;standardsTotal:number;requirementsAssessed:number;requirementsTotal:number;hasUndecidedReferences:boolean};notice:string};
const decisions=[{value:"APPLICABLE",label:"Applies to this audit"},{value:"NOT_APPLICABLE",label:"Not applicable (justify)"},{value:"CONTRACTUAL_OVERRIDE",label:"Different contractual edition or reference"}] as const;
export default function SmapAssurance({params}:{params:Promise<{id:string}>}){
 const [id,setId]=useState("");const [board,setBoard]=useState<Board|null>(null);
 const [phase,setPhase]=useState("P01");const [tab,setTab]=useState<"protocol"|"standards">("protocol");
 const [picked,setPicked]=useState<Standard|null>(null);const [disposition,setDisposition]=useState("APPLICABLE");
 const [designation,setDesignation]=useState("");const [governingDocument,setGoverningDocument]=useState("");const [rationale,setRationale]=useState("");
 const [editable,setEditable]=useState(false);const [busy,setBusy]=useState(false);const [error,setError]=useState("");const [notice,setNotice]=useState("");
 useEffect(()=>{void params.then(p=>setId(p.id))},[params]);
 useEffect(()=>{void fetch("/api/auth/session",{cache:"no-store"}).then(r=>r.json()).then(v=>setEditable(v.role==="ADMIN"||v.role==="EDITOR")).catch(()=>setEditable(false))},[]);
 const load=useCallback(async()=>{if(!id)return;const response=await fetch("/api/audits/"+encodeURIComponent(id)+"/smap",{cache:"no-store"});
  const json=await response.json();if(!response.ok)throw Error(json.error??"Unable to load SMAP protocol");setBoard(json)},[id]);
 useEffect(()=>{void load().catch(e=>setError(String(e)))},[load]);
 const current=useMemo(()=>board?.phases.find(x=>x.id===phase)??board?.phases[0],[board,phase]);
 const choose=(s:Standard)=>{setPicked(s);setDisposition(s.decision?.disposition??"APPLICABLE");
  setDesignation(s.decision?.designation??s.designation);setGoverningDocument(s.decision?.governingDocument??"");
  setRationale(s.decision?.rationale??"");setError("");};
 const save=async()=>{if(!picked||!board)return;setBusy(true);setError("");setNotice("");
  try{const response=await fetch("/api/audits/"+encodeURIComponent(id)+"/smap",{
   method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({
    expectedRevision:board.audit.revision,standardId:picked.id,disposition,designation,governingDocument,rationale})});
   const json=await response.json();if(!response.ok)throw Error(json.error??"Unable to save decision");
   setPicked(null);await load();setNotice("Standards applicability decision saved at audit revision "+json.revision+". Original decisions remain in immutable history.");
  }catch(e){setError(e instanceof Error?e.message:"Unable to save decision")}finally{setBusy(false)}
 };
 return <main className="smap-page">
 <header className="smap-header"><div><Link className="management-return" href={"/audits/"+encodeURIComponent(id)+"/execute"}>Guided audit execution</Link>
  <p className="eyebrow">SURFACE AUDIT · CONTROLLED METHOD · SMAP</p><h1>Surface Measurement Assurance Protocol</h1>
  <p>{board?.audit.title??"Technical protocol"} · {board?.protocol.mode??"Mode"} · {board?.protocol.release??"—"}</p></div>
  <div className="smap-top-links"><Link href={"/audits/"+encodeURIComponent(id)+"/workflow-assurance"}>Analysis Workflow Assurance</Link><Link href={"/audits/"+encodeURIComponent(id)+"/data-replay"}>Numerical data replay</Link><Link href={"/audits/"+encodeURIComponent(id)+"/method-studio"}>Measurement Method Studio</Link><Link href={"/audits/"+encodeURIComponent(id)+"/sufficiency"}>Technical evidence sufficiency</Link><Link href={"/audits/"+encodeURIComponent(id)+"/copilot"}>Procedure copilot</Link>
   <Link href={"/audits/"+encodeURIComponent(id)+"/evidence-intelligence"}>Evidence intelligence</Link><Link href={"/reports/"+encodeURIComponent(id)}>Audit report</Link></div></header>
 <div className="storage-banner">Standards-informed original SMAP interpretation, not a clause-by-clause reproduction of copyrighted standards or certification of conformity. Review actual licensed standards and contractual drawing editions before technical conclusions. Development data only.</div>
 {error&&<p role="alert" className="storage-error">{error}</p>}
 {notice&&<p role="status" className="storage-banner">{notice}</p>}
 {board&&<><section className="smap-metrics"><div><strong>10</strong><small>Assurance phases</small></div>
  <div><strong>{board.status.requirementsTotal}</strong><small>{board.protocol.mode.toLowerCase()} criteria</small></div>
  <div><strong>{board.status.requirementsAssessed}</strong><small>Requirements assessed</small></div>
  <div><strong>{board.status.standardsDecided}/{board.status.standardsTotal}</strong><small>References dispositioned</small></div></section>
  <nav className="smap-tabs"><button type="button" className={tab==="protocol"?"active":""} onClick={()=>setTab("protocol")}>Ten-phase protocol</button>
   <button type="button" className={tab==="standards"?"active":""} onClick={()=>setTab("standards")}>Standards applicability register</button></nav>
  {tab==="protocol"?<div className="smap-layout">
   <nav className="smap-phase-nav" aria-label="SMAP phases">{board.phases.map(p=><button type="button" key={p.id} onClick={()=>setPhase(p.id)}
    className={current?.id===p.id?"active":""}><span>{p.id}</span><b>{p.title}</b><small>{p.assessed} / {p.total} assessed</small></button>)}</nav>
   <section className="smap-phase-content">{current&&<><p className="eyebrow">{current.id} · TECHNICAL ASSURANCE</p><h2>{current.title}</h2><p>{current.purpose}</p>
    <div className="smap-criteria">{current.criteria.map(c=><article key={c.code}>
     <div className="smap-criterion-head"><strong>{c.code} · {c.text}</strong><span>{c.assessment}</span></div>
     <div className="smap-criterion-details"><div><b>EXPECTED TECHNICAL EVIDENCE</b><p>{c.expectedEvidence}</p></div>
      <div><b>AUDITOR VERIFICATION METHOD</b><p>{c.verificationMethod}</p></div></div>
     <div className="smap-criterion-footer"><div>{c.standards.map(id=><button type="button" key={id}
      onClick={()=>{setTab("standards");const found=board.standards.find(s=>s.id===id);if(found)choose(found)}}>{id}</button>)}</div>
      <Link href={"/audits/"+encodeURIComponent(board.audit.id)+"/execute"}>Assess requirement →</Link></div>
    </article>)}</div></>}</section></div>:
   <section className="smap-register"><div className="smap-register-head"><div><h2>Which references actually govern this audit?</h2>
    <p>Published edition ≠ automatically applicable contractual edition. Document the source of authority and any exclusions or substitutions before relying on a standard in a technical assessment.</p></div>
    {board.undecided.length>0&&<strong>{board.undecided.length} not yet dispositioned</strong>}</div>
    <div className="smap-standard-grid">{board.standards.map(s=><article key={s.id}>
     <div className="smap-standard-top"><span>{s.id}</span><span className={s.decision?"smap-decided":"smap-pending"}>{s.decision?.disposition.replaceAll("_"," ")??"Decision needed"}</span></div>
     <h3>{s.designation}</h3><p>{s.title}</p><small>{s.role} · {s.linkedCriteria.length} linked original SMAP audit criteria</small>
     {s.decision&&<div className="smap-decision"><b>Audit decision: {s.decision.designation}</b><p>{s.decision.rationale}</p>
      <small>Governing basis: {s.decision.governingDocument} · {s.decision.actor}</small></div>}
     <div className="smap-standard-actions"><a href={s.url} target="_blank" rel="noopener noreferrer">Publication details ↗</a>
      {editable&&board.audit.status!=="COMPLETED"&&<button type="button" className="secondary" onClick={()=>choose(s)}>Record decision</button>}</div>
    </article>)}</div></section>}
   <footer className="management-footer">{board.notice}</footer></>}
 {picked&&board&&<div className="smap-modal-wrap"><section className="smap-modal" role="dialog" aria-modal="true" aria-labelledby="smap-modal-title">
   <div className="smap-modal-top"><h2 id="smap-modal-title">Standard applicability · {picked.id}</h2>
    <button className="secondary" type="button" onClick={()=>setPicked(null)}>Close</button></div>
   <p>{picked.title}</p>
   <label>Applicability decision<select value={disposition} onChange={e=>{setDisposition(e.target.value);if(e.target.value!=="CONTRACTUAL_OVERRIDE")setDesignation(picked.designation)}}>
    {decisions.map(d=><option value={d.value} key={d.value}>{d.label}</option>)}</select></label>
   <label>Governing designation / edition<input value={designation} onChange={e=>setDesignation(e.target.value)}
    disabled={disposition!=="CONTRACTUAL_OVERRIDE"} maxLength={150}/></label>
   <label>Governing drawing, contract, procedure or standards applicability document<input value={governingDocument}
    onChange={e=>setGoverningDocument(e.target.value)} maxLength={500}
    placeholder="e.g. drawing revision, contractual technical specification ID"/></label>
   <label>Technical rationale for applicability, exclusion or alternate edition<textarea rows={5} value={rationale}
    onChange={e=>setRationale(e.target.value)} maxLength={2000}
    placeholder="Explain scope, measurement mode, relevant clauses checked in the licensed publication and contractual basis."/></label>
   <p>This decision creates a new immutable audit event. It does not change the frozen criteria or automatically resolve the assessment.</p>
   <button className="primary" type="button" disabled={busy||rationale.trim().length<15||governingDocument.trim().length<5||designation.trim().length<5}
    onClick={()=>void save()}>{busy?"Saving…":"Save documented applicability decision"}</button>
  </section></div>}
 </main>;
}
