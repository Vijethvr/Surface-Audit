"use client";
import {useCallback,useEffect,useState} from "react";
import Link from "next/link";
type Area={kind:string;title:string;phase:string;expected:string};
type Step={id:string;kind:string;sequence:number;description:string;settings:Record<string,string>;locator?:string};
type Manifest={schemaVersion:string;sourceApplication:string;applicationVersion?:string;captureBasis:string;mode:string;
 measurementId:string;reportIdentifier:string;steps:Step[];
 reportedResults:Array<{symbol:string;value:string;unit:string;locator:string}>};
type Analysis={rows:Array<{kind:string;title:string;phase:string;expected:string;
 status:string;steps:Step[];sourceLocators:string[];prompt:string}>;
 metrics:{areas:number;documentedLeads:number;partial:number;notDescribed:number;reportedParameters:number};
 limitations:string};
type Source={id:string;filename:string;requirementCode:string;mimeType:string;sha256:string;valid:boolean};
type Candidate=Source&{suitable:boolean;manifest:{mode:string;measurementId:string;
 sourceApplication:string;captureBasis:string;assessment:Analysis}|null};
type Review={id:string;manifestAssetId:string;reportAssetId:string;sourceDigest:string;actor:string;
 createdAt:string;stale:boolean;disposition:string;reviewerRationale:string;investigationNotes:string;
 concernKinds:string[];measurementId:string|null;sourceApplication:string|null;captureBasis:string|null;assessment:Analysis|null};
type Board={audit:{id:string;title:string;status:string;revision:number;client:string};mode:"PROFILE"|"AREAL";
 manifestCandidates:Candidate[];assets:Source[];reviews:Review[];currentReview:Review|null;
 workflowAreas:Area[];standardsDecisions:Array<{standardId:string;designation:string;disposition:string}>;
 preview:{manifest:Manifest;assessment:Analysis;sourceDigest:string;manifestSha256:string;reportSha256:string;
 methodReviewId:string|null;methodReviewCurrent:boolean|null}|null;
 previewError:string|null;limits:{truncated:boolean};notice:string};
const example=(mode:"PROFILE"|"AREAL")=>JSON.stringify({
 schemaVersion:"WAP-2026.1",sourceApplication:"MountainsMap (illustrative transcription)",
 applicationVersion:"Operator to verify",captureBasis:"REPORT_TRANSCRIPTION",mode,
 measurementId:"SYN-MEAS-001",reportIdentifier:"SYN-REPORT-001",
 steps:[
  {id:"a1",kind:"SPECIFICATION",sequence:1,description:"Synthetic drawing requirement selected",settings:{parameter:mode==="PROFILE"?"Ra":"Sa"},locator:"Synthetic report p. 1"},
  {id:"a2",kind:"ACQUISITION",sequence:2,description:"Synthetic acquisition description",settings:{locations:"3"},locator:"Synthetic report p. 2"},
  {id:"a3",kind:"FORM_REMOVAL",sequence:3,description:"Form removal reported, operator not stated",settings:{},locator:"Synthetic report p. 3"},
  {id:"a4",kind:"PARAMETERS",sequence:4,description:"Synthetic parameter table",settings:{unit:"µm"},locator:"Synthetic report p. 4"}
 ],reportedResults:[{symbol:mode==="PROFILE"?"Ra":"Sa",value:"0.42",unit:"µm",locator:"Synthetic report p. 4"}]
},null,2)+"\n";
const syntheticReport="SYNTHETIC WORKFLOW REPORT — NOT A MOUNTAINSMAP EXPORT\n"+
 "Page 1: Part specification, review and symbolic texture parameter.\n"+
 "Page 2: Three measurement locations were reported; instrument details not provided.\n"+
 "Page 3: Form removal was performed but method and settings were not recorded.\n"+
 "Page 4: Illustrative texture parameter = 0.42 µm.\n";
const nice=(s:string)=>s.toLowerCase().replaceAll("_"," ").replace(/^./,x=>x.toUpperCase());
export default function WorkflowAssurance({params}:{params:Promise<{id:string}>}){
 const [id,setId]=useState("");const [board,setBoard]=useState<Board|null>(null);
 const [codes,setCodes]=useState<Array<{code:string;text:string}>>([]);
 const [requirementCode,setRequirementCode]=useState("");
 const [manifestAssetId,setManifestAssetId]=useState("");
 const [reportAssetId,setReportAssetId]=useState("");
 const [manifestUpload,setManifestUpload]=useState<File|null>(null);
 const [reportUpload,setReportUpload]=useState<File|null>(null);
 const [disposition,setDisposition]=useState("NEEDS_CLARIFICATION");
 const [concerns,setConcerns]=useState<string[]>([]);
 const [investigationNotes,setInvestigationNotes]=useState("");
 const [reviewerRationale,setReviewerRationale]=useState("");
 const [editable,setEditable]=useState(false);const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");const [notice,setNotice]=useState("");
 useEffect(()=>{void params.then(v=>setId(v.id))},[params]);
 useEffect(()=>{void fetch("/api/auth/session",{cache:"no-store"}).then(r=>r.json()).then(v=>setEditable(v.role==="ADMIN"||v.role==="EDITOR")).catch(()=>setEditable(false))},[]);
 const load=useCallback(async(manifest?:string,report?:string)=>{
  if(!id)return;
  const query=manifest&&report?"?manifestAssetId="+encodeURIComponent(manifest)+"&reportAssetId="+encodeURIComponent(report):"";
  const [r,sm]=await Promise.all([
   fetch("/api/audits/"+encodeURIComponent(id)+"/workflow-assurance"+query,{cache:"no-store"}),
   fetch("/api/audits/"+encodeURIComponent(id)+"/smap",{cache:"no-store"})
  ]);
  const data=await r.json();if(!r.ok)throw Error(data.error??"Unable to load workflow assurance");
  setBoard(data);
  if(sm.ok){const info=await sm.json();
   const all=(info.phases??[]).flatMap((p:{criteria:Array<{code:string;text:string}>})=>p.criteria);
   setCodes(all);setRequirementCode(old=>all.some((x:{code:string})=>x.code===old)?old:all[0]?.code??"");}
 },[id]);
 useEffect(()=>{void load().catch(e=>setError(String(e)))},[load]);
 const refresh=async(manifest=manifestAssetId,report=reportAssetId)=>{try{
  setError("");await load(manifest,report);
 }catch(e){setError(e instanceof Error?e.message:"Unable to inspect sources")}};
 const uploadFile=async(file:File)=>{
  const form=new FormData();form.append("requirementCode",requirementCode);form.append("file",file);
  const r=await fetch("/api/audits/"+encodeURIComponent(id)+"/assets",{method:"POST",body:form});
  const data=await r.json();if(!r.ok)throw Error(data.error??"Unable to upload source");return data.asset as Source;
 };
 const storeSources=async()=>{
  if(!requirementCode||(!manifestUpload&&!reportUpload))return;
  setBusy(true);setError("");setNotice("");
  try{
   let manifest=manifestAssetId,report=reportAssetId;
   if(manifestUpload){const record=await uploadFile(manifestUpload);manifest=record.id;setManifestAssetId(manifest);}
   if(reportUpload){const record=await uploadFile(reportUpload);report=record.id;setReportAssetId(report);}
   setManifestUpload(null);setReportUpload(null);await load(manifest,report);
   setNotice("Original sources stored in the audit vault. Upload does not imply correctness or technical review.");
  }catch(e){setError(e instanceof Error?e.message:"Unable to store source records")}
  finally{setBusy(false)}
 };
 const record=async()=>{
  if(!board?.preview)return;
  setBusy(true);setError("");setNotice("");
  try{
   const p=board.preview;const r=await fetch("/api/audits/"+encodeURIComponent(id)+"/workflow-assurance",{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({expectedRevision:board.audit.revision,manifestAssetId,reportAssetId,
     manifestSha256:p.manifestSha256,reportSha256:p.reportSha256,sourceDigest:p.sourceDigest,
     disposition,reviewerRationale,investigationNotes,concernKinds:concerns})});
   const data=await r.json();if(!r.ok)throw Error(data.error??"Unable to save workflow assessment");
   await load(manifestAssetId,reportAssetId);
   setNotice("Immutable workflow review saved at audit revision "+data.revision+
    ". This is an evidence-led assessment, not an instrument or ISO conformity verdict.");
  }catch(e){setError(e instanceof Error?e.message:"Unable to save review")}
  finally{setBusy(false)}
 };
 const candidateList=board?.manifestCandidates.filter(c=>c.suitable)??[];
 const canEdit=Boolean(board&&editable&&board.audit.status!=="COMPLETED"&&!board.limits.truncated);
 return <main className="wa-page">
  <header className="wa-header"><div>
   <Link href={"/audits/"+encodeURIComponent(id)+"/smap"} className="management-return">Back to Surface Measurement Assurance Protocol</Link>
   <p className="eyebrow">SURFACE AUDIT · ANALYSIS WORKFLOW ASSURANCE</p>
   <h1>Audit the analysis. Don't reproduce the software.</h1>
   <p>{board?.audit.title??"Technical review"} · {board?.mode??"Measurement"} · revision {board?.audit.revision??"—"}</p></div>
   <nav className="wa-links"><Link href={"/audits/"+encodeURIComponent(id)+"/method-studio"}>Method Studio</Link>
    <Link href={"/audits/"+encodeURIComponent(id)+"/sufficiency"}>Evidence maturity</Link>
    <Link href={"/audits/"+encodeURIComponent(id)+"/execute"}>Guided execution</Link></nav></header>
  <div className="storage-banner">This workspace audits *documented* processing workflows from MountainsMap or other tools. It does not open proprietary projects, read PDF contents, verify the authenticity of exported settings, calculate texture parameters or issue ISO conformity decisions. A transcription must be checked against the original report by a qualified reviewer.</div>
  {error&&<p role="alert" className="storage-error">{error}</p>}
  {notice&&<p role="status" className="storage-banner">{notice}</p>}
  {board&&<><section className="wa-metrics">
   <div><small>Workflow areas reviewed</small><strong>10</strong></div>
   <div><small>Original source files</small><strong>{board.assets.length}</strong></div>
   <div><small>Review events</small><strong>{board.reviews.length}</strong></div>
   <div><small>Current review</small><strong>{board.currentReview?(board.currentReview.stale?"STALE":"RECORDED"):"NONE"}</strong></div>
  </section>
  <div className="wa-layout"><section className="wa-main">
   <article className="wa-section"><div className="wa-section-heading"><span>01</span><h2>Bring in the analysis record</h2></div>
    <p>Store the original report or exported workflow text in the existing evidence vault. Create a separate JSON transcription (as a UTF-8 TXT file) with each processing operation, setting and precise page/step locator. This format is vendor-neutral and intentionally does not claim proprietary native-file compatibility.</p>
    <div className="wa-guide"><strong>Suggested source bundle</strong><p>Original PDF or TXT analysis report + a structured TXT manifest of the steps you can actually locate in that report. A field without a supporting locator is only an operator claim.</p>
     <button className="secondary" type="button" onClick={()=>{setManifestUpload(new File([example(board.mode)],"synthetic-workflow-manifest.txt",{type:"text/plain"}));
      setReportUpload(new File([syntheticReport],"synthetic-analysis-report.txt",{type:"text/plain"}));
      setNotice("Synthetic example staged for upload. It is not a real MountainsMap report.");}}>Stage synthetic example</button></div>
    <div className="wa-fields"><label>Link both files to requirement<select value={requirementCode} onChange={e=>setRequirementCode(e.target.value)}>
     {codes.map(c=><option key={c.code} value={c.code}>{c.code} · {c.text}</option>)}</select></label>
     <label>Workflow manifest TXT<input type="file" accept=".txt,text/plain" onChange={e=>setManifestUpload(e.target.files?.[0]??null)}/></label>
     <label>Original analysis report PDF or TXT<input type="file" accept=".pdf,.txt,application/pdf,text/plain" onChange={e=>setReportUpload(e.target.files?.[0]??null)}/></label></div>
    {(manifestUpload||reportUpload)&&<p>Ready to store: {[manifestUpload?.name,reportUpload?.name].filter(Boolean).join(" + ")}</p>}
    {canEdit&&<button type="button" className="secondary" disabled={busy||!requirementCode||(!manifestUpload&&!reportUpload)}
     onClick={()=>void storeSources()}>Save source bundle into audit vault</button>}
   </article>
   <article className="wa-section"><div className="wa-section-heading"><span>02</span><h2>Reconstruct what is documented</h2></div>
    <div className="wa-fields"><label>Manifest with known structure<select value={manifestAssetId} onChange={e=>setManifestAssetId(e.target.value)}>
     <option value="">Select workflow manifest</option>{candidateList.map(c=><option key={c.id} value={c.id}>{c.filename} · {c.manifest?.measurementId}</option>)}</select></label>
     <label>Original supporting report<select value={reportAssetId} onChange={e=>setReportAssetId(e.target.value)}>
      <option value="">Select the source report</option>{board.assets.filter(a=>a.valid&&a.id!==manifestAssetId).map(a=><option key={a.id} value={a.id}>{a.filename} · {a.mimeType}</option>)}</select></label></div>
    <button className="secondary" type="button" onClick={()=>void refresh()} disabled={!manifestAssetId||!reportAssetId||busy}>Inspect workflow and source links</button>
    {board.previewError&&<p role="alert" className="storage-error">{board.previewError}</p>}
    {board.preview&&<><div className="wa-facts"><span><b>Application</b>{board.preview.manifest.sourceApplication}</span>
     <span><b>Measurement</b>{board.preview.manifest.measurementId}</span>
     <span><b>Capture basis</b>{nice(board.preview.manifest.captureBasis)}</span>
     <span><b>Report reference</b>{board.preview.manifest.reportIdentifier}</span></div>
     <div className="wa-progress"><div><strong>{board.preview.assessment.metrics.documentedLeads}</strong><small>Documented leads</small></div>
      <div><strong>{board.preview.assessment.metrics.partial}</strong><small>Partial descriptions</small></div>
      <div><strong>{board.preview.assessment.metrics.notDescribed}</strong><small>Not described</small></div></div>
     <div className="wa-area-list">{board.preview.assessment.rows.map(area=><article key={area.kind}>
      <div className="wa-area-head"><div><small>{area.phase} · {area.kind}</small><h3>{area.title}</h3></div>
       <span>{nice(area.status)}</span></div>
      <p><b>Expected source:</b> {area.expected}</p>
      {area.steps.map(step=><div key={step.id} className="wa-step">
       <strong>Step {step.sequence} · {step.description}</strong>
       <p>Settings recorded: {Object.keys(step.settings).length?
        Object.entries(step.settings).map(([k,v])=>k+" = "+v).join(" · "):"Not supplied"}</p>
       <small>Source locator: {step.locator??"Unspecified"}</small></div>)}
      <p className="wa-prompt"><b>Audit question:</b> {area.prompt}</p>
     </article>)}</div>
     <p className="wa-disclaimer">{board.preview.assessment.limitations}</p>
     {board.preview.manifest.reportedResults.length>0&&<div className="wa-results"><h3>Reported values (transcribed, not recomputed)</h3>
      {board.preview.manifest.reportedResults.map((v,i)=><p key={i}>{v.symbol}: <b>{v.value} {v.unit}</b> · {v.locator}</p>)}</div>}
    </>}
   </article>
   {board.preview&&<article className="wa-section"><div className="wa-section-heading"><span>03</span><h2>Record an independent technical review</h2></div>
    <p>Read the original source report directly, check the exact locators and assess whether each operation and setting is technically appropriate. Missing information is a follow-up question, not an automatic nonconformity.</p>
    <div className="wa-originals"><a href={"/api/audits/"+encodeURIComponent(id)+"/assets/"+encodeURIComponent(manifestAssetId)}>Download manifest</a>
     <a href={"/api/audits/"+encodeURIComponent(id)+"/assets/"+encodeURIComponent(reportAssetId)}>Download original report</a></div>
    <label>Review disposition<select value={disposition} onChange={e=>setDisposition(e.target.value)}>
     <option value="NEEDS_CLARIFICATION">Needs clarification</option><option value="TECHNICAL_EXCEPTION">Technical exception requiring assessment</option>
     <option value="REVIEWED_WITH_LIMITATIONS">Reviewed with documented limitations</option></select></label>
    <fieldset className="wa-concerns"><legend>Areas requiring follow-up</legend>
     {board.workflowAreas.map(a=><label key={a.kind}><input type="checkbox" checked={concerns.includes(a.kind)}
      onChange={e=>setConcerns(old=>e.target.checked?[...old,a.kind]:old.filter(x=>x!==a.kind))}/>
      {a.phase} · {a.title}</label>)}</fieldset>
    <label>Verification performed and technical investigation<textarea rows={4} value={investigationNotes}
     onChange={e=>setInvestigationNotes(e.target.value)}
     placeholder="State which report pages and analysis steps you independently inspected, compared with the applicable specification, and what cannot yet be verified."/></label>
    <label>Review rationale and unresolved limitations<textarea rows={4} value={reviewerRationale}
     onChange={e=>setReviewerRationale(e.target.value)}
     placeholder="Record the reasons for the disposition, potential risks, missing settings, and recommended next actions."/></label>
    <p>This creates an immutable operator assessment. It does not modify SMAP conformity answers or create nonconformities automatically.</p>
    {canEdit&&<button className="primary" type="button" disabled={busy||investigationNotes.trim().length<20||reviewerRationale.trim().length<30||
      disposition==="REVIEWED_WITH_LIMITATIONS"&&concerns.length>0} onClick={()=>void record()}>
     {busy?"Saving…":"Save source-bound workflow assurance review"}</button>}
   </article>}
   <section className="wa-section"><h2>Workflow review history</h2>
    {!board.reviews.length&&<p>No independent workflow reviews recorded yet.</p>}
    {board.reviews.map(r=><article key={r.id} className="wa-history">
     <div><strong>{r.measurementId??r.id} · {r.sourceApplication??"Unresolved source"}</strong>
      <span>{r.stale?"Source or governing context changed":nice(r.disposition)}</span></div>
     <p>{r.reviewerRationale||r.investigationNotes}</p>
     <small>{r.actor} · {new Date(r.createdAt).toLocaleString("en-GB")} · {r.concernKinds.length} explicit concern(s)</small>
    </article>)}
   </section>
  </section>
  <aside className="wa-side"><h2>Surface Audit's distinct role</h2>
   <p><b>MountainsMap or instrument software:</b> performs surface-data calculations, applies filters and publishes results.</p>
   <p><b>Surface Audit:</b> independently questions whether the measurement workflow, source records, technical choices, uncertainty and conformity decision are defensible.</p>
   <h3>Technical requirements</h3><p>SMAP's frozen profile/areal requirements and recorded contractual standards remain the governing audit context.</p>
   <h3>Publication basis</h3><p>Manufacturer reports and exported workflow documents are sources of observations; they are not themselves normative standards or proof of compliance.</p>
   <h3>Controlled evidence</h3><p>All input files remain in the local-development evidence vault with hashes and audit history. Uploaded PDFs are not machine-read by this version.</p>
   <Link href={"/audits/"+encodeURIComponent(id)+"/technical-interview"}>Contextual Technical Interview →</Link>
   <Link href={"/audits/"+encodeURIComponent(id)+"/smap"}>SMAP standards register →</Link>
  </aside></div><footer className="management-footer">{board.notice}</footer></>}
 </main>;
}
