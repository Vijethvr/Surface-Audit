# SURFACE Audit

Proprietary, service-first metrology assurance and consulting workspace. Independent of SURF-AI.

## v0.3 — PostgreSQL foundation

The existing dashboard and audit checklist remain available in **browser demo mode by default**.
v0.3 adds a Prisma/PostgreSQL schema, audit CRUD endpoints, and an explicitly enabled **local-development database mode**. It does not include authentication and **must not be deployed or used for actual customer data**.

### Requirements
- Node.js 22 (portable Windows Node.js is supported)
- A local PostgreSQL instance with a database and a least-privileged application account

### Windows Anaconda Prompt (cmd.exe)
Set your existing Node.js path:

```bat
set "PATH=C:\\Users\\vijred\\Desktop\\Vijeth\\website\\node-v22.23.5-win-x64\\node-v22.23.5-win-x64;%PATH%"
cd /d C:\\Users\\vijred\\Desktop\\Vijeth\\website\\Surface-Audit
npm install
```

### Run in browser demo mode (no database necessary)
```bat
npm run dev -- -p 3001
```
Open http://localhost:3001.

### Opt into development PostgreSQL mode
1. Install and start PostgreSQL. Create a database `surface_audit` and application user with database ownership/appropriate schema creation permissions for development. Do not use superuser credentials in the app.
2. Copy `.env.example` to `.env.local` and set `DATABASE_URL` to your local connection string. Replace the example password, never commit it.
3. In `.env.local`, change:
   `SURFACE_AUDIT_ENABLE_LOCAL_API="true"`
   `NEXT_PUBLIC_SURFACE_AUDIT_STORAGE_MODE="postgres"`
4. Run:
```bat
npm run db:generate
npm run db:migrate -- --name init
npm run lint
npm run build
npm run dev -- -p 3001 -H 127.0.0.1
```
5. Visit http://127.0.0.1:3001. The database starts **empty**: create a new audit and open its checklist. Click **Save assessment to PostgreSQL** when editing a checklist. Audit status saves when changed.

**Do not expose this server on any network**, and do not enter sensitive or identifiable client records. The development API explicitly rejects all requests under `NODE_ENV=production`. It does not yet provide user access controls, controlled audit logs, signed reports, or real evidence file storage.

Browser demo entries are **not automatically migrated** into PostgreSQL. Demo CAPA checkboxes remain in browser storage. Preserve any local demo notes before switching modes.

### Validate
```bat
npm audit
npm run lint
npm run build
```
Avoid `npm audit fix --force` without inspecting the changes.

### Roadmap
1. **v0.3:** PostgreSQL persistence foundation and optional development database mode.
2. **v0.4:** Secure authentication and authorization, then server-side multi-entity data management.
3. Normalized requirements, equipment, evidence metadata, audit trails, and report approvals.
4. Controlled PDF generation and optional enterprise connectors.

SURFACE Audit audits processes and evidence. It does not calculate surface texture parameters or replace professional metrology software.

## v0.4 local operator authentication + audit activity history

This stage adds a password-protected development-only session, checks authenticated access to all audit APIs, enforces same-origin API writes, and records audit create/edit events in an `AuditEvent` table.

**Setup:** In `.env.local`, supply `SURFACE_AUDIT_ADMIN_USERNAME`, generate a scrypt password hash with `node scripts/generate-local-password.mjs`, and generate a 32-byte random secret using `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Set `SURFACE_AUDIT_ADMIN_PASSWORD_SCRYPT` and `SURFACE_AUDIT_SESSION_SECRET` to the generated values. Do not commit `.env.local`.

Run `npm run db:generate` and `npm run db:migrate -- --name add_audit_events` against a local throwaway database. Start the app on loopback (`npm run dev -- -p 3001 -H 127.0.0.1`) and sign in at `/login`.

**Limitations:** This is a single-operator, development-only authentication prototype: signed sessions expire after eight hours, but there is no central identity provider, multi-user authorization, password reset, server-side revocation, or rate limiting. Audit events are ordinary database rows, not immutable or cryptographically tamper-evident. It must not be deployed publicly or used for confidential client data.


## v0.5 — Consulting registry foundation

The dashboard's **Clients & Projects**, **Equipment & Traceability**, and **Audit Templates** sections now have database-backed registers and creation forms when local PostgreSQL mode is enabled.

- Clients: names and counts of related audits/projects.
- Projects: belong to existing clients, with optional reference number.
- Equipment: unique instrument identifier, name, instrument type, and optional calibration due date.
- Templates: title, revision, description, and an ordered list of review criteria captured as draft JSON.

These are **development-stage records**. Template requirements are not yet applied to audits; equipment records are not yet linked to a specific audit or calibration certificate. A date in a field is not proof of calibration or traceability. No uploads, approval history, or validated ISO-compliance checks are implemented.

The API endpoints `/api/clients`, `/api/projects`, `/api/equipment`, and `/api/templates` use the existing development-only authenticated access check. PostgreSQL starts empty and browser demo mode continues to show a guarded informational state for these modules.

To update a disposable local development database after switching to v0.5, run `npm run db:generate` and `npm run db:migrate -- --name consulting_registry`. Back up important local data before running migrations. The GitHub CI integration test uses an isolated temporary PostgreSQL instance and `prisma db push`.

**Security boundary:** Do not enter customer-identifiable or confidential records. Single-operator local authentication is not production authorization. A future release must connect controlled template revisions, equipment evidence and approvals to audit engagements.

## v0.6 — Controlled audit execution foundation

When creating an audit in **local PostgreSQL mode**, choose an optional client project and an optional audit-template draft. The API checks that the project belongs to the named client and **copies the template's requirements and revision into the audit**. Once saved, edits to a template draft do not change that audit's criteria. The audit workspace displays its selected project, frozen template revision, and corresponding checklist. Previously created audits retain the original demonstration checklist.

The audit workspace can assign instruments from the equipment register. Assignments and checklist revisions create audit activity events. Evidence references remain plain text per requirement; they are not stored or verified as controlled documents. Equipment assignments do not assert traceability or calibration validity.

Run `npm run db:generate` and then `npm run db:migrate -- --name audit_engagement_links` for a local disposable PostgreSQL development database. The isolated GitHub integration test uses `prisma db push`; production migrations, template change history, approvals, finding/CAPA ownership, and secure document handling remain future work.

This milestone is **not production-ready** and should not contain real or confidential customer records.

## v0.7 — Findings, CAPA and evidence-reference management

The database-backed audit workspace includes a **Findings, CAPA & evidence references** panel. It allows the local operator to:

- Create findings linked to specific assessment requirement codes, with descriptions and severity.
- Assign corrective actions to open findings with an owner, due date and description.
- Track action status and record a closure evidence reference and verifier identifier.
- Move findings through open, in-progress, ready-for-verification and closed stages.
- Register separate evidence **references** against a requirement, without uploading files.
- Track creation and changes with existing development-stage audit events.

**Closure gate:** At least one corrective action must be present, and every action must be marked verified before a finding can be closed. An action cannot be verified without a closure evidence reference and verifier identifier. This validates required fields, **not** the real identity of the verifier or the underlying evidence.

Only requirement codes belonging to the audit's frozen template snapshot (or the legacy eight-item checklist) are accepted.

To add the models to a disposable local development database, generate the Prisma client and run `npm run db:migrate -- --name findings_capa_evidence`. PostgreSQL CI tests use an isolated temporary database.

**Not production-ready:** All records are local-development prototypes. Evidence references are plain strings, not stored or authenticated documents; audit-event rows are not tamper-evident, and identity is a single-operator development login. There are no independent reviewer permissions, approved verification signatures, or validated ISO conformance decisions. Do not enter confidential customer records.

## v0.8 — Closure readiness and draft reporting

A new **Reporting & closure readiness** panel inside database-backed audit workspaces calls the authenticated `/api/audits/:id/report` endpoint and lists missing checklist assessments, missing reviewer/summary information, nonconformities without structured findings, and findings with outstanding corrective actions. Each assessed requirement must also contain an observation or evidence reference.

The status transition to **Completed** is rejected with HTTP 409 and explicit blockers until the configured checks pass. Save checklist changes before attempting completion; combining a new assessment with a completion request is intentionally rejected.

The new printable `/reports/:id` view provides the saved assessment, frozen template revision, linked equipment, evidence references, findings, actions and a draft readiness summary. The browser's **Print / Save as PDF** feature can create an *unapproved development draft*. The app itself does **not** produce a controlled PDF, digitally signed report, or independently verified compliance certificate.

**Limitations:** Readiness checks validate data completeness, not quality, ISO conformity, traceability or independent approval. Audit events are ordinary mutable database rows; the report is regenerated from current database contents and is not a versioned signed snapshot. Concurrent edits, role separation, formal approval signatures, actual evidence verification, production migrations and customer-data protections remain out of scope. Do not deploy or enter sensitive client records.

## v1.0 — Consulting operations center (development preview)

A major integration milestone connects the existing audit workspace to live, cross-engagement consulting operations.

**Live PostgreSQL dashboard:** In database mode, the main dashboard and Findings & CAPA navigation now show aggregate counts and real records instead of the demonstration readiness charts and hardcoded action lists. The Evidence Library lists requirement-linked reference metadata; Reports lists draft and sealed reports. Views include search, owner/client context, due-date flags, audit navigation, and report links. `GET /api/operations` reads at most 500 recent records per category.

**CSV handoff:** `GET /api/operations/export?type=audits|findings|actions|evidence` exports UTF-8 CSV for local review and work planning. All endpoints require the existing local development session. CSV strings are quoted, escaped and prefixed where necessary to reduce spreadsheet formula injection. These are convenience exports, not controlled record packages or trustworthy preservation artifacts.

**Sealed report copy:** When an audit meets its v0.8 readiness checks and is transitioned to Completed, the development app captures a JSON report copy in `AuditReportSnapshot`, records a SHA-256 digest, and returns the saved copy on subsequent report requests. The printable report shows whether the stored digest matches its content. The completed audit's checklist, equipment assignments, finding records, actions and evidence-reference creation endpoints then reject edits. Completion is currently **irreversible** in the local prototype; no reopen workflow is implemented.

**Cautions and limitations:** A SHA-256 digest stored beside a report is *not an independently anchored signature*: anyone with unrestricted database write access can alter both report and digest. This mechanism does not create a tamper-proof archive, approved report, legally compliant electronic signature or certified traceability evidence. Database reads and completion checks are not fully protected from concurrent-write races. The app remains single-operator, local-development only, without full authorization, credential rate limiting, file custody controls or production database migrations. **Do not use real customer or confidential data.**

To upgrade a **disposable** development PostgreSQL database after checking out v1.0, run `npm run db:generate`, then `npm run db:migrate -- --name audit_report_snapshot`. GitHub CI creates a separate ephemeral Postgres service and verifies operational exports, reporting and write restrictions through HTTP.

## v1.1 — Local evidence custody and requirement-linked file manifest

The audit workspace now includes an **Evidence file vault** next to the existing evidence-reference and CAPA functionality. In explicitly enabled local PostgreSQL mode, a signed-in operator can attach PDF, PNG, JPEG and UTF-8 TXT files to individual audit requirements. Files are stored as PostgreSQL `bytea` records alongside a SHA-256 digest, sanitized filename, content type, requirement code, size, operator name, and creation timestamp.

- **Storage limits:** 1 MiB per file and 40 attached files per audit. The cap prevents accidental large files but does not provide full resource-quota enforcement or malware scanning.
- **File checks:** The server checks file size, allowed media types and basic file signatures; it validates exact byte length and SHA-256 when each file is downloaded. Downloads use authenticated endpoints, `application/octet-stream`, `Content-Disposition: attachment` and `nosniff` rather than rendering potentially unsafe content inline.
- **Audit lifecycle:** Uploads are refused for completed audits. Evidence-file additions create an audit-activity record. Once completed, the saved report contains the list of linked filenames, identifiers and digests. It does **not** embed file content.
- **Readiness:** The report assembly checks the stored attachment bytes against their recorded hashes and blocks completion if it detects mismatches. This is an application-level consistency test, not an independent digital signature.

**Security warning:** This is a development-only document vault, *not* a production document management system. Filename and magic-byte checks do not detect all malicious content. Files are not antivirus-scanned, virus-sandboxed, encrypted using per-client keys, signed by an independent reviewer, externally backed up, or held in independently tamper-evident storage. An operator with direct database access can alter both files and digests. Do not upload confidential/identifiable customer files, real calibration records or regulated data.

For a new **disposable** local development database, regenerate Prisma Client and run `npm run db:migrate -- --name evidence_file_vault`. Back up any existing local development database first. The isolated GitHub CI job creates tables using `prisma db push`, not production database migrations, and verifies upload/download, permission rejection, sealed-audit behavior and attached-file manifests.

**Current deployment gate:** Multi-user role permissions, actual independent approval, document malware scanning, externally anchored evidence hashes, tested production migration history, and encrypted/offsite backups must be implemented and reviewed before any external deployment or real customer usage.

### Portable audit dossier and offline verification

The **Export audit dossier** link on `/reports/:id` downloads an authenticated JSON bundle containing the saved audit report and its attached files encoded as base64. Before exporting, the server recalculates all attachment hashes and refuses to package records with mismatches. Export is limited to 12 MiB of original attachment bytes; use individual download links for larger collections.

To verify a downloaded dossier on a machine with Node.js installed:

```bat
node scripts\verify-dossier.mjs C:\path\to\surface-audit-dossier-ID.json
```

The offline verifier checks the report SHA-256, the embedded evidence bytes and sizes, file identifiers and the report's attached-file manifest. It returns a non-zero exit code when it detects a mismatch. CI tests also alter an attachment and report field to confirm failures are detected.

**Security boundary:** A JSON file with embedded hashes does not establish the identity of the author, an authoritative timestamp, or an independently anchored signature. Someone who can replace the entire dossier can also recalculate its embedded hashes. Treat this as a portable, internally verifiable **development copy**, not an approved record or preservation archive. Exported bundles include full uploaded file contents and require appropriate handling; do not export confidential customer records from this prototype.

## v1.2 — Individual local accounts and independent review governance

The older single shared-operator login is superseded by **database-backed local operator identities**. A user must sign in using a uniquely named account created in the local development PostgreSQL database. Cookies hold an opaque, random session token; PostgreSQL stores only its SHA-256 digest and an expiry time. Sign-out deletes that session. An administrator can disable an account and revoke its sessions at `/operators`.

Roles: **ADMIN** (read, edit, approve others' work, account status); **EDITOR** (read and edit, cannot approve); **REVIEWER** (read and independently review, cannot edit assessment data); **VIEWER** (read only). All database APIs check the session server-side. A review can be recorded only when the audit is **In review**, and the reviewing operator cannot be the operator who last changed the audit. Approval requires current checklist/CAPA readiness. An approval expires if subsequent operational events change the audit. Audit completion requires a current independent approval, then retains the existing sealed report snapshot.

**Local first-use setup:** Configure a throwaway PostgreSQL development database, `SURFACE_AUDIT_ENABLE_LOCAL_API=true`, and `NEXT_PUBLIC_SURFACE_AUDIT_STORAGE_MODE=postgres` in `.env.local`. Run `npm install`, `npm run db:generate`, then `npx prisma migrate dev --name local_operator_governance` against the disposable database. Create separate local accounts using:
```bat
node scripts/create-local-operator.mjs local-admin ADMIN
node scripts/create-local-operator.mjs auditor EDITOR
node scripts/create-local-operator.mjs reviewer REVIEWER
node scripts/create-local-operator.mjs observer VIEWER
```
In v1.3, the CLI operator-creation script reads the project-root `.env.local` on Node 22; earlier v1.2 setup instructions requiring duplicate shell configuration are superseded. Never commit passwords. The older `SURFACE_AUDIT_ADMIN_USERNAME`, `SURFACE_AUDIT_ADMIN_PASSWORD_SCRYPT` and `SURFACE_AUDIT_SESSION_SECRET` variables are no longer used by the new local login.

**Important limits:** This is role separation within a **local development prototype**, not a production identity system. There is still no tested production migration history, MFA, rate limiting, centralized identity, trustworthy audit-signature service, robust transaction isolation for concurrent reviewer/editor changes, or independent external timestamping. A local DB administrator can still alter review or history data. Review approval is a development workflow decision, **not a regulatory signature or calibration approval**. Do not expose the application publicly or enter confidential customer data.

The isolated CI database seeds fake admin/editor/reviewer/viewer identities and tests session revocation, role restrictions, self-review rejection and independent approval. Do not apply a new migration blindly to a real database; back it up and review the generated SQL first.


## v1.3 — Local security gate and versioned PostgreSQL baseline

This release introduces three safeguards together:

1. **Account lockout and recovery.** Five failed password attempts in a fifteen-minute period temporarily block a local operator login. Errors remain generic. A signed-in administrator can inspect failed-attempt counts and reset a lockout at `/operators`. This is account-based throttling, **not** an IP-wide denial-of-service defense or distributed rate limiter. Multiple concurrent attempts are not yet transactionally serialized.
2. **Content-bound independent review.** The audit record stores the last authenticated assessment preparer. An operator cannot approve an assessment they prepared, even if someone else subsequently changes the workflow status. Approval stores a SHA-256 of the substantive report content; generated timestamps and activity-event counts are excluded. Changing underlying assessment content invalidates approval, even if no normal audit event is created. A new independent review is needed before completion. The digest still is not externally anchored or a regulatory electronic signature.
3. **Committed initial database migration.** The full v1.3 schema is captured in `prisma/migrations/20261125164000_initial_baseline/migration.sql`. The GitHub PostgreSQL job starts with an empty database, runs `prisma migrate deploy`, verifies that its schema matches `schema.prisma` using Prisma's `migrate diff --exit-code`, then runs the complete authenticated HTTP regression suite. This replaces CI's earlier `prisma db push` shortcut.

### First-time setup of a disposable local development database

Set `DATABASE_URL` to a new, empty PostgreSQL development database. Set `SURFACE_AUDIT_ENABLE_LOCAL_API=true` and `NEXT_PUBLIC_SURFACE_AUDIT_STORAGE_MODE=postgres` in your local development environment. With Node 22 installed:

```bat
npm install
npm run db:generate
npx prisma migrate deploy
node scripts/create-local-operator.mjs local-admin ADMIN
node scripts/create-local-operator.mjs auditor EDITOR
node scripts/create-local-operator.mjs reviewer REVIEWER
npm run dev -- -p 3001
```

The operator-creation script now reads a project-root `.env.local` on Node 22. Ensure `DATABASE_URL` and `SURFACE_AUDIT_ENABLE_LOCAL_API=true` are set there before running it. The project must use a disposable local database. Never commit passwords or actual client records.

### Existing local databases require a separate decision

**Do not apply the initial baseline migration to an existing database containing tables.** Earlier prototypes used `prisma db push` and have no migration ledger. Back up and inspect any database with information you want to preserve. The safest supported development path is to use a **fresh, disposable database** with the committed migration. Adopting a pre-existing database requires a separately reviewed data-preserving migration or a carefully validated Prisma baseline-resolution procedure; it is deliberately not automated by this release.

### Security limits

The application remains **development only**. There is no public-service network hardening, MFA, per-IP distributed throttling, encrypted offline backup, external audit-history anchoring, trusted timestamps or production migration-upgrade test from historical databases. Approval and content hashes prove only consistency with database-stored data, not independent authenticity. The PostgreSQL CI gate validates a fresh installation, not upgrades of customer databases. Never expose the local API publicly or use confidential client files.


## v1.4 — Safe local database upgrades and concurrent audit write protection

**Versioned database upgrade path:** The new additive migration `20261125190000_audit_revision` introduces a monotonic audit revision field. GitHub CI explicitly applies the v1.3 migration first, upgrades through the v1.4 migration, validates migration status and absence of schema drift, then runs the full PostgreSQL HTTP test suite. This exercises an incremental upgrade between **versioned, disposable development databases**, not an upgrade from every historical v0.x database.

**Read-only database inspector:** Run `node scripts/inspect-local-db.mjs` before running migrations against an existing local database. The script refuses remote/non-loopback database hosts and prints whether the database is empty, is already versioned and current, needs an incremental versioned migration, has failed migrations, or contains legacy tables without a Prisma migration ledger. The inspector **never applies migrations, changes data or creates backups**.

**Concurrency protection:** Audits now have a database revision. Assessment and status saves claim their previously read revision; a stale edit returns HTTP 409 rather than silently overwriting another operator's changes. The dashboard and audit workspace pass their last observed revision and refresh after saving. Independent review decisions also claim the audit revision transactionally before recording approval. Child-record writes (equipment, findings, corrective actions, evidence references, file uploads) first lock and advance the audit revision inside their transaction, ensuring a concurrent completion operation cannot silently succeed with out-of-date records.

**Limits:** Conflict detection is based on local PostgreSQL row coordination; it is not yet a complete distributed concurrency, backup/recovery or regulatory approval system. Reviewers still need to verify underlying evidence and production configuration. The service remains local-development only.

### Suggested local upgrade sequence

On a disposable database already using the committed v1.3 migration ledger:

```bat
node scripts/inspect-local-db.mjs
npx prisma migrate status
npx prisma migrate deploy
npm run db:generate
npm run dev -- -p 3001
```

Review and back up the database before changing its schema. **For legacy databases without `_prisma_migrations`, stop and inspect first; do not run `migrate deploy` blindly.** For a brand-new empty database, the complete versioned migration chain can be deployed directly. No actual client data or public deployment is supported yet.


## v1.5 — Backup/restore drills and append-only history safeguards

A repeatable, **local-development-only** PostgreSQL recovery toolkit now handles backup, archive verification, and restore into a **separate, already-created, empty** database. Install the PostgreSQL client commands `pg_dump`, `pg_restore` and `psql` (matching your PostgreSQL server major version), and ensure they are available on your Windows PATH. The Node 22 script reads the project-root `.env.local`. It accepts only loopback PostgreSQL connections and refuses production mode.

**Before backups, shut down the SURFACE Audit development server and stop all other database writers.** This is a single PostgreSQL consistent snapshot, not a coordinated hot backup of other external services or files. Evidence files stored in PostgreSQL are included.

On Windows Anaconda Prompt from the SURFACE Audit project directory:

```bat
node scripts/local-recovery.mjs backup C:\\surface-audit-backups\\audit-2026-11-25
node scripts/local-recovery.mjs verify C:\\surface-audit-backups\\audit-2026-11-25
```

The new directory receives `surface-audit.backup` (PostgreSQL custom-format archive) and `manifest.json` (SHA-256 and byte length). The tool refuses to overwrite an existing backup, and verification fails for changed archive bytes. **The archive is not encrypted.** Handle it as confidential if your development database contains any information you cannot disclose; keep offsite, access-controlled copies through independently managed storage.

**Restore drill (new empty database only):** First create a separate database named `surface_audit_restore` in your local PostgreSQL server with the same account permissions, then run:

```bat
node scripts/local-recovery.mjs restore C:\\surface-audit-backups\\audit-2026-11-25 surface_audit_restore --confirm=surface_audit_restore
```

The script refuses the source database, a nonempty target, remote hosts, an unconfirmed name, or an archive with the wrong digest. Restoration uses a single PostgreSQL transaction with error-on-failure behavior. **It never drops existing tables or overwrites an existing database.** After restore, update your local development `DATABASE_URL` only if you intentionally want to inspect the restored copy, and confirm the restored migration ledger and records before any further use.

**History protections:** A new versioned PostgreSQL migration installs triggers that reject `UPDATE` and `DELETE` on `AuditEvent`, `AuditReview`, `AuditReportSnapshot`, and `EvidenceAsset`. The database-backed application can still append new records. These guards protect against accidental or ordinary application-role alteration but **are not a WORM archive**: a database owner or superuser can disable triggers, alter data, or replace backups. Separate privileged infrastructure, externally anchored signatures and operational monitoring would be required for actual tamper-evident retention.

**CI verification:** The isolated PostgreSQL pipeline now creates populated audit records, attempts forbidden direct SQL mutations, backs up the database, deliberately corrupts the archive to check rejection, restores into a second empty database, compares audit/event/review/attachment/report counts and attachment content hashes, and verifies that another restore into the populated target is rejected. Production disaster recovery, backup encryption, trusted timestamps, migration upgrades from all legacy databases, and an independent offsite recovery drill remain untested.

The application remains a **local-development prototype only**. Do not expose it publicly or store confidential customer evidence.


## v1.6 — Encrypted local backup package and configuration preflight

**Local deployment preflight:** Before starting the database-backed application, run `node scripts/local-preflight.mjs`. The read-only check verifies Node 22, development mode, the explicit PostgreSQL enable flag, a loopback database URL with credentials, and a loopback web-server bind host. For Windows start the app with `npm run dev -- -H 127.0.0.1 -p 3001`. **Preflight cannot independently verify a firewall, network accessibility, confidentiality, or user identities; it is not a production certification.** Use the local database inspector and Prisma migration status checks separately.

**Encrypted recovery package:** `scripts/secure-backup.mjs` uses AES-256-GCM authenticated encryption, a random 16-byte salt and 12-byte nonce, and scrypt to derive a key from a 20+ character passphrase. It combines the `surface-audit.backup` archive and `manifest.json` into a single `surface-audit.vault` file without replacing the originals.

1. Stop writers, perform a regular PostgreSQL backup using `node scripts/local-recovery.mjs backup C:\\surface-audit-backups\\audit-unencrypted`.
2. Validate it with `node scripts/local-recovery.mjs verify C:\\surface-audit-backups\\audit-unencrypted`.
3. Set a unique, high-entropy secret in the **local shell** without placing it in Git or command history. On Windows `cmd.exe` use `set "SURFACE_AUDIT_BACKUP_PASSPHRASE=<a unique long passphrase>"` (replace the placeholder).
4. Run `node scripts/secure-backup.mjs seal C:\\surface-audit-backups\\audit-unencrypted C:\\surface-audit-backups\\audit-secured`.
5. When needed, extract to **another, newly named directory**: `node scripts/secure-backup.mjs unseal C:\\surface-audit-backups\\audit-secured C:\\surface-audit-backups\\audit-extracted`. Run the standard verification and restore on that extracted directory, restoring **only to a different already-created empty local database**.

The encryption script refuses existing destinations, invalid passphrases and modified ciphertext, and accepts at most 256 MiB of development data. **It does not automatically delete or securely erase the original plaintext backup or the extracted plaintext.** Manage those files, backups and passphrases carefully. No password recovery exists. It is a developer encryption helper, not a hosted backup manager, offsite store, KMS or independently certified archive.

CI runs the normal populated PostgreSQL restore drill, then encrypts/decrypts the backup and checks byte equality; deliberately wrong passphrases and altered encrypted files must fail. It also verifies that the preflight rejects a wildcard bind address. See `PROJECT_HANDOFF.md` for a durable project handoff to new conversations.

**Status:** Local-development only. Do not expose database APIs publicly or store sensitive client records. Threat modeling, MFA, malware scanning, externally protected signing and operational security review are still required.


## v1.7 — Independently verifiable signed audit dossier (offline, development)

**Why this exists:** The previous dossier contained only hashes stored alongside the report; anyone who could replace the entire JSON package could recalculate those hashes. v1.7 adds an **offline Ed25519 signature** to a completed, integrity-verified audit dossier. The signing private key stays on a separate trusted workstation; it is never submitted to the Next.js app, database, GitHub, API, or dossier. Recipients must obtain and trust the **public key separately** from the signed package.

The workflow is available after **Completion** and successful snapshot/evidence consistency checks. The report page explains the offline signing option. In Windows Anaconda Prompt from the repository root:

1. **Generate a key pair on a trusted offline computer (once per signer).** Set the environment variable `SURFACE_AUDIT_SIGNING_PASSPHRASE` to a strong, unique passphrase (at least 20 characters; do not commit or paste it in chat). Then run:
   ```bat
   node scripts/dossier-signature.mjs keygen C:\\surface-audit-keys\\reviewer-key
   ```
   This creates `signing-private.encrypted.pem` (encrypted PKCS#8 Ed25519 private key) and `signing-public.pem` (shareable public key) in a **new** directory. Back up the private key and passphrase **separately**, and verify the recipient received the public key through an independently trusted channel. Never place private keys inside the repository or normal backup dossier.
2. **Export** the completed audit's JSON dossier from the report screen (must be sealed and pass the existing `verifyDossier` checks). Sign the whole package on the private-key computer:
   ```bat
   node scripts/dossier-signature.mjs sign C:\\audit-export\\dossier.json C:\\surface-audit-keys\\reviewer-key\\signing-private.encrypted.pem C:\\audit-export\\signed-dossier.json "Independent reviewer"
   ```
   The resulting signed JSON includes the dossier, the signer label, a self-reported local-clock time, the public-key fingerprint and an Ed25519 signature over **all these values**.
3. **Independently verify** on another machine using the separately trusted public key:
   ```bat
   node scripts/dossier-signature.mjs verify C:\\audit-export\\signed-dossier.json C:\\trusted-keys\\signing-public.pem
   ```
   Verification checks the expected public-key fingerprint, the Ed25519 signature, all report and evidence-file hashes, the sealed snapshot, and audit completion. It fails on wrong keys, modified metadata, changed reports or file bytes, wrong passphrase, or a draft/unsealed dossier. Outputs are never overwritten.

**Security meaning:** A valid signature demonstrates that the private key corresponding to the **trusted public key** signed that exact dossier. It does **not** independently validate real-world signer identity, authorization, calibrated measurements, malware safety, or a legally binding review. The embedded signing date is the signer's **untrusted local clock**, not a trusted timestamp. Compromised keys can sign forged content; maintain a public-key trust registry and revocation procedure before real deployment. No independent TSA, HSM, certificate authority, production key rotation or durable external evidence archive is implemented.

**CI:** After real authenticated audit execution and dossier export, isolated PostgreSQL CI generates disposable Ed25519 keys, signs the sealed dossier, verifies with the correct public key, and confirms rejection for the wrong key/passphrase, altered report (including recomputed unsigned hashes), edited evidence bytes, modified signer label, missing attachments, attempts to sign a draft and output overwrite. The real application still runs **local-development only**, with no actual sensitive client data.


## v1.8 — Local security assurance and trusted-signing-key registry

This milestone expands automated local attack-boundary checks and introduces an **offline key trust policy** for the v1.7 Ed25519 dossier signatures. Key ownership is not determined from an uploaded dossier; a recipient must independently verify the signer's fingerprint before enrollment.

**Offline trust registry** (commands in Windows Anaconda Prompt):

```bat
node scripts/trusted-signers.mjs init C:\\surface-audit-keys\\trusted-signers.json
node scripts/trusted-signers.mjs fingerprint C:\\received\\signing-public.pem
node scripts/trusted-signers.mjs enroll C:\\surface-audit-keys\\trusted-signers.json C:\\received\\signing-public.pem "Verified reviewer" --confirm=<fingerprint-verified-through-separate-channel>
node scripts/trusted-signers.mjs verify C:\\surface-audit-keys\\trusted-signers.json C:\\audit-export\\signed-dossier.json
node scripts/trusted-signers.mjs revoke C:\\surface-audit-keys\\trusted-signers.json <fingerprint> "Key reported compromised"
node scripts/trusted-signers.mjs list C:\\surface-audit-keys\\trusted-signers.json
```

**Trust and revocation limits:** A key is accepted only when it matches an enrolled Ed25519 public-key fingerprint and is currently marked `TRUSTED`. Locally revoked keys are refused and cannot be re-enrolled through the CLI. The trust registry is a normal JSON file: anyone who can change that file can rewrite trust history. Store it in a separately controlled location and distribute the fingerprint through an independent channel. The policy treats revoked keys as untrusted **for all signatures**, including historical signatures. There is **no** signed key directory, trusted revocation timestamp, external certificate authority, hardware signing key or independent proof of reviewer identity.

**Local HTTP boundary:** Operator sessions, login and protected API routes reject non-loopback or mismatched Host headers. Existing Origin/Host equality checks continue to reject cross-origin writes. CI tests absent Origin, incorrect localhost origin ports, HttpOnly/SameSite cookies, session cache headers, role separation, and session revocation. Next.js may normalize raw Host headers before route handlers, so handler-level Host checks must NOT be treated as a verified network-edge defense. These checks do **not** prevent a server misconfigured to listen on an external interface from being reachable at the transport level; keep the Next.js server explicitly bound to `127.0.0.1` and rely on independent OS/network controls.

See `SECURITY_DEPLOYMENT_GATE.md` for the formal threat inventory and release-blocking checklist. **This release does not authorize public deployment, regulated signatures or confidential client data.**

## v1.9 — Restricted PostgreSQL runtime and security event console

SURFACE Audit now has a versioned, append-only `SecurityEvent` register recording local login success/failures and lockout, sign-out, administrator operator enable/disable and lockout reset, and independent reviewer decisions. It does **not** record passwords, tokens, request bodies or uploaded evidence. Admin-only `GET /api/security/events` supports a bounded 1–100 item limit and event filtering; the `/operators` page shows the latest events. This is a local incident-triage view, **not** an immutable external audit system or full security monitoring platform.

**Database least privilege:** GitHub CI provisions a separate nonowner PostgreSQL application role after applying migrations as database owner. The entire HTTP audit lifecycle then runs using that restricted role. A read-only `node scripts/check-db-privileges.mjs` command refuses application credentials that can own databases, create schema objects or administer roles; CI additionally proves the runtime role cannot execute table-creation SQL. The owner remains separate for migrations and backup/restore; owners can still bypass audit-history triggers.

See **`LOCAL_DEPLOYMENT_RUNBOOK.md`** for Windows setup, SQL grants, runtime vs owner environment variables, verification and limitations. **Do not replace an existing local database connection without reviewing its migration ledger, grants and backup first.** This remains a local-development prototype without production networking, MFA, independent log retention, SIEM monitoring or regulatory signature assurance.

## v2.0 — Portfolio management review and decision pack

In explicitly enabled **local PostgreSQL** mode, the operations dashboard now links to the new **/management** review workspace. The review brings audit delivery, corrective-action overdue aging, high/critical findings and client risk triage together with a client selector. It displays six monthly audit-start cohorts (creation dates, **not** asserted completion dates) and the top outstanding actions. An operator can print/save the management review as a PDF using the browser and download either a structured JSON snapshot or an Excel-compatible CSV of the client risk register.

**Authenticated data endpoints:** `GET /api/operations/management[?client=<exact-client-name>]` and `GET /api/operations/management/export?format=json|csv[&client=<exact-client-name>]`. Both enforce local operator sessions, deny invalid filters, refuse unsupported formats and return no-store headers. CSV values are escaped and potential spreadsheet formulas are neutralized.

**Interpretation warning:** The existing portfolio loader takes only the latest **500 audits, findings, actions and evidence references, independently**. The review explicitly labels these as *sampled records*. When a category reaches 500, a truncation warning appears. Scores and counts **must not be described as all-time totals**. The risk score is a transparent **triage heuristic**: `3 × overdue open actions + 2 × open HIGH/CRITICAL findings + undated open actions + unowned open actions`. It is **not** a compliance rating, instrument measurement, severity prediction, customer risk assessment or statutory certification. Overdue means due date before today's UTC date; actions already verified are excluded. The six-month series uses audit *creation dates*, not evidence of closure or performance improvement. Results are live and change as the database changes; management exports are **not signed or sealed**. The underlying separate audit dossier signing remains available for actual closed-audit document custody.

**Access / scope:** This management review is available to signed-in local operator accounts; it reveals client-wide portfolio names, so do not expose the application on a network or enter confidential records. It does not implement multi-tenant separation, external regulatory review, production analytics or an accredited decision process. Existing backup and security release gates continue to run in CI.



### Security incident review (v2.1 development)

Administrators may review recent local security activity on `/operators` using 24-hour, 7-day and 30-day windows. `GET /api/security/incidents?hours=168&limit=100` returns time-windowed event totals, grouped event/outcome counts, a combined failed-login/lockout **event** count, up to 500 latest rows, and a truncation flag. `GET /api/security/incidents?hours=168&limit=500&format=csv` downloads spreadsheet-safe CSV with a UTF-8 BOM; formula-like values are prefixed to reduce spreadsheet injection risk. The endpoint requires a local authenticated ADMIN, disables caching, validates filters and never includes tokens, passwords, network addresses, evidence bytes or request bodies.

This is **not** an intrusion-detection service, tamper-evident external archive, SIEM, security certification, verified incident assessment, or production approval. Summaries are exact within the requested local window as recorded in PostgreSQL; CSV is capped at the newest 500 rows. The database owner can alter history despite runtime append-only constraints. Do not upload confidential customer evidence or expose this prototype publicly.

## v2.2 — Encrypted recovery vault custody (development)

Use `scripts/vault-custody.mjs` to keep **encrypted** backup vaults in a separate archive directory without extracting their contents. Prepare an existing directory on a separately controlled volume first; the application does **not** provision or authenticate remote storage.

```powershell
node scripts/local-recovery.mjs backup .\\backup-plain-2026-11-26
node scripts/local-recovery.mjs verify .\\backup-plain-2026-11-26
$env:SURFACE_AUDIT_BACKUP_PASSPHRASE = "<set a locally protected, unique long passphrase>"
node scripts/secure-backup.mjs seal .\\backup-plain-2026-11-26 .\\backup-encrypted-2026-11-26
node scripts/vault-custody.mjs store .\\backup-encrypted-2026-11-26 E:\\SurfaceAuditVaults archive-2026-11-26
node scripts/vault-custody.mjs verify E:\\SurfaceAuditVaults archive-2026-11-26
node scripts/vault-custody.mjs inventory E:\\SurfaceAuditVaults
node scripts/vault-custody.mjs plan E:\\SurfaceAuditVaults 3
```

The archive root must **already exist**; labels are strict ASCII, never overwritten. `store` copies `surface-audit.vault` only, writes a local SHA-256 receipt, and verifies copied bytes; `verify` checks receipt plus ciphertext hash; `inventory` verifies all entries and `plan` proposes older entries for **manual review only**, never deletes, and requires a minimum of two retained archives. Run the decrypt-and-restore drill separately using the established `secure-backup.mjs unseal` and `local-recovery.mjs restore` commands against a **new empty local database**. Do not treat a matching hash or receipt stored alongside its vault as cryptographic provenance or evidence of a successful database restore.

**Important limits:** No automatic retention/deletion, secure plaintext erasure, managed passphrase/escrow, independent custody, signed receipts, remotely authenticated replication, or offsite disaster recovery. A copied file may be encrypted yet undecryptable if the key is lost. The tool refuses production mode and symlink paths but does not defend against a malicious filesystem administrator, races, or a compromised destination. Only synthetic local test data. No real customer use or public deployment.


## v2.3 — HTTP authorization regression matrix (development)

The isolated PostgreSQL CI suite now executes `scripts/authorization-matrix.mjs` against the **actual** Next.js HTTP server, not mocked permission helpers. It exercises anonymous access, and each of the four individual operator roles (ADMIN, EDITOR, REVIEWER, VIEWER), across core registries, audit workspace, evidence metadata, reporting, operations, management review and administrator-only security/account consoles. The suite asserts that unauthenticated requests are denied, signed-in read access works for permitted prototype roles, viewers/reviewers cannot mutate audit records, editors/viewers cannot approve independently, only admins may retrieve security/admin data or change operator accounts, and malicious/missing Origin headers are rejected. Tests use synthetic disposable test records and run under the restricted PostgreSQL application account.

**Boundary:** This is an explicitly enumerated test matrix, not formal verification of every possible URL, tenant isolation, every IDOR or uploaded file content. All authenticated roles still have cross-client read access by design in this local prototype. The test suite is not a penetration test, regulatory approval or permission to deploy publicly or store actual client evidence. Review the matrix whenever adding or changing an API route.


## v2.4 — Atomic authentication lockouts (local development)

The PostgreSQL-backed local sign-in handler now serializes simultaneous attempts **per operator** with a PostgreSQL `SELECT ... FOR UPDATE` lock inside a Prisma transaction. Failed-login counter updates, lockout expiry, success reset, minimal allowlisted security events and creation of the opaque session are committed together. This removes the previously observed lost-update risk when concurrent password guesses loaded the same prior count. An unknown, disabled or locked operator still performs dummy scrypt verification work and returns a generic authentication failure. Lockout is **five failed passwords within fifteen minutes**; the administrator reset workflow remains available.

CI exercises seven simultaneous failed HTTP sign-ins, verifies the exact locked-out counter and rejects a subsequent correct password until administrator reset. The existing authorization matrix, encrypted recovery custody tests, signature tests and PostgreSQL restore drill remain required.

**Security limits:** Row locks are local database serialization only, not IP/device rate limiting or denial-of-service protection. A malicious local caller can deliberately lock another account. The local prototype has no MFA, trusted provider identity, per-client tenant segregation, production HTTPS or independent security assessment. It is not approved for public deployment or real client evidence.


## v3.0 — Delivery Command Center (major product milestone)

The new **/delivery** planning workspace unifies target dates for all active audits and due dates for all open corrective actions. It offers a thirteen-week workload chart, overdue/due-today/next-7/next-30/unscheduled scorecards, client/owner/work-type/time-horizon filters, searchable commitment queue, direct audit navigation, and RFC 5545-style tentative all-day **.ics calendar export**. Authorized local ADMIN/EDITOR accounts can reschedule audit targets and open CAPA items in place; changes are reflected immediately and recorded in audit history. The existing management review links to the planner, and the main sidebar now has direct delivery and management navigation.

**API:** `GET /api/delivery` accepts optional `client`, `owner`, `kind=AUDIT|ACTION`, `range=ALL|OVERDUE|NEXT_7|NEXT_30|NEXT_90|UNSCHEDULED`, and `format=json|ics`. `PATCH /api/delivery/schedule` accepts `{kind,id,date}` (date ISO `YYYY-MM-DD` or null) and performs a revision-coordinated, audited schedule change. Complete audits and verified/closed actions cannot be rescheduled. The new endpoint is local-development-only and uses existing authenticated role and origin protections.

**Reporting boundary:** The planner reads at most the newest 500 active audits and 500 outstanding corrective actions independently, and exposes the untruncated underlying *category counts* with an explicit sample-truncation warning. The on-screen metrics, filters, charts and calendar are based on the sampled rows only. Date-only values use UTC calendar days. All calendar events are tentative and lack reminders; undated commitments cannot appear in an ICS file. Calendar exports include client names, audit titles and action/owner text, so do not share without reviewing content. This is not a production scheduling service, regulatory audit endorsement or customer portal; do not enter confidential data.


## v3.1 — Engagement Studio: internal client delivery and handoff (major product milestone)

The new **/engagements** workspace connects existing client and project records to the full audit delivery lifecycle: an audit/report register, associated corrective-action commitments and owners, evidence document inventory with authenticated download links, sealed dossier availability, and a printable internal client handoff view. It links directly to audit workspaces, the Delivery Command Center and Portfolio Management Review. Client and project selectors, text search and responsive tables help internal consulting operators assemble a client-specific review without reproducing records in a separate store.

**Exports:** `GET /api/engagements` returns a directory of up to 250 clients; `GET /api/engagements?client=<exact-client-name>[&project=<cuid>]` returns a selected scoped snapshot. `format=csv` produces an Excel-compatible BOM-prefixed, formula-escaped register of audits, CAPA and evidence **metadata**, while JSON provides a machine-readable internal engagement snapshot. No uploaded evidence bytes or passwords are included. The browser's Print / Save PDF function is the printable handoff route, **not** a signed electronic deliverable. Individual completed audit dossiers remain separate exports with their own offline verification/signature process.

**Scope and restrictions:** Every client/project filter is checked on the server, including project ownership, but *every authenticated operator in this local prototype can view all clients*; filters are not tenant authorization or a customer portal. Source totals are exact for each chosen scope, while **detailed lists are capped at 250 audits and 500 findings, corrective actions and uploaded evidence files each**; derived scorecards reflect the sampled rows only. The project dropdown is capped at 150 projects; the directory at 250 clients. A sealed snapshot indicates the existing local review/closure state, not independent regulatory certification or a signed client engagement pack. Evidence documents must be reviewed before external disclosure. No public deployment or confidential client data.


## v3.2 — Consulting project lifecycle: scope to handoff (major product workflow)

Every existing **client project** can now have an integrated, versioned consulting delivery plan. Open **Engagement Studio**, choose a project, then select **Open project lifecycle planner**, or use the link in Clients & Projects. The new project workflow includes:
- Engagement objective, in-scope services, exclusions and quotation/commercial reference notes (text only; no invoices or payment processing).
- Up to 80 separately owned, dated delivery milestones with planned / in progress / completed states.
- Up to 80 contractual or internal deliverables with description, due date, project-audit linkage and progression through planned, preparing, submitted and internally accepted.
- Internal acceptance requires a named recorder and explanation. A deliverable linked to an audit cannot be marked accepted until that audit is completed with a sealed report snapshot.
- Lifecycle stages **Proposed → Scoped → Delivering → Ready for handoff → Closed**. Closure requires defined objective/scope, at least one milestone and deliverable, all milestones completed and all deliverables internally accepted.
- Optimistic revision checks prevent overwriting another operator's changes. Every save records an operator-attributed revision and explanation in append-only PostgreSQL history. A closed plan is locked.
- Browser print / Save PDF for an internal lifecycle pack, project-linked report viewing and read-only access for Reviewer/Viewer roles.

**Implementation:** Prisma models `EngagementLifecycle` and `EngagementLifecycleEvent`, additive migration `20261126103000_engagement_lifecycle`, and authenticated `GET/PATCH /api/projects/:id/lifecycle`. Existing audits, evidence and CAPA remain the authoritative system of record; the lifecycle stores planning and internal acceptance metadata only. CI exercises project scoping, stale-write rejection, invalid premature closure, blocked acceptance of an unsealed audit, completed audit acceptance, final closure, history and anonymous denial.

**Important:** This is a local development prototype with synthetic/test records. The `acceptedBy` field is a local operator-entered name, **not** a verified client sign-off, formal contract, electronic signature or invoice. The commercial note does not calculate pricing or handle payment. There is no external communication, multi-tenant customer access, schedule automation, legally binding handoff or production approval. No real customer records.


## v3.3 — Project Deliverables Engine (major product milestone)

A complete project-level handoff assembler now lives at `/engagements/:projectId/pack`, linked from both **Engagement Studio** and the project lifecycle editor. It composes a live executive scope, project objective and exclusions, commercial reference notes, milestones with owners and deadlines, internal deliverable acceptance decisions, current audit status, audit report integrity, open findings/CAPA counts, detailed CAPA commitments, and a requirement-linked evidence metadata manifest.

**Delivery formats and workflow:** `GET /api/projects/:id/pack` returns a read-only JSON preview with explicit internal readiness blockers and a SHA-256 content digest. Once the project lifecycle is CLOSED, milestones are DONE, deliverables are internally ACCEPTED, and any audit-linked deliverables reference completed audits with *verified* sealed report digests, `?format=package` provides a portable, checksumed JSON package and `?format=csv` a BOM-prefixed, spreadsheet-formula-safe deliverable register. The project page also offers browser **Print / Save as PDF** with structured sections for internal review. No document-generation service or externally issued PDF is implied.

**Offline verification:** `node scripts/verify-project-pack.mjs <exported-project-pack.json>` validates the portable envelope and SHA-256 digest, rejects modified/incomplete package contents, and prints a clear trust warning. The package does **not** embed original evidence bytes; links to already-existing authenticated reports and signed audit dossiers are displayed in the web UI. For client-visible audit evidence, independently validate the existing signed dossier with its dedicated verifier; a checksum is not a digital signature.

**Completeness boundary:** Package composition includes up to 100 audits, 500 corrective actions and 500 evidence metadata entries for the selected project. The preview displays true source counts and flags truncation; downloadable JSON/CSV are **blocked** if any category exceeds its cap or closure requirements fail, rather than silently exporting an incomplete package. The printable preview is always labeled informational and incomplete until all prerequisites pass. Pack SHA-256 is not timestamped, externally signed, independently trusted or authoritative evidence of client approval. This system remains a local-development prototype with no real-customer records or public exposure.


## v3.4 — Methodology Workbench (major product milestone)

Open **/methodologies** from the planning sidebar, Clients & Projects registry or Engagement Studio. Instead of building each engagement from scratch, a consulting operator can select a reusable methodology, choose an existing client, supply project details and a start date, preview the scope/requirements/milestones/deliverables and generate the complete project in one PostgreSQL transaction.

The initial **three practice baselines** are Measurement Assurance, Supplier Metrology Assessment and Calibration & Traceability Readiness. Each defines purpose, scope, exclusions, one or more technical audit modules with structured requirement checklists, scheduled milestones with suggested owners and internally tracked deliverables linked to their planned audit. Dates are offsets from the selected project start, calculated as UTC calendar dates. All newly created audits have **frozen template snapshots**, audit-history events and correct project/client associations. The lifecycle begins in the **Scoped** stage at revision 1, populated with planned milestones and deliverables and an append-only methodology-application history entry. An immutable methodology source/revision/blueprint snapshot is retained on the project even if the catalog is later changed.

**Custom reusable methodologies:** Select **Customize copy** on a baseline to edit a validated JSON blueprint and publish a separately named catalog methodology with a revision. The editor validates audit key uniqueness, unique requirement codes, referenced audit keys, nonempty objectives/scope, lengths and bounded lists (15 audits × max 100 criteria, 30 milestones, 40 deliverables). Custom records are stored in `ConsultingMethodology`; no arbitrary script/executable content is run. The built-ins are code-defined. Applying any blueprint atomically creates a project, audit records, scoped lifecycle and audit events; duplicate project names under the same client are rejected, not partially created.

**API and migration:** `GET/POST /api/methodologies` retrieves the first 100 custom records plus standard presets or publishes a custom blueprint. `POST /api/methodologies/apply` creates a client project and associated records. Both endpoints use local-development authentication, role checks and origin protection. Migration `20261126112000_methodology_workbench` adds `ConsultingMethodology` and `Project.methodologySnapshot`. End-to-end PostgreSQL CI covers custom blueprint validity, uniqueness, project/audit/checklist/lifecycle generation, date offsets, immutable application lineage, rollback on duplicate project names and anonymous denial.

**Boundaries:** These are starter consulting structures, not authoritative regulatory standards or accreditation decisions. They must be adapted by a competent practitioner and verified against the client's contract. No customer approval, contract signing, invoices, production deployment or cross-client tenant separation is implemented; the local prototype is for synthetic/demo data only.


## v3.5 — Guided Audit Execution (major assessment workflow)

The **Guided Execution** experience at `/audits/:id/execute` is linked from each PostgreSQL-backed audit workspace and Engagement Studio. It presents the frozen methodology/template checklist as a navigable requirement sequence with progress, contextual evidence and finding links, and clear report-readiness blockers. All criteria are taken from that audit's frozen snapshot, so subsequent methodology catalog edits cannot alter the active technical assessment. Legacy untemplated audits use the existing eight demonstration requirements.

Operators with local ADMIN/EDITOR roles may assess each requirement, write technical observations and a supporting reference, register a separately indexed evidence reference, create a structured nonconformity finding with severity, and optionally assign the first corrective action with owner and due date **in a single database transaction**. The guided write `POST /api/audits/:id/execution/step` checks the audit revision and requirement identity before changing records; updates preserve other assessment answers plus summary/reviewer fields, and append an audit event linking the new evidence/finding/action IDs. A stale tab or sealed completed audit returns a 409 conflict rather than silently overwriting another operator's work. It is not allowed to create a finding for a conformity response or a corrective action without a new finding, and nonconformities require a structured finding already present or created in the same step.

`GET /api/audits/:id/execution` supplies a bounded read-only view of assessments, evidence references, evidence file metadata, findings and actions, count metrics and the authoritative report readiness from existing report-building rules. The interactive view provides a requirement navigator with statuses, a step editor, reference/finding/CAPA forms, and a report readiness dashboard linking back to outstanding requirements. Auditors can open the original workspace for summary/reviewer edits, instrument management and independent review. Viewers/Reviewers may inspect, but not modify, guided assessments. This is a workflow aid, *not* independent evidence authenticity verification, conformance certification, or a substitute for independent authenticated review.

The real PostgreSQL HTTP integration test exercises new guided assessments for a methodology-generated audit, atomic evidence reference and CAPA creation, preserved earlier responses, revision conflicts, malformed requirement rejection, report blockers, event history and anonymous authorization. No new Prisma migration is needed because the feature uses the established normalized audit, evidence, finding, corrective-action, and audit-event tables. Continue using local synthetic records only.


## v3.6 — Procedure Intelligence (narrative-first audit assistance)

A new **Procedure Intelligence** layer at `/audits/:id/procedure` bridges what the metrology specialist actually did with existing frozen audit requirements. Navigate from **Guided Execution → Describe procedure · Intelligent mapping**. An operator writes a freeform narrative covering procedure, instruments, checks performed, evidence references, observed exceptions and unresolved issues. The assistant proposes mapped audit requirement entries, excerpts quoted **verbatim** from the submitted narrative, supporting observations, document references, interpretation confidence and targeted follow-up questions. Unmatched requirements trigger prompts about what actually needs to be checked. Operators can answer these prompts and reanalyze, select individual proposals, edit observations, explicitly decide whether to mark requirements “Not assessed”, “Conforms” or “Not applicable”, and review before saving. **No automatic conformity verdict, findings, approvals or audit closure.** Nonconformities must be entered as structured findings through Guided Execution.

**Two transparent reasoning modes:** By default all procedure analysis uses a clearly labeled, offline local concept/keyword matcher, which has limited semantic coverage and can produce irrelevant leads. For optional full model reasoning, set `SURFACE_AUDIT_PROCEDURE_AI_ENABLED=true` **and** `OPENAI_API_KEY` in the local server environment (optional `SURFACE_AUDIT_PROCEDURE_MODEL`, default `gpt-4.1-mini`). Even when configured, the user must separately check the consent checkbox for that analysis request before any procedure is transmitted to the external OpenAI API. Failed or invalid model responses are discarded in favor of labeled local leads. Model output is validated against actual frozen requirement codes, exact quotes from the procedure and bounded strict JSON shapes; suggested observations use exact source passages and references not literally present in the input are discarded. Model prompts treat the supplied narrative as **data**, never instructions. No model provider is required for local mode; external AI requires connectivity, an API key, and explicitly approved *nonconfidential* demo text. No external AI data calls in CI.

**Review/apply:** `POST /api/audits/:id/procedure/analyze` analyzes the note without saving it. `POST /api/audits/:id/procedure/apply` accepts a selected subset of edited, explicitly reviewed entries, checks the input SHA-256, source quote presence and audit template membership, then atomically applies a single version-checked audit revision while preserving summary, reviewer and all other answers. Existing completed assessments cannot be overwritten by this flow; stale/signed-off audits fail with 409. A new `PROCEDURE_MAPPING_APPLIED` audit-history event records the note digest, accepted requirement codes and bounded supporting excerpts, **not** the whole original procedure text. The user controls which sections receive content. Read-only roles can inspect Guided Execution but cannot invoke write endpoints. Procedure entry is capped at 16,000 characters.

**Limitations:** This is intelligent assistance, not a substitute for the specialist's judgement, direct measurement verification, competent conformity assessment, evidentiary authenticity checks or regulatory certification. Even a strong text match does not prove a procedure was actually followed. Model mode has external data-transfer/privacy implications and should never be used with actual client confidential data under the current development-only deployment gate. Integrates with existing audit checklists, CAPA and report readiness; no new database schema needed.


## v3.7 — Conversational Audit Copilot (persistent procedure dialogue)

The next product milestone upgrades Procedure Intelligence from a one-off pasted note to a **multi-turn, audit-specific conversation** at `/audits/:id/copilot`, linked from Guided Execution and the original audit workspace. Consultants describe the work actually performed, respond to follow-up questions, and progressively build a working procedural transcript. Each submitted turn is stored in PostgreSQL with the operator name, a monotonically increasing sequence, an optional checklist requirement code, and append-only database protection. The dialogue is not itself a verified measurement record, conformity decision, finding or approved report.

**Context-aware requirement coverage:** Every saved turn recomputes a provisional map against the exact frozen audit criteria. A question engine differentiates (a) requirements not mentioned in the procedure, (b) possible work that was skipped, (c) documentation/evidence gaps, (d) potential technical exceptions, (e) described steps still needing evidence, and (f) already assessed requirements. It surfaces five prioritized follow-ups. These are cautious **text-derived leads**, not definitive assertions that an activity was omitted or documentation invalid. Answers to checklist-specific prompts are attributed to their requirement, and source turn identifiers identify where a claim came from. Changes to a prior answer are not silently made: follow-ups append new turns; the newest direct clarification takes priority.

**Bridge to the existing reviewed audit:** The button **Review extracted audit entries** opens `/audits/:id/procedure?from=dialogue`, automatically loads the combined transcript, and invokes the previous source-grounded analysis and multi-section review/apply process. Applying to audit requirements remains a human choice with revision conflicts and existing-answer protection. The copilot also offers **Analyze full conversation** for deeper semantic suggestions. By default this uses the clearly labeled local matcher. To send text to a model, both local server AI opt-in plus API key and a fresh, visible per-request checkbox are required. No transcript is sent to an external provider during ordinary dialogue storage or coverage calculation.

**New data/API:** Additive migration `20261126124000_procedure_dialogue` creates `ProcedureDialogue` and append-only `ProcedureDialogueTurn`. `GET/POST /api/audits/:id/procedure/dialogue` provides authenticated conversation projection and strict append operations. Up to 30 turns, 1,800 characters per turn, and 16,000 characters total; no raw evidence file bytes. Every appended turn is version-checked against `Audit.revision`, increments the audit revision (invalidating stale review), and appends an audit event containing the turn identifier rather than copied narrative. Sealed/completed audits remain read-only. The real PostgreSQL smoke test verifies chronology, per-operator provenance, follow-up attribution, source-based coverage, transcript analysis, stale revision rejection, append-only database safeguards, and unauthenticated denial.

**Trust boundary:** This is a synthetic-data, local-development experience. Both local classification and optional LLM reasoning may misunderstand a procedure. The system does not create conformance conclusions from a note; the auditor must verify the work and evidence in the actual guided audit/review workflow. Local conversation data is retained under the audit; there is no automated retention/redaction workflow or production/customer tenancy.


## v3.8 — Evidence Intelligence Workbench

**Evidence-aware assessment** at `/audits/:id/evidence-intelligence`, linked from Guided Execution and the Conversational Audit Copilot. This step advances from explaining *what the auditor says they did* to examining *what their linked evidence actually contains* — with careful boundaries on what can be inferred.

- Reuses the existing audit-scoped, custody-controlled `EvidenceAsset` vault, source-linked `EvidenceReference` entries, frozen requirement snapshot, saved audit answers, and append-only procedure dialogue.
- Recalculates a **requirement-by-requirement evidence matrix** on each request. The system verifies stored file bytes against the SHA-256 digest and byte length, reads up to 12,000 characters from each validated UTF-8 TXT file, identifies shared exact document IDs in the auditor's narrative and the source document, and shows bounded exact source excerpts. It raises a *possible* contradiction when adverse text (e.g. expired/overdue/invalid) appears in linked source text while the narrative asserts a positive result, plus cautious missing-evidence/manual-review prompts. This is a deterministic screening heuristic, not model inference or proof of document authenticity.
- PDF, PNG and JPEG files remain downloadable and hash-verifiable, but **their technical content is not extracted** in v3.8. They are explicitly marked `MANUAL_DOCUMENT_REVIEW`. The app never pretends that filenames, extracted IDs, or a passing checksum prove calibration validity, traceability, technical conformity, or laboratory accreditation.
- A guided evidence-review panel lets an ADMIN/EDITOR select a linked file, inspect/download the original, record a disposition (`LINK_CONFIRMED`, `MORE_EVIDENCE_NEEDED`, `POTENTIAL_DISCREPANCY`, `NOT_RELEVANT`) and mandatory technical rationale. All reviews are **new, immutable PostgreSQL records**, bound to the exact asset SHA-256 and entire procedure transcript SHA-256, with the reviewing operator and audit event. Any later procedure note makes earlier reviews visibly stale, supporting re-evaluation rather than silently accepting outdated evidence conclusions.
- `GET/POST /api/audits/:id/evidence-intelligence` is local-gated, authenticated, role-checked, audit revision-checked, bound to the frozen audit requirement, file and transcript digests, and blocks writes after audit completion. A file/revision/hash mismatch returns 409. Review decisions do **not** change technical assessment answers, create findings, approve an audit, or certify conformity.
- Additive migration `20261201073000_evidence_intelligence` adds `EvidenceReview` and an append-only update/delete trigger, protecting review chronology at database level. Integration tests exercise actual evidence file upload and retrieval, exact ID matching, possible contradictory text, opaque PDF/manual review, source-digest staleness, concurrency, unauthorized access, immutability and audit event provenance.

**Development boundaries:** local-only and synthetic records, no public/customer exposure. This version does not extract PDFs, image/OCR text, verify external standards/certificate issuers, or perform accredited metrological evaluation. Human review remains mandatory. If new external LLM/OCR/document ingestion is ever added, keep external transfer explicitly opted in and protect customer data.


## v4.0 — Standards-informed Surface Measurement Assurance Protocol (SMAP)

**Core change:** Surface Audit now ships a controlled **original, ten-phase measurement assurance methodology** for *profile* and *areal* surface texture, rather than relying solely on generic eight-question checklists. New methodology presets are `standard:smap-profile` and `standard:smap-areal`, both version `SMAP-2026.1`; apply through **Methodology Workbench** to generate a project with ten-phase technical criteria, four phased milestones and two deliverables. The app creates separate audit question sets for the two metrology modes (profile references ISO 21920; areal references ISO 25178). The selected criteria, evidence expectations, verification procedures, revision and references are **frozen into the audit snapshot** at project creation. Previously created audits and custom methodologies are preserved.

**Ten phases:** P01 measurement purpose and applicable specification; P02 controlled procedure; P03 instrument suitability; P04 calibration and traceability; P05 execution and sampling; P06 processing and parameter validity; P07 uncertainty and validation; P08 conformity decision; P09 findings/CAPA; P10 independent technical review and reporting. Each question carries its original code, phase, *expected technical evidence*, *suggested verification method*, possible published reference identifiers, applicability mode and an explicit `ORIGINAL_SMAP_INTERPRETATION` marker. This is **an original engineering synthesis**, **not** verbatim clauses, an ISO standard, accreditation, or a normative validation. Actual technical criteria must be checked against the customer's governing drawings/contracts, the applicable measurement method and licensed editions of any required publications.

**Publications catalog:** `src/lib/smap.ts` defines 14 references (ISO 19011:2026; ISO 10012:2026; ISO/IEC 17025:2017; ISO 21920-1/-2/-3:2021; ISO 25178-2:2021, -3:2012, -600:2019, -700:2022; ISO 14253-1:2017; JCGM 100:2008, 200:2012, 106:2012) with public publication metadata URLs. Edition and applicability are *proposals*. An ISO standard's newest edition does **not** automatically override a contractual edition. The catalog does not reproduce copyrighted normative clauses, make asserted clause-level conformance claims or supply unlicensed standards text. ISO 25178-3:2012 currently has an ongoing revision; use the documented governing edition for the project.

**Standards and criteria governance workspace:** `/audits/:id/smap` exposes the ten-phase requirement navigator, the specific technical evidence sought, the verification approach and candidate standard references; the separate standards applicability register shows which references are pending, applicable, not applicable or contractually overridden. The operator must explicitly document the **actual governing document/drawing**, publication edition and technical rationale for each decision. New `GET/POST /api/audits/:id/smap` provides a protected, version-checked API, validates against the frozen audit's referenced IDs, enforces documented edition overrides and records every decision as a new immutable `AuditStandardDecision` row with actor and audit event. Changes to a prior decision append a new row instead of erasing its history. Completed audits remain locked. New additive migration `20261201120000_smap_standard_decisions` implements append-only history. Existing local-development authentication and same-origin protections apply.

**Reporting and assistant integration:** The procedural copilot uses criterion-specific expected evidence and verification procedures in its next-step questions. Guided Execution links directly into SMAP for applicable audits. The authoritative report includes a frozen technical criterion map, ten-phase completion status, current governing publication decisions and rationale. **SMAP report readiness blocks closure** while any referenced standard has no documented applicability decision; legacy audit readiness is unchanged. Readiness is still a record-completeness safeguard, not evidence that the measurements are valid or that standards compliance has been certified. Technical review remains the auditor's responsibility. The platform never computes surface parameters from raw profiles/maps.

**Security and scope:** This remains a synthetic-data, loopback-only local-development system. It cannot issue accreditation or ISO certificates. It cannot supply or interpret complete licensed standards. Standard metadata should undergo qualified subject-matter review before any commercial technical claims; reference titles/editions are catalog information only. New tests cover the published preset catalog, profile/areal distinction, all ten phases, frozen criteria, governing-edition decisions, stale write and unauthorized rejection, report readiness and append-only SQL history.


## v4.1 — Technical Evidence Sufficiency & Verification

**Goal:** Distinguish *described procedure*, *located documentation*, *current file relevance review*, and a separately recorded *expert technical verification*. The new `/audits/:id/sufficiency` workbench is available for frozen **SMAP profile and areal** audits and is linked from the SMAP protocol, Guided Execution, the Copilot and Evidence Intelligence.

**Per-requirement evidence states** are `UNDESCRIBED`, `DESCRIBED`, `DOCUMENTED`, `REVIEW_PENDING`, `VERIFIED`, `NEEDS_MORE_EVIDENCE`, `TECHNICAL_EXCEPTION`, `NOT_APPLICABLE`, `STALE_REVIEW` and `INTEGRITY_ALERT`. These indicate documentation/review maturity, **not automatically valid calibration, conformance or certification**. The domain service `src/lib/technical-sufficiency.ts` projects the frozen requirements against procedure notes, answers, exact file bytes/hashes, references, previous human evidence-relevance reviews, documented governing standards/editions and immutable technical conclusions. It shows expected evidence, verification method, outstanding questions, source links and precise blockers.

**Source-basis fingerprint:** Each criterion has a SHA-256 digest of its technical requirement/expected evidence, the entire current procedure transcript, all linked file identities and verified integrity flags, source reviews and their freshness, evidence references, current standards applicability decisions and recorded assessment. Any material change marks the previous sufficiency review stale. The hash does not authenticate external evidence or establish technical truth. The latest review is retained with the original digest and operator identity.

**Two-stage expert verification:** First, an operator downloads/inspects the source through Evidence Intelligence and records the existing `LINK_CONFIRMED` document relevance decision. Then the operator reviews the technical criterion's expected evidence/verification method, selects the exact linked source, explicitly records *what was technically checked* and documents the rationale and limitations. A `VERIFIED` attestation is rejected unless a current, checksum-valid document has a positive relevance review and all standards referenced by that criterion have documented applicability decisions. `NEEDS_MORE_EVIDENCE`, `TECHNICAL_EXCEPTION` and `NOT_APPLICABLE` are possible review dispositions; none changes the audit conformity answer or creates findings automatically.

**Independent governance / report boundary:** New protected `GET/POST /api/audits/:id/sufficiency`, with strict Zod validation, local-only login/role and origin enforcement, exact frozen requirement, source digest validation, optimistic audit revision claim, sealed-audit rejection and append-only SQL-backed history (`TechnicalSufficiencyReview`, migration `20261201162000_technical_sufficiency`). Audit events store review/source identifiers rather than raw evidence. The report includes a `technicalSufficiency` section with per-criterion state and source digest; **only a positive `Conforms` assessment on a SMAP requirement requires a fresh `VERIFIED` technical sufficiency review to satisfy readiness**. Existing legacy audit closure gates and nonconformity/not-applicable handling are unchanged. Evidence sufficiency does not replace independent review or the actual technical verification of a surface parameter against the governing specification.

**Security/limitations:** Synthetic local-development data only. No raw-data surface texture calculation, standard clause copyright reproduction, independent source authenticity verification, customer deployment, OCR or automatic conformity decisions. Technical verification is an authenticated human attestation, not AI proof. Existing v3.8 source screening remains cautious and does not infer a compliant instrument from matching text. HTTP/PostgreSQL test covers unverified → documented → relevance-reviewed → standards-dispositioned → expert-verified → stale, rejection of forged source digests and foreign source IDs, audit closure checks, database history immutability and unauthorized access.


## v4.2 — Measurement Method Verification Studio

**Major extension:** A new instrument-family-aware `/audits/:id/method-studio` for frozen **SMAP profile and areal** audits, accessible from SMAP, Guided Execution, the conversational copilot and evidence sufficiency. Methods are versioned `MVS-2026.1` original engineering screening packages rather than copied ISO clauses.

**Four distinct technology packages:** Contact **stylus profilometry** (PROFILE), **confocal optical profilometry**, **coherence-scanning interferometry** and **focus-variation microscopy** (all AREAL). Each has five specialist technical checks with independent evidence expectations and verification questions covering technology-specific limits and applicable sampling, calibration, acquisition, optical/contact artifacts and data-processing replay. Incompatible family/mode combinations are rejected. The packages are *not* full published method protocols and require qualified technical review against customer specifications and applicable licensed editions. Relevant public reference context includes ISO 21920 profile specifications, ISO 25178-600:2019 common areal metrological characteristics, ISO 25178-700:2022 general calibration/verification, and NPL's Good Practice Guide 116 for coherence-scanning interferometry.

**Recorded measurement methodology:** Method and instrument identity, exact acquisition and sampling settings, software/versioned processing recipe, explicit limitations, traceable file IDs from the existing custody-controlled evidence vault, individual checklist observations and original source citations, signed-in reviewer and conclusion are captured as new `MethodVerificationReview` records. Source bytes and lengths are verified against their recorded SHA-256 digests before attachment; each method snapshot has its own source-bound digest. PostgreSQL rejects later updates/deletes via an append-only trigger in additive migration `20261201175000_method_verification_studio`. Every revision creates a new audit event, not an overwrite.

**Constrained uncertainty worksheet:** `src/lib/method-studio.ts` computes `u_c = sqrt(sum((c_i*u_i)^2))` and `U = k*u_c` for a **linearized model with independent/uncorrelated inputs only**, with operator-entered standard uncertainties, sensitivity coefficients, Type A/B attribution, basis, units, independence rationale and coverage factor k (1–5). No assumption is made that k gives a particular confidence level. The system **does not** handle correlations/covariance, nonlinear propagation, effective degrees of freedom, traceable Type A/B evaluations, bias correction, or automatically validate instrument performance. It cannot determine measurement conformance. Values are hypothetical until checked by a competent assessor. The user must justify input units/scale and independence; the worksheet is not a general GUM solver.

**Integrated technical controls:** The latest current method package and conclusion are shown in the source-bound SMAP sufficiency metrics; changing to a new method revision affects the provenance digest of P02–P07 sufficiency reviews. Positive SMAP `Conforms` answers in key technical phases **P03/P06/P07** cannot satisfy report readiness unless a current, fully reviewed and source-consistent method package exists in addition to the v4.1 per-criterion evidence verification. This does not auto-update audit answers, findings, corrective actions or independent report approvals. Legacy audits are unchanged.

**Test coverage:** CI database test creates a SMAP profile project, verifies technology restrictions against an areal project, stores an immutable stylus package linked to an existing synthetic source, checks 3/4→5→10 uncertainty arithmetic, rejects malformed check orders, missing/duplicate evidence and invalid independence assumptions, verifies source history/authorization and checks integration into report/sufficiency without auto-certification. Do not use customer data; local-only prototype.


## v4.4 — Analysis Workflow Assurance (WAP-2026.1)

Surface Audit has pivoted toward **independent technical assurance of workflows generated by MountainsMap and other surface-analysis/instrument software**, rather than building another surface-parameter calculation product. The protocol is a new, original, ten-area workflow evidence framework integrated with SMAP. See the [milestone and new-chat continuity log](MILESTONE_LOG.md) and [technical project handoff](PROJECT_HANDOFF.md).

The new `/audits/:id/workflow-assurance` workspace supports an operator-created evidence bundle: an **original PDF or TXT analysis report** in the existing SHA-256 evidence vault, plus a separate strict UTF-8 TXT **JSON manifest** documenting the reported analysis steps, exact step/page locators, technical settings, provenance claim and reported parameter values. It **does not parse PDF text or native MountainsMap projects** and does not verify the truthfulness of an operator transcription. It is an interoperable manual audit protocol and data format, not a proprietary vendor integration.

The app maps documented statements to ten review domains: specification, acquisition, instrument, calibration, sampling, form removal, filtering, parameter calculation, uncertainty, conformity decision. Each is marked only as a **documented lead**, **partial description**, or **not described** with a technical follow-up question. Missing steps are not presumed nonconformities. Operator-recorded dispositions (needs clarification, technical exception, reviewed with limitations) and original-source identifiers/standards/method fingerprints are stored in append-only PostgreSQL records via `WorkflowAssuranceReview` (migration `20261202130000_workflow_assurance`). A new source or governing standard/method change can stale a previous review. Selected SMAP sufficiency records and report-readiness safeguards reference the external workflow only when such a review exists; nothing automatically certifies or marks conformity.

This remains an explicitly local-development, synthetic-evidence product. Always inspect the original PDF/report independently, verify applicable licensed standards and customer drawings, and obtain a competent technical assessor's judgment. For milestone status, branches, PRs and how to continue in a new conversation, **read [MILESTONE_LOG.md](MILESTONE_LOG.md) first**.

Operator instructions and a complete synthetic manifest example: [Analysis Workflow Assurance Source Guide](docs/WORKFLOW_ASSURANCE_GUIDE.md).


## v4.3 — Measurement Data Replay (MDR-2026.1)

**Purpose:** Reconstruct simple, testable numerical transformations from a frozen, audit-linked **original height file**, and preserve reproducible results without pretending to calculate standards-defined roughness parameters. New `/audits/:id/data-replay`, linked from SMAP, Method Verification Studio, Guided Execution and the Evidence Sufficiency workbench.

**Strict input contract:** UTF-8 TXT from the existing 1 MiB / 40-file evidence vault. Profile files use the exact header `x,z` (two or more samples, strictly unique regularly spaced x coordinates). Areal files use `x,y,z` with a **complete, regularly spaced rectangular grid** (at least 2 × 2); any row ordering is accepted. 2–5,000 finite, bounded numeric points, max 1 MiB, no missing samples, duplicate coordinates, extra columns, formula text, nonnumeric cells, irregular steps, unit auto-inference, vendor formats or external network use. Invalid rows are rejected rather than quietly interpolated. The authenticated reviewer selects original source, relevant SMAP measurement mode, explicit lateral and height units, processing approach, optional current method-review fingerprint, and an explanation of limitations.

**Transparent numerical scope:** `src/lib/measurement-replay.ts` implements two elementary transformations: mean-height centering, or least-squares line (profile) / least-squares plane (areal) removal. It computes the population mean absolute deviation of the residual height sample, root-mean-square residual height, peak-to-valley sample range, and bounded downsampled residual preview (≤180 points). Reference values may be entered **only if they represent the same descriptive metric and processing**, with an explicitly entered absolute comparison tolerance; the system reports differences but never a conformity verdict. These are **not ISO 21920/25178 specification operators and must not be relabeled Ra, Rq, Sa, Sq**. No actual filtering/nesting-index selection, outlier strategy, missing-point correction, calibrated measurement uncertainty, acceptance/guardband calculation or certified result is implemented. Mean centering and least-squares trends alter the result; they are not presumed to be the correct engineering operations for an external specification.

**Provenance and audit integration:** `GET/POST /api/audits/:id/data-replay` is local-only, authenticated, profile/areal-mode locked, audit-revision checked and read-only for completed audits. On a successful calculation it stores settings, original file ID/SHA-256, optional *current* method review ID/fingerprint, deterministic bounded numerical output, user-entered comparison values and rationale. The source/settings/result SHA-256 is generated from canonical JSON; PostgreSQL cannot make it spuriously stale by reordering JSONB keys. New additive migration `20261202100000_measurement_replay` adds append-only `MeasurementReplay` rows and SQL UPDATE/DELETE prevention. GET projects source/linked-method staleness and output fingerprint integrity without editing historical results. New processing replays enter the current SMAP P06/P07 source-basis fingerprint, so an earlier human evidence sufficiency attestation is reevaluated when processing evidence changes; **the replay never self-awards VERIFIED**. SMAP reports summarize provenance, replay count and declared descriptive comparison flags. Legacy audits are unaffected.

**Scientific validation examples in CI:** Profile samples `x,z = (0,0),(1,2),(2,0),(3,2)` yield centered MAD=1, RMS=1, range=2; least-squares slope=0.4, MAD=0.8, RMS=sqrt(0.8). Areal `(0,0,0),(1,0,0),(0,1,0),(1,1,4)` yields centered MAD=1.5, RMS=sqrt(3), and plane-removed RMS=1. No external "certified" value is asserted. PostgreSQL integration checks source custody, immutable audit provenance, digest stability, revision conflicts, wrong mode, malformed grids, unauthorized access and report integration.

**Boundaries:** Never upload real customer measurement records until access/security/policy readiness is professionally evaluated. The prototype is local-only. These elementary numerical checks provide transparent demonstrations of computation; full standards-compliant surface parameters, reference test suites, controlled instrument acquisition formats and actual certified calculations remain later scientific validation work.

### Optional local PDF intelligence (v5.4)
Install trusted, maintained Poppler utilities (`pdfinfo`, `pdftotext`) on the local server PATH (Ubuntu: `sudo apt install poppler-utils`; Windows/Anaconda: `conda install -c conda-forge poppler`). Restart the app after installation. Evidence Intelligence exposes local PDF previews and candidate technical topics; the optional AI review can select pages from one PDF per analysis. Original files are unchanged. Only selected derived text is transmitted with explicit consent. Limits: first 12 physical pages, 12,000 characters/page, 36,000 total, 5 seconds per utility; scanned, encrypted, damaged and omitted pages require manual review. Text extraction is not OCR, technical verification, or a substitute for inspecting original plots/tables. Use synthetic data only in the local prototype.
