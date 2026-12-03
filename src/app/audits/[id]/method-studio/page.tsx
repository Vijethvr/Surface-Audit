"use client";
import {useCallback,useEffect,useMemo,useState} from "react";
import Link from "next/link";
type Check={code:string;title:string;evidence:string;verify:string};
type Family={key:string;title:string;mode:string;description:string;standards:string[];checks:Check[]};
type Component={label:string;standardUncertainty:number;sensitivity:number;basis:string;kind:"TYPE_A"|"TYPE_B"};
type CheckInput={code:string;status:"NOT_CHECKED"|"DOCUMENTED"|"REVIEWED"|"EXCEPTION"|"NOT_APPLICABLE";observation:string;evidenceReference:string};
type Review={id:string;family:string;stale:boolean;invalid:boolean;reason:string;actor:string;createdAt:string;
 content:{measurementId:string;instrumentId:string;procedureId:string;conclusion:string;reviewerRationale:string;sourceFileIds:string[];checks:CheckInput[];
 uncertainty:{measurand:string;unit:string;coverageFactor:number}}|null;
 worksheet:{combinedStandardUncertainty:number;expandedUncertainty:number;coverageFactor:number;unit:string;caveat:string}|null};
type Board={audit:{id:string;title:string;status:string;revision:number;client:string};mode:"PROFILE"|"AREAL";
 families:Family[];assets:Array<{id:string;filename:string;requirementCode:string;sha256:string;valid:boolean}>;
 reviews:Review[];revision:string;notice:string};
const blankUncertainty=():Component[]=>[
 {label:"Repeatability",standardUncertainty:0,sensitivity:1,basis:"Independent repeatability study; update with observed data",kind:"TYPE_A"},
 {label:"Calibration",standardUncertainty:0,sensitivity:1,basis:"Calibration uncertainty scaled to one standard uncertainty",kind:"TYPE_B"}
];
const statuses=["NOT_CHECKED","DOCUMENTED","REVIEWED","EXCEPTION","NOT_APPLICABLE"] as const;
const pretty=(s:string)=>s.toLowerCase().replaceAll("_"," ").replace(/^./,x=>x.toUpperCase());
export default function MethodStudio({params}:{params:Promise<{id:string}>}){
 const [id,setId]=useState("");const [board,setBoard]=useState<Board|null>(null);
 const [family,setFamily]=useState("");const [checks,setChecks]=useState<CheckInput[]>([]);
 const [measurementId,setMeasurementId]=useState("");const [instrumentId,setInstrumentId]=useState("");
 const [procedureId,setProcedureId]=useState("");const [acquisitionSettings,setAcquisitionSettings]=useState("");
 const [processingSettings,setProcessingSettings]=useState("");const [limitations,setLimitations]=useState("");
 const [sourceFileIds,setSourceFileIds]=useState<string[]>([]);const [measurand,setMeasurand]=useState("Sa");
 const [unit,setUnit]=useState("µm");const [coverageFactor,setCoverageFactor]=useState(2);
 const [assumptionRationale,setAssumptionRationale]=useState("");const [components,setComponents]=useState<Component[]>(blankUncertainty);
 const [conclusion,setConclusion]=useState("PENDING_REVIEW");const [reviewerRationale,setReviewerRationale]=useState("");
 const [editable,setEditable]=useState(false);const [busy,setBusy]=useState(false);const [error,setError]=useState("");const [notice,setNotice]=useState("");
 useEffect(()=>{void params.then(p=>setId(p.id))},[params]);
 useEffect(()=>{void fetch("/api/auth/session",{cache:"no-store"}).then(r=>r.json()).then(v=>setEditable(v.role==="ADMIN"||v.role==="EDITOR")).catch(()=>setEditable(false))},[]);
 const load=useCallback(async()=>{if(!id)return;const response=await fetch("/api/audits/"+encodeURIComponent(id)+"/method-studio",{cache:"no-store"});
  const json=await response.json();if(!response.ok)throw Error(json.error??"Unable to load measurement methods");
  setBoard(json);setFamily(old=>json.families.some((f:Family)=>f.key===old)?old:json.families[0]?.key??"");},[id]);
 useEffect(()=>{void load().catch(e=>setError(String(e)))},[load]);
 const selected=board?.families.find(f=>f.key===family);
 useEffect(()=>{if(selected)setChecks(selected.checks.map(c=>({code:c.code,status:"NOT_CHECKED" as const,observation:"",evidenceReference:""})))},[selected]);
 const worksheet=useMemo(()=>{
  const variance=components.reduce((s,c)=>s+(c.sensitivity*c.standardUncertainty)**2,0);
  return {uc:Math.sqrt(variance),expanded:Math.sqrt(variance)*coverageFactor};
 },[components,coverageFactor]);
 const editCheck=(code:string,part:Partial<CheckInput>)=>setChecks(old=>old.map(c=>c.code===code?{...c,...part}:c));
 const editComponent=(index:number,part:Partial<Component>)=>setComponents(old=>old.map((c,i)=>i===index?{...c,...part}:c));
 const save=async()=>{
  if(!board||!selected)return;setBusy(true);setError("");setNotice("");
  try{
   const response=await fetch("/api/audits/"+encodeURIComponent(id)+"/method-studio",{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({expectedRevision:board.audit.revision,family:family,measurementId,instrumentId,
     procedureId,acquisitionSettings,processingSettings,limitations,sourceFileIds,checks,
     uncertainty:{measurand,unit,independenceAssumed:true,assumptionRationale,components,coverageFactor},
     conclusion,reviewerRationale})});
   const data=await response.json();
   if(!response.ok)throw Error(data.error??JSON.stringify(data.issues??"Invalid method worksheet"));
   await load();setNotice("Immutable method verification saved at audit revision "+data.revision+
    ". Combined standard uncertainty (conditional model): "+data.worksheet.combinedStandardUncertainty.toPrecision(4)+
    " "+data.worksheet.unit+". This is not a validated conformity decision.");
  }catch(e){setError(e instanceof Error?e.message:"Unable to save method review")}finally{setBusy(false)}
 };
 const canEdit=editable&&board?.audit.status!=="COMPLETED";
 const reviewed=board?.reviews.filter(r=>!r.stale&&!r.invalid)??[];
 return <main className="mvs-page">
  <header className="mvs-head"><div><Link href={"/audits/"+encodeURIComponent(id)+"/smap"} className="management-return">Back to Surface Measurement Assurance Protocol</Link>
   <p className="eyebrow">METHOD VERIFICATION STUDIO · MVS-2026.1</p><h1>Verify the measurement method, not just the record.</h1>
   <p>{board?.audit.title??"Technical review"} · {board?.mode??"Mode"} · audit revision {board?.audit.revision??"—"}</p></div>
   <nav className="mvs-links"><Link href={"/audits/"+encodeURIComponent(id)+"/workflow-assurance"}>Analysis workflow assurance</Link><Link href={"/audits/"+encodeURIComponent(id)+"/data-replay"}>Measurement data replay</Link><Link href={"/audits/"+encodeURIComponent(id)+"/sufficiency"}>Evidence maturity</Link>
    <Link href={"/audits/"+encodeURIComponent(id)+"/evidence-intelligence"}>Original evidence</Link>
    <Link href={"/audits/"+encodeURIComponent(id)+"/execute"}>Guided execution</Link></nav></header>
  <div className="storage-banner">Original instrument-family prompts and a limited uncertainty worksheet. Not a reproduction of ISO clauses, metrological method validation, certification, or automatic conformance. All technical settings, assumptions and sources require qualified review.</div>
  {error&&<p role="alert" className="storage-error">{error}</p>}
  {notice&&<p role="status" className="storage-banner">{notice}</p>}
  {board&&<><section className="mvs-stats">
   <div><small>Instrument families available</small><strong>{board.families.length}</strong></div>
   <div><small>Recorded method revisions</small><strong>{board.reviews.length}</strong></div>
   <div><small>Current source-valid packages</small><strong>{reviewed.length}</strong></div>
   <div><small>Original evidence files</small><strong>{board.assets.length}</strong></div></section>
   <section className="mvs-families"><h2>Select measurement technology</h2><div className="mvs-family-grid">
    {board.families.map(f=><button type="button" className={family===f.key?"selected":""} key={f.key} onClick={()=>setFamily(f.key)}>
     <b>{f.title}</b><span>{f.description}</span><small>{f.standards.join(" · ")}</small></button>)}</div></section>
   {selected&&<div className="mvs-layout"><section className="mvs-form">
    <div className="mvs-section"><h2>1. Method identity and reproducibility</h2><p>Identify the exact measurement, instrument, SOP and the settings actually used. Do not copy generic manufacturer specifications as observed performance.</p>
     <div className="mvs-fields"><label>Measurement / dataset identifier<input value={measurementId} onChange={e=>setMeasurementId(e.target.value)} placeholder="e.g. MAP-2027-01"/></label>
      <label>Instrument serial / asset ID<input value={instrumentId} onChange={e=>setInstrumentId(e.target.value)} placeholder="Controlled equipment identity"/></label>
      <label>Procedure and version<input value={procedureId} onChange={e=>setProcedureId(e.target.value)} placeholder="SOP-02 Rev C"/></label></div>
     <label>Acquisition settings and sampling strategy<textarea rows={4} value={acquisitionSettings} onChange={e=>setAcquisitionSettings(e.target.value)}
      placeholder="Measurement direction/area, objective or stylus, lateral sampling, scan range, environment and number of locations"/></label>
     <label>Processing recipe and software version<textarea rows={4} value={processingSettings} onChange={e=>setProcessingSettings(e.target.value)}
      placeholder="Raw data ID, processing order, form removal, filters, nesting indices, algorithms and version"/></label>
     <label>Known limitations, exclusions and unresolved dependencies<textarea rows={4} value={limitations} onChange={e=>setLimitations(e.target.value)}
      placeholder="Surface-specific instrument limitations, untested slopes/reflectivity, sampling uncertainty, missing tests"/></label>
    </div>
    <div className="mvs-section"><h2>2. Original evidence custody</h2><p>Select existing vault files that support this measurement. Files must pass checksum validation. Selecting a source does not establish its technical relevance.</p>
     <div className="mvs-asset-grid">{board.assets.map(asset=><label key={asset.id} className={asset.valid?"":"invalid"}>
      <input type="checkbox" disabled={!asset.valid} checked={sourceFileIds.includes(asset.id)}
       onChange={e=>setSourceFileIds(old=>e.target.checked?[...old,asset.id]:old.filter(x=>x!==asset.id))}/>
      <span>{asset.filename}<small>{asset.requirementCode} · {asset.valid?"SHA-256 verified":"Integrity failed"}</small></span></label>)}</div>
     {board.assets.length===0&&<p>No evidence files are attached yet. Upload source files through the audit evidence vault or Evidence Intelligence before recording this package.</p>}
    </div>
    <div className="mvs-section"><h2>3. {selected.title} verification package</h2><p>These are original audit prompts. A reviewed check must include the exact record reference and a meaningful observation.</p>
     <div className="mvs-checks">{selected.checks.map(def=>{const check=checks.find(c=>c.code===def.code);
      if(!check)return null;return <article key={def.code}><div className="mvs-check-top"><div><small>{def.code}</small><h3>{def.title}</h3></div>
       <select aria-label={def.code+" disposition"} value={check.status} onChange={e=>editCheck(def.code,{status:e.target.value as CheckInput["status"]})}>
        {statuses.map(s=><option key={s} value={s}>{pretty(s)}</option>)}</select></div>
       <p><b>Evidence expected:</b> {def.evidence}</p><p><b>Verification:</b> {def.verify}</p>
       <label>Technical observation<textarea rows={2} value={check.observation} onChange={e=>editCheck(def.code,{observation:e.target.value})}
        placeholder="What was checked and what was found?"/></label>
       <label>Source document, page, figure or dataset reference<input value={check.evidenceReference}
        onChange={e=>editCheck(def.code,{evidenceReference:e.target.value})} placeholder="Exact traceable reference"/></label>
      </article>})}</div>
    </div>
    <div className="mvs-section"><h2>4. Uncertainty worksheet — constrained GUM case</h2>
     <p>Use this numerical worksheet only for a linearized measurement model with independent input contributions. Each input must already be a <b>standard uncertainty</b>, not a tolerance or expanded uncertainty. Provide sensitivity coefficients in compatible units.</p>
     <div className="mvs-fields"><label>Measurand<input value={measurand} onChange={e=>setMeasurand(e.target.value)}/></label>
      <label>Output unit<input value={unit} onChange={e=>setUnit(e.target.value)}/></label>
      <label>Operator-selected coverage factor k<input type="number" step="0.1" min="1" max="5" value={coverageFactor} onChange={e=>setCoverageFactor(Number(e.target.value))}/></label></div>
     {components.map((c,i)=><div className="mvs-component" key={i}><div className="mvs-component-top"><b>Contribution {i+1}</b>
      <button type="button" className="secondary" disabled={components.length<=2} onClick={()=>setComponents(old=>old.filter((_,idx)=>i!==idx))}>Remove</button></div>
      <div className="mvs-fields"><label>Name<input value={c.label} onChange={e=>editComponent(i,{label:e.target.value})}/></label>
       <label>Standard uncertainty u(x)<input type="number" min="0" step="any" value={c.standardUncertainty}
        onChange={e=>editComponent(i,{standardUncertainty:Number(e.target.value)})}/></label>
       <label>Sensitivity coefficient<input type="number" step="any" value={c.sensitivity}
        onChange={e=>editComponent(i,{sensitivity:Number(e.target.value)})}/></label>
       <label>Evaluation type<select value={c.kind} onChange={e=>editComponent(i,{kind:e.target.value as Component["kind"]})}>
        <option value="TYPE_A">Type A</option><option value="TYPE_B">Type B</option></select></label></div>
       <label>Basis and derivation of the standard uncertainty<input value={c.basis} onChange={e=>editComponent(i,{basis:e.target.value})}/></label>
      </div>)}
     <button type="button" className="secondary" disabled={components.length>=20} onClick={()=>setComponents(old=>[...old,{
      label:"Additional contribution",standardUncertainty:0,sensitivity:1,basis:"Specify evaluation method and assumptions",kind:"TYPE_B"}])}>+ Add uncertainty contribution</button>
     <label>Why are the input contributions treated as independent?<textarea rows={3} value={assumptionRationale}
      onChange={e=>setAssumptionRationale(e.target.value)} placeholder="Address potential covariance and correlation explicitly; revise the model externally if independence is not defensible."/></label>
     <div className="mvs-calculation"><small>ILLUSTRATIVE LINEARIZED RSS CALCULATION</small><div><span>Combined standard uncertainty u<sub>c</sub></span><strong>{Number.isFinite(worksheet.uc)?worksheet.uc.toPrecision(5):"Invalid"} {unit}</strong></div>
      <div><span>Expanded uncertainty U = k·u<sub>c</sub></span><strong>{Number.isFinite(worksheet.expanded)?worksheet.expanded.toPrecision(5):"Invalid"} {unit}</strong></div>
      <p>These numbers are conditional on your supplied model, sensitivity coefficients, values, units and independence assumption. k does not establish coverage probability. Correlations, nonlinear propagation and degrees of freedom are not evaluated.</p></div>
    </div>
    <div className="mvs-section"><h2>5. Technical reviewer disposition</h2>
     <label>Conclusion<select value={conclusion} onChange={e=>setConclusion(e.target.value)}>
      <option value="PENDING_REVIEW">Pending technical review</option>
      <option value="TECHNICAL_EXCEPTION">Technical exception requiring follow-up</option>
      <option value="REVIEWED_WITH_LIMITATIONS">Reviewed with documented limitations</option></select></label>
     <label>Reviewer rationale and unresolved risk<textarea rows={4} value={reviewerRationale} onChange={e=>setReviewerRationale(e.target.value)}
      placeholder="Which checks were performed, what is supported, what uncertainty-model assumptions remain, and what must still be verified?"/></label>
     <p>Saving appends a new immutable audit event. It does not update the SMAP requirement answers, a conformity decision or independent accreditation.</p>
     {canEdit&&<button type="button" className="primary" disabled={busy||!sourceFileIds.length||!Number.isFinite(worksheet.expanded)} onClick={()=>void save()}>
      {busy?"Saving method review…":"Record source-bound method verification"}</button>}
    </div></section>
    <aside className="mvs-side"><h2>Technical method boundary</h2><p>Instrument choice is determined by surface properties, required scale, measurand and measurement strategy—not merely by the instrument on hand.</p>
     <h3>For this package</h3><p>{selected.description}</p><h3>Applicable reference context</h3>
     <p>{selected.standards.join(" · ")}. The actual governing contractual editions are recorded in SMAP and must be checked against licensed publications.</p>
     <h3>Required before review</h3><p>Original source records, recorded acquisition and processing settings, traceable verification observations and an appropriate uncertainty model.</p>
     <Link href={"/audits/"+encodeURIComponent(id)+"/smap"}>SMAP standards applicability →</Link></aside>
    </div>}
    <section className="mvs-history"><h2>Immutable method verification history</h2>{board.reviews.length===0&&<p>No recorded method packages yet.</p>}
     {board.reviews.map(r=><article key={r.id}><div><b>{r.content?.measurementId??r.family} · {pretty(r.family)}</b>
      <span className={r.stale||r.invalid?"stale":"current"}>{r.invalid?"Invalid record":r.stale?"Source changed":"Source consistent"}</span></div>
      <p>{r.content?.reviewerRationale??r.reason}</p><small>{r.actor} · {new Date(r.createdAt).toLocaleString("en-GB")} · {r.content?.conclusion??"Review invalid"}</small>
      {r.worksheet&&<p>Conditional expanded uncertainty: {r.worksheet.expandedUncertainty.toPrecision(5)} {r.worksheet.unit} (k={r.worksheet.coverageFactor})</p>}
     </article>)}</section>
    <footer className="management-footer">{board.notice}</footer></>}
 </main>;
}
