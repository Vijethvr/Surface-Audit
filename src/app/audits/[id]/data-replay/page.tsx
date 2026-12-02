"use client";
import {useCallback,useEffect,useMemo,useState} from "react";
import Link from "next/link";
type Datum={x:number;y:number;h:number};
type Result={mode:"PROFILE"|"AREAL";processing:string;count:number;grid:{x:number;y:number;spacingX:number|null;spacingY:number|null};
 meanAbsolute:number;rms:number;peakToValley:number;removedMean:number;preview:Datum[];
 coefficients:{intercept:number;slopeX:number;slopeY:number};
 reported:{meanAbsolute:number|null;rms:number|null;tolerance:number;absoluteDeltaMean:number|null;
  absoluteDeltaRms:number|null;withinTolerance:boolean|null};caveat:string};
type Replay={id:string;assetId:string;reviewer:string;createdAt:string;stale:boolean;provenanceIntact:boolean;
 settings:{measurementId:string;heightUnit:string;xUnit:string;processing:string;methodReviewId:string|null;reviewerNote:string}|null;
 result:Result};
type Board={audit:{id:string;title:string;status:string;revision:number;client:string};mode:"PROFILE"|"AREAL";
 assets:Array<{id:string;filename:string;requirementCode:string;sha256:string;valid:boolean}>;
 methods:Array<{id:string;family:string;stale:boolean;invalid:boolean;sourceDigest:string;measurementId:string|null;conclusion:string|null}>;
 replays:Replay[];limits:{truncated:boolean};notice:string};
const fmt=(v:number)=>Number.isFinite(v)?Number(v.toPrecision(6)).toString():"Invalid";
function MiniPlot({result}:{result:Result}){
 const points=result.preview;if(!points.length)return null;
 const xMin=Math.min(...points.map(p=>p.x)),xMax=Math.max(...points.map(p=>p.x));
 const yMin=Math.min(...points.map(p=>p.y)),yMax=Math.max(...points.map(p=>p.y));
 const hMin=Math.min(...points.map(p=>p.h)),hMax=Math.max(...points.map(p=>p.h));
 const x=(v:number)=>25+(v-xMin)/(xMax-xMin||1)*550;
 const y=(v:number)=>result.mode==="PROFILE"?115-(v-hMin)/(hMax-hMin||1)*95:15+(v-yMin)/(yMax-yMin||1)*190;
 const profile=points.map(p=>x(p.x)+","+y(p.h)).join(" ");
 return <div className="mdr-plot">
  <svg viewBox="0 0 600 230" role="img" aria-label={result.mode==="PROFILE"?"Preview of mean-centered profile height residuals":"Preview of sample positions colored by centered height residuals"}>
   <rect x="0" y="0" width="600" height="230" rx="8" fill="#f3f9f9"/>
   {result.mode==="PROFILE"?<><path d="M25 115 H575" stroke="#bfd5d9" strokeWidth="1"/>
    <polyline points={profile} fill="none" stroke="#167f86" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round"/></>:
    points.map((p,i)=><rect key={i} x={x(p.x)-4} y={y(p.y)-4} width="8" height="8" rx="1"
     fill={p.h<0?"#267e96":"#d58a45"} opacity={.3+.7*Math.abs(p.h)/(Math.max(Math.abs(hMin),Math.abs(hMax))||1)}/>)}
   <text x="25" y="220" fontSize="11" fill="#547684">Source coordinate extent · bounded preview (not full resolution)</text>
  </svg></div>;
}
export default function DataReplay({params}:{params:Promise<{id:string}>}){
 const [id,setId]=useState("");const [board,setBoard]=useState<Board|null>(null);
 const [requirements,setRequirements]=useState<Array<{code:string;text:string}>>([]);
 const [requirementCode,setRequirementCode]=useState("");const [upload,setUpload]=useState<File|null>(null);
 const [assetId,setAssetId]=useState("");const [methodReviewId,setMethodReviewId]=useState("");
 const [processing,setProcessing]=useState<"MEAN_CENTER"|"LEAST_SQUARES">("MEAN_CENTER");
 const [measurementId,setMeasurementId]=useState("");const [xUnit,setXUnit]=useState("mm");
 const [heightUnit,setHeightUnit]=useState("µm");const [reportedAbsolute,setReportedAbsolute]=useState("");
 const [reportedRms,setReportedRms]=useState("");const [absoluteTolerance,setAbsoluteTolerance]=useState("0.001");
 const [reviewerNote,setReviewerNote]=useState("");const [busy,setBusy]=useState(false);
 const [editable,setEditable]=useState(false);const [error,setError]=useState("");const [notice,setNotice]=useState("");
 useEffect(()=>{void params.then(p=>setId(p.id))},[params]);
 useEffect(()=>{void fetch("/api/auth/session",{cache:"no-store"}).then(r=>r.json()).then(v=>setEditable(v.role==="ADMIN"||v.role==="EDITOR")).catch(()=>setEditable(false))},[]);
 const load=useCallback(async()=>{if(!id)return;
  const [r,sm]=await Promise.all([
   fetch("/api/audits/"+encodeURIComponent(id)+"/data-replay",{cache:"no-store"}),
   fetch("/api/audits/"+encodeURIComponent(id)+"/smap",{cache:"no-store"})]);
  const data=await r.json();if(!r.ok)throw Error(data.error??"Unable to load measurement replay");
  setBoard(data);
  setAssetId(old=>data.assets.some((a:{id:string})=>a.id===old)?old:data.assets[0]?.id??"");
  if(sm.ok){const info=await sm.json();const all=(info.phases??[]).flatMap((p:{criteria:Array<{code:string;text:string}>})=>p.criteria);
   setRequirements(all);setRequirementCode(old=>all.some((x:{code:string})=>x.code===old)?old:all[0]?.code??"");}
 },[id]);
 useEffect(()=>{void load().catch(e=>setError(String(e)))},[load]);
 const canEdit=editable&&board?.audit.status!=="COMPLETED"&&!board?.limits.truncated;
 const submitUpload=async()=>{
  if(!id||!upload||!requirementCode)return;setBusy(true);setError("");setNotice("");
  try{
   const form=new FormData();form.append("requirementCode",requirementCode);form.append("file",upload);
   const r=await fetch("/api/audits/"+encodeURIComponent(id)+"/assets",{method:"POST",body:form});
   const data=await r.json();if(!r.ok)throw Error(data.error??"Evidence upload failed");
   await load();setAssetId(data.asset.id);setUpload(null);
   setNotice("Original CSV saved in the audit evidence vault. It has not been technically verified.");
  }catch(e){setError(e instanceof Error?e.message:"Evidence upload failed")}finally{setBusy(false)}
 };
 const execute=async()=>{
  if(!board)return;setBusy(true);setError("");setNotice("");
  try{
   const r=await fetch("/api/audits/"+encodeURIComponent(id)+"/data-replay",{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({expectedRevision:board.audit.revision,assetId,mode:board.mode,processing,xUnit,heightUnit,
     measurementId,methodReviewId:methodReviewId||null,
     reportedMeanAbsolute:reportedAbsolute===""?null:Number(reportedAbsolute),
     reportedRms:reportedRms===""?null:Number(reportedRms),
     absoluteTolerance:Number(absoluteTolerance),reviewerNote})});
   const data=await r.json();if(!r.ok)throw Error(data.error??JSON.stringify(data.issues??"Replay failed"));
   await load();setNotice("Deterministic replay saved at audit revision "+data.revision+
    ". Descriptive mean absolute deviation: "+fmt(data.result.meanAbsolute)+" "+heightUnit+
    "; RMS deviation: "+fmt(data.result.rms)+" "+heightUnit+".");
  }catch(e){setError(e instanceof Error?e.message:"Unable to replay original source")}finally{setBusy(false)}
 };
 const latest=board?.replays[0]??null;
 const sample=useMemo(()=>board?.mode==="PROFILE"?"x,z\n0,0\n1,2\n2,0\n3,2\n":"x,y,z\n0,0,0\n1,0,0\n0,1,0\n1,1,4\n",[board?.mode]);
 return <main className="mdr-page">
  <header className="mdr-head"><div><Link href={"/audits/"+encodeURIComponent(id)+"/smap"} className="management-return">Back to Surface Measurement Assurance Protocol</Link>
   <p className="eyebrow">SURFACE AUDIT · REPRODUCIBLE MEASUREMENT DATA</p>
   <h1>From original heights to transparent calculations.</h1>
   <p>{board?.audit.title??"Technical review"} · {board?.mode??"Measurement"} · revision {board?.audit.revision??"—"}</p></div>
   <nav className="mdr-links"><Link href={"/audits/"+encodeURIComponent(id)+"/method-studio"}>Method Studio</Link>
    <Link href={"/audits/"+encodeURIComponent(id)+"/sufficiency"}>Evidence sufficiency</Link>
    <Link href={"/audits/"+encodeURIComponent(id)+"/execute"}>Guided execution</Link></nav></header>
  <div className="storage-banner">Scientific boundary: these are unfiltered descriptive height statistics after mean centering or elementary least-squares geometric trend removal. They are NOT standardized Ra, Rq, Sa or Sq; no ISO specification operator, uncertainty evaluation or conformity decision is computed.</div>
  {error&&<p role="alert" className="storage-error">{error}</p>}
  {notice&&<p role="status" className="storage-banner">{notice}</p>}
  {board&&<><section className="mdr-metrics">
   <div><small>Mode</small><strong>{board.mode}</strong></div><div><small>Source TXT files</small><strong>{board.assets.length}</strong></div>
   <div><small>Immutable replay records</small><strong>{board.replays.length}</strong></div>
   <div><small>Current source-valid replays</small><strong>{board.replays.filter(r=>!r.stale).length}</strong></div></section>
   <div className="mdr-layout"><section className="mdr-work">
    <article className="mdr-section"><div className="mdr-section-title"><span>01</span><h2>Upload original numeric data</h2></div>
     <p>Use a UTF-8 TXT/CSV file with comma-separated numeric values. Profile requires <code>x,z</code>; areal requires <code>x,y,z</code> as a complete regular grid. No missing data, extra columns or vendor-export guessing.</p>
     <div className="mdr-source-example"><div><b>Accepted synthetic format</b><button type="button" className="secondary"
      onClick={()=>{const file=new File([sample],"synthetic-"+board.mode.toLowerCase()+".txt",{type:"text/plain"});setUpload(file)}}>Use synthetic example</button></div><pre>{sample}</pre></div>
     <div className="mdr-inline"><label>Link source to SMAP criterion<select value={requirementCode} onChange={e=>setRequirementCode(e.target.value)}>
      {requirements.map(c=><option key={c.code} value={c.code}>{c.code} · {c.text}</option>)}</select></label>
      <label>Original TXT file<input type="file" accept=".txt,.csv,text/plain" onChange={e=>setUpload(e.target.files?.[0]??null)}/></label></div>
     {upload&&<p>Selected: {upload.name} ({upload.size.toLocaleString()} bytes)</p>}
     {canEdit&&<button type="button" className="secondary" disabled={busy||!upload||!requirementCode} onClick={()=>void submitUpload()}>Save original source in evidence vault</button>}
    </article>
    <article className="mdr-section"><div className="mdr-section-title"><span>02</span><h2>Reconstruct processing</h2></div>
     <div className="mdr-inline"><label>Original source<select value={assetId} onChange={e=>setAssetId(e.target.value)}>
      {board.assets.map(a=><option key={a.id} value={a.id} disabled={!a.valid}>{a.filename} · {a.valid?"Checksum valid":"Integrity failed"}</option>)}</select></label>
      <label>Measurement / dataset identifier<input value={measurementId} onChange={e=>setMeasurementId(e.target.value)} placeholder="MAP-2027-01"/></label>
      <label>Processing choice<select value={processing} onChange={e=>setProcessing(e.target.value as typeof processing)}>
       <option value="MEAN_CENTER">Subtract mean height</option><option value="LEAST_SQUARES">{board.mode==="PROFILE"?"Least-squares line removal":"Least-squares plane removal"}</option></select></label>
      <label>Current method package (optional)<select value={methodReviewId} onChange={e=>setMethodReviewId(e.target.value)}>
       <option value="">No method linkage</option>{board.methods.map((m,i)=><option key={m.id} value={m.id} disabled={i!==0||m.stale||m.invalid}>
        {m.family} · {m.measurementId??m.id} · {m.stale?"Stale":m.invalid?"Invalid":"Current"}</option>)}</select></label>
      <label>Lateral coordinate unit<select value={xUnit} onChange={e=>setXUnit(e.target.value)}>
       <option>mm</option><option value="µm">µm</option></select></label>
      <label>Height unit<select value={heightUnit} onChange={e=>setHeightUnit(e.target.value)}>
       <option value="µm">µm</option><option value="nm">nm</option><option value="mm">mm</option></select></label></div>
     <p>Units are operator-supplied metadata and are not inferred or converted. Profile heights and areal heights must already share the chosen height unit. The source remains unchanged.</p>
    </article>
    <article className="mdr-section"><div className="mdr-section-title"><span>03</span><h2>Compare against an existing result</h2></div>
     <p>Optional reported values must refer to the <b>same descriptive metric and processing recipe</b>. Do not enter standardized Ra/Sa values here unless their operators are explicitly equivalent—which this prototype does not establish.</p>
     <div className="mdr-inline"><label>Reported mean absolute deviation<input type="number" step="any" min="0" value={reportedAbsolute}
      onChange={e=>setReportedAbsolute(e.target.value)} placeholder="Optional"/></label>
      <label>Reported RMS deviation<input type="number" step="any" min="0" value={reportedRms}
       onChange={e=>setReportedRms(e.target.value)} placeholder="Optional"/></label>
      <label>Absolute comparison tolerance (height units)<input type="number" step="any" min="0" value={absoluteTolerance}
       onChange={e=>setAbsoluteTolerance(e.target.value)}/></label></div>
     <label>Reviewer interpretation and limitations<textarea rows={4} value={reviewerNote} onChange={e=>setReviewerNote(e.target.value)}
      placeholder="Why is this replay scientifically appropriate for the intended purpose? Which filtering/measurement operator and other aspects still require independent validation?"/></label>
     {canEdit&&<button type="button" className="primary" disabled={busy||!assetId||measurementId.trim().length<3||reviewerNote.trim().length<20} onClick={()=>void execute()}>
      {busy?"Processing source…":"Replay and record immutable results"}</button>}
    </article>
    {latest&&<article className="mdr-section"><div className="mdr-section-title"><span>04</span><h2>Latest numerical replay</h2></div>
     <div className="mdr-result-status">{latest.stale?"Source or provenance changed — re-evaluate":"Stored replay source and provenance consistent"}</div>
     <MiniPlot result={latest.result}/>
     <div className="mdr-results">{[
      ["Points evaluated",String(latest.result.count)],["Mean absolute deviation",fmt(latest.result.meanAbsolute)],
      ["RMS height deviation",fmt(latest.result.rms)],["Peak-to-valley sample range",fmt(latest.result.peakToValley)],
      ["X/Y grid",latest.result.grid.x+" × "+latest.result.grid.y]
     ].map(([label,value])=><div key={label}><small>{label}</small><strong>{value}</strong></div>)}</div>
     <p>{latest.result.reported.withinTolerance===null?"No numerical comparison supplied":
      latest.result.reported.withinTolerance?"Within operator-chosen descriptive comparison tolerance":"Difference exceeds operator-chosen comparison tolerance — inspect processing and source"}
     </p><p>{latest.result.caveat}</p>
    </article>}
    <section className="mdr-section"><h2>Replay history</h2>{!board.replays.length&&<p>No numerical replays have been recorded.</p>}
     {board.replays.map(r=><article className="mdr-history" key={r.id}><div><b>{r.settings?.measurementId??r.id}</b>
      <span>{r.stale?"Stale / integrity issue":"Source consistent"}</span></div>
      <p>{r.settings?.processing} · {r.result.count} samples · MAD {fmt(r.result.meanAbsolute)} / RMS {fmt(r.result.rms)} {r.settings?.heightUnit}</p>
      <small>{r.reviewer} · {new Date(r.createdAt).toLocaleString("en-GB")} · Original SHA-256 {board.assets.find(a=>a.id===r.assetId)?.sha256??"Source no longer listed"}</small></article>)}
    </section>
   </section><aside className="mdr-side"><h2>What this calculation establishes</h2><p>A transparent, repeatable numerical transformation of a controlled original height sample.</p>
    <h3>What it does not establish</h3><p>Specification-operator correctness, filtering, surface feature validity, uncertainty, sampling representativeness, standardized parameter conformity or calibration validity.</p>
    <h3>Provenance chain</h3><p>Each replay retains the source-file hash, selected processing and units, optional linked method-review fingerprint, reviewer rationale, derived metrics and an immutable history event.</p>
    <h3>Next technical step</h3><p>Compare the acquisition plan, processing recipe and evaluation requirements against the applicable SMAP criterion and contractual standard.</p>
    <Link href={"/audits/"+encodeURIComponent(id)+"/method-studio"}>Review instrument and processing method →</Link></aside>
   </div><footer className="management-footer">{board.notice}</footer></>}
 </main>;
}
