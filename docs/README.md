# Maintainer documentation — start here

Read this if you're taking over the Northern Regions Rally results site, moving it to another platform, or fixing something. It doesn't assume you were part of how the site was built.

**Recovery entry point:** [recovery.md](recovery.md) inventories the entire solution, safe
restore/rollback, provider boundaries, private recovery requirements and failure diagnosis.
Read [AGENTS.md](../AGENTS.md) and [releases.md](releases.md) for the mandatory
**documentation update before EVERY push** and current local/deployed scope.
For annual operation start with [season-lifecycle.md](season-lifecycle.md).
Public Git cannot recover private Firestore/Auth/config/History/source data by itself.

## What the system is

There are two parts:

- **A public results site** for the MSA Northern Regions Regional Rally Championship and independent RallyeSport competition. One persistent NR/RS control selects the public context; NR is the default.
- **An admin page** where results and competitor details are maintained. Admins sign in with Google.

The admin's **RallyeSport** workspace separates events/results, season setup, eligibility
and scoring checks. **Logic explorer** is a screen-shareable, read-only reference to
archived NR, RS and shared processing paths, with conditional outcomes and source links;
it does not document the v2 simple points profile.
The v2 code release includes a **PDF exports** menu in the admin that exports
published classifications only; see
[the export instructions](data-entry-guide.md#classification-pdf-export).
**Admin guide** in the signed-in v2 workspace walks through the operating
workflows, with a topic search and screen shortcuts. It is not a public-site
page. Its static instructions ship in the public admin bundle; never include
private results, identifiers, backup locations or access instructions there.
The **Entries received** extension displays independently maintained RS
entries inside the shared Classification tab before a result exists, then retains
them separately after results. Its empty-entry code release is deployed;
first-real-entry publication/acceptance is still pending. See
[the workflow](data-entry-guide.md#rs-entries-received) and release ledger.
See [the admin workflow](data-entry-guide.md#rallyesport-workspace-and-logic-explorer).
The explorer is UI-gated, not confidential: its static content is public source code.
The reviewed entry-based RS policy and launch/R1-R4 migration contract
are described in [the schema/migration record](data-model.md#entry-based-policy-migration).
After the compatible-code release, the coordinator reported the separately authorized
audited 2026 policy activation completed on 2026-11-11. See the release ledger and recovery
entry for that confirmation and the now-required paired data/code rollback sequence.
The coordinator also reported the separately authorized reviewed RS source class-order
activation on 2026-11-12; see [recovery.md](recovery.md) for its boundaries and rollback.

The v2 public entry and the signed-in v2 admin provide a common workspace
for supported NR and RS preparation, timing, results, class assignments and simple
configurable points. Existing published seasons retain their scoring until an explicit
reviewed transition. The local v2 candidate uses **Review & publish** for saved
crew, car, vehicle and stage-label corrections for supported classifications.
Source-backed RS car-number and RS stage-label corrections are held for older
public-reader compatibility; other supported corrections remain available.
Linked RS timing still follows NR; saved adjustments and
class drafts are retained. Changes to the makeup of a linked roster or stage
programme and exceptional source imports have separate limits. Start with the
[v2 workflow](data-entry-guide.md#v2-admin-workflow) and
[release/recovery boundaries](recovery.md#v2-interface-and-data-compatibility).

NR results come from official classifications, never from live timing. The v2
code release also supports reviewed marshals' event-specific RS stage spreadsheets
as explicitly provisional results; see [the intake contract](data-model.md#rs-raw-timing-contract-local-code-only).
NR standings, points and stage graphs are calculated in the visitor's browser from raw
NR results each time a page loads; NR does not store derived scoring snapshots.
RallyeSport is a separate competition: its validated scoring snapshots are stored with
the published RS data and never feed NR standings or statistics.

## Where everything lives

| What | Where | Who can see it |
|---|---|---|
| Code and these docs | GitHub repository `nrrally/nrrally.github.io` (organisation `nrrally`) | Public. It holds no results or personal data. |
| Live site | https://nrrally.co.za/, served by GitHub Pages | Public |
| Admin page | https://nrrally.co.za/admin/ | Anyone can open the page, but only Google accounts on the admin list can read or change data |
| Results data, competitor profiles, history | Firebase project (Cloud Firestore, Johannesburg region) | The published copy is public. Everything else is admins only. |
| Official PDFs, data-decision notes, backups, full test kit, access/config recovery register | Privately maintained archive and recovery package, outside the repository | Private; custody and completeness must be verified |

## The five rules the system is built on

1. **Recorded classifications, not live timing.** Preserve supplied source facts and distinguish manual entry from an official source.
2. **Store what's printed.** Times, penalties and positions are kept exactly as printed. Corrections are made through overrides, never by editing printed values.
3. **Keep competitions and historical outcomes separate.** The shared `simple-v1` points calculator can be configured independently for NR and RS. Archived policies remain unchanged until explicitly reviewed and transitioned. NR is derived in the browser; RS scoring snapshots are published with RS data and never feed NR statistics.
4. **Every override explains itself.** Each override carries a reason. Detailed RS review provenance stays in admin records; public views use concise scoring labels and source notes, not repeated reviewer commentary. `node tools/report.js <year> <backup.json>` lists the recorded decisions.
5. **Every publication is reviewed and kept.** Each publish records who/when and document before/after. Undo stages earlier versions, not a full project/photograph restore. Admin-list and owner/provider changes are outside this flow.

## Documents

- [recovery.md](recovery.md): comprehensive reconstruction inventory, private recovery package, versioned/atomic restoration, hosting/credentials, boundaries and diagnosis.
- [season-lifecycle.md](season-lifecycle.md): pre-season calendar-only setup, unknown/partial/entry-only behavior, date semantics, annual guide review and event/default/archive lifecycle.
- [releases.md](releases.md): mandatory before-every-push checklist, baseline and local release/validation record.
- [data-entry-guide.md](data-entry-guide.md): how to load a round's results correctly, how the import and its checks work, and the judgement calls.
- [architecture.md](architecture.md): the parts, how data flows, the security model, and what to change to move platforms.
- [display-consolidation-plan.md](display-consolidation-plan.md): NR/RS assessment and completed local phases 1-6: shared Home/calendar/winners, standings, results/graphs/stages, Crews/profiles and Sources/Info through read-only adapters. Includes the whole-site audit and compatibility boundaries; sporting rules and colours stay distinct. Release requires separate approval.
- [firestore.rules](firestore.rules): the database's access rules, to paste into the Firebase console.
- [data-model.md](data-model.md): every data file and field.
- [scoring-rules.md](scoring-rules.md): how points, classes, eligibility, ties and stage graphs are calculated.
- RallyeSport event/results/scoring boundaries are described in [scoring-rules.md](scoring-rules.md) and [data-model.md](data-model.md); its calculations never feed NR standings or statistics.
- [decisions.md](decisions.md): why it's built this way, and its known limitations.
- [runbook.md](runbook.md): routine tasks, incidents, backups and handing over.
- [testing.md](testing.md): how to check a change before it goes live.

The repository's top-level `README.md` is the admin's user guide: how to set up the site and how to add results.
