// Development-only PostgreSQL API integration smoke test.
// Requires DATABASE_URL pointing to an isolated throwaway database and
// SURFACE_AUDIT_ENABLE_LOCAL_API=true. Never execute against client records.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import {verifyDossier} from "./verify-dossier.mjs";
import {exerciseAuthorizationMatrix} from "./authorization-matrix.mjs";

const port = 3017;
const base = `http://127.0.0.1:${port}`;
const timeoutMs = 90000;
let sessionCookie = "";

if (process.env.CI !== "true" || process.env.SURFACE_AUDIT_ENABLE_LOCAL_API !== "true") {
  throw new Error("Refusing integration test outside an explicitly enabled CI environment.");
}

const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-H", "127.0.0.1", "-p", String(port)], {
  env: { ...process.env, NODE_ENV: "development" },
  stdio: ["ignore", "pipe", "pipe"],
});
child.stdout.on("data", chunk => process.stdout.write(chunk));
child.stderr.on("data", chunk => process.stderr.write(chunk));

async function request(path, options = {}) {
  const response = await fetch(base + path, {
    ...options,
    signal: AbortSignal.timeout(20000),
    headers: { "Content-Type": "application/json", ...(sessionCookie?{"Cookie":sessionCookie}:{}), ...(["POST","PATCH","PUT","DELETE"].includes(options.method)?{"Origin":base}:{}), ...options.headers },
  });
  const body = await response.json();
  return { response, body };
}

async function waitForServer() {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (child.exitCode !== null) throw new Error(`Next server exited: ${child.exitCode}`);
    try {
      const { response } = await request("/api/health");
      if (response.ok) return;
    } catch { /* Starting up */ }
    await delay(900);
  }
  throw new Error("Development server failed to start within 90 seconds.");
}

try {
  await waitForServer();

  const health = await request("/api/health");
  assert.equal(health.body.storage, "postgres-prototype");

  const denied=await request("/api/audits");
  assert.equal(denied.response.status,401,"Unauthenticated audit access should be denied");
  const badLogin=await request("/api/auth/login",{method:"POST",body:JSON.stringify({username:"local-admin",password:"wrong"})});
  assert.equal(badLogin.response.status,401);
  const login=await request("/api/auth/login",{method:"POST",body:JSON.stringify({username:process.env.SURFACE_AUDIT_ADMIN_USERNAME,password:"CI-password-only-not-for-real-users"})});
  assert.equal(login.response.status,200,JSON.stringify(login.body));
  sessionCookie=login.response.headers.get("set-cookie")?.split(";")[0]??"";
  assert.ok(sessionCookie.startsWith("surface_audit_session="));
  // v1.9: the live API runs as a DML-only PostgreSQL role, not schema owner.
  const {PrismaClient:RuntimePrismaClient}=await import("@prisma/client");
  const runtimeDb=new RuntimePrismaClient();
  try{
   const rows=await runtimeDb.$queryRaw`SELECT current_user AS username,
     has_schema_privilege(current_user,'public','CREATE') AS can_create`;
   assert.equal(rows[0].username,"surfaceaudit_app_ci");
   assert.equal(rows[0].can_create,false);
   await assert.rejects(runtimeDb.$executeRawUnsafe('CREATE TABLE "ci_forbidden_runtime_ddl" (id INTEGER)'),/permission denied|P2010/i);
   await assert.rejects(runtimeDb.$executeRawUnsafe('DELETE FROM "_prisma_migrations"'),/permission denied|P2010/i);
  }finally{await runtimeDb.$disconnect()}
  const loginEvents=await request("/api/security/events");
  assert.equal(loginEvents.response.status,200);
  assert.ok(loginEvents.body.events.some(e=>e.eventType==="LOGIN_FAILED"&&e.subjectUsername==="local-admin"));
  assert.ok(loginEvents.body.events.some(e=>e.eventType==="LOGIN_SUCCEEDED"&&e.actorUsername==="local-admin"));
  assert.doesNotMatch(JSON.stringify(loginEvents.body),/CI-password-only-not-for-real-users/);
  const invalidLogType=await request("/api/security/events?type=INVALID");
  assert.equal(invalidLogType.response.status,400);
  const oversizedLog=await request("/api/security/events?limit=1000");
  assert.equal(oversizedLog.response.status,400);
  const crossSite=await request("/api/audits",{method:"POST",headers:{Origin:"https://attacker.example"},body:JSON.stringify({title:"Disallowed",client:"Disallowed"})});
  assert.equal(crossSite.response.status,403);
  // v1.8 local boundary regression: attacker-controlled hosts, CSRF and sessions.
  // Next.js normalizes raw Host headers in its Request object. Do not interpret
  // a raw Host test as network-edge protection; test visible write origins below.
  const missingOrigin=await request("/api/audits",{method:"POST",headers:{Origin:""},body:JSON.stringify({title:"Missing origin",client:"No client"})});
  assert.equal(missingOrigin.response.status,403,"State-changing requests must carry the same-origin header");
  const invalidOriginPort=await request("/api/audits",{method:"POST",headers:{Origin:"http://127.0.0.1:9999"},body:JSON.stringify({title:"Wrong origin port",client:"No client"})});
  assert.equal(invalidOriginPort.response.status,403);
  const sessionResponse=await request("/api/auth/session");
  assert.equal(sessionResponse.body.authenticated,true);
  assert.equal(sessionResponse.body.role,"ADMIN");
  assert.match(sessionResponse.response.headers.get("cache-control")||"",/no-store/);
  assert.match(login.response.headers.get("set-cookie")||"",/httponly/i);
  assert.match(login.response.headers.get("set-cookie")||"",/samesite=strict/i);
  const unique = `CI-${Date.now()}`;
  const created = await request("/api/audits", {
    method: "POST",
    body: JSON.stringify({
      title: `Traceability assessment ${unique}`,
      client: `CI Test Client ${unique}`,
      type: "Measurement assurance",
    }),
  });
  assert.equal(created.response.status, 201, JSON.stringify(created.body));
  const auditId = created.body.audit?.id;
  assert.ok(typeof auditId === "string" && auditId.length > 0);
  assert.equal(created.body.audit.status, "Scheduled");

  const listed = await request("/api/audits");
  assert.equal(listed.response.status, 200);
  assert.ok(listed.body.audits.some(audit => audit.id === auditId));

  const saved = {
    answers: {
      "REQ-01": {
        answer: "Conforms",
        comment: "Reviewed within CI integration test",
        reference: "CI-CERT-01",
      },
      "REQ-03": {
        answer: "Nonconformity",
        comment: "Missing calibration evidence",
        reference: "CI-FINDING-01",
      },
    },
    summary: "Automated integration smoke test",
    reviewer: "CI Runner",
  };
  const patched = await request(`/api/audits/${encodeURIComponent(auditId)}`, {
    method: "PATCH",
    body: JSON.stringify({ status: "In review", record: saved }),
  });
  assert.equal(patched.response.status, 200, JSON.stringify(patched.body));
  assert.equal(patched.body.ok, true);

  const reloaded = await request(`/api/audits/${encodeURIComponent(auditId)}`);
  assert.equal(reloaded.response.status, 200);
  assert.deepEqual(reloaded.body.record, saved);

  const updated = await request("/api/audits");
  const audit = updated.body.audits.find(a => a.id === auditId);
  assert.equal(audit.status, "In review");
  assert.equal(audit.progress, 25);

  const history=await request(`/api/audits/${encodeURIComponent(auditId)}/events`);
  assert.equal(history.response.status,200);
  assert.deepEqual(history.body.events.map(e=>e.action),["AUDIT_CREATED","AUDIT_UPDATED"]);
  assert.ok(history.body.events.every(e=>e.actor==="local-admin"));
  const invalid = await request("/api/audits", {
    method: "POST",
    body: JSON.stringify({ title: "", client: "" }),
  });
  assert.equal(invalid.response.status, 400);

  // v0.5 consulting registries: protected read/write operations.
  const createdClient=await request("/api/clients",{method:"POST",body:JSON.stringify({name:"Registry Client "+unique})});
  assert.equal(createdClient.response.status,201,JSON.stringify(createdClient.body));
  const clientId=createdClient.body.client.id;
  const clientList=await request("/api/clients");
  assert.ok(clientList.body.clients.some(item=>item.id===clientId));
  const duplicateClient=await request("/api/clients",{method:"POST",body:JSON.stringify({name:"Registry Client "+unique})});
  assert.equal(duplicateClient.response.status,409);

  const project=await request("/api/projects",{method:"POST",body:JSON.stringify({clientId,name:"Metrology assurance "+unique,reference:"P-100"})});
  assert.equal(project.response.status,201,JSON.stringify(project.body));
  assert.equal(project.body.project.client.name,"Registry Client "+unique);
  const projects=await request("/api/projects");
  assert.ok(projects.body.projects.some(row=>row.id===project.body.project.id));
  const badProject=await request("/api/projects",{method:"POST",body:JSON.stringify({clientId:"bad-id",name:"Invalid project"})});
  assert.equal(badProject.response.status,400);

  const instrument=await request("/api/equipment",{method:"POST",body:JSON.stringify({identifier:"CI-"+unique,name:"Reference profilometer",instrumentType:"Stylus profilometer",calibrationReference:"CERT-01",calibrationDue:"2027-06-01"})});
  assert.equal(instrument.response.status,201,JSON.stringify(instrument.body));
  assert.ok((await request("/api/equipment")).body.equipment.some(row=>row.id===instrument.body.equipment.id));
  const duplicateInstrument=await request("/api/equipment",{method:"POST",body:JSON.stringify({identifier:"CI-"+unique,name:"Reference profilometer",instrumentType:"Stylus profilometer"})});
  assert.equal(duplicateInstrument.response.status,409);

  const template=await request("/api/templates",{method:"POST",body:JSON.stringify({title:"CI measurement assurance "+unique,description:"Temporary test template",revision:"1.0",criteria:[{code:"REQ-01",text:"Instrument verification evidence reviewed"}]})});
  assert.equal(template.response.status,201,JSON.stringify(template.body));
  const templates=await request("/api/templates");
  assert.ok(templates.body.templates.some(row=>row.id===template.body.template.id));
  const noCriteria=await request("/api/templates",{method:"POST",body:JSON.stringify({title:"Invalid",criteria:[]})});
  assert.equal(noCriteria.response.status,400);

  // v0.6: project ownership, frozen checklist, instrument associations.
  const engagement=await request("/api/audits",{method:"POST",body:JSON.stringify({
    title:"Template-based measurement review "+unique,
    client:"Registry Client "+unique,
    projectId:project.body.project.id,
    templateId:template.body.template.id,
  })});
  assert.equal(engagement.response.status,201,JSON.stringify(engagement.body));
  const engagementId=engagement.body.audit.id;
  // v3.2 end-to-end consulting project lifecycle: scope, milestones,
  // audit-linked deliverables, optimistic versioning, internal acceptance.
  const lifecyclePath="/api/projects/"+encodeURIComponent(project.body.project.id)+"/lifecycle";
  const packPath="/api/projects/"+encodeURIComponent(project.body.project.id)+"/pack";
  const initialPack=await request(packPath);
  assert.equal(initialPack.response.status,200);
  assert.equal(initialPack.body.exportReady,false);
  assert.ok(initialPack.body.content.readiness.blockers.some(x=>x.includes("No versioned")));
  assert.equal((await request(packPath+"?format=package")).response.status,409);
  assert.equal((await request(packPath+"?format=csv")).response.status,409);
  assert.equal((await request(packPath+"?format=xml")).response.status,400);
  assert.equal((await request(packPath+"?format=csv&format=package")).response.status,400);

  const lifecycleEmpty=await request(lifecyclePath);
  assert.equal(lifecycleEmpty.response.status,200,JSON.stringify(lifecycleEmpty.body));
  assert.equal(lifecycleEmpty.body.plan.revision,0);
  assert.equal(lifecycleEmpty.body.project.client.name,"Registry Client "+unique);
  const milestoneId=crypto.randomUUID(),deliverableId=crypto.randomUUID();
  const lifecycleDraft={expectedRevision:0,stage:"DELIVERING",objective:"Review measurement assurance at the client site",
   scope:"Review procedures, calibration references and evidence; deliver documented assessment",
   exclusions:"No independent calibration or accreditation service",
   commercialNote:"Test quote reference QA-123; no billing included",
   milestones:[{id:milestoneId,title:"Perform technical assessment",owner:"Metrology team",dueDate:"2027-02-12",status:"IN_PROGRESS",note:""}],
   deliverables:[{id:deliverableId,title:"Measurement assurance audit report",description:"Final assessment report and audit dossier",
    auditId:engagementId,dueDate:"2027-02-15",status:"PREPARING",acceptanceNote:"",acceptedBy:""}],
   summary:"Created scoped project delivery baseline"};
  const savedLifecycle=await request(lifecyclePath,{method:"PATCH",body:JSON.stringify(lifecycleDraft)});
  assert.equal(savedLifecycle.response.status,200,JSON.stringify(savedLifecycle.body));
  assert.equal(savedLifecycle.body.revision,1);
  const lifecycleAfterCreate=await request(lifecyclePath);
  assert.equal(lifecycleAfterCreate.body.plan.milestones.length,1);
  assert.equal(lifecycleAfterCreate.body.plan.deliverables[0].auditId,engagementId);
  assert.ok(lifecycleAfterCreate.body.history.some(e=>e.action==="PLAN_CREATED"&&e.revision===1));
  const staleLifecycle=await request(lifecyclePath,{method:"PATCH",body:JSON.stringify({...lifecycleDraft,summary:"Stale update attempt"})});
  assert.equal(staleLifecycle.response.status,409);
  const crossClientDeliverable=await request(lifecyclePath,{method:"PATCH",body:JSON.stringify({...lifecycleDraft,expectedRevision:1,
   deliverables:[{...lifecycleDraft.deliverables[0],auditId:"clnonexistentprojectaudit12345"}],
   summary:"Cannot reference another project audit"})});
  assert.equal(crossClientDeliverable.response.status,409);
  const earlyAcceptance=await request(lifecyclePath,{method:"PATCH",body:JSON.stringify({...lifecycleDraft,expectedRevision:1,
   milestones:[{...lifecycleDraft.milestones[0],status:"DONE"}],
   deliverables:[{...lifecycleDraft.deliverables[0],status:"ACCEPTED",acceptedBy:"Internal reviewer",acceptanceNote:"Report reviewed"}],
   summary:"Cannot accept unsealed audit report"})});
  assert.equal(earlyAcceptance.response.status,409);
  const prematureClose=await request(lifecyclePath,{method:"PATCH",body:JSON.stringify({...lifecycleDraft,expectedRevision:1,stage:"CLOSED",summary:"Premature closure"})});
  assert.equal(prematureClose.response.status,400);

  assert.equal(engagement.body.audit.project.id,project.body.project.id);
  assert.equal(engagement.body.audit.templateSnapshot.revision,"1.0");
  assert.equal(engagement.body.audit.templateSnapshot.criteria.length,1);
  // v1.4: competing audit saves must not silently overwrite a loaded version.
  const firstView=await request("/api/audits/"+encodeURIComponent(engagementId));
  assert.equal(firstView.response.status,200);
  const firstRevision=firstView.body.revision;
  assert.equal(typeof firstRevision,"number");
  const revisionWrite=await request("/api/audits/"+encodeURIComponent(engagementId),{
    method:"PATCH",body:JSON.stringify({status:"In progress",expectedRevision:firstRevision})
  });
  assert.equal(revisionWrite.response.status,200,JSON.stringify(revisionWrite.body));
  assert.equal(revisionWrite.body.revision,firstRevision+1);
  const staleWrite=await request("/api/audits/"+encodeURIComponent(engagementId),{
    method:"PATCH",body:JSON.stringify({status:"Scheduled",expectedRevision:firstRevision})
  });
  assert.equal(staleWrite.response.status,409,JSON.stringify(staleWrite.body));
  const refreshedAudit=await request("/api/audits/"+encodeURIComponent(engagementId));
  assert.equal(refreshedAudit.body.revision,firstRevision+1);
  assert.equal((await request("/api/audits")).body.audits.find(row=>row.id===engagementId).revision,firstRevision+1);
  const details=await request("/api/audits/"+encodeURIComponent(engagementId));
  assert.equal(details.response.status,200);
  assert.equal(details.body.templateSnapshot.title,"CI measurement assurance "+unique);
  assert.equal(details.body.project.name,"Metrology assurance "+unique);
  const custom={answers:{"REQ-01":{answer:"Conforms",comment:"Procedure reviewed",reference:"TEST-EVD-1"}},summary:"Test",reviewer:"CI"};
  const savedCustom=await request("/api/audits/"+encodeURIComponent(engagementId),{
    method:"PATCH",body:JSON.stringify({record:custom})
  });
  assert.equal(savedCustom.response.status,200,JSON.stringify(savedCustom.body));
  const updatedCustom=(await request("/api/audits")).body.audits.find(a=>a.id===engagementId);
  assert.equal(updatedCustom.progress,100);
  const badCustom=await request("/api/audits/"+encodeURIComponent(engagementId),{
    method:"PATCH",body:JSON.stringify({record:{...custom,answers:{"REQ-99":custom.answers["REQ-01"]}}})
  });
  assert.equal(badCustom.response.status,400);
  const assigned=await request("/api/audits/"+encodeURIComponent(engagementId)+"/equipment",{
    method:"PUT",body:JSON.stringify({equipmentIds:[instrument.body.equipment.id]})
  });
  assert.equal(assigned.response.status,200,JSON.stringify(assigned.body));
  const reloadedDetail=await request("/api/audits/"+encodeURIComponent(engagementId));
  assert.equal(reloadedDetail.body.equipment.length,1);
  assert.equal(reloadedDetail.body.equipment[0].identifier,"CI-"+unique);
  const badEquip=await request("/api/audits/"+encodeURIComponent(engagementId)+"/equipment",{
    method:"PUT",body:JSON.stringify({equipmentIds:["bad-id"]})
  });
  assert.equal(badEquip.response.status,400);
  const otherClient=await request("/api/clients",{method:"POST",body:JSON.stringify({name:"Unrelated "+unique})});
  assert.equal(otherClient.response.status,201);
  const unrelated=await request("/api/audits",{method:"POST",body:JSON.stringify({
    title:"Wrong client test",client:"Unrelated "+unique,projectId:project.body.project.id
  })});
  assert.equal(unrelated.response.status,409);
  const historyV6=await request("/api/audits/"+encodeURIComponent(engagementId)+"/events");
  assert.deepEqual(historyV6.body.events.map(e=>e.action),["AUDIT_CREATED","AUDIT_UPDATED","AUDIT_UPDATED","EQUIPMENT_ASSIGNED"]);

  // v0.7: structured evidence, findings, corrective action and gated closure.
  const ev=await request("/api/audits/"+encodeURIComponent(engagementId)+"/evidence",{method:"POST",body:JSON.stringify({
    requirementCode:"REQ-01",reference:"CERT-"+unique,description:"Calibration reference"
  })});
  assert.equal(ev.response.status,201,JSON.stringify(ev.body));
  assert.equal((await request("/api/audits/"+encodeURIComponent(engagementId)+"/evidence")).body.evidence[0].reference,"CERT-"+unique);
  const badEv=await request("/api/audits/"+encodeURIComponent(engagementId)+"/evidence",{method:"POST",body:JSON.stringify({
    requirementCode:"REQ-99",reference:"INVALID"
  })});
  assert.equal(badEv.response.status,400);
  const badFinding=await request("/api/audits/"+encodeURIComponent(engagementId)+"/findings",{method:"POST",body:JSON.stringify({
    requirementCode:"REQ-99",title:"Wrong requirement",description:"Cannot match selected template"
  })});
  assert.equal(badFinding.response.status,400);
  const newFinding=await request("/api/audits/"+encodeURIComponent(engagementId)+"/findings",{method:"POST",body:JSON.stringify({
    requirementCode:"REQ-01",title:"Missing review evidence",description:"No approved document reference",severity:"HIGH"
  })});
  assert.equal(newFinding.response.status,201,JSON.stringify(newFinding.body));
  const findingId=newFinding.body.finding.id;
  const root="/api/audits/"+encodeURIComponent(engagementId)+"/findings/"+encodeURIComponent(findingId);
  const blockedCompletion=await request("/api/audits/"+encodeURIComponent(engagementId),{method:"PATCH",body:JSON.stringify({status:"Completed"})});
  assert.equal(blockedCompletion.response.status,409);
  assert.match(blockedCompletion.body.error,/In review|approval/);
  const pendingReport=await request("/api/audits/"+encodeURIComponent(engagementId)+"/report");
  assert.ok(pendingReport.body.report.readiness.blockers.some(reason=>reason.includes("Finding")));
  const closeEarly=await request(root,{method:"PATCH",body:JSON.stringify({status:"CLOSED"})});
  assert.equal(closeEarly.response.status,409);
  const actionCreated=await request(root+"/actions",{method:"POST",body:JSON.stringify({
    description:"Obtain current certificate",owner:"Metrology reviewer",dueDate:"2027-01-30"
  })});
  assert.equal(actionCreated.response.status,201,JSON.stringify(actionCreated.body));
  const actionId=actionCreated.body.action.id;
  // v3.1: client engagement studio joins project, audit, CAPA and evidence;
  // all cross-client filters remain exact (this is not tenant isolation).
  const engagementDirectory=await request("/api/engagements");
  assert.equal(engagementDirectory.response.status,200);
  assert.ok(engagementDirectory.body.clients.some(c=>c.name==="Registry Client "+unique));
  const clientName="Registry Client "+unique;
  const clientScope="/api/engagements?client="+encodeURIComponent(clientName);
  const studioBefore=await request(clientScope);
  assert.equal(studioBefore.response.status,200,JSON.stringify(studioBefore.body));
  assert.equal(studioBefore.response.headers.get("cache-control"),"private, no-store");
  assert.equal(studioBefore.body.client.name,clientName);
  assert.ok(studioBefore.body.audits.some(a=>a.id===engagementId&&a.projectId===project.body.project.id));
  assert.ok(studioBefore.body.projects.some(p=>p.id===project.body.project.id));
  assert.equal(studioBefore.body.scope.totals.audits>=1,true);
  assert.equal(studioBefore.body.metrics.activeAudits>=1,true);
  assert.ok(studioBefore.body.deliverables.some(d=>d.auditId===engagementId&&!d.reportSealed&&d.dossierPath===null));
  assert.equal((await request(clientScope+"&project="+project.body.project.id)).response.status,200);
  assert.equal((await request(clientScope+"&project="+otherClient.body.client.id)).response.status,404);
  assert.equal((await request("/api/engagements?client=nonexistent-client")).response.status,404);
  assert.equal((await request("/api/engagements?format=csv")).response.status,400);
  assert.equal((await request("/api/engagements?client=x&client=y")).response.status,400);
  assert.equal((await request("/api/engagements?format=xml")).response.status,400);
  const studioCsv=await fetch(base+clientScope+"&format=csv",{headers:{Cookie:sessionCookie}});
  assert.equal(studioCsv.status,200);
  assert.ok((studioCsv.headers.get("content-type")??"").includes("text/csv"));
  assert.match(studioCsv.headers.get("content-disposition")??"",/attachment/);
  const studioCsvBytes=Buffer.from(await studioCsv.arrayBuffer());
  assert.deepEqual([...studioCsvBytes.subarray(0,3)],[0xef,0xbb,0xbf]);
  assert.ok(studioCsvBytes.toString("utf8").includes(clientName));
  assert.doesNotMatch(studioCsvBytes.toString("utf8"),/CI-password-only-not-for-real-users/);

  // v3.0 delivery command center: cross-audit planning and editable deadlines.
  const deliveryInitial=await request("/api/delivery");
  assert.equal(deliveryInitial.response.status,200,JSON.stringify(deliveryInitial.body));
  assert.equal(deliveryInitial.response.headers.get("cache-control"),"private, no-store");
  assert.ok(deliveryInitial.body.items.some(i=>i.id==="action:"+actionId&&i.date==="2027-01-30"));
  assert.ok(deliveryInitial.body.items.some(i=>i.id==="audit:"+engagementId&&i.bucket==="UNSCHEDULED"));
  assert.equal((await request("/api/delivery?range=IMPOSSIBLE")).response.status,400);
  assert.equal((await request("/api/delivery?client=unknown-client")).response.status,400);
  assert.equal((await request("/api/delivery?format=pdf")).response.status,400);
  assert.equal((await request("/api/delivery?kind=ACTION&kind=AUDIT")).response.status,400);
  const auditScheduled=await request("/api/delivery/schedule",{method:"PATCH",body:JSON.stringify({kind:"AUDIT",id:engagementId,date:"2027-02-05"})});
  assert.equal(auditScheduled.response.status,200,JSON.stringify(auditScheduled.body));
  const actionScheduled=await request("/api/delivery/schedule",{method:"PATCH",body:JSON.stringify({kind:"ACTION",id:actionId,date:"2027-02-01"})});
  assert.equal(actionScheduled.response.status,200,JSON.stringify(actionScheduled.body));
  const invalidSchedule=await request("/api/delivery/schedule",{method:"PATCH",body:JSON.stringify({kind:"AUDIT",id:engagementId,date:"2027-02-30"})});
  assert.equal(invalidSchedule.response.status,400);
  const deliveryUpdated=await request("/api/delivery?kind=ACTION");
  assert.equal(deliveryUpdated.response.status,200);
  assert.ok(deliveryUpdated.body.items.some(i=>i.id==="action:"+actionId&&i.date==="2027-02-01"));
  const deliveryCalendar=await fetch(base+"/api/delivery?format=ics",{headers:{Cookie:sessionCookie}});
  assert.equal(deliveryCalendar.status,200);
  assert.match(deliveryCalendar.headers.get("content-type")??"",/text\/calendar/);
  assert.match(deliveryCalendar.headers.get("content-disposition")??"",/attachment/);
  const ics=await deliveryCalendar.text();
  assert.ok(ics.includes("BEGIN:VCALENDAR")&&ics.includes("END:VCALENDAR"));
  assert.ok(ics.includes("DTSTART;VALUE=DATE:20270201"));
  assert.ok(ics.includes("DTSTART;VALUE=DATE:20270205"));
  assert.ok(ics.includes("STATUS:TENTATIVE"));
  const actionPath=root+"/actions/"+encodeURIComponent(actionId);
  const incompleteVerification=await request(actionPath,{method:"PATCH",body:JSON.stringify({status:"VERIFIED"})});
  assert.equal(incompleteVerification.response.status,400);
  const actionUpdated=await request(actionPath,{method:"PATCH",body:JSON.stringify({
    status:"VERIFIED",closureEvidence:"CERT-VERIFIED-"+unique,verifiedBy:"Second reviewer"
  })});
  assert.equal(actionUpdated.response.status,200,JSON.stringify(actionUpdated.body));
  assert.equal(actionUpdated.body.action.status,"VERIFIED");
  const closed=await request(root,{method:"PATCH",body:JSON.stringify({status:"CLOSED"})});
  assert.equal(closed.response.status,200,JSON.stringify(closed.body));
  const draft=await request("/api/audits/"+encodeURIComponent(engagementId)+"/report");
  assert.equal(draft.response.status,200,JSON.stringify(draft.body));
  assert.equal(draft.body.report.readiness.ready,true,JSON.stringify(draft.body.report.readiness));
  assert.equal(draft.body.report.reportStatus,"UNAPPROVED DRAFT — NOT A COMPLIANCE CERTIFICATE");
  assert.equal(draft.body.report.requirements[0].assessment,"Conforms");
  assert.equal(draft.body.report.requirements[0].evidenceReferences[0].reference,"CERT-"+unique);
  assert.equal(draft.body.report.requirements[0].findings[0].actions[0].verifiedBy,"Second reviewer");
  const invalidSimultaneous=await request("/api/audits/"+encodeURIComponent(engagementId),{
    method:"PATCH",body:JSON.stringify({status:"Completed",record:custom})
  });
  assert.equal(invalidSimultaneous.response.status,409);
  // v1.0: live cross-audit portfolio and downloadable CSVs.
  const ops=await request("/api/operations");
  assert.equal(ops.response.status,200,JSON.stringify(ops.body));
  assert.ok(ops.body.summary.audits>=2);
  assert.ok(ops.body.summary.openFindings>=0);
  assert.ok(ops.body.actions.some(row=>row.id===actionId));
  assert.ok(ops.body.findings.some(row=>row.id===findingId));
  assert.ok(ops.body.evidence.some(row=>row.reference==="CERT-"+unique));
  const csvExport=await fetch(base+"/api/operations/export?type=evidence",{headers:{Cookie:sessionCookie}});
  assert.equal(csvExport.status,200);
  assert.ok(csvExport.headers.get("content-type")?.includes("text/csv"));
  assert.ok((await csvExport.text()).includes("CERT-"+unique));
  const invalidExport=await request("/api/operations/export?type=unsupported");
  assert.equal(invalidExport.response.status,400);
  // v1.1: evidence file custody, safe downloads and integrity checks.
  const assetRoot="/api/audits/"+encodeURIComponent(engagementId)+"/assets";
  const pdfBytes=Buffer.from("%PDF-1.4\\n1 0 obj\\n<<>>\\nendobj\\n%%EOF\\n","utf8");
  async function uploadEvidence(bytes,mime,requirement="REQ-01",filename="CI-evidence.pdf"){
    const form=new FormData();
    form.append("requirementCode",requirement);
    form.append("file",new Blob([bytes],{type:mime}),filename);
    const response=await fetch(base+assetRoot,{
      method:"POST",headers:{Cookie:sessionCookie,Origin:base},body:form,signal:AbortSignal.timeout(20000)
    });
    return {response,body:await response.json()};
  }
  const invalidFile=await uploadEvidence(Buffer.from("not a pdf"),"application/pdf");
  assert.equal(invalidFile.response.status,415);
  const wrongRequirement=await uploadEvidence(pdfBytes,"application/pdf","REQ-99");
  assert.equal(wrongRequirement.response.status,400);
  const oversized=await uploadEvidence(Buffer.alloc(1024*1024+1,65),"application/pdf");
  assert.equal(oversized.response.status,413);
  const uploaded=await uploadEvidence(pdfBytes,"application/pdf");
  assert.equal(uploaded.response.status,201,JSON.stringify(uploaded.body));
  const assetId=uploaded.body.asset.id;
  assert.match(uploaded.body.asset.sha256,/^[a-f0-9]{64}$/);
  assert.equal(uploaded.body.asset.requirementCode,"REQ-01");
  const files=await request(assetRoot);
  assert.equal(files.response.status,200);
  assert.equal(files.body.assets[0].id,assetId);
  const assetResponse=await fetch(base+assetRoot+"/"+encodeURIComponent(assetId),{headers:{Cookie:sessionCookie}});
  assert.equal(assetResponse.status,200);
  assert.equal(assetResponse.headers.get("content-type"),"application/octet-stream");
  assert.ok(assetResponse.headers.get("content-disposition")?.includes("attachment"));
  assert.deepEqual(Buffer.from(await assetResponse.arrayBuffer()),pdfBytes);
  const unauthedFile=await fetch(base+assetRoot+"/"+encodeURIComponent(assetId));
  assert.equal(unauthedFile.status,401);
  const bogusFile=await request(assetRoot+"/unknown");
  assert.equal(bogusFile.response.status,404);
  const updatedDraft=await request("/api/audits/"+encodeURIComponent(engagementId)+"/report");
  assert.equal(updatedDraft.response.status,200);
  assert.equal(updatedDraft.body.report.requirements[0].evidenceFiles[0].sha256,uploaded.body.asset.sha256);

  // v1.2: database roles, review separation, revocable sessions.
  const adminCookie=sessionCookie;
  const reviewRoot="/api/audits/"+encodeURIComponent(engagementId)+"/review";
  const reviewBefore=await request(reviewRoot);
  assert.equal(reviewBefore.response.status,200);
  assert.equal(reviewBefore.body.current,false);
  const needApproval=await request("/api/audits/"+encodeURIComponent(engagementId),{method:"PATCH",body:JSON.stringify({status:"Completed"})});
  assert.equal(needApproval.response.status,409);
  const prepareForReview=await request("/api/audits/"+encodeURIComponent(engagementId),{method:"PATCH",body:JSON.stringify({status:"In review"})});
  assert.equal(prepareForReview.response.status,200);
  const selfReview=await request(reviewRoot,{method:"POST",body:JSON.stringify({decision:"APPROVED",note:"I independently checked this record"})});
  assert.equal(selfReview.response.status,403,"Preparing operator must not approve own work");
  async function signInAs(username){
   const attempt=await request("/api/auth/login",{method:"POST",body:JSON.stringify({username,password:"CI-password-only-not-for-real-users"})});
   assert.equal(attempt.response.status,200,JSON.stringify(attempt.body));
   sessionCookie=attempt.response.headers.get("set-cookie")?.split(";")[0]??"";
   return sessionCookie;
  }
  await exerciseAuthorizationMatrix({request,signInAs,setCookie:value=>{sessionCookie=value},adminCookie,auditId:engagementId});
  const viewerCookie=await signInAs("ci-viewer");
  assert.equal((await request("/api/security/events")).response.status,403,"Viewer cannot inspect authentication history");
  const viewerRead=await request(reviewRoot);
  assert.equal(viewerRead.response.status,200);
  const viewerWrite=await request("/api/clients",{method:"POST",body:JSON.stringify({name:"Viewer rejected"})});
  assert.equal(viewerWrite.response.status,403);
  const viewerApproval=await request(reviewRoot,{method:"POST",body:JSON.stringify({decision:"APPROVED",note:"Viewer cannot authorize"})});
  assert.equal(viewerApproval.response.status,403);
  await signInAs("ci-editor");
  const editorReview=await request(reviewRoot,{method:"POST",body:JSON.stringify({decision:"APPROVED",note:"Editor cannot approve"})});
  assert.equal(editorReview.response.status,403);
  await signInAs("ci-reviewer");
  const reviewerChanges=await request("/api/audits/"+encodeURIComponent(engagementId),{method:"PATCH",body:JSON.stringify({status:"Scheduled"})});
  assert.equal(reviewerChanges.response.status,403);
  const approved=await request(reviewRoot,{method:"POST",body:JSON.stringify({decision:"APPROVED",note:"Independent reviewer confirms the saved audit readiness checks"})});
  assert.equal(approved.response.status,201,JSON.stringify(approved.body));
  assert.equal((await request(reviewRoot)).body.current,true);
  sessionCookie=adminCookie;
  // A direct database modification without an audit event must also invalidate the
  // content-bound reviewer approval. Restore it afterward for the normal lifecycle.
  const {PrismaClient}=await import("@prisma/client");
  const tamperDb=new PrismaClient();
  try{
   const original=await tamperDb.auditRecord.findUnique({where:{auditId:engagementId}});
   assert.ok(original);
   const originalContent=structuredClone(original.content);
   await tamperDb.auditRecord.update({where:{auditId:engagementId},data:{
    content:{...originalContent,summary:"Changed without an audit event"}
   }});
   assert.equal((await request(reviewRoot)).body.current,false,
     "Approval digest must reject unlogged assessment changes");
   await tamperDb.auditRecord.update({where:{auditId:engagementId},data:{content:originalContent}});
   assert.equal((await request(reviewRoot)).body.current,true);
  }finally{await tamperDb.$disconnect()}
  // Editing an assessment after independent approval must invalidate the approval.
  const changedAfterReview=await request("/api/audits/"+encodeURIComponent(engagementId),{method:"PATCH",body:JSON.stringify({record:{...custom,summary:"Summary amended after reviewer approval"}})});
  assert.equal(changedAfterReview.response.status,200);
  assert.equal((await request(reviewRoot)).body.current,false);
  const staleApproval=await request("/api/audits/"+encodeURIComponent(engagementId),{method:"PATCH",body:JSON.stringify({status:"Completed"})});
  assert.equal(staleApproval.response.status,409);
  await signInAs("ci-reviewer");
  const reapproved=await request(reviewRoot,{method:"POST",body:JSON.stringify({decision:"APPROVED",note:"Re-reviewed after updated summary was saved in the audit"})});
  assert.equal(reapproved.response.status,201,JSON.stringify(reapproved.body));
  sessionCookie=adminCookie;
  const reviewEvents=await request("/api/security/events?type=REVIEW_APPROVED");
  assert.equal(reviewEvents.response.status,200);
  assert.ok(reviewEvents.body.events.some(e=>e.actorUsername==="ci-reviewer"));
  const adminUsers=await request("/api/operators");
  assert.equal(adminUsers.response.status,200);
  assert.ok(adminUsers.body.operators.some(user=>user.username==="ci-viewer"&&user.role==="VIEWER"));
  // v1.3: repeated failed sign-ins lock an account until an administrator resets it.
  for(let n=0;n<5;n++){
   const wrong=await request("/api/auth/login",{method:"POST",body:JSON.stringify({username:"ci-editor",password:"incorrect-password-"+n})});
   assert.equal(wrong.response.status,401);
  }
  const locked=await request("/api/auth/login",{method:"POST",body:JSON.stringify({username:"ci-editor",password:"CI-password-only-not-for-real-users"})});
  assert.equal(locked.response.status,401,"Correct password must not bypass temporary lockout");
  const editorAccount=adminUsers.body.operators.find(row=>row.username==="ci-editor");
  const lockedListing=await request("/api/operators");
  const lockedEditor=lockedListing.body.operators.find(row=>row.username==="ci-editor");
  assert.ok(lockedEditor.loginLockedUntil);
  assert.ok(lockedEditor.failedLoginCount>=5);
  const unlock=await request("/api/operators",{method:"PATCH",body:JSON.stringify({id:editorAccount.id,resetLockout:true})});
  assert.equal(unlock.response.status,200,JSON.stringify(unlock.body));
  const unblocked=await request("/api/auth/login",{method:"POST",body:JSON.stringify({username:"ci-editor",password:"CI-password-only-not-for-real-users"})});
  assert.equal(unblocked.response.status,200);
  // v2.4: concurrent wrong-password requests must not lose failure increments.
  // The five-request threshold must hold even when all HTTP attempts overlap.
  const simultaneousFailures=await Promise.all(Array.from({length:7},(_,n)=>
   request("/api/auth/login",{method:"POST",body:JSON.stringify({username:"ci-editor",password:"parallel-wrong-"+n})})));
  assert.ok(simultaneousFailures.every(result=>result.response.status===401));
  const afterParallel=await request("/api/operators");
  const parallelAccount=afterParallel.body.operators.find(row=>row.username==="ci-editor");
  assert.equal(parallelAccount.failedLoginCount,5,"Concurrent attempts must atomically reach the exact lockout threshold");
  assert.ok(parallelAccount.loginLockedUntil,"Concurrent attempts must activate lockout");
  const parallelCorrect=await request("/api/auth/login",{method:"POST",body:JSON.stringify({username:"ci-editor",password:"CI-password-only-not-for-real-users"})});
  assert.equal(parallelCorrect.response.status,401,"Concurrent lockout must deny correct credentials");
  const parallelReset=await request("/api/operators",{method:"PATCH",body:JSON.stringify({id:editorAccount.id,resetLockout:true})});
  assert.equal(parallelReset.response.status,200);
  const parallelRestored=await request("/api/auth/login",{method:"POST",body:JSON.stringify({username:"ci-editor",password:"CI-password-only-not-for-real-users"})});
  assert.equal(parallelRestored.response.status,200,"Administrator reset must restore sign-in");
  // Old cookie from earlier successful login is intentionally not used here.
  // Admin session stays in effect: a newly issued editor cookie does not replace it.
  sessionCookie=adminCookie;
  // Deactivation revokes an existing viewer session in the database.
  const viewerId=adminUsers.body.operators.find(user=>user.username==="ci-viewer").id;
  const deactivate=await request("/api/operators",{method:"PATCH",body:JSON.stringify({id:viewerId,active:false})});
  assert.equal(deactivate.response.status,200);
  // v2.1: time-windowed incident review, admin isolation and bounded CSV export.
  const incidentReview=await request("/api/security/incidents?hours=168&limit=100");
  assert.equal(incidentReview.response.status,200,JSON.stringify(incidentReview.body));
  assert.ok(incidentReview.body.total>=1);
  assert.ok(incidentReview.body.summary.some(row=>row.type==="LOGIN_LOCKED"));
  assert.ok(incidentReview.body.authenticationFailuresAndLockouts>=1);
  assert.equal(incidentReview.response.headers.get("cache-control"),"private, no-store");
  assert.equal((await request("/api/security/incidents?hours=0")).response.status,400);
  assert.equal((await request("/api/security/incidents?hours=168&limit=501")).response.status,400);
  assert.equal((await request("/api/security/incidents?type=UNRECOGNIZED")).response.status,400);
  assert.equal((await request("/api/security/incidents?format=xml")).response.status,400);
  const incidentCsvResponse=await fetch(base+"/api/security/incidents?hours=168&format=csv",{headers:{Cookie:sessionCookie}});
  assert.equal(incidentCsvResponse.status,200);
  assert.ok((incidentCsvResponse.headers.get("content-type")??"").includes("text/csv"));
  assert.match(incidentCsvResponse.headers.get("content-disposition")??"",/attachment/);
  const incidentCsvBytes=Buffer.from(await incidentCsvResponse.arrayBuffer());
  assert.deepEqual([...incidentCsvBytes.subarray(0,3)],[0xEF,0xBB,0xBF]);
  const incidentCsvBody=incidentCsvBytes.toString("utf8");
  assert.ok(incidentCsvBody.includes("LOGIN_LOCKED"));
  await signInAs("ci-reviewer");
  assert.equal((await request("/api/security/incidents")).response.status,403);
  sessionCookie=adminCookie;
  const adminSecurityLog=await request("/api/security/events");
  assert.ok(adminSecurityLog.body.events.some(e=>e.eventType==="LOGIN_LOCKED"&&e.subjectUsername==="ci-editor"));
  assert.ok(adminSecurityLog.body.events.some(e=>e.eventType==="LOGIN_LOCKOUT_RESET"&&e.actorUsername==="local-admin"));
  assert.ok(adminSecurityLog.body.events.some(e=>e.eventType==="OPERATOR_DISABLED"&&e.subjectUsername==="ci-viewer"));
  sessionCookie=viewerCookie;
  assert.equal((await request(reviewRoot)).response.status,401);
  sessionCookie=adminCookie;
  const completion=await request("/api/audits/"+encodeURIComponent(engagementId),{
    method:"PATCH",body:JSON.stringify({status:"Completed"})
  });
  assert.equal(completion.response.status,200,JSON.stringify(completion.body));
  assert.equal((await request("/api/audits")).body.audits.find(a=>a.id===engagementId).status,"Completed");
  const studioAfterSeal=await request("/api/engagements?client="+encodeURIComponent(clientName));
  assert.equal(studioAfterSeal.response.status,200);
  assert.ok(studioAfterSeal.body.deliverables.some(d=>d.auditId===engagementId&&d.reportSealed&&d.dossierPath));

  const lifecycleClosed=await request(lifecyclePath,{method:"PATCH",body:JSON.stringify({...lifecycleDraft,expectedRevision:1,stage:"CLOSED",
   milestones:[{...lifecycleDraft.milestones[0],status:"DONE",note:"All technical checks completed"}],
   deliverables:[{...lifecycleDraft.deliverables[0],status:"ACCEPTED",acceptedBy:"Internal reviewer",acceptanceNote:"Reviewed sealed local report"}],
   summary:"All planned deliverables reviewed internally and lifecycle closed"})});
  assert.equal(lifecycleClosed.response.status,200,JSON.stringify(lifecycleClosed.body));
  assert.equal(lifecycleClosed.body.revision,2);

  const previewPack=await request(packPath);
  assert.equal(previewPack.response.status,200,JSON.stringify(previewPack.body));
  assert.equal(previewPack.response.headers.get("cache-control"),"private, no-store");
  assert.equal(previewPack.body.exportReady,true,JSON.stringify(previewPack.body.content.readiness.blockers));
  assert.equal(previewPack.body.content.project.id,project.body.project.id);
  assert.equal(previewPack.body.content.lifecycle.revision,2);
  assert.equal(previewPack.body.content.lifecycle.deliverables[0].status,"ACCEPTED");
  assert.ok(previewPack.body.content.audits.some(a=>a.id===engagementId&&a.reportIntegrity==="VERIFIED"));
  assert.ok(previewPack.body.content.actions.some(a=>a.id===actionId));
  assert.ok(previewPack.body.content.evidence.some(a=>a.id===uploaded.body.asset.id));
  const packageResponse=await fetch(base+packPath+"?format=package",{headers:{Cookie:sessionCookie}});
  assert.equal(packageResponse.status,200);
  assert.match(packageResponse.headers.get("content-disposition")??"",/attachment/);
  const portablePackage=await packageResponse.json();
  assert.equal(portablePackage.format,"surface-audit-project-pack-v1");
  const {verifyPackage}=await import("./verify-project-pack.mjs");
  assert.equal(verifyPackage(portablePackage).valid,true);
  const alteredPack=structuredClone(portablePackage);
  alteredPack.content.lifecycle.scope="silently edited";
  assert.equal(verifyPackage(alteredPack).valid,false);
  const packageCsv=await fetch(base+packPath+"?format=csv",{headers:{Cookie:sessionCookie}});
  assert.equal(packageCsv.status,200);
  assert.ok((packageCsv.headers.get("content-type")??"").includes("text/csv"));
  const projectPackCsvBytes=Buffer.from(await packageCsv.arrayBuffer());
  assert.deepEqual([...projectPackCsvBytes.subarray(0,3)],[0xef,0xbb,0xbf]);
  assert.ok(projectPackCsvBytes.toString("utf8").includes("MILESTONE"));
  assert.ok(projectPackCsvBytes.toString("utf8").includes("DELIVERABLE"));
  assert.ok(projectPackCsvBytes.toString("utf8").includes("CAPA"));
  assert.ok(projectPackCsvBytes.toString("utf8").includes("EVIDENCE"));
  const lifecycleHistory=await request(lifecyclePath);
  assert.equal(lifecycleHistory.body.plan.stage,"CLOSED");
  assert.equal(lifecycleHistory.body.history[0].action,"PLAN_CLOSED");
  assert.deepEqual(lifecycleHistory.body.history.map(e=>e.revision),[2,1]);
  const afterClosure=await request(lifecyclePath,{method:"PATCH",body:JSON.stringify({...lifecycleDraft,expectedRevision:2,
   summary:"Closed project must not change"})});
  assert.equal(afterClosure.response.status,409);
  const sealedReport=await request("/api/audits/"+encodeURIComponent(engagementId)+"/report");
  assert.equal(sealedReport.response.status,200);
  assert.equal(sealedReport.body.integrity.snapshot,true);
  assert.equal(sealedReport.body.integrity.verified,true);
  assert.match(sealedReport.body.integrity.sha256,/^[a-f0-9]{64}$/);
  assert.equal(sealedReport.body.report.audit.status,"COMPLETED");
  assert.ok(sealedReport.body.report.requirements[0].evidenceReferences.some(e=>e.reference==="CERT-"+unique));
  assert.equal(sealedReport.body.report.requirements[0].evidenceFiles[0].sha256,uploaded.body.asset.sha256);
  // v2.0: management intelligence, scoped decision pack and safe exports.
  const management=await request("/api/operations/management");
  assert.equal(management.response.status,200,JSON.stringify(management.body));
  assert.equal(management.body.formatVersion,"surface-audit-management-review-v2");
  assert.equal(management.body.scope.limitPerCategory,500);
  assert.match(management.body.scope.warning,/500/);
  assert.ok(management.body.metrics.audits>=1);
  assert.ok(management.body.metrics.completedAudits>=1);
  assert.ok(management.body.metrics.sealedReports>=1);
  assert.equal(management.body.auditStartsByMonth.length,6);
  assert.ok(management.body.clients.length>=1);
  assert.ok(Array.isArray(management.body.topRiskClients));
  assert.ok(Array.isArray(management.body.priorityActions));
  assert.match(management.response.headers.get("cache-control")||"",/no-store/);
  const firstClient=management.body.clients[0];
  const scoped=await request("/api/operations/management?client="+encodeURIComponent(firstClient));
  assert.equal(scoped.response.status,200);
  assert.equal(scoped.body.selectedClient,firstClient);
  assert.ok(scoped.body.topRiskClients.every(row=>row.client===firstClient));
  assert.equal((await request("/api/operations/management?client="+encodeURIComponent("CI-unknown-client"))).response.status,404);
  assert.equal((await request("/api/operations/management?client=%20invalid%20")).response.status,400);
  assert.equal((await request("/api/operations/management/export?format=xml")).response.status,400);
  const managementExport=await fetch(base+"/api/operations/management/export?format=json",{headers:{Cookie:sessionCookie}});
  assert.equal(managementExport.status,200);
  assert.match(managementExport.headers.get("content-disposition")||"",/attachment/);
  assert.equal((await managementExport.json()).formatVersion,"surface-audit-management-review-v2");
  const managementCsv=await fetch(base+"/api/operations/management/export?format=csv",{headers:{Cookie:sessionCookie}});
  assert.equal(managementCsv.status,200);
  assert.ok((managementCsv.headers.get("content-type")||"").includes("text/csv"));
  const csvBytes=new Uint8Array(await managementCsv.arrayBuffer());
  assert.deepEqual(Array.from(csvBytes.slice(0,3)),[0xEF,0xBB,0xBF]);
  const csvText=Buffer.from(csvBytes).toString("utf8");
  assert.match(csvText,/overdueActions/);
  const dossierResponse=await fetch(base+"/api/audits/"+encodeURIComponent(engagementId)+"/dossier",{headers:{Cookie:sessionCookie}});
  assert.equal(dossierResponse.status,200);
  assert.ok(dossierResponse.headers.get("content-disposition")?.includes("attachment"));
  const dossier=await dossierResponse.json();
  assert.equal(dossier.formatVersion,"surface-audit-dossier-v1");
  assert.equal(dossier.assets.length,1);
  assert.equal(dossier.assets[0].sha256,uploaded.body.asset.sha256);
  if(process.env.CI==="true")await (await import("node:fs/promises")).writeFile("/tmp/surface-audit-ci-sealed-dossier.json",JSON.stringify(dossier,null,2));
  const verifiedDossier=verifyDossier(dossier);
  assert.equal(verifiedDossier.valid,true,JSON.stringify(verifiedDossier));
  const corruptEvidence=structuredClone(dossier);
  corruptEvidence.assets[0].base64=Buffer.from("corrupted").toString("base64");
  assert.equal(verifyDossier(corruptEvidence).valid,false);
  const corruptReport=structuredClone(dossier);
  corruptReport.report.summary="Altered after export";
  assert.equal(verifyDossier(corruptReport).valid,false);
  const blockedUpload=await uploadEvidence(pdfBytes,"application/pdf");
  assert.equal(blockedUpload.response.status,409);
  const blockedEdit=await request("/api/audits/"+encodeURIComponent(engagementId),{method:"PATCH",body:JSON.stringify({record:custom})});
  assert.equal(blockedEdit.response.status,409);
  const blockedEquipment=await request("/api/audits/"+encodeURIComponent(engagementId)+"/equipment",{method:"PUT",body:JSON.stringify({equipmentIds:[]})});
  assert.equal(blockedEquipment.response.status,409);
  const blockedEvidence=await request("/api/audits/"+encodeURIComponent(engagementId)+"/evidence",{method:"POST",body:JSON.stringify({requirementCode:"REQ-01",reference:"LATE-EVD"})});
  assert.equal(blockedEvidence.response.status,409);
  const blockedFinding=await request("/api/audits/"+encodeURIComponent(engagementId)+"/findings",{method:"POST",body:JSON.stringify({requirementCode:"REQ-01",title:"Late finding",description:"Post-completion edit"})});
  assert.equal(blockedFinding.response.status,409);
  const cannotChangeClosed=await request(actionPath,{method:"PATCH",body:JSON.stringify({status:"OPEN"})});
  assert.equal(cannotChangeClosed.response.status,409);
  const listedFindings=await request("/api/audits/"+encodeURIComponent(engagementId)+"/findings");
  assert.equal(listedFindings.body.findings[0].actions[0].verifiedBy,"Second reviewer");
  const historyV7=await request("/api/audits/"+encodeURIComponent(engagementId)+"/events");
  assert.deepEqual(historyV7.body.events.map(e=>e.action).slice(-3),["AUDIT_UPDATED","REVIEW_APPROVED","AUDIT_SEALED"]);
  assert.equal((await request(reviewRoot)).body.current,true);

  // v1.5: DB-level append-only guards block direct SQL changes even when
  // bypassing the application APIs (not a defense against database owners).
  const {PrismaClient: IntegrityPrismaClient}=await import("@prisma/client");
  const integrityDb=new IntegrityPrismaClient();
  try{
    const event=await integrityDb.auditEvent.findFirst({where:{auditId:engagementId},orderBy:{createdAt:"asc"}});
    assert.ok(event);
    await assert.rejects(
      integrityDb.auditEvent.update({where:{id:event.id},data:{actor:"altered"}}),
      /history is append-only|constraint|P2004/i);
    await assert.rejects(
      integrityDb.auditEvent.delete({where:{id:event.id}}),
      /history is append-only|constraint|P2004/i);
    const reviewRow=await integrityDb.auditReview.findFirst({where:{auditId:engagementId}});
    assert.ok(reviewRow);
    await assert.rejects(
      integrityDb.auditReview.update({where:{id:reviewRow.id},data:{note:"tampered"}}),
      /history is append-only|constraint|P2004/i);
    const snapshotRow=await integrityDb.auditReportSnapshot.findUnique({where:{auditId:engagementId}});
    assert.ok(snapshotRow);
    await assert.rejects(
      integrityDb.auditReportSnapshot.update({where:{id:snapshotRow.id},data:{sha256:"bad"}}),
      /history is append-only|constraint|P2004/i);
    const securityRow=await integrityDb.securityEvent.findFirst();
    assert.ok(securityRow);
    await assert.rejects(integrityDb.securityEvent.update({where:{id:securityRow.id},data:{outcome:"ALTERED"}}),/history is append-only|constraint|P2004/i);
    await assert.rejects(integrityDb.securityEvent.delete({where:{id:securityRow.id}}),/history is append-only|constraint|P2004/i);
    const assetRow=await integrityDb.evidenceAsset.findFirst({where:{auditId:engagementId}});
    assert.ok(assetRow);
    await assert.rejects(
      integrityDb.evidenceAsset.delete({where:{id:assetRow.id}}),
      /history is append-only|constraint|P2004/i);
  }finally{await integrityDb.$disconnect()}

  // v3.4: methodology catalog, blueprint validation and atomic generation.
  const catalog=await request("/api/methodologies");
  assert.equal(catalog.response.status,200,JSON.stringify(catalog.body));
  assert.ok(catalog.body.methodologies.length>=3);
  const standard=catalog.body.methodologies.find(x=>x.id==="standard:supplier-metrology");
  assert.ok(standard);
  assert.equal(standard.blueprint.audits.length,2);
  const malformedBlueprint=await request("/api/methodologies",{method:"POST",body:JSON.stringify({
   title:"Bad linked blueprint "+unique,description:"Invalid",revision:"1.0",
   blueprint:{...standard.blueprint,deliverables:[{...standard.blueprint.deliverables[0],auditKey:"missing-key"}]}
  })});
  assert.equal(malformedBlueprint.response.status,400);
  const customMethod=await request("/api/methodologies",{method:"POST",body:JSON.stringify({
   title:"CI tailored supplier methodology "+unique,description:"Customized supplier assessment",revision:"2.3",blueprint:standard.blueprint
  })});
  assert.equal(customMethod.response.status,201,JSON.stringify(customMethod.body));
  const customId=customMethod.body.methodology.id;
  const duplicateMethod=await request("/api/methodologies",{method:"POST",body:JSON.stringify({
   title:"CI tailored supplier methodology "+unique,description:"Duplicate",revision:"2.3",blueprint:standard.blueprint
  })});
  assert.equal(duplicateMethod.response.status,409);
  const startDate="2027-03-01",newProjectName="Generated supplier engagement "+unique;
  const applied=await request("/api/methodologies/apply",{method:"POST",body:JSON.stringify({
   clientId,methodologyId:customId,projectName:newProjectName,reference:"GEN-1",
   startDate,owner:"CI supplier consultant"
  })});
  assert.equal(applied.response.status,201,JSON.stringify(applied.body));
  assert.equal(applied.body.auditIds.length,2);
  assert.equal(applied.body.milestoneCount,3);
  assert.equal(applied.body.deliverableCount,3);
  const generatedId=applied.body.projectId;
  const generatedLifecycle=await request("/api/projects/"+generatedId+"/lifecycle");
  assert.equal(generatedLifecycle.response.status,200);
  assert.equal(generatedLifecycle.body.plan.revision,1);
  assert.equal(generatedLifecycle.body.plan.stage,"SCOPED");
  assert.equal(generatedLifecycle.body.plan.milestones.length,3);
  assert.equal(generatedLifecycle.body.plan.milestones[0].dueDate,"2027-03-11");
  assert.ok(generatedLifecycle.body.plan.deliverables.some(d=>applied.body.auditIds.includes(d.auditId)));
  assert.equal(generatedLifecycle.body.history[0].action,"METHODOLOGY_APPLIED");
  const generatedDb=new IntegrityPrismaClient();
  try{
   const savedProject=await generatedDb.project.findUnique({where:{id:generatedId}});
   assert.equal(savedProject.clientId,clientId);
   assert.equal(savedProject.methodologySnapshot.title,"CI tailored supplier methodology "+unique);
   assert.equal(savedProject.methodologySnapshot.revision,"2.3");
   assert.equal(savedProject.methodologySnapshot.blueprint.audits.length,2);
   const snapshotAudits=await generatedDb.audit.findMany({where:{projectId:generatedId},include:{events:true}});
   assert.equal(snapshotAudits.length,2);
   assert.ok(snapshotAudits.every(a=>a.clientId===clientId&&a.templateSnapshot.methodologyId===customId));
   assert.ok(snapshotAudits.every(a=>a.events.some(ev=>ev.action==="AUDIT_CREATED"&&ev.details.source==="methodology")));
   assert.equal(snapshotAudits.find(a=>a.title==="Supplier measurement control audit").targetDate.toISOString().slice(0,10),"2027-03-31");
  }finally{await generatedDb.$disconnect()}
  const duplicateApplication=await request("/api/methodologies/apply",{method:"POST",body:JSON.stringify({
   clientId,methodologyId:customId,projectName:newProjectName,startDate
  })});
  assert.equal(duplicateApplication.response.status,409);
  const invalidApplication=await request("/api/methodologies/apply",{method:"POST",body:JSON.stringify({
   clientId,methodologyId:"standard:measurement-assurance",projectName:"Bad date "+unique,startDate:"2027-02-30"
  })});
  assert.equal(invalidApplication.response.status,400);
  const unknownMethodology=await request("/api/methodologies/apply",{method:"POST",body:JSON.stringify({
   clientId,methodologyId:"not-a-real-method",projectName:"Unknown method "+unique,startDate
  })});
  assert.equal(unknownMethodology.response.status,404);
  const standaloneCatalog=await request("/api/methodologies");
  assert.ok(standaloneCatalog.body.methodologies.some(x=>x.id===customId));
  assert.equal(standaloneCatalog.body.methodologies.find(x=>x.id===customId).revision,"2.3");

  // v3.5 guided execution: one transaction saves the selected requirement,
  // a referenced document, a nonconformity finding and an initial CAPA.
  const guidedId=applied.body.auditIds[0];
  const guidedRoot="/api/audits/"+encodeURIComponent(guidedId)+"/execution";
  const guidedInitial=await request(guidedRoot);
  assert.equal(guidedInitial.response.status,200,JSON.stringify(guidedInitial.body));
  assert.equal(guidedInitial.response.headers.get("cache-control"),"private, no-store");
  assert.equal(guidedInitial.body.audit.project.id,generatedId);
  assert.equal(guidedInitial.body.audit.template.revision,"2.3");
  assert.equal(guidedInitial.body.counts.total,standard.blueprint.audits[0].criteria.length);
  assert.equal(guidedInitial.body.counts.assessed,0);
  const [firstRequirement,secondRequirement]=guidedInitial.body.items.map(item=>item.code);
  const revision=guidedInitial.body.audit.revision;
  const missingFinding=await request(guidedRoot+"/step",{method:"POST",body:JSON.stringify({
   expectedRevision:revision,requirementCode:firstRequirement,answer:"Nonconformity",comment:"Calibration discrepancy",
   reference:"DOC-22",finding:null,action:null,evidence:null
  })});
  assert.equal(missingFinding.response.status,409);
  assert.equal((await request(guidedRoot)).body.audit.revision,revision);
  const firstGuided=await request(guidedRoot+"/step",{method:"POST",body:JSON.stringify({
   expectedRevision:revision,requirementCode:firstRequirement,answer:"Conforms",comment:"Reference certificate reviewed",
   reference:"CERT-2027-101",evidence:{reference:"CERT-2027-101",description:"Traceability certificate"},
   finding:null,action:null
  })});
  assert.equal(firstGuided.response.status,200,JSON.stringify(firstGuided.body));
  assert.equal(firstGuided.body.revision,revision+1);
  assert.ok(firstGuided.body.evidenceId);
  const staleGuided=await request(guidedRoot+"/step",{method:"POST",body:JSON.stringify({
   expectedRevision:revision,requirementCode:firstRequirement,answer:"Conforms",comment:"Overwrite attempt",reference:"",finding:null,action:null,evidence:null
  })});
  assert.equal(staleGuided.response.status,409);
  const invalidGuided=await request(guidedRoot+"/step",{method:"POST",body:JSON.stringify({
   expectedRevision:revision+1,requirementCode:"INVALID-CODE",answer:"Conforms",comment:"Not in checklist",reference:"",finding:null,action:null,evidence:null
  })});
  assert.equal(invalidGuided.response.status,400);
  const inconsistentGuided=await request(guidedRoot+"/step",{method:"POST",body:JSON.stringify({
   expectedRevision:revision+1,requirementCode:secondRequirement,answer:"Conforms",comment:"No findings permitted",reference:"",
   finding:{title:"Inconsistent finding",description:"Should reject",severity:"HIGH"},action:null,evidence:null
  })});
  assert.equal(inconsistentGuided.response.status,400);
  const secondGuided=await request(guidedRoot+"/step",{method:"POST",body:JSON.stringify({
   expectedRevision:revision+1,requirementCode:secondRequirement,answer:"Nonconformity",
   comment:"Control records did not demonstrate due date compliance",reference:"CAPA-REF-101",
   evidence:{reference:"CAPA-REF-101",description:"Calibration tracking report"},
   finding:{title:"Overdue measurement control",description:"Instrument control register lacked current evidence",severity:"HIGH"},
   action:{description:"Reconcile supplier calibration records",owner:"Quality manager",dueDate:"2027-04-05"}
  })});
  assert.equal(secondGuided.response.status,200,JSON.stringify(secondGuided.body));
  assert.ok(secondGuided.body.findingId&&secondGuided.body.actionId&&secondGuided.body.evidenceId);
  const guidedFinal=await request(guidedRoot);
  assert.equal(guidedFinal.response.status,200);
  assert.equal(guidedFinal.body.audit.revision,revision+2);
  assert.equal(guidedFinal.body.counts.assessed,2);
  assert.equal(guidedFinal.body.counts.nonconforming,1);
  assert.equal(guidedFinal.body.items[0].reference,"CERT-2027-101");
  assert.equal(guidedFinal.body.items[0].ready,true);
  assert.equal(guidedFinal.body.items[1].answer,"Nonconformity");
  assert.equal(guidedFinal.body.items[1].findings[0].id,secondGuided.body.findingId);
  assert.equal(guidedFinal.body.items[1].findings[0].actions[0].id,secondGuided.body.actionId);
  assert.equal(guidedFinal.body.items[1].evidence[0].reference,"CAPA-REF-101");
  assert.ok(guidedFinal.body.reportReadiness.blockers.some(b=>b.includes("Finding")||b.includes("assessment is incomplete")));
  const guidedHistory=await request("/api/audits/"+encodeURIComponent(guidedId)+"/events");
  assert.equal(guidedHistory.body.events.filter(e=>e.action==="GUIDED_REQUIREMENT_ASSESSED").length,2);

  // v3.6 Procedure Intelligence: unstructured technical narrative becomes
  // exact quoted suggestions and questions; only reviewed entries are saved.
  const procedureRoot="/api/audits/"+encodeURIComponent(guidedId)+"/procedure";
  const narrative="We checked the supplier calibration inventory and calibration intervals against instrument register CERT-2027-901. The supplier traceability certificate was inspected and the calibration dates were current. Operator training and competence records were not available, so this item was not verified. The supplier measurement system did not include a completed uncertainty budget or a recorded decision rule.";
  const firstAnalysis=await request(procedureRoot+"/analyze",{method:"POST",body:JSON.stringify({procedure:narrative,allowExternal:false})});
  assert.equal(firstAnalysis.response.status,200,JSON.stringify(firstAnalysis.body));
  assert.equal(firstAnalysis.body.mode,"local");
  assert.equal(firstAnalysis.response.headers.get("cache-control"),"private, no-store");
  assert.equal(firstAnalysis.body.auditRevision,guidedFinal.body.audit.revision);
  assert.match(firstAnalysis.body.procedureSha256,/^[a-f0-9]{64}$/);
  assert.ok(firstAnalysis.body.matches.length>=1);
  assert.ok(firstAnalysis.body.matches.every(p=>narrative.includes(p.excerpt)));
  assert.ok(firstAnalysis.body.matches.every(p=>p.assessment==="Not assessed"));
  assert.ok(firstAnalysis.body.questions.length>0);
  const matched=firstAnalysis.body.matches.find(p=>p.code!==firstRequirement&&p.code!==secondRequirement);
  assert.ok(matched,"Expected at least one additional requirement from narrative");
  const draftEntry={code:matched.code,excerpt:matched.excerpt,answer:"Not assessed",
   comment:matched.observation,reference:matched.reference};
  const wrongQuote=await request(procedureRoot+"/apply",{method:"POST",body:JSON.stringify({
   expectedRevision:guidedFinal.body.audit.revision,procedure:narrative,procedureSha256:firstAnalysis.body.procedureSha256,
   entries:[{...draftEntry,excerpt:"A quotation not present in the original narrative"}]
  })});
  assert.equal(wrongQuote.response.status,400);
  const fakeConformity=await request(procedureRoot+"/apply",{method:"POST",body:JSON.stringify({
   expectedRevision:guidedFinal.body.audit.revision,procedure:narrative,procedureSha256:firstAnalysis.body.procedureSha256,
   entries:[{...draftEntry,answer:"Nonconformity"}]
  })});
  assert.equal(fakeConformity.response.status,400);
  const forgedHash=await request(procedureRoot+"/apply",{method:"POST",body:JSON.stringify({
   expectedRevision:guidedFinal.body.audit.revision,procedure:narrative,procedureSha256:"0".repeat(64),entries:[draftEntry]
  })});
  assert.equal(forgedHash.response.status,400);
  const written=await request(procedureRoot+"/apply",{method:"POST",body:JSON.stringify({
   expectedRevision:guidedFinal.body.audit.revision,procedure:narrative,procedureSha256:firstAnalysis.body.procedureSha256,
   entries:[draftEntry]
  })});
  assert.equal(written.response.status,200,JSON.stringify(written.body));
  assert.equal(written.body.count,1);
  assert.equal(written.body.revision,guidedFinal.body.audit.revision+1);
  const updatedGuided=await request(guidedRoot);
  assert.equal(updatedGuided.response.status,200);
  assert.equal(updatedGuided.body.items.find(i=>i.code===matched.code).comment,matched.observation);
  assert.equal(updatedGuided.body.items.find(i=>i.code===firstRequirement).reference,"CERT-2027-101");
  assert.equal(updatedGuided.body.items.find(i=>i.code===secondRequirement).answer,"Nonconformity");
  const staleProcedure=await request(procedureRoot+"/apply",{method:"POST",body:JSON.stringify({
   expectedRevision:guidedFinal.body.audit.revision,procedure:narrative,procedureSha256:firstAnalysis.body.procedureSha256,entries:[draftEntry]
  })});
  assert.equal(staleProcedure.response.status,409);
  const repeatProcedure=await request(procedureRoot+"/apply",{method:"POST",body:JSON.stringify({
   expectedRevision:written.body.revision,procedure:narrative,procedureSha256:firstAnalysis.body.procedureSha256,entries:[draftEntry]
  })});
  assert.equal(repeatProcedure.response.status,409);
  const procedureEvents=await request("/api/audits/"+encodeURIComponent(guidedId)+"/events");
  assert.ok(procedureEvents.body.events.some(e=>e.action==="PROCEDURE_MAPPING_APPLIED"));
  assert.equal((await request(procedureRoot+"/analyze",{method:"POST",body:JSON.stringify({procedure:"too short"})})).response.status,400);

  // v3.7 conversational copilot: persistent, source-linked procedure turns,
  // domain-specific clarification questions and revision-aware history.
  const conversationRoot="/api/audits/"+encodeURIComponent(guidedId)+"/procedure/dialogue";
  const startConversation=await request(conversationRoot);
  assert.equal(startConversation.response.status,200,JSON.stringify(startConversation.body));
  assert.equal(startConversation.response.headers.get("cache-control"),"private, no-store");
  assert.equal(startConversation.body.turns.length,0);
  const conversationRevision=startConversation.body.audit.revision;
  const procedureTurn="We checked the supplier calibration certificates and traceability chain against the instrument register. Certificate CERT-2027-901 was inspected and the calibration interval recorded. We did not perform the operator competence review because training evidence was not available.";
  const firstTurn=await request(conversationRoot,{method:"POST",body:JSON.stringify({
   expectedRevision:conversationRevision,kind:"PROCEDURE",text:procedureTurn,requirementCode:null
  })});
  assert.equal(firstTurn.response.status,201,JSON.stringify(firstTurn.body));
  assert.equal(firstTurn.body.sequence,1);
  assert.equal(firstTurn.body.revision,conversationRevision+1);
  const currentConversation=await request(conversationRoot);
  assert.equal(currentConversation.body.turns.length,1);
  assert.equal(currentConversation.body.turns[0].text,procedureTurn);
  assert.equal(currentConversation.body.turns[0].author,"local-admin");
  assert.equal(currentConversation.body.audit.dialogueRevision,1);
  assert.ok(currentConversation.body.coverage.some(c=>c.coverage!=="unmentioned"));
  assert.ok(currentConversation.body.nextQuestions.length>0);
  assert.match(currentConversation.body.transcriptSha256,/^[a-f0-9]{64}$/);
  const invalidCode=await request(conversationRoot,{method:"POST",body:JSON.stringify({
   expectedRevision:conversationRevision+1,kind:"CLARIFICATION",
   text:"The specification checks are missing evidence.",requirementCode:"UNKNOWN-REQ"
  })});
  assert.equal(invalidCode.response.status,400);
  const staleTurn=await request(conversationRoot,{method:"POST",body:JSON.stringify({
   expectedRevision:conversationRevision,kind:"PROCEDURE",
   text:"We reviewed another instrument certificate.",requirementCode:null
  })});
  assert.equal(staleTurn.response.status,409);
  const firstUnmentioned=currentConversation.body.coverage.find(c=>c.coverage==="unmentioned");
  assert.ok(firstUnmentioned,"Expected an uncovered supplier audit requirement");
  const clarification="We have not performed the detailed check for this requirement yet. Evidence documents are pending from the supplier and a follow-up review will be required.";
  const nextTurn=await request(conversationRoot,{method:"POST",body:JSON.stringify({
   expectedRevision:conversationRevision+1,kind:"CLARIFICATION",text:clarification,
   requirementCode:firstUnmentioned.code
  })});
  assert.equal(nextTurn.response.status,201,JSON.stringify(nextTurn.body));
  const updatedConversation=await request(conversationRoot);
  assert.equal(updatedConversation.body.turns.length,2);
  assert.equal(updatedConversation.body.turns[1].kind,"CLARIFICATION");
  assert.equal(updatedConversation.body.turns[1].requirementCode,firstUnmentioned.code);
  assert.equal(updatedConversation.body.transcript,procedureTurn+String.fromCharCode(10)+clarification);
  assert.ok(updatedConversation.body.coverage.find(c=>c.code===firstUnmentioned.code).sourceTurnIds.includes(updatedConversation.body.turns[1].id));
  assert.ok(updatedConversation.body.nextQuestions.some(q=>q.code===firstUnmentioned.code));
  const conversationAnalysis=await request(procedureRoot+"/analyze",{method:"POST",body:JSON.stringify({
   procedure:updatedConversation.body.transcript,allowExternal:false
  })});
  assert.equal(conversationAnalysis.response.status,200);
  assert.equal(conversationAnalysis.body.mode,"local");
  assert.equal(conversationAnalysis.body.auditRevision,updatedConversation.body.audit.revision);
  assert.ok(conversationAnalysis.body.matches.every(m=>updatedConversation.body.transcript.includes(m.excerpt)));
  const directSql=new IntegrityPrismaClient();
  try{
   await assert.rejects(directSql.procedureDialogueTurn.update({
    where:{id:updatedConversation.body.turns[0].id},data:{text:"silently changed"}
   }),/history is append-only|constraint|P2004/i);
   await assert.rejects(directSql.procedureDialogueTurn.delete({
    where:{id:updatedConversation.body.turns[0].id}
   }),/history is append-only|constraint|P2004/i);
  }finally{await directSql.$disconnect()}
  const conversationEvents=await request("/api/audits/"+encodeURIComponent(guidedId)+"/events");
  assert.equal(conversationEvents.body.events.filter(e=>e.action==="PROCEDURE_DIALOGUE_TURN_ADDED").length,2);
  const badConversationInput=await request(conversationRoot,{method:"POST",body:JSON.stringify({
   expectedRevision:updatedConversation.body.audit.revision,kind:"CLARIFICATION",text:"short",requirementCode:null
  })});
  assert.equal(badConversationInput.response.status,400);

  // v3.8 evidence-aware technical reasoning: checksum-verified TXT source
  // cross-reference, cautious contradiction flags, human evidence reviews,
  // source-digest staleness and append-only database protection.
  const sourceRoot="/api/audits/"+encodeURIComponent(guidedId)+"/evidence-intelligence";
  const evidenceBefore=await request(sourceRoot);
  assert.equal(evidenceBefore.response.status,200,JSON.stringify(evidenceBefore.body));
  assert.equal(evidenceBefore.response.headers.get("cache-control"),"private, no-store");
  assert.equal(evidenceBefore.body.metrics.requirements,guidedInitial.body.counts.total);
  assert.equal(evidenceBefore.body.metrics.reviews,0);
  const claims="For "+firstRequirement+" we inspected calibration certificate CERT-2027-101 and regarded the instrument calibration as currently valid; a second document review is still needed.";
  const claimsTurn=await request(conversationRoot,{method:"POST",body:JSON.stringify({
    expectedRevision:evidenceBefore.body.audit.revision,kind:"CLARIFICATION",
    text:claims,requirementCode:firstRequirement
  })});
  assert.equal(claimsTurn.response.status,201,JSON.stringify(claimsTurn.body));
  async function uploadGuided(bytes,mime,requirementCode,name){
   const form=new FormData();
   form.append("requirementCode",requirementCode);
   form.append("file",new Blob([bytes],{type:mime}),name);
   const response=await fetch(base+"/api/audits/"+encodeURIComponent(guidedId)+"/assets",{
    method:"POST",headers:{Cookie:sessionCookie,Origin:base},body:form,signal:AbortSignal.timeout(20000)
   });
   return {response,body:await response.json()};
  }
  const docText="CERTIFICATE STATUS REPORT\\nCertificate CERT-2027-101 is expired and was marked overdue for calibration.\\nInstrument: profilometer.\\n";
  const textAsset=await uploadGuided(Buffer.from(docText.replaceAll("\\\\n","\\n"),"utf8"),
    "text/plain",firstRequirement,"synthetic-certificate-status.txt");
  assert.equal(textAsset.response.status,201,JSON.stringify(textAsset.body));
  const syntheticPdf=await uploadGuided(pdfBytes,"application/pdf",secondRequirement,"synthetic-calibration-note.pdf");
  assert.equal(syntheticPdf.response.status,201,JSON.stringify(syntheticPdf.body));
  // A real two-page PDF with an explicit cross-reference table; no external fixture dependency.
  function twoPagePdf(){
   const stream=t=>"BT /F1 12 Tf 50 700 Td ("+t+") Tj ET\n";
   const one=stream("Calibration certificate CERT-2027-101");
   const two=stream("Gaussian filter cutoff and Ra parameter");
   const objects=["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>","<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R >>","<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 7 0 R >>","<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>","<< /Length "+Buffer.byteLength(one)+" >>\nstream\n"+one+"endstream","<< /Length "+Buffer.byteLength(two)+" >>\nstream\n"+two+"endstream"];
   let pdf="%PDF-1.4\n";const offsets=[0];for(let i=0;i<objects.length;i++){offsets.push(Buffer.byteLength(pdf));pdf+=(i+1)+" 0 obj\n"+objects[i]+"\nendobj\n"}
   const xref=Buffer.byteLength(pdf);pdf+="xref\n0 8\n0000000000 65535 f \n"+offsets.slice(1).map(o=>String(o).padStart(10,"0")+" 00000 n \n").join("")+"trailer\n<< /Size 8 /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF\n";return Buffer.from(pdf);
  }
  const realPdf=await uploadGuided(twoPagePdf(),"application/pdf",secondRequirement,"two-page-report.pdf");
  assert.equal(realPdf.response.status,201,JSON.stringify(realPdf.body));
  const realId=realPdf.body.asset.id;
  const realRoot="/api/audits/"+encodeURIComponent(guidedId)+"/assets/"+encodeURIComponent(realId)+"/document";
  const extracted=await request(realRoot);
  assert.equal(extracted.response.status,200,JSON.stringify(extracted.body));
  assert.equal(extracted.body.state,"EXTRACTED",JSON.stringify(extracted.body));
  assert.equal(extracted.body.pageCount,2);
  assert.deepEqual(extracted.body.pages.map(p=>p.page),[1,2]);
  assert.match(extracted.body.pages[0].text,/CERT-2027-101/);
  assert.match(extracted.body.pages[1].text,/Gaussian filter/);
  assert.ok(extracted.body.leads.some(l=>l.page===1&&l.topic==="CALIBRATION"));
  assert.ok(extracted.body.leads.some(l=>l.page===2&&l.topic==="PROCESSING"));
  assert.equal(extracted.body.assetSha256,realPdf.body.asset.sha256);
  const pdfAiRoot="/api/audits/"+encodeURIComponent(guidedId)+"/technical-assistant";
  const pdfPreview=await request(pdfAiRoot+"?pdfAssetId="+encodeURIComponent(realId));
  assert.equal(pdfPreview.response.status,200,JSON.stringify(pdfPreview.body));
  const pageSource=pdfPreview.body.sources.find(s=>s.id==="pdf:"+realId+":2");
  assert.ok(pageSource);assert.equal(pageSource.page,2);assert.equal(pageSource.text,extracted.body.pages[1].text);
  assert.equal(pageSource.originalSha256,extracted.body.assetSha256);
  const pdfAnalysis={expectedRevision:pdfPreview.body.revision,requirementCodes:[secondRequirement],sourceIds:[pageSource.id],pdfAssetId:realId,expectedBasis:{[pageSource.id]:pageSource.sha256},allowExternal:true};
  assert.equal((await request(pdfAiRoot,{method:"POST",body:JSON.stringify({...pdfAnalysis,expectedBasis:{[pageSource.id]:"0".repeat(64)}})})).response.status,409);
  assert.equal((await request(pdfAiRoot,{method:"POST",body:JSON.stringify(pdfAnalysis)})).response.status,503);
  assert.equal((await request(pdfAiRoot+"?pdfAssetId=unknown")).response.status,404);
  const evidenceScreen=await request(sourceRoot);
  assert.equal(evidenceScreen.response.status,200,JSON.stringify(evidenceScreen.body));
  const sourceRow=evidenceScreen.body.rows.find(r=>r.code===firstRequirement);
  assert.ok(sourceRow,"Expected source requirement");
  const sourceDoc=sourceRow.documents.find(d=>d.id===textAsset.body.asset.id);
  assert.ok(sourceDoc);
  assert.equal(sourceDoc.integrity,true);
  assert.equal(sourceDoc.readable,true);
  assert.equal(sourceDoc.status,"POSSIBLE_CONTRADICTION");
  assert.ok(sourceDoc.matchedIdentifiers.includes("CERT-2027-101"));
  assert.ok(sourceDoc.excerpt.includes("expired"));
  assert.ok(sourceRow.alerts.some(a=>a.includes("Potential conflict")));
  const pdfDoc=evidenceScreen.body.rows.find(r=>r.code===secondRequirement).documents.find(d=>d.id===syntheticPdf.body.asset.id);
  assert.equal(pdfDoc.status,"MANUAL_DOCUMENT_REVIEW");
  assert.equal(pdfDoc.readable,false);
  assert.equal(pdfDoc.excerpt,"");
  const documentRoot="/api/audits/"+encodeURIComponent(guidedId)+"/assets/"+encodeURIComponent(syntheticPdf.body.asset.id)+"/document";
  const badDocument=await request(documentRoot);
  assert.equal(badDocument.response.status,200,JSON.stringify(badDocument.body));
  assert.equal(badDocument.body.state,"EXTRACTION_FAILED");
  assert.deepEqual(badDocument.body.pages,[]);
  assert.equal(evidenceScreen.body.metrics.potentialContradictions,1);
  const reviewBody={expectedRevision:evidenceScreen.body.audit.revision,
    requirementCode:firstRequirement,assetId:sourceDoc.id,assetSha256:sourceDoc.sha256,
    procedureSha256:evidenceScreen.body.procedureSha256,
    disposition:"POTENTIAL_DISCREPANCY",
    rationale:"Certificate explicitly says expired; check calibration validity against instrument use date and resolve discrepancy."};
  const badReview=await request(sourceRoot,{method:"POST",body:JSON.stringify({...reviewBody,assetSha256:"0".repeat(64)})});
  assert.equal(badReview.response.status,409);
  const badRequirementReview=await request(sourceRoot,{method:"POST",body:JSON.stringify({...reviewBody,requirementCode:"NOT-A-REQUIREMENT"})});
  assert.equal(badRequirementReview.response.status,400);
  const savedReview=await request(sourceRoot,{method:"POST",body:JSON.stringify(reviewBody)});
  assert.equal(savedReview.response.status,201,JSON.stringify(savedReview.body));
  assert.equal(savedReview.body.revision,reviewBody.expectedRevision+1);
  const staleReview=await request(sourceRoot,{method:"POST",body:JSON.stringify(reviewBody)});
  assert.equal(staleReview.response.status,409);
  const reviewedMatrix=await request(sourceRoot);
  assert.equal(reviewedMatrix.body.metrics.reviews,1);
  assert.equal(reviewedMatrix.body.rows.find(r=>r.code===firstRequirement).documents[0].lastReview.disposition,"POTENTIAL_DISCREPANCY");
  assert.equal(reviewedMatrix.body.rows.find(r=>r.code===firstRequirement).documents[0].lastReview.stale,false);
  const procedureChanged=await request(conversationRoot,{method:"POST",body:JSON.stringify({
    expectedRevision:reviewedMatrix.body.audit.revision,kind:"CLARIFICATION",requirementCode:firstRequirement,
    text:"Following up, we will review instrument usage dates against the expired certificate and clarify the discrepancy."
  })});
  assert.equal(procedureChanged.response.status,201);
  const outdatedReview=await request(sourceRoot);
  assert.equal(outdatedReview.body.rows.find(r=>r.code===firstRequirement).documents[0].lastReview.stale,true);
  const staleSourceReview=await request(sourceRoot,{method:"POST",body:JSON.stringify({
   ...reviewBody,expectedRevision:outdatedReview.body.audit.revision
  })});
  assert.equal(staleSourceReview.response.status,409);
  const dbReviews=new IntegrityPrismaClient();
  try{
   await assert.rejects(dbReviews.evidenceReview.update({where:{id:savedReview.body.id},
    data:{rationale:"Silent update prohibited"}}),/history is append-only|constraint|P2004/i);
   await assert.rejects(dbReviews.evidenceReview.delete({where:{id:savedReview.body.id}}),
    /history is append-only|constraint|P2004/i);
  }finally{await dbReviews.$disconnect()}
  const sourceHistory=await request("/api/audits/"+encodeURIComponent(guidedId)+"/events");
  assert.ok(sourceHistory.body.events.some(e=>e.action==="EVIDENCE_INTELLIGENCE_REVIEWED"));

  // v4.0 standards-informed Surface Measurement Assurance Protocol:
  // distinct profile/areal blueprints, 10 phases, frozen source expectations,
  // contractual applicability decisions, immutable history and readiness.
  const profileSmap=catalog.body.methodologies.find(m=>m.id==="standard:smap-profile");
  const arealSmap=catalog.body.methodologies.find(m=>m.id==="standard:smap-areal");
  assert.ok(profileSmap&&arealSmap,"Both technical variants must be available");
  assert.equal(profileSmap.revision,"SMAP-2026.1");
  assert.equal(arealSmap.revision,"SMAP-2026.1");
  for(const [method,mode] of [[profileSmap,"PROFILE"],[arealSmap,"AREAL"]]){
   assert.equal(method.blueprint.audits.length,1);
   const criteria=method.blueprint.audits[0].criteria;
   assert.ok(criteria.length>=30);
   assert.equal(new Set(criteria.map(c=>c.code)).size,criteria.length);
   assert.equal(new Set(criteria.map(c=>c.phase)).size,10);
   assert.ok(criteria.every(c=>c.applicability===mode&&c.source==="ORIGINAL_SMAP_INTERPRETATION"));
   assert.ok(criteria.every(c=>c.expectedEvidence&&c.verificationMethod&&c.standards.length));
   assert.ok(criteria.some(c=>mode==="PROFILE"?c.standards.includes("ISO-21920-3"):c.standards.includes("ISO-25178-700")));
   assert.equal(method.blueprint.milestones.length,4);
  }
  const smapProfileProject=await request("/api/methodologies/apply",{method:"POST",body:JSON.stringify({
    clientId,methodologyId:"standard:smap-profile",projectName:"Profile assurance "+unique,
    reference:"SMAP-P-TEST",startDate:"2027-04-05",owner:"CI technical assessor"
  })});
  assert.equal(smapProfileProject.response.status,201,JSON.stringify(smapProfileProject.body));
  const smapArealProject=await request("/api/methodologies/apply",{method:"POST",body:JSON.stringify({
    clientId,methodologyId:"standard:smap-areal",projectName:"Areal assurance "+unique,
    reference:"SMAP-A-TEST",startDate:"2027-04-05",owner:"CI technical assessor"
  })});
  assert.equal(smapArealProject.response.status,201,JSON.stringify(smapArealProject.body));
  const smapId=smapProfileProject.body.auditIds[0];
  const smapRoot="/api/audits/"+encodeURIComponent(smapId)+"/smap";
  const smapView=await request(smapRoot);
  assert.equal(smapView.response.status,200,JSON.stringify(smapView.body));
  assert.equal(smapView.response.headers.get("cache-control"),"private, no-store");
  assert.equal(smapView.body.protocol.mode,"PROFILE");
  assert.equal(smapView.body.phases.length,10);
  assert.ok(smapView.body.phases.every(p=>p.total>=2));
  assert.equal(smapView.body.status.requirementsTotal,profileSmap.blueprint.audits[0].criteria.length);
  assert.equal(smapView.body.status.standardsDecided,0);
  assert.ok(smapView.body.standards.some(x=>x.id==="ISO-21920-3"));
  assert.ok(!smapView.body.standards.some(x=>x.id==="ISO-25178-700"));
  const arealView=await request("/api/audits/"+encodeURIComponent(smapArealProject.body.auditIds[0])+"/smap");
  assert.equal(arealView.response.status,200);
  assert.equal(arealView.body.protocol.mode,"AREAL");
  assert.ok(arealView.body.standards.some(x=>x.id==="ISO-25178-700"));
  assert.ok(!arealView.body.standards.some(x=>x.id==="ISO-21920-3"));
  const smapGuided=await request("/api/audits/"+encodeURIComponent(smapId)+"/execution");
  assert.equal(smapGuided.response.status,200);
  assert.equal(smapGuided.body.audit.template.revision,"SMAP-2026.1");
  assert.equal(smapGuided.body.items.length,smapView.body.status.requirementsTotal);
  assert.equal(smapGuided.body.journey.length,10);
  assert.equal(smapGuided.body.journey.reduce((n,p)=>n+p.total,0),smapGuided.body.items.length);
  assert.equal(smapGuided.body.suggestedIndex,0);
  assert.ok(smapGuided.body.items.every(i=>i.phase&&i.expectedEvidence&&i.verificationMethod));
  assert.ok(smapGuided.body.journey.every(p=>p.prompt&&p.deliverable&&p.verified===0));
  const legacyJourney=await request("/api/audits/"+encodeURIComponent(guidedId)+"/execution");
  assert.equal(legacyJourney.body.journey,null);
  const smapReport=await request("/api/audits/"+encodeURIComponent(smapId)+"/report");
  assert.equal(smapReport.response.status,200);
  const reportPayload=smapReport.body.report??smapReport.body;
  assert.ok(reportPayload.methodologyAssurance,"SMAP report must contain frozen technical protocol");
  assert.equal(reportPayload.methodologyAssurance.mode,"PROFILE");
  assert.equal(reportPayload.methodologyAssurance.phases.length,10);
  assert.ok(reportPayload.readiness.blockers.some(x=>x.includes("SMAP reference")));
  const firstStd=smapView.body.standards[0];
  const decisionBody={expectedRevision:smapView.body.audit.revision,standardId:firstStd.id,
    designation:firstStd.designation,disposition:"APPLICABLE",
    governingDocument:"Contractual drawing REF-2027-C, rev A",
    rationale:"Selected by the technical assessor as a candidate reference for this synthetic profile study."};
  const editionTamper=await request(smapRoot,{method:"POST",body:JSON.stringify({...decisionBody,designation:"ISO 99999:2100"})});
  assert.equal(editionTamper.response.status,400);
  const unknownPublication=await request(smapRoot,{method:"POST",body:JSON.stringify({...decisionBody,standardId:"ISO-UNKNOWN"})});
  assert.equal(unknownPublication.response.status,400);
  const recorded=await request(smapRoot,{method:"POST",body:JSON.stringify(decisionBody)});
  assert.equal(recorded.response.status,201,JSON.stringify(recorded.body));
  assert.equal(recorded.body.revision,decisionBody.expectedRevision+1);
  const staleSmap=await request(smapRoot,{method:"POST",body:JSON.stringify(decisionBody)});
  assert.equal(staleSmap.response.status,409);
  const smapAfter=await request(smapRoot);
  assert.equal(smapAfter.body.status.standardsDecided,1);
  assert.equal(smapAfter.body.standards.find(x=>x.id===firstStd.id).decision.governingDocument,
    decisionBody.governingDocument);
  const override=await request(smapRoot,{method:"POST",body:JSON.stringify({
    ...decisionBody,expectedRevision:recorded.body.revision,
    disposition:"CONTRACTUAL_OVERRIDE",designation:"Customer-approved alternate edition 2018",
    rationale:"Contractual customer technical specification mandates an earlier publication edition."
  })});
  assert.equal(override.response.status,201,JSON.stringify(override.body));
  const smapAfterOverride=await request(smapRoot);
  assert.equal(smapAfterOverride.body.standards.find(x=>x.id===firstStd.id).decision.designation,
    "Customer-approved alternate edition 2018");
  assert.equal(smapAfterOverride.body.decisionCount,2);
  const smapEventHistory=await request("/api/audits/"+encodeURIComponent(smapId)+"/events");
  assert.equal(smapEventHistory.body.events.filter(x=>x.action==="SMAP_STANDARD_APPLICABILITY_RECORDED").length,2);
  const immutableStandards=new IntegrityPrismaClient();
  try{
   await assert.rejects(immutableStandards.auditStandardDecision.update({where:{id:recorded.body.id},
    data:{rationale:"Silent change forbidden"}}),/history is append-only|constraint|P2004/i);
   await assert.rejects(immutableStandards.auditStandardDecision.delete({where:{id:recorded.body.id}}),
    /history is append-only|constraint|P2004/i);
  }finally{await immutableStandards.$disconnect()}
  const nonSmap=await request("/api/audits/"+encodeURIComponent(guidedId)+"/smap");
  assert.equal(nonSmap.response.status,409);

  // v4.1 distinct evidence maturity, exact source-basis verification,
  // admissibility of expert-reviewed files, report gate and stale replay.
  const suffRoot="/api/audits/"+encodeURIComponent(smapId)+"/sufficiency";
  const initialSuff=await request(suffRoot);
  assert.equal(initialSuff.response.status,200,JSON.stringify(initialSuff.body));
  assert.equal(initialSuff.response.headers.get("cache-control"),"private, no-store");
  assert.equal(initialSuff.body.metrics.total,profileSmap.blueprint.audits[0].criteria.length);
  assert.equal(initialSuff.body.metrics.verified,0);
  assert.ok(initialSuff.body.rows.every(r=>r.evidenceState==="UNDESCRIBED"));
  const firstSuff=initialSuff.body.rows[0];
  const invalidSuff=await request(suffRoot,{method:"POST",body:JSON.stringify({
    expectedRevision:initialSuff.body.audit.revision,requirementCode:"NOT-REAL",
    state:"VERIFIED",assetId:null,sourceDigest:firstSuff.sourceDigest,
    rationale:"Enough rationale to pass the source review requirements.",
    verificationPerformed:"Independently checked the source requirements."
  })});
  assert.equal(invalidSuff.response.status,400);
  const unsupportedVerify=await request(suffRoot,{method:"POST",body:JSON.stringify({
    expectedRevision:initialSuff.body.audit.revision,requirementCode:firstSuff.code,
    state:"VERIFIED",assetId:null,sourceDigest:firstSuff.sourceDigest,
    rationale:"Claims do not establish technical conformity without source documents.",
    verificationPerformed:"No original technical source has been independently inspected."
  })});
  assert.equal(unsupportedVerify.response.status,409);
  const smapProcedureRoot="/api/audits/"+encodeURIComponent(smapId)+"/procedure/dialogue";
  const smapProcedure="For "+firstSuff.code+" we followed the documented profile surface measurement procedure, confirmed the intended purpose and linked the original technical report to the controlled drawing specification.";
  const smapProcedureTurn=await request(smapProcedureRoot,{method:"POST",body:JSON.stringify({
    expectedRevision:initialSuff.body.audit.revision,kind:"CLARIFICATION",
    requirementCode:firstSuff.code,text:smapProcedure
  })});
  assert.equal(smapProcedureTurn.response.status,201,JSON.stringify(smapProcedureTurn.body));
  const assessedSuff=await request("/api/audits/"+encodeURIComponent(smapId)+"/execution/step",{method:"POST",
   body:JSON.stringify({expectedRevision:smapProcedureTurn.body.revision,
    requirementCode:firstSuff.code,answer:"Conforms",
    comment:"Technical conformance proposal to be checked against original source.",
    reference:"REPORT-2027-01",finding:null,action:null,evidence:null})});
  assert.equal(assessedSuff.response.status,200,JSON.stringify(assessedSuff.body));
  const reportWithoutSuff=await request("/api/audits/"+encodeURIComponent(smapId)+"/report");
  assert.equal(reportWithoutSuff.response.status,200);
  assert.ok(reportWithoutSuff.body.report.readiness.blockers.some(x=>x.includes(firstSuff.code+": conformity assessment has no current technical evidence sufficiency")));
  const formSuff=new FormData();
  formSuff.append("requirementCode",firstSuff.code);
  formSuff.append("file",new Blob([Buffer.from(
   "REPORT-2027-01\\nThe reference purpose and original profile measurement instructions were reviewed against specification REF-2027-C.\\n",
   "utf8")],{type:"text/plain"}),"synthetic-profile-report.txt");
  const suffAssetResponse=await fetch(base+"/api/audits/"+encodeURIComponent(smapId)+"/assets",{
    method:"POST",headers:{Cookie:sessionCookie,Origin:base},body:formSuff,signal:AbortSignal.timeout(20000)
  });
  assert.equal(suffAssetResponse.status,201);
  const smapAsset=(await suffAssetResponse.json()).asset;
  const beforeSource=await request(suffRoot);
  assert.equal(beforeSource.body.rows[0].evidenceState,"DOCUMENTED");
  const sourceIntelRoot="/api/audits/"+encodeURIComponent(smapId)+"/evidence-intelligence";
  const sourceIntel=await request(sourceIntelRoot);
  assert.equal(sourceIntel.response.status,200);
  const sourceIntelDoc=sourceIntel.body.rows.find(r=>r.code===firstSuff.code).documents[0];
  assert.ok(sourceIntelDoc);
  const sourceReview=await request(sourceIntelRoot,{method:"POST",body:JSON.stringify({
    expectedRevision:sourceIntel.body.audit.revision,
    assetId:smapAsset.id,requirementCode:firstSuff.code,
    assetSha256:smapAsset.sha256,procedureSha256:sourceIntel.body.procedureSha256,
    disposition:"LINK_CONFIRMED",
    rationale:"Original profile measurement report identified and relevance confirmed by the operator."
  })});
  assert.equal(sourceReview.response.status,201,JSON.stringify(sourceReview.body));
  const readySuff=await request(suffRoot);
  assert.equal(readySuff.body.rows[0].evidenceState,"REVIEW_PENDING");
  assert.equal(readySuff.body.rows[0].canVerify,false,"Unresolved referenced standards prevent technical verification");
  let currentRevision=readySuff.body.audit.revision;
  let standardBoard=await request(smapRoot);
  for(const referenceId of firstSuff.standards){
   if(standardBoard.body.standards.find(x=>x.id===referenceId).decision)continue;
   const candidate=standardBoard.body.standards.find(x=>x.id===referenceId);
   const documented=await request(smapRoot,{method:"POST",body:JSON.stringify({
    expectedRevision:standardBoard.body.audit.revision,standardId:referenceId,
    disposition:"APPLICABLE",designation:candidate.designation,
    governingDocument:"Contractual drawing REF-2027-C, rev A",
    rationale:"This published reference is applicable in the synthetic profile technical study."
   })});
   assert.equal(documented.response.status,201,JSON.stringify(documented.body));
   standardBoard=await request(smapRoot);
  }
  const eligibleSuff=await request(suffRoot);
  assert.equal(eligibleSuff.body.rows[0].canVerify,true);
  const firstEligible=eligibleSuff.body.rows[0];
  const suffAttestation={
    expectedRevision:eligibleSuff.body.audit.revision,
    requirementCode:firstSuff.code,state:"VERIFIED",assetId:smapAsset.id,sourceDigest:firstEligible.sourceDigest,
    rationale:"The source report was reviewed against the intended purpose and governing contractual document; this confirms evidence sufficiency for this criterion only.",
    verificationPerformed:"Independently compared report identity, stated measurement purpose, original procedure and drawing reference."
  };
  const wrongDigest=await request(suffRoot,{method:"POST",body:JSON.stringify({...suffAttestation,sourceDigest:"0".repeat(64)})});
  assert.equal(wrongDigest.response.status,409);
  const wrongAsset=await request(suffRoot,{method:"POST",body:JSON.stringify({...suffAttestation,assetId:"not-the-linked-source"})});
  assert.equal(wrongAsset.response.status,409);
  const verifiedSuff=await request(suffRoot,{method:"POST",body:JSON.stringify(suffAttestation)});
  assert.equal(verifiedSuff.response.status,201,JSON.stringify(verifiedSuff.body));
  assert.equal(verifiedSuff.body.revision,suffAttestation.expectedRevision+1);
  const staleSuff=await request(suffRoot,{method:"POST",body:JSON.stringify(suffAttestation)});
  assert.equal(staleSuff.response.status,409);
  const verifiedBoard=await request(suffRoot);
  assert.equal(verifiedBoard.body.metrics.verified,1);
  assert.equal(verifiedBoard.body.rows[0].evidenceState,"VERIFIED");
  assert.equal(verifiedBoard.body.rows[0].lastReview.actor,"local-admin");
  const verifiedReport=await request("/api/audits/"+encodeURIComponent(smapId)+"/report");
  assert.equal(verifiedReport.response.status,200);
  assert.equal(verifiedReport.body.report.technicalSufficiency.verified,1);
  assert.ok(!verifiedReport.body.report.readiness.blockers.some(x=>x.includes(firstSuff.code+": conformity assessment has no current technical evidence sufficiency")));
  const changedBasis=await request(smapProcedureRoot,{method:"POST",body:JSON.stringify({
    expectedRevision:verifiedBoard.body.audit.revision,kind:"CLARIFICATION",
    requirementCode:firstSuff.code,
    text:"A later instrument validation revealed an additional technical sampling question that the earlier report review did not address."
  })});
  assert.equal(changedBasis.response.status,201);
  const changedSuff=await request(suffRoot);
  assert.equal(changedSuff.body.rows[0].evidenceState,"STALE_REVIEW");
  assert.equal(changedSuff.body.rows[0].verified,false);
  assert.equal(changedSuff.body.rows[0].lastReview.stale,true);
  const changedReport=await request("/api/audits/"+encodeURIComponent(smapId)+"/report");
  assert.ok(changedReport.body.report.readiness.blockers.some(x=>x.includes(firstSuff.code+": conformity assessment has no current technical evidence sufficiency")));
  const staleDigestSuff=await request(suffRoot,{method:"POST",body:JSON.stringify({
    ...suffAttestation,expectedRevision:changedSuff.body.audit.revision
  })});
  assert.equal(staleDigestSuff.response.status,409);
  const immutableSuff=new IntegrityPrismaClient();
  try{
   await assert.rejects(immutableSuff.technicalSufficiencyReview.update({
    where:{id:verifiedSuff.body.id},data:{rationale:"Silent modification prohibited"}
   }),/history is append-only|constraint|P2004/i);
   await assert.rejects(immutableSuff.technicalSufficiencyReview.delete({
    where:{id:verifiedSuff.body.id}
   }),/history is append-only|constraint|P2004/i);
  }finally{await immutableSuff.$disconnect()}
  const unrelatedSuff=await request("/api/audits/"+encodeURIComponent(guidedId)+"/sufficiency");
  assert.equal(unrelatedSuff.response.status,409);
  const suffEvents=await request("/api/audits/"+encodeURIComponent(smapId)+"/events");
  assert.equal(suffEvents.body.events.filter(x=>x.action==="SMAP_TECHNICAL_SUFFICIENCY_REVIEWED").length,1);

  // v4.2 instrument-method verification studio:
  // contact stylus and areal optical family applicability, exact check package,
  // constrained independent-input uncertainty math, immutable source-bound
  // reviews, report gating and no automatic conformity decision.
  const methodRoot="/api/audits/"+encodeURIComponent(smapId)+"/method-studio";
  const methodInitial=await request(methodRoot);
  assert.equal(methodInitial.response.status,200,JSON.stringify(methodInitial.body));
  assert.equal(methodInitial.response.headers.get("cache-control"),"private, no-store");
  assert.deepEqual(methodInitial.body.families.map(x=>x.key),["STYLUS"]);
  assert.equal(methodInitial.body.mode,"PROFILE");
  assert.ok(methodInitial.body.assets.some(a=>a.id===smapAsset.id&&a.valid));
  assert.equal(methodInitial.body.reviews.length,0);
  const arealMethods=await request("/api/audits/"+encodeURIComponent(smapArealProject.body.auditIds[0])+"/method-studio");
  assert.equal(arealMethods.response.status,200);
  assert.deepEqual(arealMethods.body.families.map(x=>x.key),["CONFOCAL","INTERFEROMETRY","FOCUS_VARIATION"]);
  assert.equal(arealMethods.body.mode,"AREAL");
  const invalidFamily=await request(methodRoot,{method:"POST",body:JSON.stringify({
    expectedRevision:methodInitial.body.audit.revision,family:"CONFOCAL"
  })});
  assert.equal(invalidFamily.response.status,400);
  const checklist=methodInitial.body.families[0].checks.map(c=>({
    code:c.code,status:"REVIEWED",
    observation:"Verified this instrument characteristic against the actual synthetic measurement settings, surface type and intended feature scale.",
    evidenceReference:"SYN-METHOD-2027-01, technical review appendix for "+c.code
  }));
  const methodRequest={
    expectedRevision:methodInitial.body.audit.revision,
    family:"STYLUS",measurementId:"PROFILE-MEAS-2027-01",
    instrumentId:"STYLUS-UNIT-01",procedureId:"SOP-PROFILE Rev A",
    acquisitionSettings:"Traversed the surface at a documented speed and evaluation length, with stylus tip radius and orientation recorded; this is fictional.",
    processingSettings:"Preserved the raw profile and reviewed software version, form removal, filter settings and reported roughness parameters.",
    limitations:"Operator has not independently reproduced every surface-parameter calculation; laboratory-specific settings remain subject to review.",
    sourceFileIds:[smapAsset.id],checks:checklist,
    uncertainty:{
      measurand:"Ra",unit:"µm",independenceAssumed:true,
      assumptionRationale:"For this synthetic linear model, the two uncertainty inputs are explicitly assumed uncorrelated; this does not establish validity for real samples.",
      components:[
       {label:"Repeatability",standardUncertainty:3,sensitivity:1,basis:"Synthetic independent Type A repeatability test",kind:"TYPE_A"},
       {label:"Calibration",standardUncertainty:4,sensitivity:1,basis:"Synthetic independent Type B calibration assessment",kind:"TYPE_B"}
      ],coverageFactor:2
    },
    conclusion:"REVIEWED_WITH_LIMITATIONS",
    reviewerRationale:"The specified method-family checks were reviewed against the synthetic technical source. Remaining sample-specific and model validity limits are acknowledged."
  };
  const duplicateSourceMethod=await request(methodRoot,{method:"POST",body:JSON.stringify({...methodRequest,sourceFileIds:[smapAsset.id,smapAsset.id]})});
  assert.equal(duplicateSourceMethod.response.status,400);
  const invalidCheckMethod=await request(methodRoot,{method:"POST",body:JSON.stringify({
    ...methodRequest,checks:[...checklist].reverse()
  })});
  assert.equal(invalidCheckMethod.response.status,400);
  const invalidUncertaintyMethod=await request(methodRoot,{method:"POST",body:JSON.stringify({
    ...methodRequest,uncertainty:{...methodRequest.uncertainty,independenceAssumed:false}
  })});
  assert.equal(invalidUncertaintyMethod.response.status,400);
  const recordedMethod=await request(methodRoot,{method:"POST",body:JSON.stringify(methodRequest)});
  assert.equal(recordedMethod.response.status,201,JSON.stringify(recordedMethod.body));
  assert.equal(recordedMethod.body.revision,methodRequest.expectedRevision+1);
  assert.equal(recordedMethod.body.worksheet.combinedStandardUncertainty,5);
  assert.equal(recordedMethod.body.worksheet.expandedUncertainty,10);
  assert.equal(recordedMethod.body.worksheet.model.startsWith("Uncorrelated"),true);
  const staleMethodSave=await request(methodRoot,{method:"POST",body:JSON.stringify(methodRequest)});
  assert.equal(staleMethodSave.response.status,409);
  const afterMethod=await request(methodRoot);
  assert.equal(afterMethod.body.reviews.length,1);
  assert.equal(afterMethod.body.reviews[0].stale,false,JSON.stringify(afterMethod.body.reviews[0]));
  assert.equal(afterMethod.body.reviews[0].content.conclusion,"REVIEWED_WITH_LIMITATIONS");
  assert.equal(afterMethod.body.reviews[0].worksheet.expandedUncertainty,10);
  const afterMethodSuff=await request(suffRoot);
  assert.equal(afterMethodSuff.response.status,200);
  assert.equal(afterMethodSuff.body.metrics.methodPackages,1);
  assert.equal(afterMethodSuff.body.metrics.methodPackageReviewed,true);
  assert.equal(afterMethodSuff.body.metrics.verified,0,"The method package must not auto-verify SMAP criteria");
  const methodReport=await request("/api/audits/"+encodeURIComponent(smapId)+"/report");
  assert.equal(methodReport.response.status,200);
  assert.equal(methodReport.body.report.methodVerification.recordedPackages,1);
  assert.equal(methodReport.body.report.methodVerification.fullyReviewedWithLimitations,true);
  const badMethodForAreal=await request("/api/audits/"+encodeURIComponent(smapArealProject.body.auditIds[0])+"/method-studio",{
    method:"POST",body:JSON.stringify({...methodRequest,expectedRevision:arealMethods.body.audit.revision})
  });
  assert.equal(badMethodForAreal.response.status,400);
  const methodDb=new IntegrityPrismaClient();
  try{
   await assert.rejects(methodDb.methodVerificationReview.update({
    where:{id:recordedMethod.body.id},data:{family:"INTERFEROMETRY"}
   }),/history is append-only|constraint|P2004/i);
   await assert.rejects(methodDb.methodVerificationReview.delete({where:{id:recordedMethod.body.id}}),
    /history is append-only|constraint|P2004/i);
  }finally{await methodDb.$disconnect()}
  const methodHistory=await request("/api/audits/"+encodeURIComponent(smapId)+"/events");
  assert.ok(methodHistory.body.events.some(e=>e.action==="METHOD_VERIFICATION_REVIEWED"));
  const notSmapMethod=await request("/api/audits/"+encodeURIComponent(guidedId)+"/method-studio");
  assert.equal(notSmapMethod.response.status,409);


  // v4.3: strict numerical surface-height replay, original-source integrity,
  // profile/areal differentiation, elementary statistics and immutable output.
  const replayRoot="/api/audits/"+encodeURIComponent(smapId)+"/data-replay";
  const replayInitial=await request(replayRoot);
  assert.equal(replayInitial.response.status,200,JSON.stringify(replayInitial.body));
  assert.equal(replayInitial.body.mode,"PROFILE");
  assert.equal(replayInitial.body.replays.length,0);
  assert.equal(replayInitial.response.headers.get("cache-control"),"private, no-store");
  const arealReplayRoot="/api/audits/"+encodeURIComponent(smapArealProject.body.auditIds[0])+"/data-replay";
  const arealReplayInitial=await request(arealReplayRoot);
  assert.equal(arealReplayInitial.response.status,200);
  assert.equal(arealReplayInitial.body.mode,"AREAL");
  async function uploadReplayCsv(auditId,contents,code,name){
   const form=new FormData();form.append("requirementCode",code);
   form.append("file",new Blob([Buffer.from(contents,"utf8")],{type:"text/plain"}),name);
   const response=await fetch(base+"/api/audits/"+encodeURIComponent(auditId)+"/assets",{
    method:"POST",headers:{Cookie:sessionCookie,Origin:base},body:form,signal:AbortSignal.timeout(20000)});
   const body=await response.json();assert.equal(response.status,201,JSON.stringify(body));return body.asset;
  }
  const replayAsset=await uploadReplayCsv(smapId,"x,z\n0,0\n1,2\n2,0\n3,2\n",firstSuff.code,"synthetic-profile-heights.txt");
  const replayBefore=await request(replayRoot);
  const replayRequest={
   expectedRevision:replayBefore.body.audit.revision,assetId:replayAsset.id,mode:"PROFILE",
   processing:"MEAN_CENTER",xUnit:"mm",heightUnit:"µm",measurementId:"SYN-PROFILE-REPLAY",
   methodReviewId:recordedMethod.body.id,
   reportedMeanAbsolute:1,reportedRms:1,absoluteTolerance:0,
   reviewerNote:"Deterministic replay of unfiltered illustrative heights, not standardized roughness or a conformance decision."
  };
  const incorrectMode=await request(replayRoot,{method:"POST",body:JSON.stringify({...replayRequest,mode:"AREAL"})});
  assert.equal(incorrectMode.response.status,400);
  const wrongReplaySource=await request(replayRoot,{method:"POST",body:JSON.stringify({...replayRequest,assetId:"invalid-asset-id"})});
  assert.equal(wrongReplaySource.response.status,400);
  const firstReplay=await request(replayRoot,{method:"POST",body:JSON.stringify(replayRequest)});
  assert.equal(firstReplay.response.status,201,JSON.stringify(firstReplay.body));
  assert.equal(firstReplay.body.result.count,4);
  assert.equal(firstReplay.body.result.meanAbsolute,1);
  assert.equal(firstReplay.body.result.rms,1);
  assert.equal(firstReplay.body.result.peakToValley,2);
  assert.equal(firstReplay.body.result.reported.withinTolerance,true);
  assert.ok(firstReplay.body.result.caveat.includes("NOT standardized Ra/Rq/Sa/Sq"));
  assert.equal(firstReplay.body.result.preview.length,4);
  const replayStaleWrite=await request(replayRoot,{method:"POST",body:JSON.stringify(replayRequest)});
  assert.equal(replayStaleWrite.response.status,409);
  const replayAfter=await request(replayRoot);
  assert.equal(replayAfter.body.replays.length,1);
  assert.equal(replayAfter.body.replays[0].stale,false,JSON.stringify(replayAfter.body.replays[0]));
  assert.equal(replayAfter.body.replays[0].provenanceIntact,true);
  const replaySuff=await request(suffRoot);
  assert.equal(replaySuff.body.metrics.numericalReplays,1);
  assert.equal(replaySuff.body.metrics.numericalReplayCurrent,true);
  assert.equal(replaySuff.body.metrics.verified,0,"Numerical replay must not auto-verify SMAP criteria");
  const replayReport=await request("/api/audits/"+encodeURIComponent(smapId)+"/report");
  assert.equal(replayReport.body.report.numericalReplay.recordedReplays,1);
  assert.equal(replayReport.body.report.numericalReplay.latestSourceConsistent,true);
  const replayDatasetCases=[
   ["x,z\n0,0\n0,3\n",422],
   ["x,z\n0,0\n2,1\n3,2\n",422],
   ["x,z\n0,0\n1,NaN\n",422],
   ["x,z\n0,0\n1,0\n1,2\n",422]
  ];
  for(const [contents,code] of replayDatasetCases){
   const badAsset=await uploadReplayCsv(smapId,contents,firstSuff.code,"bad-synthetic-height-source.txt");
   const before=await request(replayRoot);
   const invalid=await request(replayRoot,{method:"POST",body:JSON.stringify({...replayRequest,
    expectedRevision:before.body.audit.revision,assetId:badAsset.id,methodReviewId:null})});
   assert.equal(invalid.response.status,code,JSON.stringify(invalid.body));
  }
  const profileLeastSquares=await request(replayRoot,{method:"POST",body:JSON.stringify({
   ...replayRequest,expectedRevision:(await request(replayRoot)).body.audit.revision,
   processing:"LEAST_SQUARES",reportedMeanAbsolute:null,reportedRms:null,methodReviewId:null
  })});
  assert.equal(profileLeastSquares.response.status,201,JSON.stringify(profileLeastSquares.body));
  assert.ok(Math.abs(profileLeastSquares.body.result.coefficients.slopeX-0.4)<1e-10);
  assert.ok(Math.abs(profileLeastSquares.body.result.meanAbsolute-0.8)<1e-10);
  assert.ok(Math.abs(profileLeastSquares.body.result.rms-Math.sqrt(0.8))<1e-10);
  const arealCsv=await uploadReplayCsv(smapArealProject.body.auditIds[0],
   "x,y,z\n0,0,0\n1,0,0\n0,1,0\n1,1,4\n",
   arealReplayInitial.body.assets[0]?.requirementCode??arealView.body.phases[0].criteria[0].code,
   "synthetic-areal-heights.txt");
  const arealBase=(await request(arealReplayRoot)).body;
  const arealInput={
   ...replayRequest,expectedRevision:arealBase.audit.revision,
   assetId:arealCsv.id,mode:"AREAL",processing:"MEAN_CENTER",
   measurementId:"SYN-AREAL-REPLAY",methodReviewId:null,
   reportedMeanAbsolute:1.5,reportedRms:Math.sqrt(3),absoluteTolerance:1e-10
  };
  const arealRecorded=await request(arealReplayRoot,{method:"POST",body:JSON.stringify(arealInput)});
  assert.equal(arealRecorded.response.status,201,JSON.stringify(arealRecorded.body));
  assert.equal(arealRecorded.body.result.meanAbsolute,1.5);
  assert.ok(Math.abs(arealRecorded.body.result.rms-Math.sqrt(3))<1e-10);
  assert.equal(arealRecorded.body.result.grid.x,2);
  assert.equal(arealRecorded.body.result.grid.y,2);
  const arealPlane=await request(arealReplayRoot,{method:"POST",body:JSON.stringify({
   ...arealInput,expectedRevision:arealRecorded.body.revision,
   processing:"LEAST_SQUARES",reportedMeanAbsolute:null,reportedRms:null
  })});
  assert.equal(arealPlane.response.status,201,JSON.stringify(arealPlane.body));
  assert.ok(Math.abs(arealPlane.body.result.rms-1)<1e-10);
  const rawReplayHistory=await request("/api/audits/"+encodeURIComponent(smapId)+"/events");
  assert.ok(rawReplayHistory.body.events.some(e=>e.action==="MEASUREMENT_DATA_REPLAYED"));
  const immutableReplay=new IntegrityPrismaClient();
  try{
   await assert.rejects(immutableReplay.measurementReplay.update({where:{id:firstReplay.body.id},
    data:{sourceSha256:"f".repeat(64)}}),/history is append-only|constraint|P2004/i);
   await assert.rejects(immutableReplay.measurementReplay.delete({where:{id:firstReplay.body.id}}),
    /history is append-only|constraint|P2004/i);
  }finally{await immutableReplay.$disconnect()}
  const unsupportedReplay=await request("/api/audits/"+encodeURIComponent(guidedId)+"/data-replay");
  assert.equal(unsupportedReplay.response.status,409);

  // v4.4 independent analysis-workflow assurance: original report custody,
  // vendor-neutral transcribed processing history, documented gaps, human
  // review, source/context staleness and append-only database protection.
  const workflowRoot="/api/audits/"+encodeURIComponent(smapId)+"/workflow-assurance";
  const workflowInitial=await request(workflowRoot);
  assert.equal(workflowInitial.response.status,200,JSON.stringify(workflowInitial.body));
  assert.equal(workflowInitial.response.headers.get("cache-control"),"private, no-store");
  assert.equal(workflowInitial.body.mode,"PROFILE");
  assert.equal(workflowInitial.body.reviews.length,0);
  assert.equal(workflowInitial.body.workflowAreas.length,10);
  assert.equal(workflowInitial.body.version,"WAP-2026.1");
  const reportText="SYNTHETIC EXTERNAL ANALYSIS REPORT — NOT A VENDOR EXPORT\\n"+
   "Page 1: profile specification and parameter identified.\\n"+
   "Page 2: three surface locations measured; traverse orientation and length omitted.\\n"+
   "Page 3: form removal was reported but settings were not included.\\n"+
   "Page 4: a profile parameter was reported as 0.42 micrometres.\\n";
  const workflowManifest={
   schemaVersion:"WAP-2026.1",sourceApplication:"Synthetic MountainsMap report transcription",
   applicationVersion:"Operator to verify",captureBasis:"REPORT_TRANSCRIPTION",
   mode:"PROFILE",measurementId:"SYN-WORKFLOW-2027-01",reportIdentifier:"SYN-REPORT-2027-01",
   steps:[
    {id:"wf-1",kind:"SPECIFICATION",sequence:1,description:"Profile specification selected",
     settings:{parameter:"Ra",drawing:"SYN-2027 Rev A"},locator:"Synthetic report p. 1"},
    {id:"wf-2",kind:"ACQUISITION",sequence:2,description:"Three measurement positions reported",
     settings:{locations:"3"},locator:"Synthetic report p. 2"},
    {id:"wf-3",kind:"FORM_REMOVAL",sequence:3,description:"Form removal claimed without settings",
     settings:{},locator:"Synthetic report p. 3"},
    {id:"wf-4",kind:"PARAMETERS",sequence:4,description:"Parameter table in original report",
     settings:{unit:"µm"},locator:"Synthetic report p. 4"}
   ],reportedResults:[{symbol:"Ra",value:"0.42",unit:"µm",locator:"Synthetic report p. 4"}]
  };
  async function uploadWorkflowSource(auditId,name,contents,code){
   const form=new FormData();
   form.append("requirementCode",code);
   form.append("file",new Blob([Buffer.from(contents,"utf8")],{type:"text/plain"}),name);
   const response=await fetch(base+"/api/audits/"+encodeURIComponent(auditId)+"/assets",{
    method:"POST",headers:{Cookie:sessionCookie,Origin:base},body:form,signal:AbortSignal.timeout(20000)});
   const body=await response.json();
   assert.equal(response.status,201,JSON.stringify(body));return body.asset;
  }
  const workflowSourceReport=await uploadWorkflowSource(smapId,
   "synthetic-external-workflow-report.txt",reportText,firstSuff.code);
  const workflowManifestAsset=await uploadWorkflowSource(smapId,
   "synthetic-workflow-manifest.txt",JSON.stringify(workflowManifest),firstSuff.code);
  const workflowQuery="?manifestAssetId="+encodeURIComponent(workflowManifestAsset.id)+
   "&reportAssetId="+encodeURIComponent(workflowSourceReport.id);
  const inspectedWorkflow=await request(workflowRoot+workflowQuery);
  assert.equal(inspectedWorkflow.response.status,200,JSON.stringify(inspectedWorkflow.body));
  assert.ok(inspectedWorkflow.body.preview);
  assert.equal(inspectedWorkflow.body.preview.manifest.measurementId,"SYN-WORKFLOW-2027-01");
  assert.equal(inspectedWorkflow.body.preview.assessment.metrics.areas,10);
  assert.equal(inspectedWorkflow.body.preview.assessment.metrics.documentedLeads,3);
  assert.equal(inspectedWorkflow.body.preview.assessment.metrics.partial,1);
  assert.equal(inspectedWorkflow.body.preview.assessment.metrics.notDescribed,6);
  assert.equal(inspectedWorkflow.body.preview.assessment.rows.find(r=>r.kind==="FILTERING").status,"NOT_DESCRIBED");
  assert.equal(inspectedWorkflow.body.preview.assessment.rows.find(r=>r.kind==="FORM_REMOVAL").status,"PARTIAL_DESCRIPTION");
  assert.ok(inspectedWorkflow.body.preview.assessment.rows.find(r=>r.kind==="FORM_REMOVAL").prompt.includes("settings"));
  assert.equal(inspectedWorkflow.body.preview.assessment.metrics.reportedParameters,1);
  assert.equal(inspectedWorkflow.body.manifestCandidates.find(x=>x.id===workflowManifestAsset.id).suitable,true);
  const workflowRequest={
   expectedRevision:inspectedWorkflow.body.audit.revision,
   manifestAssetId:workflowManifestAsset.id,reportAssetId:workflowSourceReport.id,
   manifestSha256:inspectedWorkflow.body.preview.manifestSha256,
   reportSha256:inspectedWorkflow.body.preview.reportSha256,
   sourceDigest:inspectedWorkflow.body.preview.sourceDigest,
   disposition:"NEEDS_CLARIFICATION",
   reviewerRationale:"The original analysis report does not disclose filtering choices, form removal settings, or sampling direction. Follow up before relying on the reported parameter.",
   investigationNotes:"I checked synthetic report pages 1 through 4 against the transcribed workflow and verified that source locators refer to the displayed report.",
   concernKinds:["FILTERING","FORM_REMOVAL","SAMPLING"]
  };
  const alteredSourceHash=await request(workflowRoot,{method:"POST",body:JSON.stringify({
    ...workflowRequest,manifestSha256:"f".repeat(64)
  })});
  assert.equal(alteredSourceHash.response.status,409);
  const unsupportedWorkflow=await request("/api/audits/"+encodeURIComponent(guidedId)+"/workflow-assurance");
  assert.equal(unsupportedWorkflow.response.status,409);
  const wrongDisposition=await request(workflowRoot,{method:"POST",body:JSON.stringify({
   ...workflowRequest,disposition:"REVIEWED_WITH_LIMITATIONS"
  })});
  assert.equal(wrongDisposition.response.status,400);
  const recordedWorkflow=await request(workflowRoot,{method:"POST",body:JSON.stringify(workflowRequest)});
  assert.equal(recordedWorkflow.response.status,201,JSON.stringify(recordedWorkflow.body));
  assert.equal(recordedWorkflow.body.revision,workflowRequest.expectedRevision+1);
  const conflictWorkflow=await request(workflowRoot,{method:"POST",body:JSON.stringify(workflowRequest)});
  assert.equal(conflictWorkflow.response.status,409);
  const afterWorkflow=await request(workflowRoot+workflowQuery);
  assert.equal(afterWorkflow.body.reviews.length,1);
  assert.equal(afterWorkflow.body.reviews[0].stale,false,JSON.stringify(afterWorkflow.body.reviews[0]));
  assert.deepEqual(afterWorkflow.body.reviews[0].concernKinds,workflowRequest.concernKinds);
  const workflowSuff=await request(suffRoot);
  assert.equal(workflowSuff.body.metrics.workflowReviews,1);
  assert.equal(workflowSuff.body.metrics.workflowReviewCurrent,true);
  assert.equal(workflowSuff.body.metrics.workflowNeedsClarification,true);
  assert.equal(workflowSuff.body.metrics.verified,0,"Workflow review cannot certify a SMAP requirement");
  const workflowReport=await request("/api/audits/"+encodeURIComponent(smapId)+"/report");
  assert.equal(workflowReport.response.status,200,JSON.stringify(workflowReport.body));
  assert.equal(workflowReport.body.report.workflowAssurance.recordedReviews,1);
  assert.equal(workflowReport.body.report.workflowAssurance.unresolvedTechnicalQuestions,true);
  // v4.5 contextual, source-bound technical interview — question grounding,
  // immutable human response, revision conflict, staleness and authorization.
  const interviewRoot="/api/audits/"+encodeURIComponent(smapId)+"/technical-interview";
  const interviewInitial=await request(interviewRoot);
  assert.equal(interviewInitial.response.status,200,JSON.stringify(interviewInitial.body));
  assert.equal(interviewInitial.body.questions.length,10);
  assert.equal(interviewInitial.body.metrics.unresolved,10);
  assert.ok(interviewInitial.body.questions.some(q=>q.kind==="FILTERING"&&q.priority==="HIGH"));
  const filterQuestion=interviewInitial.body.questions.find(q=>q.kind==="FILTERING");
  assert.equal(filterQuestion.status,"NOT_DESCRIBED");
  assert.deepEqual(filterQuestion.observed,[]);
  assert.equal(interviewInitial.body.currentWorkflow.id,recordedWorkflow.body.id);
  const interviewRequest={expectedRevision:interviewInitial.body.audit.revision,
   workflowReviewId:recordedWorkflow.body.id,
   sourceDigest:interviewInitial.body.currentWorkflow.sourceDigest,
   questionId:filterQuestion.id,disposition:"ANSWERED",
   response:"The technical operator reviewed a synthetic filter worksheet, without any real measurement verification.",
   verificationBasis:"Synthetic source review performed solely to exercise the software integration.",
   sourceLocator:"Synthetic report p. 4"};
  assert.equal((await request(interviewRoot,{method:"POST",body:JSON.stringify({
   ...interviewRequest,sourceDigest:"f".repeat(64)
  })})).response.status,409);
  assert.equal((await request(interviewRoot,{method:"POST",body:JSON.stringify({
   ...interviewRequest,questionId:"a".repeat(64)
  })})).response.status,409);
  assert.equal((await request(interviewRoot,{method:"POST",body:JSON.stringify({
   ...interviewRequest,sourceLocator:undefined
  })})).response.status,400);
  const savedInterview=await request(interviewRoot,{method:"POST",body:JSON.stringify(interviewRequest)});
  assert.equal(savedInterview.response.status,201,JSON.stringify(savedInterview.body));
  const interviewAfter=await request(interviewRoot);
  assert.equal(interviewAfter.body.metrics.resolved,1);
  assert.equal(interviewAfter.body.metrics.unresolved,9);
  assert.equal(interviewAfter.body.answers[0].actor.length>0,true);
  assert.equal(interviewAfter.body.answers[0].stale,false);
  assert.equal((await request(interviewRoot,{method:"POST",body:JSON.stringify(interviewRequest)})).response.status,409);
  const interviewDb=new IntegrityPrismaClient();
  try{
   await assert.rejects(interviewDb.technicalInterviewAnswer.update({where:{id:savedInterview.body.id},
    data:{response:"Modified without consent"}}),/immutable|constraint|P2004/i);
   await assert.rejects(interviewDb.technicalInterviewAnswer.delete({where:{id:savedInterview.body.id}}),
    /immutable|constraint|P2004/i);
  }finally{await interviewDb.$disconnect()}
  const interviewHistory=await request("/api/audits/"+encodeURIComponent(smapId)+"/events");
  assert.ok(interviewHistory.body.events.some(e=>e.action==="SMAP_TECHNICAL_INTERVIEW_RESPONSE"));
  // v4.6: explicitly investigated gap -> finding/action -> evidence -> independent acceptance.
  const improvementRoot="/api/audits/"+encodeURIComponent(smapId)+"/technical-improvement";
  const improvementInitial=await request(improvementRoot);
  assert.equal(improvementInitial.response.status,200,JSON.stringify(improvementInitial.body));
  assert.equal(improvementInitial.body.metrics.plans,0);
  assert.equal(improvementInitial.body.candidates.length,0);
  const gap=interviewInitial.body.questions.find(q=>q.kind==="FORM_REMOVAL");
  const gapAnswer=await request(interviewRoot,{method:"POST",body:JSON.stringify({...interviewRequest,
   expectedRevision:interviewAfter.body.audit.revision,questionId:gap.id,disposition:"EVIDENCE_REQUESTED"})});
  assert.equal(gapAnswer.response.status,201,JSON.stringify(gapAnswer.body));
  const improvementBoard=await request(improvementRoot);
  const improvementCandidate=improvementBoard.body.candidates.find(c=>c.answer.id===gapAnswer.body.id);
  assert.ok(improvementCandidate&&improvementCandidate.requirements.length);
  const planInput={expectedRevision:improvementBoard.body.audit.revision,questionId:gap.id,answerId:gapAnswer.body.id,
   sourceDigest:gap.sourceDigest,requirementCode:improvementCandidate.requirements[0].code,title:"Synthetic processing rationale gap",
   findingDescription:"The synthetic source omits the technical justification for the processing choice.",
   severity:"MEDIUM",rationale:"Human reviewer identified a documentation improvement opportunity after inspecting the synthetic record.",
   action:"Document processing settings and independently review supporting evidence.",owner:"Synthetic engineer",dueDate:null};
  assert.equal((await request(improvementRoot,{method:"POST",body:JSON.stringify({...planInput,requirementCode:"NOT-A-REAL-REQUIREMENT"})})).response.status,409);
  const plan=await request(improvementRoot,{method:"POST",body:JSON.stringify(planInput)});
  assert.equal(plan.response.status,201,JSON.stringify(plan.body));
  assert.equal((await request(improvementRoot,{method:"POST",body:JSON.stringify(planInput)})).response.status,409);
  const planBoard=await request(improvementRoot);
  assert.equal(planBoard.body.metrics.unresolved,1);
  assert.equal(planBoard.body.rows[0].state,"ACTION_OPEN");
  assert.equal(planBoard.body.rows[0].sourceTrail.question.id,gap.id);
  assert.equal(planBoard.body.rows[0].sourceTrail.answer.id,gapAnswer.body.id);
  const improvementReport=await request("/api/audits/"+encodeURIComponent(smapId)+"/report");
  assert.equal(improvementReport.body.report.technicalImprovement.plans.length,1);
  assert.ok(improvementReport.body.report.readiness.blockers.some(x=>x.includes("requires current independent closure acceptance")));
  const closureFile=await uploadWorkflowSource(smapId,"synthetic-closure-evidence.txt",
   "Synthetic closure record: processing rationale and independent evidence demonstration only.",planInput.requirementCode);
  const findingPath="/api/audits/"+encodeURIComponent(smapId)+"/findings/"+encodeURIComponent(plan.body.findingId);
  const improvementActionPath=findingPath+"/actions/"+encodeURIComponent(plan.body.actionId);
  const actionVerified=await request(improvementActionPath,{method:"PATCH",body:JSON.stringify({
   status:"VERIFIED",closureEvidence:closureFile.id,verifiedBy:"Synthetic action verifier"})});
  assert.equal(actionVerified.response.status,200,JSON.stringify(actionVerified.body));
  const findingClosed=await request(findingPath,{method:"PATCH",body:JSON.stringify({status:"CLOSED"})});
  assert.equal(findingClosed.response.status,200,JSON.stringify(findingClosed.body));
  const readyPlan=await request(improvementRoot);
  const closureCandidate=readyPlan.body.rows[0].closureCandidates.find(c=>c.id===closureFile.id);
  assert.ok(closureCandidate);
  assert.equal(readyPlan.body.rows[0].state,"READY_FOR_REVIEW");
  const reviewInput={expectedRevision:readyPlan.body.audit.revision,planId:plan.body.planId,
   closureAssetId:closureFile.id,basisDigest:closureCandidate.basisDigest,disposition:"ACCEPTED",
   rationale:"Independent review of synthetic closure evidence only, not a real conformity conclusion."};
  assert.equal((await request(improvementRoot,{method:"PATCH",body:JSON.stringify(reviewInput)})).response.status,403);
  await signInAs("ci-reviewer");
  assert.equal((await request(improvementRoot,{method:"PATCH",body:JSON.stringify({...reviewInput,basisDigest:"f".repeat(64)})})).response.status,409);
  const acceptedPlan=await request(improvementRoot,{method:"PATCH",body:JSON.stringify(reviewInput)});
  assert.equal(acceptedPlan.response.status,201,JSON.stringify(acceptedPlan.body));
  sessionCookie=adminCookie;
  const acceptedBoard=await request(improvementRoot);
  assert.equal(acceptedBoard.body.metrics.accepted,1);
  assert.equal(acceptedBoard.body.rows[0].state,"ACCEPTED");
  const planDb=new IntegrityPrismaClient();
  try{
   await assert.rejects(planDb.technicalImprovementPlan.delete({where:{id:plan.body.planId}}),/immutable|constraint|P2004/i);
   await assert.rejects(planDb.technicalImprovementReview.update({where:{id:acceptedPlan.body.reviewId},data:{rationale:"Edited"}}),/immutable|constraint|P2004/i);
  }finally{await planDb.$disconnect()}
  // v5.2: current external review, resolved interview exclusion and accepted closure.
  {
   const engineeringUrl="/api/audits/"+encodeURIComponent(smapId)+"/orchestration";
   const engineeringView=await request(engineeringUrl);
   assert.equal(engineeringView.response.status,200,JSON.stringify(engineeringView.body));
   const eng=engineeringView.body.engineering;
   assert.equal(eng.version,"EIR-2026.1");
   assert.equal(eng.counts.requirements,engineeringView.body.rows.length);
   assert.equal(eng.counts.verified,engineeringView.body.rows.filter(r=>r.verified).length);
   assert.ok(eng.leads.some(l=>l.kind==="FILTER_CONTEXT"&&l.refs.some(r=>r.id===recordedWorkflow.body.id)));
   assert.ok(!eng.leads.some(l=>l.kind==="STALE_WORKFLOW"||l.kind==="IMPROVEMENT_CLOSURE"));
   assert.ok(eng.leads.every(l=>l.refs.length&&l.question&&l.phases.length));
  }
  const changedWorkflowStandard=await request(smapRoot,{method:"POST",body:JSON.stringify({
    expectedRevision:acceptedBoard.body.audit.revision,standardId:firstStd.id,
    designation:firstStd.designation,disposition:"APPLICABLE",
    governingDocument:"SYN customer specification revision B",
    rationale:"Qualified expert explicitly revised the synthetic governing publication applicability decision."
  })});
  assert.equal(changedWorkflowStandard.response.status,201,JSON.stringify(changedWorkflowStandard.body));
  const staleInterview=await request(interviewRoot);
  assert.ok(staleInterview.body.contextError);
  assert.equal(staleInterview.body.questions.length,0);
  const stalePlan=await request(improvementRoot);
  assert.equal(stalePlan.body.rows[0].state,"STALE_SOURCE");
  assert.equal(stalePlan.body.metrics.accepted,0);
  {
   const staleEngineering=await request("/api/audits/"+encodeURIComponent(smapId)+"/orchestration");
   assert.equal(staleEngineering.response.status,200,JSON.stringify(staleEngineering.body));
   const leads=staleEngineering.body.engineering.leads;
   assert.ok(leads.some(l=>l.kind==="STALE_WORKFLOW"&&l.refs.some(r=>r.id===recordedWorkflow.body.id)));
   assert.ok(leads.some(l=>l.kind==="IMPROVEMENT_CLOSURE"&&l.refs.some(r=>r.id===plan.body.planId)));
   assert.ok(!leads.some(l=>l.kind.startsWith("INTERVIEW_")||l.kind==="FILTER_CONTEXT"));
   const portfolio=await request("/api/operations");
   assert.equal(portfolio.response.status,200,JSON.stringify(portfolio.body));
   const register=portfolio.body.engineering;
   assert.ok(register.rows.length<=register.limit);
   const item=register.rows.find(r=>r.id===smapId);
   assert.ok(item?.available);
   assert.equal(item.total,staleEngineering.body.engineering.counts.requirements);
   assert.equal(item.verified,staleEngineering.body.engineering.counts.verified);
  }
  const staleWorkflow=await request(workflowRoot+workflowQuery);
  assert.equal(staleWorkflow.body.reviews[0].stale,true);
  assert.equal(staleWorkflow.body.preview.sourceDigest===workflowRequest.sourceDigest,false);
  const staleReviewInput=await request(workflowRoot,{method:"POST",body:JSON.stringify({
    ...workflowRequest,expectedRevision:staleWorkflow.body.audit.revision
  })});
  assert.equal(staleReviewInput.response.status,409);
  const staleWorkflowSuff=await request(suffRoot);
  assert.equal(staleWorkflowSuff.body.metrics.workflowReviewCurrent,false);
  const workflowDb=new IntegrityPrismaClient();
  try{
   await assert.rejects(workflowDb.workflowAssuranceReview.update({where:{id:recordedWorkflow.body.id},
    data:{actor:"silent-edit"}}),/history is append-only|constraint|P2004/i);
   await assert.rejects(workflowDb.workflowAssuranceReview.delete({where:{id:recordedWorkflow.body.id}}),
    /history is append-only|constraint|P2004/i);
  }finally{await workflowDb.$disconnect()}
  const workflowEvents=await request("/api/audits/"+encodeURIComponent(smapId)+"/events");
  assert.ok(workflowEvents.body.events.some(e=>e.action==="SMAP_WORKFLOW_ASSURANCE_REVIEWED"));
  // v5.1: independent synthetic areal audit, immutable narrative and exact-source drafts.
  {
   const orchestrationAuditId=smapArealProject.body.auditIds[0];
   const orchestrationRoot="/api/audits/"+encodeURIComponent(orchestrationAuditId)+"/orchestration";
   const initialGuide=await request(orchestrationRoot);
   assert.equal(initialGuide.response.status,200,JSON.stringify(initialGuide.body));
   assert.equal(initialGuide.body.version,"IAO-2026.1");
   assert.equal(initialGuide.body.metrics.mapped,0);
   assert.equal(initialGuide.body.turns.length,0);
   assert.equal(initialGuide.body.engineering.counts.assessed,0);
   assert.equal(initialGuide.body.engineering.counts.verified,0);
   assert.equal(initialGuide.body.engineering.leads.length,0);
   const target=initialGuide.body.rows.find(r=>r.phase==="P04");
   assert.ok(target);
   const narrative={kind:"NARRATIVE",expectedRevision:initialGuide.body.audit.revision,requirementCode:target.code,
    text:"Calibration certificate was missing from the synthetic instrument record. No actual measurement was performed."};
   assert.equal((await request(orchestrationRoot,{method:"POST",body:JSON.stringify({...narrative,requirementCode:"NOT-A-REAL-CODE"})})).response.status,400);
   const narrativeSaved=await request(orchestrationRoot,{method:"POST",body:JSON.stringify(narrative)});
   assert.equal(narrativeSaved.response.status,201,JSON.stringify(narrativeSaved.body));
   assert.equal((await request(orchestrationRoot,{method:"POST",body:JSON.stringify(narrative)})).response.status,409);
   // v5.3: preview is local, explicit consent and source binding precede any provider call.
   {
    const aiRoot="/api/audits/"+encodeURIComponent(orchestrationAuditId)+"/technical-assistant";
    const preview=await request(aiRoot);
    assert.equal(preview.response.status,200,JSON.stringify(preview.body));
    assert.equal(preview.body.enabled,false);
    assert.equal(preview.body.canAnalyze,true);
    const source=preview.body.sources.find(s=>s.id==="note:"+narrativeSaved.body.turnId);
    assert.ok(source);
    assert.equal(source.text,narrative.text);
    assert.match(source.sha256,/^[a-f0-9]{64}$/);
    const analysis={expectedRevision:preview.body.revision,requirementCodes:[target.code],sourceIds:[source.id],expectedBasis:{[source.id]:source.sha256},allowExternal:true};
    const post=payload=>request(aiRoot,{method:"POST",body:JSON.stringify(payload)});
    assert.equal((await post({...analysis,allowExternal:false})).response.status,403);
    assert.equal((await post({...analysis,expectedRevision:analysis.expectedRevision-1})).response.status,409);
    assert.equal((await post({...analysis,sourceIds:["note:unknown"]})).response.status,400);
    assert.equal((await post({...analysis,requirementCodes:["INVALID"]})).response.status,400);
    assert.equal((await post({...analysis,expectedBasis:{[source.id]:"f".repeat(64)}})).response.status,409);
    assert.equal((await post(analysis)).response.status,503);
    assert.equal((await request(aiRoot)).body.revision,preview.body.revision);
    await signInAs("ci-reviewer");
    assert.equal((await request(aiRoot)).body.canAnalyze,false);
    assert.equal((await post(analysis)).response.status,403);
    sessionCookie=adminCookie;
   }
   const mappedGuide=await request(orchestrationRoot);
   const mapped=mappedGuide.body.rows.find(r=>r.code===target.code);
   assert.ok(mapped.draftEligible);
   assert.equal(mapped.suggestion.turnId,narrativeSaved.body.turnId);
   assert.ok(narrative.text.includes(mapped.suggestion.excerpt));
   assert.ok(["possible_gap","documentation_gap","possible_exception"].includes(mapped.coverage));
   assert.ok(mappedGuide.body.queue.some(q=>q.code===target.code));
   const draftInput={kind:"ACCEPT_DRAFT",expectedRevision:mappedGuide.body.audit.revision,requirementCode:target.code,
    sourceTurnId:mapped.suggestion.turnId,suggestionDigest:mapped.suggestion.digest};
   assert.equal((await request(orchestrationRoot,{method:"POST",body:JSON.stringify({...draftInput,suggestionDigest:"f".repeat(64)})})).response.status,409);
   const acceptedDraft=await request(orchestrationRoot,{method:"POST",body:JSON.stringify(draftInput)});
   assert.equal(acceptedDraft.response.status,201,JSON.stringify(acceptedDraft.body));
   const updatedGuide=await request(orchestrationRoot);
   assert.equal(updatedGuide.body.rows.find(r=>r.code===target.code).draftEligible,false);
   assert.equal((await request(orchestrationRoot,{method:"POST",body:JSON.stringify({...draftInput,expectedRevision:updatedGuide.body.audit.revision})})).response.status,409);
   const executionView=await request("/api/audits/"+encodeURIComponent(orchestrationAuditId)+"/execution");
   const savedDraft=executionView.body.items.find(i=>i.code===target.code);
   assert.equal(savedDraft.answer,"Not assessed");
   assert.ok(savedDraft.comment.includes(mapped.suggestion.excerpt));
   assert.ok(savedDraft.comment.includes(narrativeSaved.body.turnId));
   assert.equal(savedDraft.reference,"");
   assert.equal(savedDraft.findings.length,0);
   assert.equal(savedDraft.technicalVerified,false);
   const legacyGuide=await request("/api/audits/"+encodeURIComponent(orchestrationAuditId)+"/procedure/dialogue");
   assert.equal(legacyGuide.body.turns[0].id,narrativeSaved.body.turnId);
   // The viewer fixture was intentionally disabled by an earlier security test.
   // Use the active independent reviewer to exercise read-only API permissions.
   await signInAs("ci-reviewer");
   assert.equal((await request(orchestrationRoot)).response.status,200);
   assert.equal((await request(orchestrationRoot,{method:"POST",body:JSON.stringify({...narrative,expectedRevision:updatedGuide.body.audit.revision})})).response.status,403);
   sessionCookie=adminCookie;
   const guideDb=new IntegrityPrismaClient();
   try{
    await assert.rejects(guideDb.procedureDialogueTurn.update({where:{id:narrativeSaved.body.turnId},data:{text:"Silent edit"}}),/immutable|append-only|constraint|P2004/i);
   }finally{await guideDb.$disconnect()}
  }
  const logout=await request("/api/auth/logout",{method:"POST",body:"{}"});
  assert.equal(logout.response.status,200);
  sessionCookie="";
  assert.equal((await request("/api/audits")).response.status,401);
  assert.equal((await request("/api/clients")).response.status,401);
  assert.equal((await request("/api/equipment")).response.status,401);
  assert.equal((await request("/api/templates")).response.status,401);
  assert.equal((await request("/api/projects")).response.status,401);
  assert.equal((await request("/api/methodologies")).response.status,401);
  assert.equal((await request("/api/audits/"+encodeURIComponent(smapArealProject.body.auditIds[0])+"/technical-assistant")).response.status,401);
  assert.equal((await request("/api/audits/"+encodeURIComponent(smapArealProject.body.auditIds[0])+"/orchestration")).response.status,401);
  assert.equal((await request(guidedRoot)).response.status,401);
  assert.equal((await request(procedureRoot+"/analyze",{method:"POST",body:"{}"})).response.status,401);
  assert.equal((await request(conversationRoot)).response.status,401);
  assert.equal((await request(sourceRoot)).response.status,401);
  assert.equal((await request(smapRoot)).response.status,401);
  assert.equal((await request(suffRoot)).response.status,401);
  assert.equal((await request(methodRoot)).response.status,401);
  assert.equal((await request(replayRoot)).response.status,401);
  assert.equal((await request(replayRoot,{method:"POST",body:"{}"})).response.status,401);
  assert.equal((await request(improvementRoot)).response.status,401);
  assert.equal((await request(improvementRoot,{method:"POST",body:"{}"})).response.status,401);
  assert.equal((await request(workflowRoot)).response.status,401);
  assert.equal((await request(interviewRoot)).response.status,401);
  assert.equal((await request(interviewRoot,{method:"POST",body:"{}"})).response.status,401);
  assert.equal((await request(workflowRoot,{method:"POST",body:"{}"})).response.status,401);
  assert.equal((await request(methodRoot,{method:"POST",body:"{}"})).response.status,401);
  assert.equal((await request(suffRoot,{method:"POST",body:"{}"})).response.status,401);
  assert.equal((await request(smapRoot,{method:"POST",body:"{}"})).response.status,401);
  assert.equal((await request(sourceRoot,{method:"POST",body:"{}"})).response.status,401);
  assert.equal((await request(conversationRoot,{method:"POST",body:"{}"})).response.status,401);
  assert.equal((await request(procedureRoot+"/apply",{method:"POST",body:"{}"})).response.status,401);
  assert.equal((await request(guidedRoot+"/step",{method:"POST",body:"{}"})).response.status,401);
  assert.equal((await request("/api/methodologies/apply",{method:"POST",body:"{}"})).response.status,401);
  assert.equal((await request("/api/audits/"+encodeURIComponent(engagementId)+"/findings")).response.status,401);
  assert.equal((await request("/api/audits/"+encodeURIComponent(engagementId)+"/evidence")).response.status,401);
  assert.equal((await request("/api/audits/"+encodeURIComponent(engagementId)+"/report")).response.status,401);
  assert.equal((await request("/api/operations")).response.status,401);
  assert.equal((await request("/api/operations/export?type=audits")).response.status,401);
  assert.equal((await request("/api/operations/management")).response.status,401);
  assert.equal((await request("/api/operations/management/export?format=json")).response.status,401);
  assert.equal((await request(assetRoot)).response.status,401);
  assert.equal((await request("/api/audits/"+encodeURIComponent(engagementId)+"/dossier")).response.status,401);
  assert.equal((await request(reviewRoot)).response.status,401);
  assert.equal((await request("/api/operators")).response.status,401);
  assert.equal((await request("/api/security/events")).response.status,401);
  assert.equal((await request("/api/security/incidents")).response.status,401);
  assert.equal((await request("/api/delivery")).response.status,401);
  assert.equal((await request("/api/engagements")).response.status,401);
  assert.equal((await request(lifecyclePath)).response.status,401);
  assert.equal((await request(packPath)).response.status,401);
  assert.equal((await request(packPath+"?format=package")).response.status,401);
  assert.equal((await request(lifecyclePath,{method:"PATCH",body:"{}"})).response.status,401);
  assert.equal((await request("/api/delivery/schedule",{method:"PATCH",body:"{}"})).response.status,401);
  console.log("PASS: authentication, origin validation, database persistence, audit history and logout.");
} finally {
  child.kill("SIGTERM");
  await delay(500);
  if (child.exitCode === null) child.kill("SIGKILL");
}
