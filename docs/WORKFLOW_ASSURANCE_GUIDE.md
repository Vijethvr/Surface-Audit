# Analysis Workflow Assurance — Source Preparation Guide

This guide is for the private Surface Audit prototype, v4.4 (**WAP-2026.1**). The goal is to **audit the technical validity of a measurement workflow from upstream analysis software**—not repeat the software's filtering, surface-parameter or image-processing functions.

## How to prepare a source bundle

1. **Keep the original analysis report.** Export a report from MountainsMap or other instrument/analysis software to **PDF** (or an existing native plain-text report). Do not alter its contents. The evidence vault verifies its file bytes and stores a SHA-256 digest; that is *integrity*, not third-party authenticity. A MountainsMap PDF report is supported as an **opaque original document**, not a machine-readable proprietary workflow format.
2. **Prepare a separate workflow manifest** as UTF-8 JSON text in a file ending in `.txt`. The prototype does not accept a vendor-native project file or `application/json` upload; use the supported `text/plain` custody path. Preserve the actual step order, operator settings and exact report page or workflow-step reference. For unknown settings, use `{}` rather than guessing values.
3. **Choose the correct frozen SMAP audit:** PROFILE for a profile-based result, AREAL for an areal map. Attach both sources to the relevant SMAP criterion and select them in the **Analysis Workflow Assurance** workspace.
4. **Inspect the ten-area mapping.** `NOT_DESCRIBED` means a category has no manifest step, `PARTIAL_DESCRIPTION` means a step lacks source locator or settings, and `DOCUMENTED_LEAD` means some identifying information was supplied. None is a conformity finding.
5. **The reviewer must inspect the original source**, challenge missing settings, confirm applicable contractual standards, and record a documented review disposition. Source- or governing-context changes can make the review stale. Formal SMAP conformity assessments and findings remain independent.

## Minimal illustrative JSON manifest

Save the following contents as `synthetic-workflow-manifest.txt` (not a PDF; not a claim that MountainsMap directly exports this schema).

```json
{
  "schemaVersion": "WAP-2026.1",
  "sourceApplication": "Illustrative analysis software",
  "applicationVersion": "Version to verify",
  "captureBasis": "REPORT_TRANSCRIPTION",
  "mode": "AREAL",
  "measurementId": "SYN-AREAL-001",
  "reportIdentifier": "SYN-REPORT-001",
  "steps": [
    {
      "id": "step-1",
      "kind": "SPECIFICATION",
      "sequence": 1,
      "description": "Specified areal parameter and tolerance examined",
      "settings": {"parameter": "Sa", "drawing": "SYN-2026 Rev A"},
      "locator": "Report page 1, drawing reference"
    },
    {
      "id": "step-2",
      "kind": "ACQUISITION",
      "sequence": 2,
      "description": "Areal topography acquired using a documented instrument configuration",
      "settings": {"field": "5 × 5 mm", "locations": "3"},
      "locator": "Report page 2, measurement details"
    },
    {
      "id": "step-3",
      "kind": "FORM_REMOVAL",
      "sequence": 3,
      "description": "Form removal described but numerical method was not recorded",
      "settings": {},
      "locator": "Report page 3, workflow history"
    },
    {
      "id": "step-4",
      "kind": "PARAMETERS",
      "sequence": 4,
      "description": "Calculated parameter table appears in the source report",
      "settings": {"unit": "µm"},
      "locator": "Report page 4, parameter results"
    }
  ],
  "reportedResults": [
    {"symbol": "Sa", "value": "0.42", "unit": "µm", "locator": "Report page 4"}
  ]
}
```

All example records are **synthetic**. Reported `Sa` is a transcription, **not recalculated**. The manifest's `captureBasis` is an operator-entered assertion; it is not vendor-authenticated.

## Expected audit follow-ups

A competent auditor may ask:
- Which contractual specification and published edition govern the indicated parameter?
- Which instrument and objective, stylus or other sensor settings were used for this material and feature scale?
- What number of measurement locations, repetitions and surface preparation was appropriate?
- Which association/form-removal method, filter types, nesting indices and software settings were actually used?
- Does the report demonstrate calculation of the correct parameter under the specified operator?
- How were missing heights, outliers, edge effects or slope/reflectance limitations addressed?
- What is the uncertainty model and which decision rule governs a conformity statement?
- Can the auditor independently trace each conclusion to a record, a report page and a qualified technical review?

**Missing documentation is a lead for investigation, not by itself proof that the upstream software or operator did anything incorrectly.**

## Supported and unsupported formats

| Input | Supported now | Interpretation |
|---|---|---|
| PDF report | Yes, stored in evidence vault | Opaque source; manual inspection only |
| TXT report | Yes | Original source; manual inspection |
| WAP JSON manifest saved as TXT | Yes | Strict, small structured transcription or separately sourced data |
| MountainsMap project/native document | No | Not reverse-engineered or parsed |
| Automatic PDF/OCR step extraction | No | Future controlled/validated, offline-only possibility |
| Excel, Word, RTF, proprietary workflow tree | Not directly | Use original PDF/TXT evidence where available, then transcribe manifest |
| Parameter computation or ISO conformance | No | Belongs to specialized software and competent technical judgment |

## Security and integrity

The current application is loopback-only, uses the existing local authorization/origin gate, stores source bytes in PostgreSQL with recorded SHA-256 hashes, and keeps independent review history immutable through the database trigger. It is not ready for unrestricted third-party upload or customer-production use. No extracted source text is sent to third-party services by this milestone.

## Continuity

See `MILESTONE_LOG.md` for current PR state, next milestone, architecture and new-chat prompt.
