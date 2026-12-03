import {prisma} from "@/lib/db";
import {loadSufficiency} from "@/lib/technical-sufficiency";
export async function loadOperations(){
 const [audits,findings,actions,evidence]=await Promise.all([
  prisma.audit.findMany({select:{id:true,title:true,status:true,createdAt:true,updatedAt:true,client:{select:{name:true}},project:{select:{name:true}},reportSnapshot:{select:{sha256:true,createdAt:true}}},orderBy:{updatedAt:"desc"},take:500}),
  prisma.finding.findMany({include:{audit:{select:{id:true,title:true,client:{select:{name:true}}}},actions:{select:{id:true,status:true}}},orderBy:{createdAt:"desc"},take:500}),
  prisma.correctiveAction.findMany({include:{finding:{select:{id:true,title:true,requirementCode:true,audit:{select:{id:true,title:true,client:{select:{name:true}}}}}}},orderBy:{createdAt:"desc"},take:500}),
  prisma.evidenceReference.findMany({include:{audit:{select:{id:true,title:true,client:{select:{name:true}}}}},orderBy:{createdAt:"desc"},take:500})
 ]);
 // Deliberately bounded projection; no fabricated portfolio-wide technical score.
 const activeSmap=await prisma.audit.findMany({where:{status:{not:"COMPLETED"},OR:[{templateSnapshot:{path:["methodologyId"],equals:"standard:smap-profile"}},{templateSnapshot:{path:["methodologyId"],equals:"standard:smap-areal"}}]},select:{id:true,title:true,revision:true},orderBy:[{updatedAt:"desc"},{id:"desc"}],take:11});
 const technicalRows=await Promise.all(activeSmap.slice(0,10).map(async a=>{
  const s=await loadSufficiency(a.id);const current=await prisma.audit.findUnique({where:{id:a.id},select:{revision:true}});
  if(!s?.board||s.audit.revision!==a.revision||current?.revision!==a.revision)return {id:a.id,title:a.title,available:false as const,reason:"Source context changed or is unavailable"};
  const m=s.board.metrics;
  return {id:a.id,title:a.title,available:true as const,partial:Boolean(s.limits?.hasTruncatedHistory),total:m.total,assessed:s.board.rows.filter(r=>r.assessment!=="Not assessed").length,verified:m.verified,withoutEvidence:m.withoutEvidence,needingReview:m.needingReview,technicalExceptions:m.technicalExceptions,workflowReviewCurrent:m.workflowReviewCurrent};
 }));
 const engineering={scope:"Newest 10 non-completed SMAP audits only",limit:10,more:activeSmap.length>10,rows:technicalRows,notice:"Counts are per audit, not an assurance score. Missing linked evidence is not proof of missing work. Verified means current recorded technical attestation, not external certification."};
 const today=new Date();today.setUTCHours(0,0,0,0);
 const auditsView=audits.map(a=>({id:a.id,title:a.title,client:a.client.name,project:a.project?.name??"",status:a.status,createdAt:a.createdAt.toISOString(),updatedAt:a.updatedAt.toISOString(),sealed:Boolean(a.reportSnapshot),sha256:a.reportSnapshot?.sha256??null}));
 const findingsView=findings.map(f=>({id:f.id,auditId:f.audit.id,auditTitle:f.audit.title,client:f.audit.client.name,code:f.requirementCode,title:f.title,severity:f.severity,status:f.status,actions:f.actions.length,openActions:f.actions.filter(a=>a.status!=="VERIFIED").length,createdAt:f.createdAt.toISOString()}));
 const actionsView=actions.map(a=>({id:a.id,findingId:a.finding.id,auditId:a.finding.audit.id,auditTitle:a.finding.audit.title,client:a.finding.audit.client.name,requirementCode:a.finding.requirementCode,description:a.description,owner:a.owner,status:a.status,dueDate:a.dueDate?.toISOString()??null,overdue:Boolean(a.dueDate&&a.dueDate<today&&a.status!=="VERIFIED"),closureEvidence:a.closureEvidence??null,verifiedBy:a.verifiedBy??null}));
 const evidenceView=evidence.map(e=>({id:e.id,auditId:e.audit.id,auditTitle:e.audit.title,client:e.audit.client.name,requirementCode:e.requirementCode,reference:e.reference,description:e.description??"",createdAt:e.createdAt.toISOString()}));
 return {engineering,asOf:new Date().toISOString(),summary:{audits:auditsView.length,activeAudits:auditsView.filter(a=>a.status==="IN_PROGRESS"||a.status==="IN_REVIEW").length,completedAudits:auditsView.filter(a=>a.status==="COMPLETED").length,openFindings:findingsView.filter(f=>f.status!=="CLOSED").length,openActions:actionsView.filter(a=>a.status!=="VERIFIED").length,overdueActions:actionsView.filter(a=>a.overdue).length,evidenceReferences:evidenceView.length,sealedReports:auditsView.filter(a=>a.sealed).length},audits:auditsView,findings:findingsView,actions:actionsView,evidence:evidenceView,limit:500};
}
