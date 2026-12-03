"use client";
import {useCallback,useEffect,useState} from "react";
import Link from "next/link";
import {useParams} from "next/navigation";
type Ref={reference:string;description:string|null};
type Action={description:string;owner:string;dueDate:string|null;status:string;closureEvidence:string|null;verifiedBy:string|null};
type Finding={id:string;title:string;description:string;severity:string;status:string;actions:Action[]};
type EvidenceFile={id:string;filename:string;mimeType:string;sizeBytes:number;sha256:string;createdAt:string};
type Req={code:string;title:string;assessment:string;observation:string;reference:string;evidenceReferences:Ref[];evidenceFiles?:EvidenceFile[];findings:Finding[]};
type Report={
 reportType:string;reportStatus:string;generatedAt:string;
 audit:{id:string;title:string;status:string;type:string;createdAt:string;client:string;project:string|null};
 template:{title:string;revision:string};reviewer:string;summary:string;
 technicalImprovement?:{plans:Array<{id:string;requirementCode:string;state:string;accepted:boolean;rationale:string;actor:string;sourceTrail:{question:{question:string;stepIds:string[];locators:string[]};answer:{response:string;verificationBasis:string;sourceLocator:string|null;actor:string};workflow:{reportAssetId:string;manifestAssetId:string;sourceDigest:string}};review:{disposition:string;rationale:string;actor:string;closureAssetId:string;closureSha256:string}|null}>;unresolved:number;accepted:number;stale:number;notice:string}|null;
 requirements:Req[];equipment:Array<{identifier:string;name:string;calibrationReference:string|null;calibrationDue:string|null}>;
 counts:{assessed:number;total:number;findings:number;openFindings:number;evidenceReferences:number};
 readiness:{ready:boolean;blockers:string[]};activityCount:number;
};
export default function ReportView(){
 const params=useParams<{id:string}>();
 const [report,setReport]=useState<Report|null>(null);
 const [integrity,setIntegrity]=useState<{snapshot:boolean;sha256:string|null;verified:boolean;capturedAt:string|null}|null>(null);
 const [error,setError]=useState("");
 const [loading,setLoading]=useState(true);
 const refresh=useCallback(async()=>{
  setLoading(true);setError("");
  try{
   const response=await fetch("/api/audits/"+encodeURIComponent(params.id)+"/report",{cache:"no-store"});
   const json=await response.json();
   if(!response.ok)throw Error(json.error||"Report unavailable");
   setReport(json.report);setIntegrity(json.integrity??null);
  }catch(err){setError(err instanceof Error?err.message:"Unable to retrieve report")}finally{setLoading(false)}
 },[params.id]);
 useEffect(()=>{void refresh()},[refresh]);
 return <main className="print-report">
 <div className="report-controls">
  <Link href="/">SURFACE Audit · Workspace</Link>
  <div><a className="report-dossier-link" href={"/api/audits/"+encodeURIComponent(params.id)+"/dossier"}>Export audit dossier</a><button type="button" onClick={()=>void refresh()} disabled={loading}>Refresh saved data</button>
  <button type="button" onClick={()=>window.print()} disabled={!report}>Print / Save as PDF</button></div>
 </div>
 {loading&&<p role="status">Loading saved audit report…</p>}
 {error&&<p className="storage-error" role="alert">{error} · <Link href="/login">Sign in</Link></p>}
 {report&&<>
  <header className="report-head"><p className="eyebrow">SURFACE Audit · MEASUREMENT ASSURANCE</p><h1>{report.audit.title}</h1><p className="report-watermark">{report.reportStatus}</p>
   <p>This document summarizes development-stage records. It does not certify conformity, traceability, independent approval or evidentiary authenticity.</p>
  </header>
  {integrity&&<section className="report-section"><h2>Report copy integrity</h2>
   <p><b>{integrity.snapshot?(integrity.verified?"Stored snapshot digest verified":"WARNING: stored report digest does not match"):"Live unapproved draft — no sealed report copy"}</b></p>
   {integrity.sha256&&<p><b>SHA-256:</b> <code style={{overflowWrap:"anywhere"}}>{integrity.sha256}</code></p>}
   {integrity.capturedAt&&<p>Captured: {new Date(integrity.capturedAt).toLocaleString("en-GB")}</p>}
   <p>Digest verification detects mismatch against a saved value; a database administrator could replace both. No independent third-party signature or approval is implied.</p></section>}
  {integrity?.snapshot&&integrity.verified&&<section className="report-section report-offline-signing">
   <h2>Independent dossier signing (offline)</h2>
   <p>Export the sealed JSON dossier above, then sign it on a separate trusted workstation using <code>scripts/dossier-signature.mjs</code>. Verify using a public key received independently of the dossier. The signing private key is never uploaded to this app.</p>
   <p>Signing proves that the holder of the matching private key signed the exact dossier contents; it does not independently verify the author's identity, time, evidence authenticity or regulatory approval. See the README for the three signing commands.</p>
  </section>}
  <section className="report-metadata">
   <div><small>Audit ID</small><b>{report.audit.id}</b></div>
   <div><small>Client</small><b>{report.audit.client}</b></div>
   <div><small>Project</small><b>{report.audit.project||"Not linked"}</b></div>
   <div><small>Workflow status</small><b>{report.audit.status}</b></div>
   <div><small>Checklist</small><b>{report.template.title} · {report.template.revision}</b></div>
   <div><small>Generated</small><b>{new Date(report.generatedAt).toLocaleString("en-GB")}</b></div>
  </section>
  <section className="report-section"><h2>Completion readiness</h2>
   <p><b>{report.readiness.ready?"All configured checks passed":"Review required before completion"}</b></p>
   {report.readiness.blockers.length>0&&<ul>{report.readiness.blockers.map((item,index)=><li key={index}>{item}</li>)}</ul>}
   <p>Requirements assessed: {report.counts.assessed} / {report.counts.total} · Findings: {report.counts.findings} · Open findings: {report.counts.openFindings} · Evidence references: {report.counts.evidenceReferences}</p>
  </section>
  <section className="report-section"><h2>Review summary</h2>
   <p><b>Reviewer identifier:</b> {report.reviewer||"Not entered"}</p>
   <p className="report-pre">{report.summary||"No review summary saved."}</p>
  </section>
  <section className="report-section"><h2>Requirement assessments</h2>
   {report.requirements.map(req=><article key={req.code} className="report-requirement">
    <h3>{req.code} · {req.title}</h3>
    <p><b>Assessment:</b> {req.assessment}</p><p><b>Observation:</b> {req.observation||"None recorded"}</p>
    {req.reference&&<p><b>Checklist reference:</b> {req.reference}</p>}
    {req.evidenceReferences.map((e,i)=><p key={i}><b>Evidence reference:</b> {e.reference} {e.description?(" — "+e.description):""}</p>)}
    {(req.evidenceFiles??[]).map(file=><p key={file.id}><b>Attached file:</b> {file.filename} ({file.sizeBytes} bytes), SHA-256 <code>{file.sha256}</code></p>)}
    {req.findings.map(f=><div className="report-finding" key={f.id}><p><b>Finding:</b> {f.title} · {f.severity} · {f.status}</p><p>{f.description}</p>
     {f.actions.map((a,i)=><p key={i}>Action: {a.description} · Owner: {a.owner} · Status: {a.status} · Verification ref: {a.closureEvidence||"None"} · Verifier: {a.verifiedBy||"None"}</p>)}
    </div>)}
   </article>)}
  </section>
  {report.technicalImprovement&&report.technicalImprovement.plans.length>0&&<section className="report-section"><h2>Technical improvement and independent closure</h2><p>{report.technicalImprovement.accepted} independently accepted · {report.technicalImprovement.unresolved} unresolved · {report.technicalImprovement.stale} stale</p>{report.technicalImprovement.plans.map(p=><article className="report-requirement" key={p.id}><h3>{p.requirementCode} · {p.state.replaceAll("_"," ")}</h3><p><b>Technical question:</b> {p.sourceTrail.question.question}</p><p><b>Workflow steps:</b> {p.sourceTrail.question.stepIds.join(", ")||"Not documented"} · {p.sourceTrail.question.locators.join(", ")||"No original locator"}</p><p><b>Interview response:</b> {p.sourceTrail.answer.response} · {p.sourceTrail.answer.actor}</p><p><b>Verification basis:</b> {p.sourceTrail.answer.verificationBasis} · {p.sourceTrail.answer.sourceLocator||"No locator"}</p><p><b>Original source IDs:</b> {p.sourceTrail.workflow.reportAssetId} / {p.sourceTrail.workflow.manifestAssetId}</p><p><b>Human-confirmed improvement:</b> {p.rationale} · {p.actor}</p>{p.review&&<><p><b>Independent review:</b> {p.review.disposition} · {p.review.actor} · {p.review.rationale}</p><p><b>Closure evidence:</b> {p.review.closureAssetId} · SHA-256 <code>{p.review.closureSha256}</code></p></>}</article>)}<p>{report.technicalImprovement.notice}</p></section>}
  <section className="report-section"><h2>Associated instruments</h2>
   {report.equipment.length===0?<p>No instruments assigned.</p>:<table><thead><tr><th>Identifier</th><th>Name</th><th>Calibration ref</th><th>Due date</th></tr></thead><tbody>{report.equipment.map(e=><tr key={e.identifier}><td>{e.identifier}</td><td>{e.name}</td><td>{e.calibrationReference||"Not recorded"}</td><td>{e.calibrationDue?new Date(e.calibrationDue).toLocaleDateString("en-GB"):"Not recorded"}</td></tr>)}</tbody></table>}
   <p className="report-footnote">Instrument assignment and recorded calibration dates are not independent verification of calibration validity.</p>
  </section>
  <footer>UNAPPROVED DEVELOPMENT DRAFT · SURFACE Audit · Not an ISO certificate or controlled approved report</footer>
 </>}
 </main>;
}
