# Data model

The isolated, undeployed structural-correction repair adds optional private
preparation `manualSourceArchive` records. Each records `year`, `resultId`,
the complete preceding linked result as JSON `snapshot`, its SHA-256 `digest`,
and attributed `actor`, `at`, `operationId`, `reason`. These records are appended
by reviewed manual detach, retained by ordinary edits, and excluded from public
projections. They preserve original observations independently of a subsequent
link's new reviewed baseline. Existing exact History undo/backup restore remains
available; compatible host/frame `nrrally-v2-host-31` and AI validation are required.

All data is JSON documents.
- **In the admin and the tools,** each document has a path (`data/site.json`, `data/seasons/2026/rounds/R4.json` and so on).
- **In the database,** each path maps to one document id, and the JSON is stored as text in the field `json`.

Data is stored in a stable layout (`prettyJson` in `engine.js`), so the history's before and after texts stay readable.

| Path (admin, tools, backups) | Database document (working data) | Published copy (read by the website) |
|---|---|---|
| `data/site.json` | `docs/site` | `public/site` (without `repo`) |
| `data/people.json` | `docs/people` | `public/people` (only id, name, aliases, bio, photo, links) |
| `data/membership-numbers.json` | `docs/membership_numbers` (admin-only) | not published |
| `data/seasons/<year>/season.json` | `docs/season_<year>` | `public/season_<year>`: `{ "season": …, "rounds": { "R1": …, … } }` |
| `data/seasons/<year>/rounds/<id>.json` | `docs/round_<year>_<id>` | included in `public/season_<year>` |
| a profile photo | `photos/<personId>`: `{ b64, type }`, a JPEG up to 640 px | the same document (public) |

## V2 working and published data

`data/v2-preparation.json` maps to the admin-only `docs/v2_preparation`.
It holds private season/rally/programme plans, vehicles, draft crews, class
assignments, worksheets and detailed timing adjustments; it has no public
projection. Saved changes use the existing protected History, backup, revision
and undo flow. Unfinished controls still in the open frame are not saved and
are not included in a backup.

An explicitly reviewed `simpleScoring` profile on the NR season or its
`rallyesport` object has `kind: "simple-v1"`, `classScale`, `overallScale`,
and `classScales` keyed by normalized class. Point values are non-negative
strings. A zero-only list disables that component; missing finishing-place
awards are unavailable rather than inferred. Assigned classes are retained
separately from source classes. `nrPointsUnconfigured` in the public projection
means later-season NR points have not been established; future RS scoring is
likewise unavailable without a supported profile.

V2 timing and preparation records extend existing provenance shapes. Original
observations remain distinct from effective corrections; saved adjustment
details and sporting changes are published together with grouped History and
undo. Older validators can reject newer shapes, so retain compatible code after
these fields are saved or use a separately authorized coordinated data restore.
See [recovery.md](recovery.md#v2-interface-and-data-compatibility).

Other database documents:

| Document | Contents |
|---|---|
| `history/<publish>-<n>` | `{ group, at, by, message, path, kind, before, after }`: one per changed document per publish. `before` and `after` are the document's text, or `null`. Photos are listed but their content isn't kept. Admin-list saves do not create these entries. |
| `config/admins` | `{ emails: ["name@gmail.com", …] }`, in lower case. |
| `config/revision` | `{ n, at, by }`, increased by every publish. |

**AI preparation metadata.** Imported season and round documents may contain `_aiImport`. It is admin-only: retained in working data, private backups and history, and removed from the public projection. Season metadata stores version, supported rule declarations and cited sources, approval and a canonical settings/calendar signature. Changing those settings invalidates approval until a human reviews them. Round metadata stores reviewed source/coverage/evidence; it never contains computed points. Old seasons without this field retain legacy behavior.

**Import contract.** `assets/ai-import.js` exports `contract` with the exact version-1 nested schema, evidence-reference conventions, supported policy and limits. The envelope is `{format:"nr-rally-ai-import", version:1, task, target:{year,roundId}, baseToken, sources, rules, season, competitors, rounds, issues, coverage, evidence}`. Unknown properties are rejected. `season`/`rules` are null for competitor/results tasks. Competitors use task-local references; the site resolves them and allocates stable profile IDs. Results use those references, explicit statuses and printed times, not executable instructions, arbitrary database paths or precomputed points.

A saved local preparation file has `format: "nr-rally-ai-draft"`, version 1 and `state` containing task/target, source checklist, returned text, pack token and a local base snapshot. It is not a database backup, contains private context and cannot be restored through the backup workflow.

Result coverage requires `classification: {batchIndex:1, totalBatches:1, pages:[...], totalPages, totalRows}`. Pages must list the whole source document exactly once, and totals must reconcile with all result rows. Multiple or incomplete page/batch responses must be combined outside the site before import; they cannot replace or append to a round individually. Other coverage kinds omit this field. Round review metadata records `finalityAcknowledged` when the admin explicitly acknowledges a provisional or unclear classification; it is not an official-final confirmation.

The public projection adds `finalityUnclear` for AI-imported rounds whose status is neither explicitly final nor provisional. Public classification badges then say finality is unclear, rather than assuming final; private review metadata still remains excluded.

**Backups.** A backup downloaded from the admin is one JSON file:
```
{ "format": "nr-rally-backup", "version": 1, "exportedAt": "…", "exportedBy": "…",
  "docs": { "data/site.json": {…}, "data/people.json": {…}, "data/seasons/2026/season.json": {…}, … },
  "photos": { "<personId>": "<JPEG as base64>" } }
```
`tools/validate.js`, `tools/report.js` and the test kit read backups directly.

The backup contains the current browser working draft, not necessarily published data,
and only supplied/referenced profile photos. It excludes History, config/admins,
revision, public snapshots, orphan photos, Auth, rules and provider configuration.
It is not a point-in-time full-project export. Restore stages whole working-document
replacement, entry-evidence-loss review and supplied photos; it does not prune/restore
every photo record or recreate external accounts. See [recovery.md](recovery.md#precisely-what-the-app-backup-does-and-does-not-do).

## Private membership numbers (code deployed; no data populated)

`data/membership-numbers.json` is a private sidecar keyed by stable competitor profile
ID, with `format: "nr-private-membership-numbers"`, version 1, and per-person
`msaNumber` (a digit string, preserving leading zeroes) and `rsNumbers` (an array of
digit strings). The sidecar is deliberately separate from `data/people.json`: the
public people projection remains the explicit `id`, `name`, `aliases`, `bio`, `photo`,
and `links` allowlist, and the sidecar has no public projection.

The competitor editor maintains these fields; there is no roster-upload interface.
The one-time supplied-list reconciliation stays in protected session tools/artifacts,
not source control. Only unique exact canonical profiles qualify for that import;
aliases, suffix differences, duplicates, missing/TBC and existing conflicting values
remain unresolved. The supplied roster has no explicit as-of date. Publication
validation rejects invalid digit strings, orphan profile references and duplicate
MSA/RS numbers. These fields never determine eligibility, scoring, standings or starts.

The sidecar uses the existing admin-only `docs` rule and the existing admin-readable,
create-only `history` rule; no rule change or new collection is needed. A publish that
changes it uses the standard per-document update-time and global revision preconditions,
and records the sidecar's before/after JSON in protected History. Backups also include
the sidecar, so they contain private identifiers and must stay in the protected recovery
archive. Restore preserves existing values or blocks on a conflict. History undo
restores its exact before-image only while the current sidecar equals its recorded
after-image; otherwise it blocks. A
profile merge moves the values only if they do not conflict, and a profile with saved
numbers cannot be deleted until they have been safely merged. Retire/reload old admin
tabs before later edits. A private-number-only publish does not rewrite any public
snapshot; it updates only the private working document, protected History and global
revision.

The existing admin PDF export includes saved 2026 numbers through a stable-profile-ID
join against protected data and an exact public/private profile projection check.
It rechecks authorization plus revision/document versions before and after generation.
Unresolved or ambiguous crew roles remain unjoined and retain the standard missing-number
placeholder; an explicit PDF/admin notice counts omitted roles. A genuinely invalid
sidecar, duplicate profile ID or public/private snapshot conflict still blocks export.
The original scoresheet generator runs in an opaque sandbox with a restrictive CSP,
using only locally hosted SHA-384-pinned jsPDF/AutoTable files. Private numbers never
reach CDN code, public documents or the public site. The privacy notice covers this use.
The reviewed code-only release is deployed, but no membership values have been
written to Firebase. Import remains held pending separate explicit authorization,
then verified compatible
deployment, fresh protected backup, current live-rule and revision checks, and a
conflict-free fresh preview.

## Conventions

- **Times** are strings exactly as printed: `"m:ss.s"` for stage times (e.g. `"12:36.3"`), and `"h:mm:ss.s"` or `"m:ss.s"` for totals and penalties.
  - `null` or `""` means no time.
  - NR calculations retain their existing 0.1 s `parseTime` behavior. RS graph observations use a separate parser that preserves the supplied decimal precision, including hundredths, for stage ordering, differences and labels.
- **Classes** are stored upper-case with no spaces (`"NR1"`). `normClass` removes spaces and upper-cases, so `"NR 1"` becomes `"NR1"`.
- **People** are matched by name, ignoring case, accents and repeated spaces.
  - `"Jan van der Merwe"` and `"Jan Van Der Merwe"` match the same profile.
  - Other spellings go in that profile's `aliases`.
  - Classification-only names that match no profile retain the legacy automatic profile creation on publish.
    Unresolved entry-list names require an explicit existing-profile/verified-alias or new-person decision first,
    even when also printed in a classification. This is checked again after revision rebase.
- **Ids** are normally lower-case slugs (e.g. `jan-van-der-merwe`), but existing non-slug profile IDs remain supported.
  Public profile links URL-encode the ID and HTML-escape the attribute, then decode the route segment once.
  A person's id never changes when they're renamed.

## site.json

| Field | Type | Meaning |
|---|---|---|
| `siteName`, `tagline` | string | Header name and the strapline on the home page |
| `currentSeason` | number | The season the site opens on |
| `seasons` | `[{year, label}]` | Every season the site offers (each needs `seasons/<year>/season.json`) |
| `info.intro` | string | Intro text on the Info page |
| `info.documents` | `[{title, url, note}]` | "Useful links" on the Info page |
| `social` | `[{network, label, url}]` | `network` is one of facebook, instagram, whatsapp, youtube, tiktok, x, website. An empty `url` shows "Coming soon". |
| `contact` | `{email, note}` | Shown on the Info page. An empty email is hidden. |
| `repo` | `{owner, name, branch}` | Not used any more (it was used when the data was kept on GitHub). It isn't published. |
| `activeRally` | optional `{enabled, name, url, activationId}` | Manually controlled public active-event warning. Absent means disabled. Included in `public/site`. |
| `analytics` | optional `{enabled, measurementId}` | Optional public GA4 background tracking. Absent means disabled. Included in `public/site`. |

`activeRally.enabled` is a boolean, `name` is at most 120 characters (non-empty when enabled),
and `url` must be HTTPS on exactly `nrcsa.co.za` or `www.nrcsa.co.za`, without credentials or
a custom port. Official event paths, queries and fragments are supported. `activationId` is
an opaque 8-80 character identifier (`A-Z`, `a-z`, digits, `_`, `-`), generated by the admin.
It is a dismissal scope, not authentication. Calendar dates, season status and entry lists do not
enable the notice. There is no initial database migration or live write.

These settings use the ordinary whole-site staged edit, atomic publication, revision rebase,
History and backup/restore flows. Publication of changed enabled settings renews `activationId`,
including restore and undo, so a visitor who bypassed an earlier activation sees a fresh notice.
Unchanged active settings retain their ID on unrelated publications. Restoring a legacy backup
without this field disables the notice only when published; review that site diff deliberately.
Concurrent site edits conflict rather than overwrite; unrelated-document rebase retains the
latest site settings. No collection, Firestore rule, result or scoring change is involved.

`analytics.enabled` must be a boolean. `measurementId` must be a string matching `G-` followed
by exactly 10 uppercase ASCII letters or digits; an empty string is allowed only when disabled.
Unknown fields, non-GA4 IDs, whitespace and malformed values block publication, including after
revision rebase or backup restore. Validation messages do not echo supplied IDs. No real ID belongs
in source, fixtures, documentation or development logs. The Measurement ID is public in the
published settings and browsers; it does not grant account or database access.

Analytics uses the same whole-site staged editing, atomic working/public/revision/History commit,
backup and undo as other site settings. Database History intentionally retains the site's before/after
settings, including the ID, and attributes publication to the signed-in admin. Same-site edits
conflict; unrelated-document rebase retains and validates the latest configuration. Restoring a
legacy backup removes analytics only when published; undo can restore its previous configuration.
No migration, live initial write, new collection or Firestore rule is required. Old tabs read changes
only on refresh. Visitors' `nr-analytics-choice` (`on`/`off`) is browser-local, never a database setting.

## people.json

```json
{ "people": [ { "id": "jan-van-der-merwe", "name": "Jan van der Merwe", "aliases": ["Jan Van Der Merwe"],
                "bio": "", "photo": "", "links": { "instagram": "https://…" } } ] }
```

- `photo` is empty, `db:<id>` (a photo stored in the database under `photos/<id>`), or an `https://` address.
- `links` keys: instagram, facebook, youtube, tiktok, x, website.
- Bios, photos and links are only published with the person's consent.

## seasons/<year>/season.json

| Field | Meaning |
|---|---|
| `year`, `championship`, `shortName` | Identity of the season |
| `status` | `planned`, `in progress` or `complete` |
| `pointsScale.overall` | Points for 1st, 2nd, 3rd… overall. The 2026 scale is 20 down to 1. |
| `pointsScale.cls` | Points for 1st, 2nd, 3rd… in class. The 2026 scale is 30, 26, 23, 20, 18, 17 … 3. |
| `minStarts` | Starts needed to be eligible (2026: 5) |
| `classes` | `[{id, desc, classOnly?}]`. `classOnly: true` (e.g. NR0) scores class points but no overall points. |
| `classMap.drivers` / `classMap.codrivers` | `{personId: class}`: the class a person is scored in all season, when it differs from what a sheet prints |
| `msa` | `{label, url, generated, confirmedRounds[]}`: the official standings, and which rounds' points have been checked against them |
| `documents` | `[{title, kind, date, url}]`: SSRs and other documents for the Info page |
| `events` | `[{id, name, short, dates, venue, surface, links:{results, entryList, srs, noticeboard, spectatorGuide}}]` |
| `rounds` | `[{id, eventId, day, date, results}]` in calendar order. A round's number is its position in this list. `results: true` means a round file exists; the site only loads rounds with this flag. |
| `notes` | Season-level data notes, shown on the site's "Sources & data notes" page |
| `rallyesport` | Optional, independent RS events/classifications and RS-only decision inputs; absent means no RS data. See below. |
| `nrNationalEntries` | Optional 2026 event-scoped, reviewed National entry context; display-only. See below. |

### Reviewed National event entries

The optional working field has this shape (illustrative values only):

```json
{"year":2026,"events":[{"eventId":"event-id","noticeboardUrl":"https://webapp.sportity.com/event/example",
  "sourceUrl":"https://app-cdn.sportity.com/example.pdf","sourceSha256":"<64 lowercase hex characters>",
  "entries":[{"car":"1","driverId":"example-driver","codriverId":"example-codriver","nationalClass":"NRC3"}],
  "review":{"version":1,"reviewed":true,"digest":"<computed digest>","evidence":"Private review evidence"}}]}
```

Only exact event, car and two unambiguous stable printed-role IDs in National
NRC1–NRC4 entries and NR1–NR4 classified/DNF results from round 2 onward generate
notices; per-role championship credit must also match. NR0, DNS, R1, unsupported
seasons and RS do not generate notices. This does not change official results,
eligibility, awards, positions or scoring.

The admin enters the Sportity PDF URL, its independently verified SHA-256,
the event's currently linked Sportity noticeboard and reviewed crew identities,
then explicitly reviews the classification and source. The digest binds these,
the event's classification source/rows, resolved identities and round numbers.
Any change invalidates the review and blocks publishing until re-reviewed or
removed. This is a manual review workflow, not an automatic PDF download, list
parser, season-wide national register or proof that a third-party file was
retrieved correctly. Future source rows require fresh identity reconciliation
and review. Working data and History retain evidence; public projection includes
reviewed entries and digest but removes `review.evidence`. Do not stage a row
merely because names or car numbers look similar. Older admin clients must be
closed before activation. Backups preserve the field; restoring an older backup
or undoing an older History change can remove it and requires explicit review.
Demo mode omits the catalogue because
its public snapshot cannot reconstruct private review evidence.

Round `date` is strict date-only `YYYY-MM-DD` for calendar display; invalid/blank dates
remain unconfirmed, not normalized to another day. Event `dates` is supplied display
text, never parsed to infer round allocations. Public calendar status compares to
South African UTC+02:00 days, not the visitor timezone. Neither dates nor season status
activate the rally notice. Unknown venue/surface/links/day allocation stays blank.
Manual new-season settings are copied placeholders with no persisted rule approval;
classMap, MSA confirmations, notes/documents/events/results/entry lists start empty.
See [the yearly workflow](season-lifecycle.md).

Document `date` is a supplied string: the manual editor offers an ISO date input,
but the AI schema accepts strings and older/imported/backed-up sources may contain
free-form edition/date text. Info formats valid ISO dates and otherwise preserves the
escaped supplied text verbatim, including malformed ISO text rather than normalizing
it or claiming a scheduled date. Missing dates have no "Dated" prefix. This source
display does not relax strict round schedule/status validation.

## Optional RallyeSport season layer

### RS entries received

`season.rallyesport.entryLists` is optional and **independent of NR**
`season.entryLists` and `nrNationalEntries`. It records received public sporting
information, not registrations, classifications or eligibility decisions.
One list per existing RS event is supported; no NR event/day linkage is required.

```json
{
  "entryLists": [{
    "eventId": "existing-rs-event-id",
    "complete": false,
    "source": {"title": "Entries received", "date": "2026-11-16", "url": ""},
    "entries": [{
      "car": "301",
      "driverId": "synthetic-driver",
      "codriverId": "synthetic-codriver",
      "enteredClass": "RS4",
      "vehicle": "Synthetic vehicle"
    }]
  }]
}
```

This is a synthetic shape example, not a real crew or an event-creation instruction.
All shown keys are required within a list/source/row. An omitted `entryLists` means
no received lists; an empty `entries` array is an explicitly empty list, qualified
by `complete`. `complete` means coverage as at the supplied source date, not the
final starting field or proof no more entries will arrive.

`driverId` must identify an existing stable profile; `codriverId` may be `""`
when not supplied. Unknown IDs, the same person in both seats or multiple entries,
duplicate nonempty car numbers, duplicate/unknown RS event lists and unknown fields
block publication. No name/car/national-membership-based identity inference occurs.
Names display from the shared profiles; entry-only records do not create RS
Crews/profile result histories, starts or standings.

Car is `""` or 1-8 digits; entered class is `""` or normalized uppercase text
without spaces (up to 32 characters); vehicle is `""` or at most 200 characters.
These empty values mean **Not supplied**, not zero or a default class. Entered class
is a label only, including any supplied RS0: it never maps a result class, grants
eligibility or consults `nonScoringPeople`. The separate local result extension
supports explicit event-only RS0 review; an entry label alone never activates it.

Source title (1-200 characters) and a real ISO date are required. URL is `""`
or a public HTTPS URL without embedded credentials (up to 2000 characters).
The title can identify an authorized entries-received update without a public
entry PDF. Only public source identification belongs here: no contact/licence
data, local paths, private correspondence or roster metadata. Text must be trimmed,
control characters rejected and display escaped. Lists/rows each have a 1000-item
limit, with existing atomic Firestore document/request limits still applying.
The public projector explicitly copies only these fields. Working documents,
backups and History retain the list; it is not erased when results arrive.

`#/2026/rallyesport-event/<eventId>/classification?competition=rs` is an
event-addressed public route, distinct from existing result-ID routes (both remain
supported). It resolves the event's actual result if present; otherwise the shared
Classification tab shows the received list without fabricating a result. Graph
and Stage times require actual results. NR lists are never used as RS entrants.
The heading says the event is not yet held only before its supplied scheduled
date; on/after that date or with no date, it says results are not yet published,
without claiming the event ran.
Existing shared event-resource links can still point at an NR entry source without
claiming its crews entered RS. Supplied RS events are navigable even without a list.

After the one compatible static-code rollout, add/edit/remove received crews and
publish actual official results through the normal Firebase admin workflow. No
per-crew code change, rules update, new collection or initial schema migration is
required. Public readers reload to see newly published data; open tabs are not
realtime clients. New sporting policies or unsupported result semantics still
require reviewed code changes. See [the acceptance procedure](data-entry-guide.md#rs-entries-received).

`season.rallyesport` is an optional object in the same versioned season document:

```json
{
  "ruleset": {
    "code": "clubman-sprint-2026-v1",
    "year": 2026,
    "title": "2026 MSA RallyeSport Association Club Standing Supplementary Regulations — Rallysprint",
    "version": 1,
    "issueDate": "2026-07-09",
    "sourceUrl": "https://www.motorsport.co.za/wp-content/uploads/2026/07/2026-MSA-RallyeSport-Association-SSRs-V1.pdf"
  },
  "events": [{
    "id": "rs-event-id",
    "name": "Printed RS event name",
    "dates": "Source-backed display text",
    "nrEventId": "optional-explicit-NR-event-id",
    "roundNumber": 1,
    "rulesetConfirmed": true,
    "rulesetEvidence": "Event-specific applicability evidence",
    "countsForChampionship": true,
    "championshipEvidence": "Event-specific championship evidence",
    "doublePoints": false,
    "doublePointsEvidence": "Required only when doublePoints is true",
    "starterCount": null,
    "starterCountEvidence": null
  }],
  "results": [{
    "id": "rs-result-id",
    "eventId": "rs-event-id",
    "title": "Official classification",
    "status": "Final classification",
    "finalityReview": {
      "acceptedForScoring": true,
      "evidence": "Explicit reviewer confirmation; source wording remains unchanged"
    },
    "nrRoundId": "optional-explicit-NR-round-id",
    "source": { "file": "official-file.pdf", "url": "https://example.com/official-file.pdf" },
    "notes": [],
    "stages": [{ "id": "ss8", "label": "SS8", "nrStage": "optional-exact-NR-stage-id" }],
    "classMappings": { "printed-category-a": "RS2" },
    "classMappingEvidence": "Event-specific reviewed mapping evidence",
    "entries": [{
      "car": "1", "driver": "Stable-name-or-alias", "codriver": "Stable-name-or-alias",
      "class": "RS2", "status": "classified", "pos": 1, "classPos": 1,
      "times": ["01:23.4"], "stagePos": [1], "penalty": null, "total": "01:23.4",
      "timeEvidence": [null], "notes": [], "invited": false, "startEvidence": null,
      "identityReview": {
        "driverId": "reviewed-driver-profile-id",
        "codriverId": "reviewed-codriver-profile-id",
        "evidence": "Explicit reviewed assignment of the printed crew roles"
      }
    }]
  }],
  "nonScoringPeople": ["stable-person-id"],
  "starterMinimumReview": {
    "minimum": 6,
    "reviewed": true,
    "evidence": "Private provenance for the user-reported 2026 review; no written amendment supplied"
  }
}
```

Only the exact reviewed 2026 SSR V1 ruleset profile is currently recognized, and only
for 2026. Event-specific applicability is separately recorded; user confirmation
covers the privately reviewed 2026 classification set, including a pre-issue independent
event. Keep the event identities and supporting source records in the private review
archive; this does not establish applicability to future seasons or other competitions.
No real event/results are
preloaded. `nrEventId`, `nrRoundId` and
each `stages[].nrStage` are optional independent associations; stage arrays are explicit
subsets and are never aligned by date or position.
On public RS classifications, the RS stage count is the number of valid recorded times
within that result's explicit stage list; it is not evidence of a start or completion.
The linked NR source count is displayed separately only when `nrRoundId` resolves
unambiguously and exactly one row matches the car and stable driver/co-driver profile
IDs (or both rows have no co-driver). It uses the linked NR row's explicit `stages`
value; it is never inferred from a car number, name, or event date, nor mixed into RS
results or scoring. Malformed or ambiguous counts remain unavailable.
For public display only, a uniquely linked NR event or round can supply a missing RS
venue or surface. The adapter labels inherited values, keeps RS-owned values first,
and leaves ambiguous or conflicting day-specific values unavailable. This adds no
stored field, source relationship, classification or scoring data.
`roundNumber` is an optional positive integer, unique within the RS season, for explicit
RS championship numbering; it is never derived from NR rounds or event-array position.

For SSR 7.2's five-round double-points exception, `startDate` and
`doublePointsBulletinDate` are strict ISO dates. The engine requires an evidence note
and checks that the bulletin date is at least 14 days before the event; the bulletin
date and evidence remain private in the public projection. These dates are required
only when an event is marked double-points.

RS rows preserve printed RS position/status, class, each separately recorded stage
value, penalty and total. Missing values are null/empty, not zero; RS final status and
position are never inferred from sums. A source may be identified by HTTPS URL, source
file name or description; a local-only source need not be assigned an invented URL.
An optional entry `vehicle` is source vehicle/model text (string, at most 200 characters).
Absent/empty means not recorded in this RS source. Display may inherit a vehicle
from an explicitly linked same-season NR event's published result/entry-list rows
only with exact car and both printed stable-role identities and no conflicting
match; this never writes a derived vehicle into the source record. The original
field is validated, retained in the public projection and displayed in
results/profiles without affecting any score.
Existing rows need no migration or inferred enrichment. Older admin validators must not
be used after adding this field; see the local compatibility record in [releases.md](releases.md).

Optional `classOrderReview` is a private working-result object with `version: 1`,
`reviewed: true`, `digest: "sha256:<64 lowercase hex characters>"`, and nonempty
private `evidence` (up to 1000 characters, without control characters). The public
projection retains only version, reviewed flag and digest, not evidence. The digest is
an integrity check, not a signature or proof that a review actually happened.
`rallyeSportClassOrderDigest` hashes a version-tagged, typed canonical JSON snapshot
of result ID, event ID, title, status, NR round association, source file/URL/description,
notes, stage identities/labels/mappings and ordered public source row fields (car,
printed crew/class/vehicle/status, position/class position, times, stage positions,
penalty, total and notes). Missing and null are distinct. It deliberately excludes
private reviewer/identity/time evidence and scoring-only decisions. The literal stored
source URL is bound; changing it invalidates a review.

The review is accepted only when the digest matches, source identity is present,
all rows have unique cars and known RS2/RS4 source classes and supported statuses,
classified positions are positive, unique and contiguous, non-classified rows have
no positions, and any printed class positions agree with the within-source-class
overall order. A human must still verify complete source coverage: these mechanical
checks do not establish completeness. The helper uses printed class, independent of
scoring mappings or role eligibility. Printed positions stay printed; missing class
positions become visibly marked calculations in profiles and classifications only
when the reviewed snapshot matches. Unknown, changed, tied, conflicting or unsupported
snapshots receive no calculated positions; absent review preserves legacy behavior.
No scoring, source finality or technical-check status is changed.
RS2 and RS4 are the only configured championship classes. Other printed categories and
their rows remain in event results but block that event's scoring until supported;
they are never dropped or silently mapped to a championship class. `TEST` is preserved
as its own printed status, appears in event results, and never receives championship
points or a TEST championship table. It is not an alias for DNS or DNF.
An explicit `classMappings` map is scoped to its containing classification; keys are
normalized printed categories and values are supported scoring classes (`RS2` or `RS4`).
`classMappingEvidence` is required when a mapping is supplied. The entry's printed
`class` remains unchanged for event results; mappings are never inferred or copied to
another event/season, and `TEST` is never mapped into a championship class.

`identityReview` is optional, private evidence for a specific row whose printed crew
names cannot uniquely resolve one or both roles. Each supplied role ID must identify a
known profile; when both are supplied they must be distinct. An evidence note is required,
and printed names remain unchanged in the classification. The scorer and reviewed time-copy
matching use a reviewed role ID while resolving any unreviewed role independently from its
printed name. The public projection removes the evidence but carries only the reviewed
role-specific profile IDs as `publicIdentity`, so public result models and standings resolve
to the same people while printed source names remain unchanged. Do not assign identities
from a car number alone.

`finalityReview` is optional private reviewer evidence that accepts a supplied source
classification for scoring without changing its printed `status`, title or notes. It
requires explicit acceptance and evidence. The derived score row records `source-final`,
`source-provisional`, or `user-confirmed`. An explicit provisional heading without a
pending-check note does not need this review; the source
qualification remains visible and no technical clearance is implied. Review metadata is
removed from the public projection while the score basis remains available for truthful
disclosure. A source heading that looks final but its own notes say technical checks are
pending is not treated as independently cleared; it needs this explicit review before
event scoring.

An optional, separate `currentFinalityReview` on an NR working round or an RS working
result records an explicit later user confirmation that this exact classification is
currently final. It has `version: 1`, `confirmedFinal: true`, `digest`, and nonempty
private `evidence` (at most 1000 characters, no controls). Generate the digest with
`NREngine.currentFinalityDigest(result, 'nr'|'rs')`; validate with
`NREngine.currentFinalityAccepted(result, mode, true)`. The NR digest covers the
round's source/status/notes, stages and source rows; the RS digest reuses the existing
class-order source snapshot. Source or row edits invalidate the review and block
publication until reviewed again or removed. Public projection retains only version,
confirmation and digest. The public model checks the snapshot before showing the
confirmation. Printed status and notes remain stored unchanged. Following the user's
explicit confirmation that checks completed, a valid current-finality review presents
ordinary final status without an extra user-confirmation disclaimer. The superseded
pending-check sentence is suppressed only in display, retaining other compound-note
text. Unreviewed or stale reviews preserve their source caveats. This review does not change
points, the separate RS scoring-finality review, or championship finality. It is not
a season-wide switch.

The published 2026 SSR V1 text states a 15-starter event minimum. With no
`starterMinimumReview`, the engine applies that baseline. The optional review is
2026-RS-only and accepts exactly `minimum: 6`, explicit `reviewed: true`, and required
private `evidence`; it
records a user-reported confirmation, not an amendment to the SSR wording. An unreviewed,
malformed or evidence-free record blocks scoring. The public projection strips this review record
but its scoring snapshot retains the applied minimum and `basis` (`ssr-v1` or
`user-reported-review`) for transparent display. Other years remain unconfigured.

The 2026 profile counts official classified/DNF as started; eligible DNF receives
zero, regardless of stage observations. DNS does not count. Legacy TEST requires
actual start evidence; invitation/RS0 eligibility exclusions do not erase a source
start. Entry-based championship TEST remains unsupported. `starterCount` is the reviewed total of
source-confirmed starters, with source evidence in `starterCountEvidence`, and cannot
contradict the row-level evidenced count.

New public scoring snapshots carry `participationBasis: "source-status-v1"`.
`calculateRallyeSportScoring(data, season, people)` and the existing public projector
emit it without new working policy/schema. A ready new-basis eligible DNF must have
zero for each present role; DNS must retain null awards. Public compatibility rejects
unknown bases and inconsistent new-basis row awards. Valid legacy snapshots with
absent basis or explicit `stage-evidence-v1` remain unchanged/accepted during the
code-first migration, avoiding a standings outage. The browser never reconstructs
private rules or silently turns legacy null awards into zero. Regenerate the whole
bundle from fresh working data through the matching projector and normal audited
publication; preserve original rows and independent class-order/finality markers.
Existing private `eligibilityPolicy.evidence` can retain the user's additional
source-participation interpretation within its existing length limit; do not add
a generic policy field just for History bookkeeping. No `participationReviews`
field or anecdotal source-DNS override is supported.

`membershipReview` is a private 2026-only **legacy** object on `season.rallyesport`
(inactive for scoring when the reviewed entry-based policy below is selected):
`{sourceDate: "2026-11-09", reviewed: true, evidence, people}`. Its `people` map is
keyed by stable profile ID after any per-entry `identityReview`; a decision contains a
status and basis, and a `user-confirmed` basis also requires private per-person evidence.
Statuses distinguish `eligible`, `non-member`, `missing-license`,
`missing-membership-reference`, `profile-incomplete` and `unverified`. A complete,
matching profile with both membership fields establishes eligibility irrespective of
account Active/Inactive/Invite Pending status; a qualifying complete duplicate is
sufficient. Missing or ambiguous people default to unverified, never eligible. The map
contains no licence/member numbers, workbook row numbers, aliases or raw workbook text.
It is not copied to future seasons.

Class scoring order uses printed `classPos` only if every classified entrant in that
class has one. Otherwise, all entries in that class use printed overall `pos` as one
consistent ordering basis. A tied or conflicting scoring order blocks points; original
overall and class positions remain unchanged. Later-stage times remain independent
observations even after an earlier missing value.
`timeEvidence` is stage-aligned. For `reviewed-nr-copy`, it records the NR round, car,
exact stage ID and copied value as a snapshot; it never becomes a live pointer.
If the original NR stage key is corrected, optional `mappedNrStage` is its current
reference. The original `nrStage`, `nrCar` and `value` stay as recorded at copy time.

For explicitly linked manual results from 2027 onward, private `manualTimingLink`
version 1 retains the original manual status, stage definitions and source rows
alongside ordered unique stage mappings and stable crew correspondences. The
working validator compares the stored effective stages, observations and
classification to the current NR master. RS owns status, class and penalties;
NR stage ranks are not copied. The public projection strips the private field
and retains only the effective classification and standard NR associations.
An association alone on a manual result is not an ongoing link.

For saved key corrections, optional `timingKeys: {version: 1, cars, stages}`
holds pairs from retained car to effective car and from retained stage to
effective label. NR stage pairs use the original stage key; RS stage pairs use
the stable stage ID. Only changed keys are recorded. Original observations,
retained programme stages and copied values do not change. Current linked
mappings resolve the effective NR car and stage while preserving RS's own
car, stage label, class and penalty decisions. `addedEntries.nrCar` on raw
RS timing retains the car recorded at addition time, not the current mapping.
Manual link keys are private and removed with `manualTimingLink` from the
public projection. NR and raw RS timing keys remain with their retained
timing contracts where public validation uses them. Private adjustment and
class-draft anchors can be rebound only when they still identify the original
crew and evidence; the saved decisions and reasons stay intact.
Source-backed RS car-number and RS stage-label mappings are currently held
before publication because an older public reader rejects those corrected
records. The retained original is not rewritten or omitted to avoid that hold.

Under the legacy policy, `nonScoringPeople` remains a private, season-scoped manual RS scoring exclusion, separate
from the membership map and never proof of non-membership. An excluded role does not
change its partner's independently calculated order. The per-entry `invited` boolean is
required for every classified row before points can be calculated. Membership decisions,
manual exclusions, invitation flags, starter evidence/counts, and event
applicability/bulletin evidence are stripped from the public projection. The projection
retains source links, reviewed classification-scoped class mappings, unchanged official
result rows and derived event points, role eligibility reasons, scoring positions and
standings. Public reasons distinguish confirmed non-membership from missing or
unverified evidence; no private provenance or identifiers are projected.
Role scoring classes are RS2/RS4 for configured categories, RS0 for excluded roles, and
UNCONFIGURED when an otherwise eligible role has no configured scoring-class semantics;
that last state does not create points or a membership-exclusion marker.

The working/admin scorer recalculates from private inputs. The public projection strips
membership toggles, invitations, starter evidence/counts, and event applicability or
bulletin evidence, while carrying validated derived scoring for the public builder; it
does not trust public scoring snapshots in private/admin builds. Malformed or
incompatible public scoring is surfaced as unavailable rather than replaced with
success-shaped empty standings. Provisional cumulative tables may include supported
completed rounds while explicitly listing blocked/unavailable rounds and the missing
season rule evidence; they are not final eligibility or a champion declaration.

### Entry-based policy migration

Contract version 2 adds these fields; the policy is opt-in and does not migrate a document
merely by loading it:

- Private `season.rallyesport.eligibilityPolicy`:
  `{code: "entry-based-2026-v1", reviewed: true, evidence: "<private user-decision provenance>"}`.
  Exactly that code, explicit review and nonblank evidence are required for 2026.
  This bypasses roster, licence, invitation and `nonScoringPeople` scoring exclusions;
  it does not rewrite, remove or mark the legacy evidence verified. A roster may be absent.
  If legacy evidence is retained it must still conform to its supported private schema,
  but an inactive `reviewed: false` record may retain blank provenance; selecting this
  policy never requires fabricating a membership verification.
- Private source-entry `launchNonScoringReview: {evidence: "<private explicit crew decision>"}`:
  both roles have effective class RS0 at that non-scoring, unnumbered event only.
  The source row must retain printed TEST status and/or class. Other unknown statuses
  remain unsupported. No general RS0 role/person override is added.
- Public `eligibilityPolicy: {code: "entry-based-2026-v1"}` and scoring
  `eligibilityPolicyApplied: "entry-based-2026-v1"` replace the legacy
  `membershipReviewApplied` marker. Entry-based eligibility rows have
  `{status: "eligible", scoringClass: "RS2" | "RS4", scoringPosition, reason: ""}`;
  there is no membershipStatus assertion. Absent explicit event-only RS0 rows,
  championship RS0 tables remain empty.
- Revised public events retain `countsForChampionship` (a public sporting scope boolean,
  not private evidence). A false value requires no round number. Evidence remains
  private. Legacy public projections retain their existing shape.
- The launch row projects `publicLaunchNonScoring: true`, retaining unchanged printed
  class/status/order/times and removing `launchNonScoringReview`. This marker drives
  effective RS0 presentation, never a championship result or global person exclusion.

### RS raw timing contract (local code only)

`NREngine.rallyeSportRawTimingContractVersion === 1` exposes the pure
`ingestRallyeSportTiming(season, people, input) -> {result, issues}` transformation.
No provider, workbook upload, automatic publication or registration UI is involved.
The supported normalized input is:

```js
{
  id: "synthetic-timing", eventId: "existing-event", title: "Synthetic marshals timing",
  source: {file: "synthetic.xlsx", description: "Synthetic timing source"},
  precision: 2, identityEvidence: "Private review of event roster, roles and class assignments",
  stages: [{id: "ss1", label: "SS1"}, {id: "ss2", label: "SS2"}],
  rows: [{
    car: "1", status: "classified", times: ["1:00.01", "1:00.02"],
    penalty: "0:00.00", finalTime: "2:00.03"
  }]
}
```

Use the reviewed 2026 entry-based season and an existing championship event with
no existing result. An event-level `nrEventId` association is allowed; this
classification must have no `nrRoundId` or stage `nrStage` mapping. Event association
does not reuse NR timing. Replacement or round/stage-linked conversions need
separate review. Supply one validated event entry list, reviewed role/class assignments
and explicit `identityEvidence` describing that review. One to 1000 unique timing cars
must each exactly match one entry; stable role IDs, canonical names, vehicle and class
come from that roster. Optional supplied identity/class/vehicle fields must exactly
match, never override it. Unknown or duplicate cars, invalid roles or missing/unsupported
class block conversion. An entered label alone is not a scoring review: the operator must
explicitly review the assignment, with separate `nonScoringEvidence` for each RS0 row.
Preserve public sporting data only;
unknown fields, licence/contact data and private roster material are rejected.

Precision is an explicit integer 0-3. Strings must be `m:ss` or `h:mm:ss`,
with exactly that number of decimal digits, component minutes/seconds 0-59,
and positive observed stage durations. No Excel serials, guessed formats, rounding,
partial classified finishers, cancelled/zero stages or equal totals are generalized.
Penalty is explicit, including zero; it is **added**. Exact mismatch returns no result.
Explicit `DNF`/`DNS` permits null missing stages, requires null Final Time, and keeps
null total/overall/class position. Status is never inferred from blanks or timing.

Supply 1-100 explicit ordered `{id, label}` stages with unique IDs and labels; each
row has exactly one observation per stage. The stage list is not inferred from cells.
Output is the normal RS result shape: those independent stages, raw times/penalties,
calculated total/overall/class positions, null printed stage positions, reviewed
identities and `status: "Provisional classification"`. `timingCalculation` is
`{version: 1, precision, finalTimes: [...]}`; original Final Time strings/nulls align
with result entries. Validation/scoring recheck provenance and calculated values.
Class positions are labelled calculated, not printed. An RS0 row additionally needs
`nonScoringEvidence` at intake; it becomes private `eventNonScoringReview: {evidence}`.
Only explicit RS0 championship rows with reviewed IDs/policy qualify. Public projection
strips evidence and emits `publicEventNonScoring: true`; scoring uses
`status: "event-non-scoring"`, class RS0, no scoring position and zero non-DNS points.
This never deletes prior results, changes NR, or changes the global exclusion register.

No `finalityReview` or official final confirmation is auto-created. Explicit provisional
scoring acceptance uses `{acceptedForScoring: true, evidence, digest}` where digest is
`NREngine.rallyeSportClassOrderDigest(result)`. It binds source, timings, penalty,
provenance and role IDs/event-only RS0 marker; changing those requires renewed review.
Private review/evidence is stripped from publication. Existing class-order/current-finality
digests for old results are unchanged. Generated class positions need no false claim of
examining an official PDF. A later source-final update preserves timing provenance.

**2026 rollout mapping:**

The coordinator reported the separately authorized activation completed on 2026-11-11,
after compatible code deployment, with atomic audited working/public/revision
coordination and full readback. This documentation update performs no database access.
Private identities, provenance, backup references and exact versions remain outside Git.
The mapping and safeguards below remain the contract for recovery or any approved replay;
they are not permission to repeat the migration. See [the activation record](releases.md#2026-11-11-rs-entry-based-policy-activation-documentation-only-completion).

| Existing stable event ID | Scope/display fields |
|---|---|
| `rs-r1` | `countsForChampionship: false`; remove `roundNumber`; name clearly identifies the Willem Prinsloo 6 June **Launch Event** |
| `rs-r2` | `countsForChampionship: true`; `roundNumber: 1`; retain GR Legends name/source |
| `rs-r3` | `countsForChampionship: true`; `roundNumber: 2`; retain Ermelo name/source |
| `rs-r4` | `countsForChampionship: true`; `roundNumber: 3`; retain TRAC N4 name/source |
| `rs-r5` | `countsForChampionship: true`; `roundNumber: 4`; retain existing Willem Prinsloo / S2 Mine wording pending SN/S2 clarification |

Add reviewed private policy provenance and update championship-scope evidence to the
confirmed decision. Apply the launch-only review to the explicitly confirmed source
crew row, after privately verifying exact result/car and both stable person identities;
do not infer the navigator from a name or car alone. No real competitor fixture is
bundled. Preserve that row's TEST evidence and every time/position/penalty/source note.
Do not add either person to `nonScoringPeople`. If another TEST/RS0/unknown mapping is
found, stop for a supported explicit decision rather than guessing or granting a blanket
exception. Existing source-category mappings to RS2/RS4 remain classification-scoped.
Do not invent an upcoming classification, date, stage programme, venue rename or
finality/applicability/starter evidence; the upcoming event can remain blocked.

All event IDs, result IDs, historical URLs, profile IDs, NR links, NR documents and
original source evidence stay unchanged. Display renumbering never renames IDs.
Regenerate the entire public season bundle through the shared projector; never patch
points or public-only flags manually. Compare working and public computations, require
no RS0 in the four championship events, verify both roles and unchanged NR hashes.
Retain the six-starter review and existing finality/order/tie/points inputs unchanged.
Four scoring rounds must remain provisional even after the upcoming results arrive.

Release compatible code first, then retire old admin tabs before separately approved
data work. Old admin validators do not understand these new fields; old public scorers
reject the new snapshot rather than safely rendering revised eligibility. Mixed versions
must not republish. An authorized migration needs a fresh complete private backup,
working/public/revision preconditions and atomic attributed History before/after
(`GitHub Copilot (direct Firebase)` for an approved direct change). This work does not
perform those operations. Roll back migrated data and its generated public projection
atomically from the matching backup **before** rolling back code; restoring code alone
cannot re-establish legacy scoring. Review restores/undo carefully: removing the policy
explicitly restores legacy membership semantics. Other years are not configured by it.

The public bundle contains RS data inside `public/season_<year>`; there is no separate
collection or publication path. App backups and whole-document History include the
working RS field; public projection excludes the private decision inputs. Restore and
undo warn before replacing or dropping RS records, evidence, and non-scoring settings.
Profile merges carry the RS non-scoring decision with the stable identity. Revision/
rebase validators retain and validate the RS layer as part of the same season document.
See [recovery.md](recovery.md).

## Documented entry participation (stored on the season)

Optional `season.entryLists` keeps official entry evidence independent of classifications. Each list is
`{eventId, roundIds, complete, source:{file,url,date,locator}, entries:[...]}`. There is one reviewed list
per event. `roundIds` describes known day coverage, not an instruction to assign every crew to every day.
Missing lists mean unknown coverage, not zero entrants. `complete:false` supports explicitly partial
manual evidence; AI replacements require complete, reconciled supported-field coverage.

Each crew is `{car,driver,codriver,class,vehicle,roundIds,status,statusEvidence,participationEvidence,locator}`.
Names and classes retain the source spelling; names resolve against stable profiles and verified aliases.
`class` is the printed **entry** class, never a scoring override. `participationEvidence` documents
supported Northern Regions membership and day scope. Exclude national/club-only rows without NR evidence.
Only necessary public sports fields are accepted; licence/identity/contact details, points and stage
times are rejected. Unknown fields also block normal publication and revision rebase.

`status` is `entered`, `DNS` or `withdrawn`. DNS/withdrawal requires explicit official status evidence:
absence from a classification is not DNS. A published start list alone does not prove an actual start.
`roundIds:[]` records an event entry with unknown day membership. Explicit day selections, such as the
official NRC `regional_days` values `both`, `day1` and `day2`, can establish round membership when the
event dates/format match the calendar. A two-day entry counts as one **event** entry and two documented
**round** entries, never as two event entries.

The computed model exposes `entryLists`, `round.entryParticipation` and `person.entries` separately
from result entries, scored standings and `person.apps`. Crew matching uses resolved identities, not
car number alone; changed crews remain separate. A person can have an entered role/partner and a
different classified role/partner without gaining a second start. Per-event profile counts deduplicate
by event; scoring, finishes, minimum starts, countback, class/credit overrides and extra starts are unchanged.
Profiles do not count classification DNS as starts.

The version-1 AI envelope accepts optional top-level `entryLists` for the `competitors` task. Its crew
rows use `driverRef`/`codriverRef` instead of names and its lists use `sourceId` instead of `source`.
Normal identity review resolves these to the stored shape. Old profile-only packs remain readable,
with an explicit warning that no participation is saved. A complete reviewed entry import replaces
only that event's entry list; omitted event lists are retained. Classification/regulations imports
cannot replace entry lists and do not erase them. Entry-only imports do not invalidate MSA confirmations.

This additive season field uses the existing atomic publication, public season bundle, History/undo
and version-1 backup layout; no Firestore collection or rule change is needed. Public entry provenance
is intentionally limited to sports evidence; private AI review metadata remains excluded. Restoring a
backup that removes or replaces saved crew/source evidence, reduces documented day scope or loses
complete coverage requires an extra warning/confirmation, even when row counts are unchanged or larger.
Crew comparison resolves stable profiles/aliases; row order and additional evidenced days are not losses.
Deploy compatible readers/editors **before** publishing entry evidence. Older deployed code can display classifications
but does not validate or display this field; reverting code after backfill is not a safe editing workflow.

## seasons/<year>/rounds/<id>.json

One official classification for one Northern Regions round. Most fields are copied as printed.

| Field | Meaning |
|---|---|
| `id` | Matches the calendar entry (e.g. `R4`) |
| `title`, `status` | As printed. A status containing "Provisional" is flagged on the site. |
| `stages` | Stage names in order, as printed (e.g. `["SS8","SS9"]`). Cancelled stages are left out. |
| `notes` | Round notes shown on the site |
| `source` | `{file, url}`: the PDF's file name and the page it was published on. Keep the PDF itself in the private project archive. |
| `entries` | One object per car (below) |
| `extraStarts` | Optional `[{car, driver, codriver, class, note}]`: starts the official standings record for a crew that isn't on the sheet. Each counts as a start with 0 points. |

Fields in each entry:

| Field | Meaning |
|---|---|
| `status` | `classified`, `DNF` or `DNS` |
| `pos` | Official position (classified crews only) |
| `car`, `driver`, `codriver`, `class`, `vehicle` | As printed. `class` is the printed class. |
| `stages` | Stages completed, as printed |
| `times[]` | One stage time per entry in `stages`, in the same order. `null` where the car has no time. |
| `stagePos[]` | Official stage positions, in the same order |
| `pen`, `total` | Penalty and official total, as printed. `total` is `null` unless the crew is classified. |
| `credit` | Optional override `{driver?, codriver?, noCodriver?, why}`, used when the championship standings credit the result to a different person than the sheet shows, or count no co-driver start. `why` is shown on the site. |
| `scoredClass` | Optional override: the class to score this row in |
| `skipSumCheck` | Optional `true`: the printed total is accepted even though stage times plus penalty don't add up to it |
| `notes` | Optional per-car notes shown on the site |

To list every override in the data, run `node tools/report.js <year> <backup.json>` using a backup kept outside the repository.
