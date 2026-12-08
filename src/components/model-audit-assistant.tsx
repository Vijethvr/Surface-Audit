"use client";
import {useEffect,useState} from "react";
type Criterion={code:string;text:string;phase?:string;expectedEvidence?:string;verificationMethod?:string};
type Source={id:string;kind:string;label:string;text:string;sha256:string;requirementCode:string|null;truncated:boolean;originalSha256?:string;page?:number};
type Preview={pdfOptions:Array<{id:string;label:string}>;enabled:boolean;canAnalyze:boolean;revision:number;criteria:Criterion[];sources:Source[];excluded:Array<{id:string;label:string;reason:string}>;limits:{maxSources:number;maxRequirements:number;maxCharacters:number};notice:string};
type Result={revision:number;basis:string;suggestions:Array<{requirementCode:string;sourceId:string;quote:string;interpretation:string;question:string;nextCheck:string;sourceSha256:string;classification:string}>;notice:string};
export default function ModelAuditAssistant({auditId,revision,requirementCode,locked,onSelect,onQuestion}:{auditId:string;revision:number;requirementCode:string;locked:boolean;onSelect:(code:string)=>void;onQuestion:(code:string,question:string)=>void}){
 const endpoint="/api/audits/"+encodeURIComponent(auditId)+"/technical-assistant";
 const [pdfAssetId,setPdfAssetId]=useState("");
 const [open,setOpen]=useState(false);const [preview,setPreview]=useState<Preview|null>(null);
 const [codes,setCodes]=useState<string[]>([]);const [ids,setIds]=useState<string[]>([]);const [consent,setConsent]=useState(false);
 const [result,setResult]=useState<Result|null>(null);const [error,setError]=useState("");const [busy,setBusy]=useState(false);const [refresh,setRefresh]=useState(0);
 useEffect(()=>{
  setPreview(null);setResult(null);setConsent(false);setIds([]);setCodes([]);setError("");setBusy(false);
  if(!open)return;
  const controller=new AbortController();
  fetch(endpoint+(pdfAssetId?"?pdfAssetId="+encodeURIComponent(pdfAssetId):""),{cache:"no-store",signal:controller.signal}).then(async r=>{const d=await r.json();if(!r.ok)throw Error(d.error??"Preview unavailable");if(!controller.signal.aborted){setPreview(d);setCodes(d.criteria.some((c:Criterion)=>c.code===requirementCode)?[requirementCode]:[]);}}).catch(e=>{if(!controller.signal.aborted)setError(String(e))});
  return ()=>controller.abort();
 },[endpoint,revision,open,refresh,requirementCode,pdfAssetId]);
 const selected=preview?.sources.filter(s=>ids.includes(s.id))??[];
 const characters=selected.reduce((sum,s)=>sum+s.text.length,0);
 const current=preview?.revision===revision;
 const ready=Boolean(preview?.enabled&&preview.canAnalyze&&current&&!locked&&!busy&&consent&&ids.length&&codes.length&&characters<=preview.limits.maxCharacters);
 function toggle(value:string,values:string[],limit:number,set:(v:string[])=>void){set(values.includes(value)?values.filter(v=>v!==value):values.length<limit?[...values,value]:values);setConsent(false);setResult(null)}
 async function analyze(){
  if(!ready||!preview)return;setBusy(true);setError("");setResult(null);setConsent(false);
  try{const r=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({expectedRevision:revision,requirementCodes:codes,sourceIds:ids,allowExternal:true,pdfAssetId:pdfAssetId||undefined,expectedBasis:previewBasis()})});const d=await r.json();if(!r.ok)throw Error(d.error??"Analysis unavailable");setResult(d)}catch(e){setError(String(e))}finally{setBusy(false)}
 }
 function previewBasis(){return preview?Object.fromEntries(selected.map(s=>[s.id,s.sha256])):{}}
 return <section className="model-audit"><div className="orchestration-head"><div><p className="eyebrow">OPTIONAL EXTERNAL AI</p><h3>AI-assisted technical investigation</h3><p>Review selected source text with a model. Local engineering checks remain available independently.</p></div><button type="button" className="secondary" disabled={busy} onClick={()=>setOpen(!open)}>{open?"Close":"Open AI review"}</button></div>
 {open&&<>{error&&<p role="alert" className="storage-error">{error} <button type="button" className="linkbtn" disabled={busy} onClick={()=>setRefresh(x=>x+1)}>Reload preview</button></p>}
 {!preview&&!error&&<p role="status">Loading local source preview…</p>}
 {preview&&<>{!preview.enabled&&<p className="storage-banner">External AI is disabled on this server. Configure the optional server-side API settings to enable it. No data has been transmitted.</p>}{!preview.canAnalyze&&<p>External analysis requires an editing operator and an unsealed audit.</p>}{!current&&<p>Audit revision changed. Reload the preview.</p>}
 <fieldset disabled={busy||locked||!current}><legend>1. Select audit requirements ({codes.length}/{preview.limits.maxRequirements})</legend><div className="model-picker">{preview.criteria.map(c=><label key={c.code}><input type="checkbox" checked={codes.includes(c.code)} disabled={!codes.includes(c.code)&&codes.length>=preview.limits.maxRequirements} onChange={()=>toggle(c.code,codes,preview.limits.maxRequirements,setCodes)}/><span><b>{c.code}</b> {c.text}</span></label>)}</div></fieldset>
 <label>Optional PDF for local page extraction<select value={pdfAssetId} disabled={busy||locked||!current} onChange={e=>{setPdfAssetId(e.target.value);setConsent(false)}}><option value="">No PDF selected</option>{preview.pdfOptions.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}</select></label>
 <fieldset disabled={busy||locked||!current}><legend>2. Select sources ({ids.length}/{preview.limits.maxSources})</legend>{!preview.sources.length&&<p>Save a procedure note or upload text evidence first.</p>}<div className="model-picker">{preview.sources.map(s=><label key={s.id}><input type="checkbox" checked={ids.includes(s.id)} disabled={!ids.includes(s.id)&&ids.length>=preview.limits.maxSources} onChange={()=>toggle(s.id,ids,preview.limits.maxSources,setIds)}/><span>{s.label} · {s.requirementCode??"General"} · {s.text.length} characters{s.truncated?" · truncated":""}</span></label>)}</div></fieldset>
 {preview.excluded.length>0&&<details><summary>Excluded sources ({preview.excluded.length})</summary>{preview.excluded.map(s=><p key={s.id}>{s.label} — {s.reason}</p>)}</details>}
 <h4>3. Inspect the exact outgoing content</h4><p>{characters.toLocaleString()} / {preview.limits.maxCharacters.toLocaleString()} source characters. Selected criterion definitions and source IDs also go to the provider. Text can contain confidential information; do not authorize client or sensitive records in this development prototype.</p>
 {preview.criteria.filter(c=>codes.includes(c.code)).map(c=><details key={c.code}><summary>{c.code} · criterion definition</summary><pre>{JSON.stringify(c,null,2)}</pre></details>)}
 {selected.map(s=><details key={s.id}><summary>{s.label} · {s.text.length} characters</summary><pre>{s.text}</pre><small>Source ID: {s.id} · source basis SHA-256: {s.sha256}{s.originalSha256?" · original PDF SHA-256: "+s.originalSha256:""}</small></details>)}
 <label className="model-consent"><input type="checkbox" checked={consent} disabled={!preview.enabled||!preview.canAnalyze||busy||locked||!current||!ids.length||!codes.length||characters>preview.limits.maxCharacters} onChange={e=>setConsent(e.target.checked)}/> I authorize sending these selected texts and criterion definitions to the OpenAI API for this one analysis. I have permission to share them.</label>
 <button type="button" className="primary" disabled={!ready} onClick={()=>void analyze()}>{busy?"Analyzing selected sources…":"Analyze selected sources"}</button>
 {result&&result.revision===revision&&current&&<section aria-live="polite"><h4>Unverified AI investigation leads ({result.suggestions.length})</h4><p>{result.notice}</p>{!result.suggestions.length&&<p>No source-supported suggestions passed validation. This does not imply conformity.</p>}{result.suggestions.map((s,i)=><article className="orchestration-row" key={s.sourceId+":"+s.requirementCode+":"+i}><small>{s.requirementCode} · AI-generated hypothesis</small><blockquote>{s.quote}</blockquote><small>Source: {preview.sources.find(x=>x.id===s.sourceId)?.label??s.sourceId}</small><p>{s.interpretation}</p><p><strong>Clarify:</strong> {s.question}</p><p><strong>Recommended check:</strong> {s.nextCheck}</p><div className="orchestration-actions"><button type="button" className="secondary" disabled={locked||busy} onClick={()=>onQuestion(s.requirementCode,s.question)}>Investigate in narrative</button><button type="button" className="linkbtn" onClick={()=>onSelect(s.requirementCode)}>Inspect requirement</button></div></article>)}<details><summary>Analysis source basis</summary><small>{result.basis}</small></details></section>}
 </>}</>}
 </section>
}
