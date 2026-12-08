"use client";
import {useState,useEffect} from "react";
type Projection={revision:number;assetSha256:string;state:string;pageCount:number|null;partial:boolean;reason:string;pages:Array<{page:number;text:string;sha256:string;truncated:boolean}>;leads:Array<{page:number;topic:string;excerpt:string;candidateCodes:string[]}>};
export default function DocumentReview({auditId,assetId,revision}:{auditId:string;assetId:string;revision:number}){
 const [open,setOpen]=useState(false);const [data,setData]=useState<Projection|null>(null);const [error,setError]=useState("");const [busy,setBusy]=useState(false);
 const endpoint="/api/audits/"+encodeURIComponent(auditId)+"/assets/"+encodeURIComponent(assetId)+"/document";
 useEffect(()=>{setData(null);setError("");setOpen(false);setBusy(false)},[endpoint,revision]);
 async function load(){setOpen(true);setBusy(true);setError("");setData(null);try{const r=await fetch(endpoint,{cache:"no-store"});const d=await r.json();if(!r.ok)throw Error(d.error??"Preview failed");setData(d)}catch(e){setError(String(e))}finally{setBusy(false)}}
 return <section className="model-audit"><button type="button" className="secondary" disabled={busy} onClick={()=>open?setOpen(false):void load()}>{busy?"Extracting locally…":open?"Close document preview":"Inspect PDF text locally"}</button>
 {open&&<>{error&&<p role="alert">{error}</p>}{data&&data.revision===revision&&<><h4>{data.state.replaceAll("_"," ").toLowerCase()} · {data.pages.length}/{data.pageCount??"?"} pages previewed</h4><p>{data.reason}</p>{data.partial&&<p role="status">Partial extraction: inspect omitted, empty or truncated pages manually.</p>}
 <p>Original SHA-256: <small>{data.assetSha256}</small></p>
 {data.pages.map(p=><details key={p.page}><summary>Physical page {p.page}{p.truncated?" · truncated":""}</summary><pre>{p.text||"No extractable text."}</pre><small>Extracted text SHA-256: {p.sha256}</small></details>)}
 <h4>Candidate engineering investigations</h4>{!data.leads.length&&<p>No keyword screening leads; this does not establish adequacy.</p>}{data.leads.map(l=><article className="orchestration-row" key={l.page+":"+l.topic}><strong>Page {l.page} · {l.topic.toLowerCase()}</strong><blockquote>{l.excerpt}</blockquote><small>Candidate requirements: {l.candidateCodes.join(", ")||"Manual mapping required"}</small></article>)}<p>Verify against the original before recording any technical review.</p></>}</>}
 </section>
}
