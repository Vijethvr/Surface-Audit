# Surface Audit — Milestone & Project Continuity Log

**Last updated:** 2026-12-02 (v4.5 feature branch)  
**Repository:** [Vijethvr/Surface-Audit](https://github.com/Vijethvr/Surface-Audit)  
**Product:** Private, local-development Next.js / React / Prisma / PostgreSQL prototype for **intelligent surface-metrology audit and measurement assurance**.  
**Merge policy:** The assistant implements on a feature branch, opens a PR, validates the exact head with GitHub Actions, and **never merges**. The user reviews and merges.

> **START HERE IN A NEW CHAT:** Read this file plus [PROJECT_HANDOFF.md](PROJECT_HANDOFF.md) and current `main` branch files, inspect outstanding GitHub PRs and their checks, then continue the next significant milestone. Do not rely on a chat summary as a replacement for live repository state.

## Strategic product decision — 2026-12-02

**Do not turn Surface Audit into another MountainsMap.** MountainsMap / Digital Surf and instrument software are the primary analysis engines. Surface Audit should act as an **independent technical assurance layer** that reviews the measurement process, the choices made in analysis software, the governing standards, the evidence available, and whether a defensible decision can be supported. It must not pretend to reimplement advanced profile/areal analysis, automatically certify conformity, or interpret full copyrighted standards without appropriate access.

### Intended system boundary

1. **Upstream:** MountainsMap and other instrument/analysis software produce surface data, processing workflows, reports, parameter tables, diagrams, settings and original instrument records.
2. **Surface Audit:** User selects governing specifications and contract/standards editions, captures original documents with SHA-256, transcribes or eventually imports the workflow with exact source locators, audits processing choices and gaps, asks contextual questions, and records human technical reviews, findings and corrective actions.
3. **Downstream:** Source-linked, reviewer-controlled assurance report that separates *described*, *documented*, *reviewed*, *verified*, *unsupported*, *stale* and *not applicable*. No accredited certificate or automatic conformance.

### v4.4 concrete implementation boundary

The current v4.4 prototype **does not parse proprietary MountainsMap project formats or PDF technical contents**. Digital Surf publicly documents analysis workflows and exports (PDF, Word/Excel depending on version/edition). That justifies a vendor-neutral, report-based interoperability approach, **not** a claim of working direct integration. Operator-controlled manifest = explicit transcription or separately evidenced structured export; it is not proof of authenticity, completeness or correct processing.

## Verified milestone history (as of 2026-12-02)

| Version | GitHub PR | Repo status verified | Principal capability |
|---|---|---|---|
| v3.7 | [#34](https://github.com/Vijethvr/Surface-Audit/pull/34) | MERGED | Conversational procedure copilot, immutable source turns, requirement-linked gap prompts |
| v3.8 | [#35](https://github.com/Vijethvr/Surface-Audit/pull/35) | MERGED | Evidence Intelligence, linked original files, TXT matching, possible discrepancy prompts and human relevance reviews |
| v4.0 | [#36](https://github.com/Vijethvr/Surface-Audit/pull/36) | MERGED | SMAP-2026.1 ten-phase audit; profile/areal variants; original criteria, evidence expectations, standards applicability |
| v4.1 | [#37](https://github.com/Vijethvr/Surface-Audit/pull/37) | MERGED | Technical Evidence Sufficiency; source-bound human verification and report-readiness safeguards |
| v4.2 | [#38](https://github.com/Vijethvr/Surface-Audit/pull/38) | MERGED | Method Studio with four instrument-family review packages and constrained uncertainty worksheet |
| v4.3 | [#39](https://github.com/Vijethvr/Surface-Audit/pull/39) | **OPEN / NOT MERGED** | Small bounded numerical-data replay research prototype; optional and strategically deprioritized |
| v4.4 | [#40](https://github.com/Vijethvr/Surface-Audit/pull/40) | **OPEN / NOT MERGED** — verify latest CI before merge | Analysis Workflow Assurance — external workflow source review; vendor-neutral evidence map, gap questions and immutable conclusions |

**Important:** #39 remains open and is *not part of `main`*. GitHub metadata can expose a `merge_commit_sha` even when `merged=false`: use the explicit merged flag and the current `main` tree, not the populated SHA, to determine whether a feature is merged. v4.4 is branched directly from current `main`, with no dependency on #39. Decide later whether to close #39 as superseded, preserve it as research, or selectively cherry-pick its pure test utilities; **do not merge it as a prerequisite to v4.4**.

## v4.4 — Analysis Workflow Assurance Protocol (WAP-2026.1)

**Goal:** Challenge an external analysis workflow without recreating the external processing engine. The workflow is not an ISO publication: its ten areas are our original audit prompt framework, mapped to applicable SMAP phases.

**Core artifacts:**
- `src/lib/workflow-assurance.ts`: strict vendor-neutral UTF-8 JSON-manifest schema (a TXT vault source), bounded ordered steps, report locators, settings, transcribed results, source-basis SHA-256 and ten-area gap projections. Explicit "NOT_DESCRIBED", "PARTIAL_DESCRIPTION", "DOCUMENTED_LEAD" **as evidence leads, not conformity verdicts**.
- `src/lib/workflow-assurance-state.ts`: current provenance/reviewer status shared by technical sufficiency and reports. Source hashes, current standards applicability decisions and most recent method-review context can invalidate a previously recorded review.
- `src/app/api/audits/[id]/workflow-assurance/route.ts`: local/authenticated GET and POST, separate original report source from TXT manifest source, source preview with exact digest, optimistic audit revision claim, sealed-audit guard and append-only operator review.
- `src/app/audits/[id]/workflow-assurance/page.tsx`: vendor-neutral full review experience, original report and manifest upload, synthetic onboarding example, source/step locator inspection, ten-area gaps, concern flags, mandatory technical investigation and immutable review history.
- `prisma/schema.prisma` and migration `20261202130000_workflow_assurance`: `WorkflowAssuranceReview` immutable rows plus database UPDATE/DELETE prevention.
- `src/lib/technical-sufficiency.ts`: current external workflow review participates in source-provenance of selected SMAP technical phases, never self-issues VERIFIED status.
- `src/lib/audit-report.ts`: workflow-assurance summary; an *existing unresolved or stale external workflow review* blocks positive P06/P08 processing/conformity closure. No external-workflow review required when none is applicable; other SMAP readiness rules continue.

**Source model:** Original PDF or TXT analysis report is stored unchanged in the existing evidence vault and remains downloadable. A **separate** small UTF-8 JSON workflow manifest is stored as TXT, with original analysis-step IDs/sequence/kind/description/settings/source page or workflow locator. Capture basis is `OPERATOR_TRANSCRIPTION`, `REPORT_TRANSCRIPTION`, or `STRUCTURED_EXPORT` (an operator-asserted origin, not validated vendor support). There is no PDF extraction in v4.4. No unlicensed ISO text is copied, no vendor API calls, no external AI by default.

**Ten workflow review areas:** specification intent; acquisition; instrument configuration; calibration; sampling; form removal; filtering; parameter calculation; uncertainty; conformity decision. These produce follow-up questions if material is missing rather than automatically raising nonconformities.

**Review dispositions:** NEEDS_CLARIFICATION, TECHNICAL_EXCEPTION, REVIEWED_WITH_LIMITATIONS, supported by source-bound rationale and explicit open concerns. New assessments append new records. Updated governing standards or linked-method context can stale prior reviews.

**Tests implemented:** The real PostgreSQL integration suite uploads a synthetic external report plus separate workflow manifest, inspect missing settings and omitted filters, create an immutable reviewer record, reject wrong hashes and stale writes, verify standards-change staleness and unauthenticated denial. Both CI gates passed on the implementation head prior to this documentation update; **check both again on the final PR head** before merging. The assistant must mark the PR ready only after the final-head gates pass, and the user alone merges.

## SMAP — the underlying metrology audit methodology

SMAP-2026.1 is an **original consultant-designed protocol** informed by published standards, not an ISO-endorsed standard or a validated interpretation of their normative clauses. Frozen profile/areal audits contain ten stages: P01 measurement intent and specifications; P02 controlled procedure; P03 instrument suitability; P04 calibration/traceability; P05 execution and sampling; P06 processing; P07 uncertainty; P08 conformity; P09 findings/CAPA; P10 independent review/reporting.

Reference catalog in `src/lib/smap.ts`: ISO 19011, ISO 10012, ISO/IEC 17025, ISO 21920 profile, ISO 25178 areal, ISO 14253-1 and JCGM 100/200/106. The specialist must document which publication and edition applies under the actual drawing/contract; merely listing a standard does not create normative applicability. The company must validate criterion-to-clause mappings with a competent metrologist and licensed texts before external compliance claims.

## Other repositories and deployment boundaries

The user has a separate **public portfolio website** in `Vijethvr/vijethreddy-website` at `https://vijethreddy.com/` with public conceptual teasers for Surface Audit and SURF-AI. The portfolio pages do **not** expose or connect to the private Surface Audit prototype. Never add real audit data, externally accessible APIs or customer records to the public website in a milestone unless explicitly authorized.

## Technical stack and local run

- Next.js 15, React 19, Prisma 6 and PostgreSQL 16; Node.js 22.
- Local development only: `SURFACE_AUDIT_ENABLE_LOCAL_API=true` and loopback binding enforced. Existing auth, roles, origin controls, audit revision guards, append-only PostgreSQL triggers, report snapshots and recovery checks must be preserved.
- Windows (example from this project's prior setup):
  ```bat
  set "PATH=C:\Users\vijred\Desktop\Vijeth\website\node-v22.23.5-win-x64\node-v22.23.5-win-x64;%PATH%"
  cd /d C:\Users\vijred\Desktop\Vijeth\website\Surface-Audit
  git checkout main
  git pull origin main
  npm install
  npx prisma generate
  npx prisma migrate deploy
  npm run dev -- -p 3001 -H 127.0.0.1
  ```
  Local PostgreSQL and .env.local configuration remain prerequisites. Desktop shortcut may also launch the app; do not run two servers on the same port.
- Use `scripts/smoke-db.mjs`, GitHub Actions CI and existing migration/backup/recovery suite. Never run destructive database tests on client data.

## v4.5 — Contextual Technical Interview Engine (feature branch, pending validation and owner merge)

**Branch:** `feat/contextual-technical-interview-v4.5`, based on open v4.4 PR #40 at `b71c8539`. **Do not merge v4.5 into main before #40;** the v4.5 PR targets that feature branch to preserve dependency ordering.

- Deterministic `CTI-2026.1` question synthesis over the ten WAP areas with distinct original-source observations, explicit unverified hypotheses, method-specific questions (including filtering nesting indices and sampling), step IDs and report locators. Missing data is a prompt, not a finding.
- `/audits/[id]/technical-interview` question prioritization, source downloads, interview notes, structured human dispositions and immutable history.
- Local-only authenticated `GET/POST /api/audits/[id]/technical-interview` derived from the latest **current** WAP review, with strict question-ID and source-digest binding, revision-guarded transactions, and closed-audit restrictions. Answered questions require original-source locators; old responses remain visible as stale when context changes. No conformity approval or finding is created.
- Additive Prisma migration `20261202160000_contextual_interview` adds append-only `TechnicalInterviewAnswer` with SQL UPDATE/DELETE prevention; event history records metadata only.
- Future v4.6 can consume current interview dispositions to propose, but never silently create, human-approved corrective actions. No external model calls or machine parsing of PDFs.

**Validation:** GitHub Actions run `46884766271` succeeded with both **Dependencies, Prisma and Next.js** and **PostgreSQL persistence smoke test** on implementation commit `bf82837c`; final documentation-only commit must receive a fresh green run. PR [#41](https://github.com/Vijethvr/Surface-Audit/pull/41) targets PR #40's branch. Owner alone merges; all example data is synthetic and local only.

## Next substantive product milestones (planned, not implemented)

**v4.5:** In feature branch, awaiting CI and merge; see above.

**v4.6 — Technical Assurance Review and Improvement Plan:** Connect reviewer-accepted questions to structured findings, corrective actions, closure evidence, reviewer-independent acceptance and a defensible technical handoff. Export a transparent requirement→workflow step→original-source locator→auditor conclusion trail.

**v4.7+ — Carefully governed interoperability:** Explore narrowly scoped, local-only extraction of PDF reports and validated exporter adapters for documented vendor-neutral formats. Validate file parsing, source references and version compatibility. Do not reverse-engineer proprietary project formats by assumption or advertise unsupported native integration.

## New chat: recommended first user message

> Continue developing Surface Audit from `Vijethvr/Surface-Audit`. Read `MILESTONE_LOG.md`, `PROJECT_HANDOFF.md`, and the repository itself. **We pivoted away from replicating MountainsMap** toward standards-informed independent metrology workflow assurance. Check whether v4.4 PR on `feat/workflow-assurance-pivot-v4.4` is merged and verify final CI; PR #39 was an unmerged, optional numerical-replay research prototype. Work in large feature milestones, implement on a branch, run both CI gates on the final head, open a PR ready for review, **never merge (I merge)**. Maintain the project log, documentation, human technical-review boundary, and private local-only environment. Next target is v4.5 workflow-grounded technical interview intelligence unless the repository contains newer decisions.

**Operator format reference:** [docs/WORKFLOW_ASSURANCE_GUIDE.md](docs/WORKFLOW_ASSURANCE_GUIDE.md) documents exact source preparation, required fields, a synthetic example and the limits of automated extraction.
