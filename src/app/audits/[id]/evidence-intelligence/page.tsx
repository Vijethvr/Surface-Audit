"use client";
import {useCallback,useEffect,useState} from "react";
import Link from "next/link";
import DocumentReview from "@/components/document-review";
type Document={
 id:string;filename:string;mimeType:string;sha256:string;sizeBytes:number;
 status:string;reason:string;integrity:boolean;readable:boolean;matchedIdentifiers:string[];
 mentionedFilenameIdentifiers:string[];excerpt:string;possibleContradiction:boolean;
 lastReview:{id:string;disposition:string;rationale:string;reviewedBy:string;createdAt:string;stale:boolean}|null;
};
type Requirement={code:string;title:string;procedurePassage:string;sourceTurnIds:string[];
 recordedAssessment:string;references:Array<{id:string;reference:string;description:string|null}>;
 documents:Document[];alerts:string[]};
type Matrix={audit:{id:string;title:string;client:string;status:string;revision:number};
 procedureSha256:string;rows:Requirement[];
 metrics:{requirements:number;withEvidence:number;needingAttention:number;potentialContradictions:number;reviews:number};
 scope:{assets:number;references:number;reviews:number;reviewLimitReached:boolean};notice:string};
const dispositions=[
 {value:"LINK_CONFIRMED",label:"Relevant source inspected"},
 {value:"MORE_EVIDENCE_NEEDED",label:"More evidence needed"},
 {value:"POTENTIAL_DISCREPANCY",label:"Potential technical discrepancy"},
 {value:"NOT_RELEVANT",label:"Not relevant to this requirement"}
] as const;
const pretty=(s:string)=>s.toLowerCase().replaceAll("_"," ").replace(/^./,x=>x.toUpperCase());
export default function EvidenceIntelligence({params}:{params:Promise<{id:string}>}){
 const [id,setId]=useState("");const [data,setData]=useState<Matrix|null>(null);
 const [selected,setSelected]=useState<{code:string;asset:Document}|null>(null);
 const [disposition,setDisposition]=useState<(typeof dispositions)[number]["value"]>("MORE_EVIDENCE_NEEDED");
 const [rationale,setRationale]=useState("");
 const [busy,setBusy]=useState(false);const [error,setError]=useState("");const [notice,setNotice]=useState("");
 const [editable,setEditable]=useState(false);const [filter,setFilter]=useState<"all"|"attention"|"documents">("all");
 useEffect(()=>{void params.then(p=>setId(p.id))},[params]);
 useEffect(()=>{void fetch("/api/auth/session",{cache:"no-store"}).then(r=>r.json()).then(v=>setEditable(v.role==="ADMIN"||v.role==="EDITOR")).catch(()=>setEditable(false))},[]);
 const load=useCallback(async()=>{if(!id)return;const r=await fetch("/api/audits/"+encodeURIComponent(id)+"/evidence-intelligence",{cache:"no-store"});
  const body=await r.json();if(!r.ok)throw Error(body.error??"Unable to load evidence intelligence");setData(body);},[id]);
 useEffect(()=>{void load().catch(e=>setError(String(e)))},[load]);
 const inspect=(code:string,asset:Document)=>{
  setSelected({code,asset});setRationale(asset.lastReview?.rationale??"");setDisposition(
   dispositions.some(x=>x.value===asset.lastReview?.disposition)?
   asset.lastReview!.disposition as (typeof dispositions)[number]["value"]:"MORE_EVIDENCE_NEEDED");
  setError("");setNotice("");
 };
 const save=async()=>{if(!selected||!data)return;setBusy(true);setError("");setNotice("");
  try{const r=await fetch("/api/audits/"+encodeURIComponent(id)+"/evidence-intelligence",{
   method:"POST",headers:{"Content-Type":"application/json"},
   body:JSON.stringify({expectedRevision:data.audit.revision,requirementCode:selected.code,
    assetId:selected.asset.id,assetSha256:selected.asset.sha256,procedureSha256:data.procedureSha256,
    disposition,rationale})});
   const body=await r.json();if(!r.ok)throw Error(body.error??"Unable to save review");
   setSelected(null);await load();setNotice("Evidence review recorded at revision "+body.revision+". This is an operator note, not a conformity or authenticity certificate.");
  }catch(e){setError(e instanceof Error?e.message:"Unable to save review")}finally{setBusy(false)}
 };
 const visible=data?.rows.filter(r=>filter==="all"||filter==="attention"&&r.alerts.length>0||filter==="documents"&&r.documents.length>0)??[];
 const canReview=editable&&data?.audit.status!=="COMPLETED";
 return <main className="evi-page">
  <header className="evi-header"><div><Link className="management-return" href={"/audits/"+encodeURIComponent(id)+"/copilot"}>Conversational audit copilot</Link>
   <p className="eyebrow">SURFACE AUDIT · EVIDENCE INTELLIGENCE WORKBENCH</p><h1>What do the available records actually show?</h1>
   <p>{data?.audit.title??"Audit"} · {data?.audit.client??"Client"} · revision {data?.audit.revision??"—"}</p></div>
   <div className="evi-links"><Link href={"/audits/"+encodeURIComponent(id)+"/sufficiency"}>Technical sufficiency</Link><Link href={"/audits/"+encodeURIComponent(id)+"/execute"}>Guided execution</Link>
    <Link href={"/?audit="+encodeURIComponent(id)}>Evidence vault</Link>
    <button className="secondary" type="button" disabled={busy} onClick={()=>void load().catch(e=>setError(String(e)))}>Refresh sources</button></div>
  </header>
  <div className="storage-banner">Local-development screening. Identifier overlap only locates potentially relevant text; contradictory wording is a prompt for investigation. PDF/image content is not extracted in this version. All final assessments require expert inspection and independent review.</div>
  {error&&<p role="alert" className="storage-error">{error}</p>}
  {notice&&<p role="status" className="storage-banner">{notice}</p>}
  {data&&<><section className="evi-metrics"><div><span>Frozen requirements</span><strong>{data.metrics.requirements}</strong></div>
   <div><span>With linked evidence</span><strong>{data.metrics.withEvidence}</strong></div>
   <div><span>Need technical attention</span><strong>{data.metrics.needingAttention}</strong></div>
   <div><span>Possible wording conflicts</span><strong>{data.metrics.potentialContradictions}</strong></div>
   <div><span>Operator review events</span><strong>{data.metrics.reviews}</strong></div></section>
  <nav className="evi-filters" aria-label="Evidence matrix filters">
   {(["all","attention","documents"] as const).map(f=><button type="button" key={f} onClick={()=>setFilter(f)} className={filter===f?"active":""}>
    {f==="all"?"All requirements":f==="attention"?"Needs attention":"Linked files"}</button>)}</nav>
  <div className="evi-layout"><section className="evi-rows">
   <h2>Procedure-to-evidence traceability</h2>
   <p>Source document identifiers, excerpts, audit notes and review decisions remain explicitly separated.</p>
   {visible.map(row=><article className="evi-row" key={row.code}>
    <div className="evi-row-head"><div><span className="evi-code">{row.code}</span><h3>{row.title}</h3></div>
     <small>{row.recordedAssessment}</small></div>
    {row.procedurePassage?<div className="evi-procedure"><b>PROCEDURE STATEMENT</b><blockquote>{row.procedurePassage}</blockquote>
     <small>{row.sourceTurnIds.length} source conversation turn(s)</small></div>:
     <p className="evi-empty">No corresponding procedure step identified.</p>}
    {row.alerts.length>0&&<div className="evi-alerts"><strong>Review prompts</strong>
     <ul>{row.alerts.map((alert,i)=><li key={i}>{alert}</li>)}</ul></div>}
    {row.references.length>0&&<div className="evi-refs"><b>INDEXED REFERENCES</b>
     <p>{row.references.map(x=>x.reference).join(" · ")}</p></div>}
    <div className="evi-files">{row.documents.map(asset=><div className="evi-file" key={asset.id}>
     <div className="evi-file-head"><div><strong>{asset.filename}</strong><small>{asset.mimeType} · {asset.sizeBytes.toLocaleString()} bytes</small></div>
      <span className={"evi-signal "+(asset.possibleContradiction||!asset.integrity?"caution":"")}>{pretty(asset.status)}</span></div>
     <p>{asset.reason}{asset.matchedIdentifiers.length?" · Matching identifiers: "+asset.matchedIdentifiers.join(", "):""}</p>
     {asset.excerpt&&<blockquote>{asset.excerpt}</blockquote>}
     {asset.mimeType==="application/pdf"&&<DocumentReview key={asset.id+":"+data.audit.revision} auditId={id} assetId={asset.id} revision={data.audit.revision}/>}
     <p className="evi-hash">SHA-256 · {asset.sha256}</p>
     {asset.lastReview&&<div className="evi-existing"><strong>{asset.lastReview.stale?"Needs renewed review":"Latest operator review"}:</strong> {pretty(asset.lastReview.disposition)} · {asset.lastReview.reviewedBy}<p>{asset.lastReview.rationale}</p></div>}
     <div className="evi-file-actions"><a href={"/api/audits/"+encodeURIComponent(id)+"/assets/"+encodeURIComponent(asset.id)}>Download original evidence</a>
      {canReview&&<button type="button" className="secondary" onClick={()=>inspect(row.code,asset)}>Record technical review</button>}</div>
    </div>)}</div>
    {row.documents.length===0&&<p className="evi-empty">No files linked to this requirement yet. Upload via the original audit evidence vault.</p>}
   </article>)}
   {visible.length===0&&<p>No records match the selected filter.</p>}
  </section>
  <aside className="evi-side"><h2>Evidence integrity ≠ technical validity</h2>
   <p>A matching checksum establishes that the stored bytes still match the recorded hash; it does not authenticate the issuing laboratory, prove a certificate is current, or validate the measurement method.</p>
   <h3>How to investigate</h3><ol><li>Read the original evidence file.</li><li>Confirm instrument and document identifiers.</li>
    <li>Compare issue and validity dates, procedures, results and acceptance criteria.</li>
    <li>Clarify discrepancies with the auditor.</li><li>Record your conclusion with a precise rationale.</li></ol>
   <p>Recorded technical reviews are append-only and versioned with the source document and procedure. New procedure notes make older reviews visibly stale.</p>
   <Link href={"/audits/"+encodeURIComponent(id)+"/copilot"}>Return to procedure dialogue →</Link>
  </aside></div>
  {data.scope.reviewLimitReached&&<p className="management-warning">This audit exceeds the 1,000-review display cap; consult the audit history before relying on completeness metrics.</p>}
  <footer className="management-footer">{data.notice}</footer></>}
  {selected&&data&&<div className="evi-modal" role="presentation"><section className="evi-modal-panel" role="dialog" aria-modal="true" aria-labelledby="evi-modal-title">
   <div className="evi-modal-head"><h2 id="evi-modal-title">Record evidence review</h2><button className="secondary" type="button" onClick={()=>setSelected(null)}>Close</button></div>
   <p><b>{selected.code}</b> · {selected.asset.filename}</p>
   <p className="evi-hash">Document SHA-256: {selected.asset.sha256}</p>
   <label>Expert disposition<select value={disposition} onChange={e=>setDisposition(e.target.value as typeof disposition)}>
    {dispositions.map(d=><option key={d.value} value={d.value}>{d.label}</option>)}</select></label>
   <label>Technical rationale and next action<textarea rows={5} maxLength={2500} value={rationale}
    onChange={e=>setRationale(e.target.value)} placeholder="Which part of the evidence was inspected? Specify document page, measured result, uncertainty or certificate details, any discrepancy and what remains unresolved."/></label>
   <p>Each submission creates a new immutable review event, not an update to an earlier one. This does not change the conformity decision.</p>
   <button className="primary" type="button" disabled={busy||rationale.trim().length<12} onClick={()=>void save()}>{busy?"Saving…":"Save operator evidence review"}</button>
  </section></div>}
 </main>;
}
