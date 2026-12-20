# Data entry guide

## V2 admin workflow

After signing in, use **Admin guide** in the v2 sidebar (also available from
first-time setup). It has a searchable contents list and shortcuts to the
workspace screens. Start with **Understand every review gate** for the difference
between previewing, staging, saving privately and publishing.

The deployed structural-correction repair retains the previous manual link and
its original observations in protected working source archives when you choose
**Unlink this RS round**. After that explicit reviewed publication, you can add
an independent RS stage with times, retaining valid event and existing-stage
adjustments, then review a new NR-master link. The new link has its own reviewed
baseline; original observations remain recoverable from the current protected
working backup. Already-final results need renewed finality confirmation.
General stage/crew removal and decisions referring to cancelled stages remain
separate limits.

1. Close old admin tabs and sign in at `/admin/`. V2 opens automatically when
   working data exists. A conflicting or changed revision
   requires a fresh review. Directly opening the frame does not grant access.
2. Select the season and NR or RS. **Season & rallies** prepares calendar
   targets, programmes and stages; **People & vehicles** maintains supported
   profiles, optional private identifiers and preparation vehicles.
   For an existing NR rally, **Add a round to this rally** creates an empty
   calendar round without changing its existing rounds or results. Use **Official
   entry evidence** to record or update the selected NR or RS rally's entries.
   Add genuinely new competitors first, and record NR day coverage only where
   the source supports it. An entry does not award points or establish a start.
3. In **Entries & timing**, select a rally and car. Choose **Assign class**,
   review the class draft, then **Review saved classes for publication**.
   The printed source class is retained. The archived RS scoring policy requires
   an explicit simple-points transition before an individual class can change.
4. For an existing rally, open **Season & rallies → Enter results for this rally**.
   Choose the existing NR round or RS event and enter its stage count, or resume
   its existing worksheet. To use custom stage labels, add a programme first.
   Enter crews, times, penalties, totals and positions in the private worksheet
   and explicitly review the complete classification. A source link, document or AI Import is not required
   for manual worksheets. Review totals, positions and finality; supported timing
   corrections retain original observations and require a reason. Additions and
   corrections may require finality to be confirmed again.
   For a new RS classification, the worksheet also accepts CSV or tab-separated
   spreadsheet rows through **Import a spreadsheet into this worksheet**.
   Include car, driver, class, total, status or position, and `SS1`, `SS2` etc.
   Stage labels and order must exactly match the worksheet. Quoted delimiters
   and escaped quotes are supported; unsupported statuses and malformed rows
   are refused. Review all values and warnings before replacing worksheet rows.
   Save the original source privately and record its title and link. This does
   not import directly over an existing classification or read PDF text.
5. To configure points, open **Season & rallies -> Points profiles -> Create a
   reviewed profile version**. Enter class and overall values from first place
   onward, with optional class-specific scales; `0` disables a component. Review
   the draft, then **Review points and class changes**. Applying it to an existing
   season is an explicit scoring transition, not automatic historical migration.
   Unconfigured places, ties and unsupported awards stay unavailable. Valid
   classifications can be published before points are configured.
6. Choose **Review & publish** in v2, inspect the staged changes and choose
   **Save private changes** or **Publish to the website**. Unreviewed form inputs
   are not included. Review setup, points and linking as separate batches when
   the locked History description reaches its limit; staging will tell you
   when a batch needs publishing or discarding. **Load History** can stage undo for unchanged JSON records;
   photo bytes are
   not in History, so back up before staging a photo change.

Open **PDF exports** in the v2 sidebar (or **Published classification PDF**
under **Review & publish**). **Review & publish** also offers protected
working-backup restore. **Content & recovery → Open document import** and a
profile's **Advanced identity review** open focused tools over the current
workspace; edits return to v2's review and are not published automatically.
For official NR results copied from a supported PDF or supplied as CSV, use
**Season & rallies → Advanced season settings → Import NR classification**.
Choose the exact target round, check the parsed times and totals, then return
to **Review & publish**. Replacing a classification with retained original
timing or a linked RS result is blocked; use reviewed corrections instead.
For a supported saved classification, select a crew in **Entries & timing**
and open **Correct car, crew or vehicle**. Choose existing competitor profiles
and enter a reason. In **Season & rallies**, **Correct a saved stage label**
preserves its times; RS stage IDs remain unchanged. For a linked result, correct
the shared driver or co-driver in the NR master. An NR car-number or stage-label
correction updates the relevant RS mapping, not RS's own car number, vehicle or
stage label. Correct those RS fields in its own workspace without detaching it,
except that a source-backed RS car-number or RS stage-label correction is
temporarily held: an older public reader misinterprets its retained source.
Changing an NR car can also be held at publication when it remaps an added
crew in a source-backed linked RS result. Preserve the recorded source and
review the affected result rather than removing its evidence.
Manual classifications without raw timing are not subject to that hold.
The timing source, penalty decisions and explicit class drafts are retained.
Review the before/after details for the affected results; reconfirm any previously
final result, then publish or use History to stage undo. Duplicate keys, stale
or conflicting evidence and a separate NR scoring-credit override that conflicts
with a crew correction require reconciliation. Do not delete evidence to proceed.
**RS round and championship details** in
**Season & rallies** reviews the RS round number, associated NR event, explicit
championship decision and evidence independently of NR scoring.
NR PDF/CSV import, advanced
settings and identity review open focused existing tools from v2 and return
to its review, rather than switching to the Classic navigation. A general
RS PDF importer and replacement import for an existing RS result are not
available; the private worksheet supports the CSV/TSV route described above.
The historical RS timing spreadsheet intake has a 2026-specific contract,
not an assumed 2027 one. Unfinished inputs can be lost when the workspace closes.
For a manually entered RS classification, stage times, event/stage adjustments,
stage cancellation and finality can be reviewed and published from v2. In
**Season & rallies**, select an active RS stage and record a reason to cancel it.
At least one stage must remain. The remaining classification is recalculated;
the removed observations and mappings remain in History. Event adjustments
are retained. Saved active or withdrawn adjustment evidence on the cancelled
stage blocks this operation rather than discarding that evidence. Adjustments recalculate
the current classification without pretending the original source changed.
For shared stages, open the NR round under **Season & rallies → One-time copy
to a manual RS result**. Select the RS result, map only the shared stages, and
choose whether to copy NR observations into blank RS cells. Review and stage the
snapshot before publishing. Nonblank RS times, reported totals, positions and
penalties are retained; check them before confirming finality. Later NR
corrections do not update RS. Change or remove a mapping there before cancelling
a mapped NR stage; the RS value stays, but its old copy attribution is cleared.
History retains prior versions. To have a standalone manual RS result from 2027
onward follow NR instead, use **Link an RS round to this NR master**. Remove any
existing snapshot association first, then map every RS stage and crew and review
the replacement times. Stage and publish through Review & publish. Linked RS stage
times are view-only; correct them in the NR master. RS status and penalties are
reviewed separately from the master and are not copied from NR. A change to the
effective classification clears its finality confirmation. If the previous
classification was final, the publication guard requires a fresh confirmation
of the exact corrected result before publishing. If the mapped
classification is incomplete or tied, resolve the official result before linking
or applying the correction. Adding, removing or remapping a crew or stage in
an ongoing manual link is not a label or crew-details correction. Restructuring
requires a separate decision to detach; ordinary corrections do not.
Detaching after a mapped cancellation keeps the remaining effective
times, unless saved adjustment evidence refers to a cancelled stage. Use History to
review and undo the coupled update. Neither option inherits 2026 intake policy.
For independent manual classifications, a reviewed time correction after a
penalty also preserves the private adjustment evidence. If that evidence was
already stale, reconcile it before correcting the affected timing.
An existing later NR-only season can be edited without creating RallyeSport data.
For later seasons, an outdated AI-imported rules review remains in the working
record as a warning; it does not prevent valid classifications or a reviewed
simple-points profile. Unconfigured points stay unavailable.
See [the recovery boundaries](recovery.md#v2-interface-and-data-compatibility)
and [simple scoring](scoring-rules.md#v2-simple-points).

### National entry context (2026)

In **Events & calendar**, use **Add national entry review** for the relevant
event. Verify the event-linked Sportity noticeboard and the exact entry-list PDF
and its SHA-256 independently, then add each reviewed National crew with both
stable competitor identities and NRC class. Reconcile against the same-event NR
classifications before recording private review evidence and confirming the
review. This is a manual process, not automatic extraction; unresolved identities
must not be guessed. Source, entry, classification or calendar changes invalidate
the review and block publication. Review & publish remains the audited data
publication step. The indicator changes no points or results and does not apply
to R1 or RS. No later-season policy is assumed.

How to get a season or round's official data into the site correctly. Manual entry, deterministic PDF/spreadsheet import and optional AI preparation are all available.

<a id="classification-pdf-export-code-only-release-candidate"></a>
## Classification PDF export

In v2, open **PDF exports**, choose the export season and NR or RallyeSport,
then select a published-calendar event or round. Check **Published status**
and choose **Export Classification PDF**. Upcoming or empty results remain
visible but cannot be downloaded. Unpublished editor changes are never included.
Use **Refresh published results** if a classification changes, or **Retry**
if the catalogue fails to load. Reopen or sign back in if the session changed.
This uses the same filename and scoresheet as the Classic admin.
The displayed source-based finality is preserved; scoring approval alone does not make
a result final. The export does not publish, sign, amend or certify results.

The scoresheet uses event positions, source timing and penalties, and public crew and
class data, including RS0 event recognition. Authorized 2026 exports may include saved
private MSA/RS numbers; handle those PDFs as private data. The timestamp is South Africa
standard time (UTC+02:00). The `Stg` column counts valid recorded stage times, including zero;
it does not prove a start or completion. A missing or malformed time array is left
unavailable or blocks export rather than being guessed. The header/footer use the
public event's explicit championship status, when available, separately from
Final/Provisional result status; an unknown event status is omitted. The built-in font
supports WinAnsi characters only; other characters, ambiguous car matches or unsupported
stage data block export rather than being silently altered. Very wide tables continue
across pages. Check every page against the published classification and source before
distributing it.

## Private competitor numbers (code deployed; import held)

The competitor editor adds admin-only MSA and RS number fields. Save digit strings to
preserve leading zeroes; separate multiple RS numbers with commas or newlines.
Review & publish records changes in protected History. Backups and History contain
private numbers and must remain in protected recovery storage.

The existing **Export Classification PDF** action uses the same scoresheet template,
with saved 2026 numbers joined only by verified stable profile ID. Unpublished number
edits are excluded. Authorization and document/revision versions are checked before
and after rendering. Exact pinned libraries are hosted locally, integrity checked,
and isolated in a network-blocked sandbox; no number goes to CDN code. Missing numbers
retain the `No MSA Number` placeholder. Unverified or ambiguous roles keep their printed
names and placeholders without joining numbers; the PDF and download notice count these
omissions. Invalid private data or conflicting snapshots still block export.

The one-time supplied-list reconciliation is performed privately outside the repository,
not through a reusable roster-upload UI. Only unique exact canonical profile matches
qualify; alias-only, duplicate, missing/TBC and conflicting fields remain unresolved.
The supplied list has no explicit as-of date. **Numbers and list absence never determine
eligibility, scoring, starts or standings.** No values have been written. Import remains
held pending separate explicit authorization. Before any authorized import,
verify the compatible deployment and live rules, retire/reload old admin tabs,
take a fresh protected backup, and recheck the roster against current profiles,
sidecar and revision. Abort on any identity or value conflict; preserve all public
results, standings, eligibility and scoring.

## Source participation statuses

Display the official classification: classified/DNF counts as started, including
DNF with no recorded stage observations; DNS excludes. The site does not re-adjudicate
DNF as DNS from anecdotes or absent times and shows no missing-observation warnings.
Keep original status/times/PDFs unchanged; missing graph observations remain missing.
There is no reviewed-DNS control. NR credit/MSA extras and unrelated source-class/
current-finality reviews remain independent.

After compatible source-status code deployment, retire old admin tabs before
regenerating RS scoring. Normal **Review & publish** produces a whole public
snapshot with `participationBasis: source-status-v1`; existing private evidence can
record the user's decision without new policy fields. Check explicit starter-count
controls against source classified/DNF totals, without silently changing a conflicting
authorized count. Legacy public scoring stays visible unchanged until the audited
publication; do not manually patch public null awards. See [data-model.md](data-model.md).

## RallyeSport workspace and logic explorer

Open **RallyeSport** in the existing signed-in admin:

- **Events & results** lists independent RS events. Choose one event, then use
  **Event & evidence**, **Entries received**, **Classification source**, **Stages & reuse**, **Crew rows**
  or **Points preview**. Only the chosen task is shown. Crew rows expand individually;
  their summary retains car, source crew, class and status. Blank newly added rows open.
  A compact event switcher keeps the same task when changing events; **All RS events**
  returns to the list without repeating that whole list above every editor.
- **Season setup** contains the year-specific ruleset, starter-minimum review and explicit
  reviewed entry-based policy/evidence control.
- **People & eligibility** explains entry-based driver/co-driver eligibility when selected;
  legacy membership/licence review cards and manual exclusion controls are then inactive
  and hidden, without deleting their private records. Legacy-policy search is UI-only.
- **Scoring checks** separates structural validation errors from scoring readiness,
  with links to event blocking reasons and points previews.

These are ordinary links and native disclosures, usable by keyboard and on narrow screens.
Task switching keeps the same in-memory draft, including edits in a collapsed row; it does
not save or publish. Reload, closing or signing out can lose unpublished work as before.
Review the whole dataset through **Review & publish**, not just the visible task.
The layout itself introduces no permission. The revised eligibility policy requires the
separately reviewed [field migration](data-model.md#entry-based-policy-migration).

For a committee discussion of archived policies, open **Logic explorer**, choose **Northern Regions**,
**RallyeSport** or **Shared workflow**, and select a topic. Search finds topics across
both competitions and shared processing. Each topic shows inputs, numbered decisions,
conditional outcomes and connected paths; **Evidence for this decision** opens exact
code/documentation line links at the displayed immutable audited revision. New RS
entry-list gates are explicitly labelled **served runtime**, linking the deployed
asset rather than falsely claiming they existed in the older audited revision. Browser back/forward
works between topics. It needs no competitor data or additional database query. The
catalogue does not explain the v2 `simple-v1` policy or identify the active policy.

The 34 curated topics cover intake/validation, credited versus printed identities,
starts/entries, eligibility, event points, rankings/totals, source finality versus MSA
comparison, graph gaps/endpoints, profiles, calendar/empty states, projection, publication,
notices/analytics and unsupported decisions. They include the 2026 NR National-entry
notice gates, current-finality review, reviewed RS class-position display and explicitly
linked event/vehicle/winner display. In particular NR provisional results still
calculate points; RS points have separate readiness/finality gates; RS roles rank
independently; RS0 is not a blanket non-membership claim; unavailable is not zero.
This is a manually maintained explanation, not proof of exhaustive branch coverage,
another scoring engine, live individual diagnosis,
regulatory authority or automatic proof that a source/workbook is correct. Follow the
stored evidence when investigating a real record; never infer a person-specific reason.

The explorer is inside the existing admin access model, including its existing simulation.
Its catalogue is static/public in Git, with no private roster or source evidence. Simulation
cannot recreate stripped private RS scoring inputs. Unsupported years/rules and unknown
cases are explicit; unrelated tyre/licensing regulations not implemented by the website
are outside its scope. The guide's reference edition remains 2026.

## RS entries received

The initial empty-entry code release is deployed; see the release ledger for
deployment verification. No Firebase writes were part of that release. This displays
entries inside the existing Classification tab; it is not an entry submission,
registration, payment or eligibility-management system.

1. Retire old admin tabs after the compatible code rollout. Take a protected
   backup; verify the correct existing RS event ID/name/date in working data.
   The requested event is 28 November 2026; no event or actual crew is created by
   this code change. Confirm any missing event metadata from authorized sources.
2. Resolve each actual driver/co-driver to verified stable Competitors profiles.
   Explicitly create a new profile only after checking existing names/aliases.
   Do not copy private membership/licence/contact material into the record.
3. In **RallyeSport → Events & results → selected event → Entries received**,
   add the RS list, public source title/date and optional public URL. Leave
   completeness unchecked while the list is partial. Add known car, driver,
   co-driver, vehicle and entered class; a driver is required, the other entry
   details can remain not supplied. Entered class is not scoring eligibility.
   Do not infer RS0 from a national entry or legacy non-scoring register.
4. Use **Review & publish** to validate and atomically save working/public data,
   revision and attributed before/after History. Edits/removals use the same flow;
   they are not public until published. Reload the public event's Classification
   tab to see the new data. No per-entry code push is needed.
5. When official results arrive, use the existing independent RS source/stage/
   crew/result workflow. Do not convert entries to fake classified, DNF or DNS
   rows or infer absent entrants did not start. The actual result takes precedence
   on the same event URL; received entries remain in a separate native disclosure.
   Existing result finality, class/scoring and review gates remain unchanged.

**First-real-entry acceptance is still required.** No real crew has been supplied.
After verified code deployment and separate data-publication authorization, confirm the
first supplied crew, exact event, stable role identities and entered class with
the authorized admin; publish via the reviewed workflow; verify the refreshed
anonymous Classification on mobile/desktop, exact public fields, attributed
History and retained backup, and unchanged NR/RS points and starts. Then check
a reviewed edit/removal in synthetic data (not by inventing live entries).
Subsequent ordinary entries and supported official results are data-only.
New rules and unsupported result semantics are not covered by that assurance.
The separately documented local raw-timing extension adds explicit event-only RS0;
entered class alone still grants no scoring decision. A direct Firebase publication, if separately authorized,
still requires the guarded atomic **GitHub Copilot (direct Firebase)** audit.

## Copilot-assisted RS marshals timing (local code; not deployed)

No workbook has yet been supplied or accepted. Keep any future source workbook and
private normalized input/backup outside Git. Copilot reads the workbook with explicit
cell formatting/precision, explicitly reviews the selected event roster and its crew
roles and class assignments, then calls the pure engine
[`ingestRallyeSportTiming` contract](data-model.md#rs-raw-timing-contract-local-code-only).
There is no new workbook upload/admin import section and no live timing connection.
An event-level NR association is allowed, but the result must have no linked
`nrRoundId` or mapped `nrStage`; event metadata never authorizes NR timing reuse.

Identify the ordered event-specific stage list explicitly; each car must uniquely match
the reviewed event roster. Workbook rows can omit crew/class fields, which are resolved
from that roster. Conflicting supplied fields block conversion; an entered label alone
is not review. For complete classified rows, sum stage times **plus penalties** in exact ticks
and compare marshals' Final Time. Any mismatch blocks the entire result. Use explicit
DNF/DNS, null missing observations and null Final Time for non-finishers; do not infer
retirement or invent a final position. Ties, unmarked partial rows, cancelled stages,
missing/extra stage observations, incompatible formats/precision or changed/duplicate identities
need explicit review, not a guessed correction. RS0 must be explicitly provided and
reviewed for this result event only; it retains event position and contributes no
championship points without displacing RS2/RS4 or erasing history.

The returned result is a **provisional draft**, not a publish instruction. With separate
authorization, stage it in the existing season result workflow and inspect validation
and points. Explicit provisional results score normally when published; do not mark
them final to enable scoring. The separate scoring review remains for unclear finality
or pending technical checks. For raw results, that review records a
source/timing/identity digest; edits invalidate acceptance.
Review & publish rebuilds the public scoring snapshot atomically with working data,
revision and attributed before/after History. A backup and fresh compatible admin tab
are required. Do not copy private review evidence into public source fields.

Accepted provisional round points feed provisional overall and class season totals.
Do not change source status to final to make points appear. Only after the user reports
CoC/MSA final confirmation may an authorized operator update the source status to
Final classification, remove the now-obsolete separate provisional-scoring review,
preserve the timings/provenance, revalidate and publish. New
timings or penalties require recalculation/cross-check and renewed scoring review.
The same reviewed release candidate includes an admin **PDF exports** menu. It reads
only published classifications, does not alter source status or data, and is described
above. First-workbook acceptance remains outstanding. The release validation used
anonymous GETs of existing public classifications only; it made no protected reads or
Firebase writes. Real admin sign-in remains for the user to test after deployment.

## AI Import (free ChatGPT or Claude)

The AI entry-list task below remains **NR-only**. Use the RS editor above for RS
received entries; do not relabel an NR import pack or attach RS crews to NR.

AI Import prepares data; it cannot publish. Free chat accounts do not provide supported free API access, so there are no provider keys, automatic uploads or paid backend. You choose your AI service and attach the documents there. No prompt guarantees correctness.

1. Open **AI Import** and choose **New season**, **Update season / regulations**, **Entry-list crews & participation** or **Official round results**. Choose the year and, for results, the round.
2. List the official document filenames, kinds, dates/versions and URLs. Start with the SSRs, applicable SRs and amendments. For results use the actual official classification, not live timing or an entry list. Download Sportity documents if the AI cannot read a login-only link.
3. Generate the prompt pack. Copy the prompt or download it and the exact JSON contract. Upload documents yourself in a free ChatGPT or Claude chat. Existing name/alias context is **off by default**; include it only if sharing those names with your chosen service is appropriate. Never attach a database backup, licence/contact details, biographies or photos.
4. Use staged, complete setup/entry batches: regulations first, then an Update season pack for calendar/classes, then an Entry-list pack for crew participation. Results require **one whole classification** per pack, not a page at a time. Coverage must declare one combined batch, every source page exactly once, total document pages and whole-classification row/status totals. If the AI processes pages separately, combine all batches for the same source and target into one response before staging. **Per-page imports replace rather than append**, and partial/missing/duplicate batches or pages are blocked. Partial returned text remains local and can be downloaded for later repair; this release does not accumulate pages in the site. Free upload/context quotas vary. A missing or unreadable governing document is a blocker; request it instead of guessing.
5. Paste the returned JSON or choose its file and select **Read returned JSON**. Markdown fences, incomplete JSON, unsupported rules, missing evidence, incomplete coverage and invalid rows are rejected before any working data changes. Use **Generate repair / developer handoff prompt** to request a corrected response or document unsupported rules.
6. Review source pages/clauses, row/status counts, all unclear stage times and each proposed exception. Paged identity review matches unique exact names automatically; fuzzy matches and alias suggestions require your decision. Search for another existing profile instead of creating a duplicate. Printed names stay as supplied, while aliases resolve stable profiles. Duplicate resolved crew members or scored credits in the same round, including extra starts, block the AI import. Evidence-backed driver/co-driver swaps remain possible for distinct people.
7. Approve the rules against the regulations and the source/exception review, then **Calculate change preview**. Inspect added/changed documents, removed result rows and before/after driver/co-driver starts, points and ranks. Stage the reviewed task only after it is correct.
8. Use **Review & publish** normally. Nothing automatically changes the public default season; set that separately under Season settings.

AI classifications whose printed status is provisional or not clearly final show a warning and require a separate acknowledgment before staging. Acknowledgment does not make the data final: the printed status is preserved. Normal manual/provisional editing remains available.

Entry lists bulk-add profiles **and scoped crew participation** through the same identity-review workflow.
Include `entryLists` in the returned competitor pack, with the event ID from the prompt, supported NR
crew rows, printed entry class, provenance, explicit day selections and complete reconciled coverage.
A legacy pack without `entryLists` still adds profiles, but warns that it does **not** record participation.
Entry lists never create starts, points, result rows or season-wide class overrides. AI cannot invent
confirmations against MSA standings or bypass a total mismatch. Existing evidence-backed row overrides
survive replacement only for the same car **and resolved crew**, not a reused car number.

For a small manual entry note, use **Events & calendar → Note an official entry list** (or expand existing
**Entry evidence**). Record source URL, file/title, date and coverage/exclusions; add only supported
Northern Regions crews. Select source coverage and each crew's days independently. Leave crew days empty
for event-only evidence. Explicit NRC "Both days"/"Day 1 only"/"Day 2 only" regional selections are day
evidence when the dates/format agree; an undifferentiated weekend list is not. Missing sources mean
unknown coverage. Do not mark absent classified crews DNS: keep **Entered (start unknown)** unless an
official source explicitly says DNS or withdrawal, and cite that status separately.

Preserve entry crew names even when classifications use a substitute or a changed car number. Resolve
verified alternate spellings in **Competitors**, not by guessing identities from car number. Unresolved entry names are never auto-added on publish,
even if also printed in results. The **Competitors** and **Review & publish** panels let you explicitly
match a verified alias to an existing profile or **Add as new competitor** after checking for duplicates.
Classification-only names retain the legacy auto-add behavior. Concurrent changes recheck entry identities.
Review the identity evidence, stored event list before/after and classification starts/points before publishing. Reimport replaces
only the selected complete event list, so inspect removed entries; unrelated lists and classification
evidence remain intact. Entries appear unobtrusively below a round classification, on calendar event cards
and in crew/profile documented-event counts, not in a new DNS section.
Upcoming calendar rounds also show a quiet documented entry count when day scope is established,
with partial/unknown coverage wording; missing coverage is never shown as zero or inferred DNS.

Coordinated public/admin/privacy/disclaimer scripts carry the same asset version (see
[releases.md](releases.md)). The entry-aware public UI tolerates
an old engine by omitting unsupported entry displays. The new admin refuses restore/publish if the
entry-aware engine/import contract is missing and asks for **Ctrl+Shift+R**. Deploy HTML and scripts
together and retire old open admin tabs before backfill; an already-loaded old admin cannot be made safe
by new JavaScript it has not loaded. Bump coordinated asset versions together when that contract changes.
Backup restore compares saved crew/source evidence and round scopes, not only list sizes; review its
additional confirmation when a replacement removes evidence.

Omitted fields and unrelated data are preserved. Calendar/class/event/document updates add or update records rather than deleting absent ones; remove obsolete items deliberately through the manual editors. Repeated identical imports make no changes. Changes to existing results or scoring clear affected MSA confirmations.

Use **Download local import draft** to save/resume unfinished preparation. Keep that file private: it contains the response and a local identity/season snapshot. Resuming requires another review, and changed target data requires **Recheck against current draft**. Closing the tab loses unsaved preparation; no private documents are stored in browser storage.

Imported scoring/settings changes block publishing until reviewed again. If only values or calendar details changed and the declared policies still apply, review them under Season settings or AI Import. If the scoring policy changed, import the amended regulations. Unsupported policies need a developer change; a checkbox cannot make them supported.

The browser accepts up to 4 MiB of returned JSON, 10,000 items per array, 16,000 characters per string and 20 schema levels. These are local safety limits, not provider quotas. Use smaller complete batches. Publication remains atomic and refuses oversized documents or requests; do not work around this by partially publishing a broken season.

## Principles

1. **Official classification PDFs for the ordinary result import.** Use the final classification published on the event's results page or its noticeboard. The separate provisional RS marshals workflow above is the only calculated spreadsheet exception. Never use live timing.
2. **Enter exactly what is printed.** Don't correct the sheet. Where the championship treats something differently from the sheet, record that as an *override* with a reason (see "Judgement calls" below).
3. **Sports/settings edits remain drafts until publish.** History → Undo stages document before versions for review, not full photo/config/Auth recovery. Admin-list changes save immediately outside this flow.

## How importing works (no AI involved)

The importer is plain code in `assets/engine.js` that runs in your browser. It gives the same result every time for the same input.

- **Text copied from the PDF** (`parseClassificationText`):
  - It recognises the two official layouts used in 2026: the nrcsa.co.za results system and RallyScoring.
  - Text in any other layout is **refused**, never guessed.
  - It is tested against the real 2026 sheets (see `testing.md`).
- **Spreadsheet** (`parseSpreadsheet`):
  - Reads rows typed into the downloadable template, so it works for any sheet, including scans.
  - Refuses a header row with a required column missing.
  - Reports any column it doesn't recognise.

**What protects the data is the set of checks, not the parser.** They run on every row, on import and again before publishing:

| Check | Catches |
|---|---|
| Stage times + penalty = official total, to the tenth of a second, for every classified crew | A misread or mistyped time, or a time under the wrong stage |
| Positions run 1, 2, 3… with no gaps or repeats; totals increase with position | Missing or swapped rows |
| Unique car numbers; every crew has a driver and a class; times in m:ss.s form | Incomplete rows, typing slips |
| "Stages completed" equals the number of times filled in | Missing stage times for crews that retired |
| New names, and new names that look like an existing competitor | Typos, and one person getting two profiles |

**Errors** block publishing. **Checks** (warnings) must be read, but don't block.

**One thing no check can catch:** for a crew that retired part-way, copied PDF text can't show which stage it skipped. The importer flags those cars. Compare their times with the PDF, column by column.

## Step by step

1. **Calendar.** In Events & calendar, make sure the event and its round exist. Each day with its own Northern Regions classification is a round.
2. **Get the PDF.** Download the official classification and save it in the private project archive.
3. **Import.** Go to Results → the round → Import the official results.

   **If the PDF has text and the 2026 layout:**
   1. Open it in Chrome or Edge.
   2. Press Ctrl+A, then Ctrl+C.
   3. Paste into the box and choose **Read the results**.

   **If it's a scan, a photo or a new layout:**
   1. Choose **Spreadsheet**, then **Download a template for this round**.
   2. Open the template in Excel and set all its cells to **Text** before typing. Otherwise Excel changes times such as 7:41.5.
   3. Type one row per car exactly as printed.
   4. Paste the rows back in (or choose the saved CSV file).

   You can also skip the import and type straight into the table.
4. **Read the import summary before using the rows.** It shows:
   - how many rows were found (classified, DNF and DNS);
   - whether every classified row adds up;
   - unknown columns;
   - new or look-alike names.

   Compare the counts with the PDF.
5. **Fix the round in the table:**
   - Fix every **Error**.
   - Read every **Check**.
   - For each flagged retired crew, compare its times with the PDF.
6. **Sheet details.** Fill in the title, status (e.g. "Final Official Classification"), the results page link and the PDF file name. Add any remarks printed on the sheet as round notes.
7. **Points preview.** Check that it matches your expectations, for example the class winners.
8. **Review & publish.**
   1. Read the list of changes.
   2. For each new competitor, decide whether it's a new person or another spelling of someone who already exists (see below).
   3. Publish.
9. **Check on the site.** Open the round's Classification tab and compare it with the PDF.

## Judgement calls

These are decisions a person makes. They are recorded in the data as overrides with a reason, which the site shows to visitors. `node tools/report.js <year> <backup.json>` lists all of them.

| Situation | What to do in the admin |
|---|---|
| A name is printed differently from an existing competitor, e.g. initials, a missing "Jnr", or a spelling slip | Before publishing: Competitors → that person → **Also printed as**, then add the printed spelling. If two profiles already exist, use **Merge**. |
| The championship scores a crew in a different class from the one printed on the sheet, for the whole season | Competitors → the person → **<year> class** (driver and/or co-driver) |
| The class differs for one round only | Results → the row → **More** → **Scored class** |
| The championship standings credit the result to a different driver or co-driver than the sheet (e.g. a crew printed the wrong way round) | Results → the row → **More** → **Points go to driver/co-driver**, and fill in **Why** |
| The standings don't count a co-driver start that the sheet shows | Row → **More** → **Don't count a co-driver start**, plus **Why** |
| The standings count a start for a crew that isn't on the sheet | Results → **Starts recorded by MSA but missing from the sheet** |
| The printed total really doesn't equal the stage times plus penalty | Row → **More** → **The total is printed this way on the sheet**, then explain it in the car's notes |
| MSA publishes standings that include the round | Compare points. If they match, tick **Points for this round match the published MSA standings**. If they don't, find out why before overriding anything. |

When the sheet and the official standings disagree, follow the standings and record the reason. Ask the event organisers if it's unclear.

## RallyeSport results (independent from NR)

For the revised 2026 workflow, select **User-confirmed entry-based 2026 policy** in
**Season setup** and supply private provenance of the confirmed user decision. Never
describe it as an amendment printed in SSR 6.1. Both championship crew roles qualify
in RS2/RS4 regardless of legacy membership/licence/invitation/manual exclusions.
Do not mark old membership evidence verified. Identity and all event finality,
starter/DNF/DNS, points/order/tie and provisional championship gates remain unchanged.

Set the June launch event to **Event only; not a championship round**, remove its display
round number, and clearly name it Launch Event. Display-number the four existing
championship events R1-R4; do not rename stable event/result IDs or change NR links.
See the exact rollout field contract and operational constraints in
[the migration record](data-model.md#entry-based-policy-migration).
Retain the original printed TEST evidence on the explicitly confirmed launch crew row,
and add its **Private launch-only RS0 review evidence**. This marks both roles RS0 only
there while preserving times/order/source text. Do not put either person in a season
exclusion list. No TEST option or automatic conversion is supported for championship
imports. Unknown categories/statuses must be resolved explicitly; a general bad input
cannot use the launch exception. Publication/backup-restore validation uses these same
rules. Subsequent 2026 entries retain the selected policy without needing new roster
decisions. Generic AI and PDF imports are still NR-only; they are not an RS
classification importer and must not be used to normalize RS TEST evidence.

The remaining legacy membership/invitation/TEST instructions below apply only when the
entry-based policy is absent; the source-preservation and event-readiness procedures
apply to both workflows.

For an authorized display-only source class-order review, first retire older admin tabs
and take a fresh backup. Under **RallyeSport → Events & results → Classification
source**, examine the complete exact official source against every result row, including
printed category, overall position and non-classified status. Contiguous positions or
a row count alone do not prove completeness; stop for missing, ambiguous or conflicting
source data. Enter private examination evidence, then explicitly select **Confirm
complete source examination** and confirm the declaration. This creates a digest of
the current source snapshot; it does not edit positions, change scoring, or accept
finality. Review the working/public changes and use the normal attributed, revision-guarded
**Review & publish** workflow. A later source or row edit invalidates the review and
blocks publication until it is removed or reviewed again. Do not copy the marker to
another result. See the [recovery record](recovery.md) for the R1 source URL discrepancy.

Use **RallyeSport** in the admin for RS seasons. It is intentionally a separate event
and classification editor, not another NR class. Creating an RS event does not require
an NR calendar event or round. Record the official event name/dates, exact classification
source (HTTPS URL, source file name or description), explicit RS championship round number
when known, printed classification status/order,
printed category, stage selection, individual stage times, penalty and official total.
Keep missing values blank; do not calculate official positions or status from stage sums.
Preserve a printed `TEST` status as `TEST`, with its source order; it is neither DNS nor
DNF, earns no championship points and has no championship class table. Retain each stage
observation independently, including a later-stage time after a missing earlier stage.
An unsupported category remains visible in event results and blocks that event's scoring
unless an explicit, classification-scoped mapping to RS2/RS4 is confirmed and its
evidence recorded. The source category stays unchanged, and the mapping does not carry to
another event or season. Never map `TEST` into a scoring class.

The only available scoring profile is 2026 Rallysprint SSR V1 (9 July 2026). Select it
only for an applicable 2026 event, and record event-specific applicability, championship
round status and the evidence. User confirmation applies to the privately reviewed 2026
classification set, including a pre-issue independent event; keep event identities and
source records in the private review archive. This does not authorize applying the SSRs
to other events or years. Set
invitational status explicitly for every classified row. Event-level invitation
exclusion is separate from the reviewed membership map and the legacy per-person manual
RS scoring exclusion. The manual exclusion does not establish membership status and
only excludes that person from RS scoring; driver and co-driver orders recalculate
separately. None of these decisions changes the event sheet or NR.

For SSR 7.2's five-round double-points exception, record the event's start date and the
official bulletin issue date separately as ISO dates, plus the bulletin evidence. The
engine requires the bulletin to be at least 14 days before the event; unclear or late
dates block points. Do not mark other round counts double-points without clarification.

Before entering times separately, check whether an RS event uses the same physical
stages as an NR result. If it does, associate the exact NR event/round as applicable,
select the exact RS stage subset and explicitly map each shared RS stage to its NR stage.
The **Review and copy mapped NR stage times** action requires exact matching car and
reviewed driver/co-driver profiles. It previews new values for blank RS cells, flags
conflicting existing values, and preserves missing/unmatched RS-only crews. On
confirmation it copies only reviewed printed time strings into the RS record with
provenance; cancellation or error does not mutate the draft. This is a snapshot: future
NR edits do not update it. It does not import NR class, position, DNF/DNS status, penalty
or points. Review every proposed value against the RS source.

When a printed crew name does not uniquely resolve, choose the reviewed driver and
co-driver profile IDs in that RS row and record the evidence. This preserves the printed
names while giving scoring and same-event time-copy matching stable identities. Never
infer identity or crew role from a car number alone. An NR spelling may guide an uncertain
spelling only when the exact same-event car and crew match have been reviewed; keep the
RS printed spelling as source evidence. A separate scoring-finality review is available
when the user explicitly accepts a supplied source for points. Keep the printed source
title/status/footer unchanged and record the reason; this decision does not prove that
external technical checks have cleared. Select the separate finality review before
entering its evidence; the evidence field is disabled otherwise, and editing it cannot
activate scoring finality on its own.

For a separate explicit decision that a particular NR round or RS classification is
now final, use **Current classification finality** on that result, enter private
confirmation evidence and explicitly confirm the exact source snapshot. It does not
rewrite stored source wording. Public display shows ordinary final status and omits
the superseded pending-check sentence only while this review is valid; other source
notes remain. Confirm checks are resolved before approving. Source or row
edits make the review stale and block publication; review it again or remove it.
This current-finality decision does not itself permit RS scoring or finalize a season.

Event points require either source-supported finality or an evidence-backed user
finality review, the applicable 2026 RS event-starter minimum, applicable ruleset,
championship-round and invitation inputs. Official DNF establishes start and eligible
zero points even without stage observations; DNS excludes. The 2026 six-starter review
counts source classified/DNF, including invitation/RS0 entries. Legacy `TEST` still
needs actual start evidence; entry-based championship TEST remains unsupported.
A reviewed event count must not contradict source-status starters.
Without a private `starterMinimumReview`, the published 2026 SSR V1's 15-starter
minimum applies. The separate user-reported six-starter review is available only for
2026 RallyeSport, requires provenance evidence, and must not be described as a written
SSR amendment; the source document still states 15. A reviewed count at or above the
currently recorded minimum establishes the event threshold. In Admin > Season >
RallyeSport, select the six-starter review and record its provenance before using
Review & publish; the evidence is private and is not copied into public data.
For legacy 2026 membership policy only, review the private person-ID map after identity reconciliation.
Only a matching Profile Complete record with both licence and membership reference
supports eligibility; account Active/Inactive/Invite Pending status is irrelevant. A
qualifying complete duplicate is sufficient. Record explicit user-confirmed corrections
with their own private provenance. Do not copy licence/member numbers, workbook rows,
aliases or workbook content. Unmatched/ambiguous people remain unverified, and missing
licence, missing membership reference and incomplete profile are distinct non-eligible
reasons, not proof of non-membership. A non-member or other excluded role receives zero
championship points and appears after ranked people as RS0, without changing its
partner's scoring position or the source classification.
Public Crews uses a separate Championship status column; an excluded person is shown
as "RS0 · Non-Scoring", not as a confirmed non-member. Eligible roles show their RS2/RS4
championship class. Private review reasons remain distinct; they are not public statuses.
Results identify championship status beside each individual crew member (below on mobile),
including an eligible partner alongside a Non-Scoring person. Official RS2/RS4 class,
classified finish and positions remain source results. Classified describes the official
event finish; RS0 describes championship scoring only. A later reviewed eligibility
decision can change championship scoring without rewriting the official finish.
Overall championship tables derive each person's scoring class from their role-specific
class standings, not the vehicle class of an excluded source appearance. A person scoring
in both supported classes is explicitly labelled "RS2 + RS4"; a class-filtered table
shows only that class. Results labels the preserved source finish as "Official finish".
Public results lead with the classification; source notes and the derived scoring order
are expandable below it. Do not put membership-workbook handling or reviewer narratives
in public-facing headings/captions. Keep necessary official qualifications as source notes;
a pending technical-check qualification also retains its compact visible badge.
Optional RS vehicle/model text may be entered only from the RS source. An established
person or matching car number is not evidence that an NR vehicle applies to an RS row.
Profiles show source car numbers and "Not recorded" for an absent vehicle, retain charts
for RS0 people, and link directly to the appearance's selected-car graph.
Record R1-R4 as championship events only with their existing event-specific evidence.
Scoring those four events does not satisfy the separate season round-count rule or make
the championship final.
After downloading a private admin backup, run `node tools/validate.js <backup.json>` to
recalculate RS scoring from the working records rather than trusting a published scoring
snapshot; compare R1-R4 points, the applied threshold/basis, and every blocked reason
before publication.
When applying a revised scoring review, also inspect existing curated RS result notes for
obsolete commentary about the prior threshold or unresolved scoring. Correct only that
outdated commentary in the working record; keep official source notes, classifications,
positions, times and source order unchanged, and retain the prior version in History.
Explicit `Final Results` wording is recognized as final without rewriting the source
status. A source note that says checks are pending is not independently treated as
cleared; only an explicit finality review can accept that source for scoring, and the UI
continues to show the source qualification. A shared overall position across classes is retained. Within each class, printed
class positions are used only when complete; otherwise official overall positions order
the whole class consistently. The app does not recompute SSR 7.5's stage-time tie-break,
so any contradictory or still-tied scoring order blocks points. Season tie-breaks and
future-year policies are not implemented.

Supported completed events can contribute to clearly labelled provisional cumulative
tables while a scheduled event or season rule remains blocked; the table identifies
included and excluded events and why. These are not final eligibility or champion
declarations. RS event tables remain available when scoring is unconfigured.

Public RS event tables are linked secondarily from Info/footer. A shared NR round graph
offers an optional dashed **Show RS overlay** only when explicit RS stage mappings exist.
It is off by default; intermediate comparisons use RS stage values and do not alter
NR calculations. RS-only events have their own classifications and tables without any
NR graph or round. RS-only leaders are not linked to NR-only profiles that cannot show
their RS history. The homepage retains NR as its default; local leader/class/result
controls expose the separate RS views. The full calendar orders dated NR and RS events
by their known dates, shows undated events explicitly, and merges shared cards only by
an explicit `nrEventId`. Browser/admin scripts use coordinated query version
`rallyesport-12`;
retire older open admin tabs before editing or publishing RS data.

## Before each season: a 15-minute rehearsal

Start with [the complete season/event lifecycle](season-lifecycle.md). A calendar-only
year needs no competitors or results. Copied settings must be verified against actual
new SSRs and supported scoring policies; the shared guide requires an independent edition
review. Do not invent surface/links/day allocation or import a fictional season into live data.

1. Sign in with an authorized admin account, then choose **Practise in simulation**. The simulation uses published data and never saves to Firebase. Return to the live admin or sign out when finished.
2. Import the first official PDF of the new season into any round.
3. **If the importer refuses the text, the PDF layout has changed.** Use the spreadsheet template for now. A developer can add the new layout to `parseClassificationText`: add the copied text to the test kit's `fixtures/`, extend the importer, and run `node test-kit/run-all.js`.
4. Check the class list and points scales under Season settings for the new SSRs.
