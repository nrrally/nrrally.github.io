# Testing

## V2 packaged release

With Node 22 and dependencies installed from `v2-app/package-lock.json`, run
`npm ci`, `npm run typecheck` and `npm run build` in `v2-app`. The build emits
the admin frame and public assets under `assets/`; do not commit `node_modules`,
private fixtures or provider snapshots.

For the in-place admin journey, rebuild with `npm run build:admin` and run
`node tools/tests/admin-access-e2e.js` with `NRR_V2_SMOKE_ONLY=1`,
`PLAYWRIGHT_MODULE` and `PLAYWRIGHT_EXECUTABLE_PATH`. Repeat with
`NRR_V2_MOBILE=1` for the narrow layout. The test intercepts Firestore with
fictional records; never point the fixture at a live database. Run without the
smoke-only flag for the existing auth and legacy workflow checks.
The smoke test also reloads the published synthetic rally, verifies that its
entry evidence persisted, and stages a CSV against an explicitly selected NR
round without publishing it. Its Firestore stub checks write preconditions
and atomic outcomes; it does not enforce provider rules.
Set `NRR_V2_RS_ONLY=1` instead to rehearse a fictional independent 2027 RS
classification: reviewed stage correction, RS-only penalty and separate
finality publication, with the NR result unchanged. Repeat with
`NRR_V2_MOBILE=1` for the narrow layout. The working-bridge tests separately
exercise validated historical NR-to-RS linking, source preservation and
blocking a stage cancellation while an adjustment still applies.
Add `NRR_V2_RS_SNAPSHOT=1` to the RS browser run to exercise editing a
manual RS result: create and publish an independent NR-copy snapshot, correct
its RS time and stage History undo with the copied provenance restored.
Use `NRR_V2_RS_LINKED=1` instead of the snapshot flag, together with
`NRR_V2_RS_ONLY=1`, to exercise an ongoing manual link, read-only RS timing,
an NR correction, and publication and undo of both results. A separate
one-time snapshot must remain unchanged.
Use `NRR_V2_RS_CANCEL=1` with `NRR_V2_RS_ONLY=1` to exercise a manual RS
stage cancellation with two crews' event adjustments, publication and History
undo. Repeat with `NRR_V2_MOBILE=1`. The linked browser mode also cancels an NR
stage and unlinks the surviving RS timing.
Use `NRR_V2_RS_CORRECT=1` with `NRR_V2_RS_ONLY=1` to exercise fictional RS
calendar settings, a stage-label and crew correction, publication, browser
reload and exact History undo. Repeat with `NRR_V2_MOBILE=1`. The fixture
intercepts provider requests and does not verify Firestore rules.
Combine `NRR_V2_RS_ONLY=1`, `NRR_V2_RS_LINKED=1` and `NRR_V2_RS_CORRECT=1`
to correct both linked classifications without detaching: NR car, both crew
roles, vehicle and stage label, plus RS's own car, vehicle and stage label.
Check the retained timing rows, RS penalty and explicit class draft through
reviewed publication, the public classification, reopen and exact undo.
The independent RS snapshot must remain unchanged. Repeat at 390 px with
`NRR_V2_MOBILE=1`. The focused working-bridge suite covers safe source-backed crew corrections,
holds on source-backed RS car and stage labels, stale decisions and original
copy attribution; neither suite tests production
Google sign-in or deployed Firestore rules.
For a bounded packaged release walkthrough, set `NRR_V2_SMOKE_ONLY=1` and
`NRR_V2_WALKTHROUGH=1` with the same Playwright and browser settings. This
edits an existing fictional 2027 event, then creates a second fictional season,
NR and RS classifications, an RS CSV worksheet import, two NR rounds, crews and explicitly configured
points. It checks the resulting driver and co-driver standings after publication
and reloading, then undoes the timing link without undoing the setup. Add
`NRR_V2_INTERACTIVE=1` to leave the dedicated browser open on the rehearsal.
Use that window, not a copied URL in a different browser. Only its synthetic
database is writable; data is held in memory and closing the window ends the
preview. The harness serves synthetic Firebase configuration, intercepts every
Firestore request for the fixture project and blocks other external traffic.
After idling, the rehearsal checks mismatched host/frame rejection, performs
additional fictional UI publications past the tenth mock write, and reloads to
verify persistence while the harness remains alive. The mock returns distinct
valid UTC timestamps; it is not an emulator or proof of provider behavior.
Run `NRR_V2_BOOTSTRAP_ONLY=1` instead to test restoring the first backup and
publishing from an empty synthetic database with no revision document.

Run the focused synthetic suite from the repository root:

```
node --test v2-app/tests/working-bridge.test.cjs v2-app/tests/public-entry-browser.test.cjs tools/tests/published-data.test.js tools/tests/ai-import.test.js tools/tests/rallyesport.test.js tools/tests/public-display.test.js tools/tests/season-readiness.test.js
```

Set `NRR_PLAYWRIGHT_PATH` and `NRR_BROWSER_PATH` to an external Playwright
installation and browser executable so the public browser check is not skipped.
It checks that crew/scoring labels and printed-class notes remain visually
separated at desktop and mobile widths using synthetic classifications.
It also verifies the homepage grid, navigation sizing, hero and champion-card
contrast so the shared public component styles cannot silently go missing.
The public parity regression additionally checks the responsive menu and focus,
single- and multi-season controls, graph colours and metrics, profile chart
resizing, and guide section focus after published context loads. Compare the
classic and v2 page families visually at desktop and mobile widths in both themes;
automated checks alone do not certify every record or interactive state.
The cold-load regression delays public context on NR and RS roots without a
year in the address, records transient error notices, and verifies loading
continues into the homepage without attempting to render a null season.
It also requires the unfinished React root to remain hidden beneath the initial
loader. The slow-load animation check verifies the ready root occupies normal
page layout (allowing the active-rally reminder), the car does not jump when
fading starts, the exit completes, and navigation does not replay it.
Review loading, mid-fade and settled screenshots against classic at desktop and
mobile widths; route readiness alone does not establish a smooth transition.
For the packaged authenticated-host smoke test, set `PLAYWRIGHT_MODULE`,
`PLAYWRIGHT_EXECUTABLE_PATH` and `NRR_V2_SMOKE_ONLY=1`, then run
`node tools/tests/admin-access-e2e.js`. The synthetic fixtures include a working
season without optional RS entry lists; provider traffic is intercepted and the
smoke test rejects writes. The bridge tests also exercise a later NR-only season
with stale imported review metadata: timing corrections, class/points review,
stage and crew additions preserve the original review and do not create RS data.
Separate worksheet and manual RS scenarios use
`NRR_WORKSHEET_ONLY=1` and `NRR_MANUAL_RS_ONLY=1`.

These checks do not prove real Google sign-in or actual-data acceptance. Verify
the deployed Pages SHA, canonical public routes and authorized admin access after
the approved release; do not perform an unapproved production data publication.

## Northern Regions logo favicon (local candidate)

Run `node --test tools\tests\seo.test.js` to check all four shells advertise only
the new 192px PNG and that its dimensions are correct. The existing public and admin
browser suites also assert their respective icon paths. The icon is a square crop of
`assets/official-logo.jpg`; inspect it at browser-tab size as well as full size.

## In-app admin guide

After building the admin package, set `NRR_V2_GUIDE_ONLY=1` and run
`node tools/tests/admin-access-e2e.js` with the external Playwright setup.
It checks signed-out and detached-frame access, search and keyboard operation,
workspace shortcuts, and 320px and 1440px viewports in light and dark. It
intercepts provider traffic and expects no writes. `NRR_V2_BOOTSTRAP_ONLY=1`
also checks that the guide can return to the existing first-time restore flow.

## Admin classification PDF

`node --test tools/tests/classification-pdf.test.js` checks published source timing,
event-only RS0 positions, conservative finality, classification counts and rejection
of ambiguous or mismatched rows. It also checks the reference table columns, total and
penalty styling, SAST date and raw-timing observation counts for classified/DNF/DNS
without inferring missing legacy counts. With the externally installed Playwright setup below,
set `RS_RAW_TIMING_TEST=1`, `RS_VARIABLE_STAGES_TEST=1`, `RS_PDF_TEST=1` and
`RS_PDF_LIB_DIR` to a private output directory, then run
`node tools/tests/rs-entry-policy-e2e.js`. The test uses the repository's exact local
jsPDF 3.0.4 and AutoTable 5.0.2 files and their production integrity checks.
Set `RS_PDF_EMPTY_TEST=1` alone for the unpublished-result disabled state.
The provider and library routes are intercepted and writes rejected. The synthetic
browser checks cover NR/RS exports, draft isolation, current authorization,
network/library failure, sign-in cancellation, sandbox isolation and wide pagination.
Review rendered PDF pages as well as extracted source strings. The release gate also
rendered all currently published classifications locally from anonymous public GETs
using the real pinned library bytes; private PDFs/screenshots remain outside Git.
No real Google authentication is tested. The user must verify sign-in and download
after deployment. No PDF CDN is used at runtime.

For the packaged v2 surface, set `NRR_V2_PDF_ONLY=1` and run
`node tools/tests/admin-access-e2e.js` after building the admin package. Set
`NRR_V2_PDF_DIR` to a private directory to retain the fictional downloads.
This covers the sidebar entry, season and competition switching, published
status, retry, an unavailable round and actual Classic and v2 NR/RS PDF
downloads without provider writes or external traffic. Compare the Classic
and v2 samples with a PDF renderer and text extractor; verify the later-season
sample omits the private numbers and retains published rather than working times.

## Private membership numbers (code deployed)

Run the focused schema/projection/guard checks with
`node --test tools/tests/membership-identifiers.test.js tools/tests/admin-logic.test.js tools/tests/public-display.test.js`.
The focused unit tests cover malformed/duplicate/orphan identifiers, public projection,
stable-ID joins, protected restore/merge and exact-after-image History undo, including
undo of a profile merge. `node tools/tests/admin-access-e2e.js` exercises private
per-competitor editing, backup disclosure and guarded undo with zero writes.
The PDF browser mode above checks saved role-specific numbers and missing placeholders,
unchanged public documents, local-library failure/SRI rejection, sandbox isolation and
revocation/private-document races during generation. The original NR/RS scoresheet is
rendered and visually inspected, including multipage output and separately labelled
RS/NR counts. All identifiers are synthetic; provider/external traffic is intercepted.
One-time roster tools/artifacts stay in protected session storage, not repository
fixtures. User-operated Google sign-in and private-export acceptance remain required.
Mixed verified/unresolved/ambiguous roles must still export: only verified roles receive
numbers, other roles retain placeholders, and PDF/admin notices count omissions.
An exact published R1/R2 read-only regression with synthetic numbers lives in protected
session storage; real crew fixtures and rendered PDFs must not enter the repository.

The public-display regressions also keep RS recorded-time counts separate from linked
NR source counts. They verify the broader source-printed NR count appears only for one
explicitly linked row with an exact car and both verified crew identities. Tests cover
different stage scopes, duplicate and missing links, malformed times, DNF/DNS rows,
and unchanged source/scoring data.
For the focused responsive browser check, set `RS_STAGE_COUNT_ONLY=1` and run
`node tools/tests/site-theme-e2e.js`; it checks matched and unmatched RS rows at four
widths in both themes. `rs-entry-policy-e2e.js` separately covers the unlinked NR case.

## RS raw timing local extension

`node --test tools/tests/rs-raw-timing.test.js` covers exact 0-3 decimal arithmetic,
penalty addition/mismatch refusal, preserved strings/provenance, identity/class/entry
reconciliation, declared DNF/DNS, unsupported input refusal, digest-bound provisional
acceptance, provisional season totals even at a valid round count, event-only RS0
without displacement/history deletion, rankless RS0-only people and public snapshot
tampering. Event-level NR associations must permit identical raw calculations;
result-level NR rounds and mapped stages still block validation/scoring/public
snapshots, and the NR time-copy helper cannot act on these unlinked classifications.
Explicit one-, three- and eight-stage synthetic cases exercise car-only roster matching,
projection, graphs, RS0 and review-digest invalidation; missing/duplicate/conflicting
roster or stage data must block.
Existing NR/RS, import, entries, shared display/admin and Logic Explorer
regressions must remain green.

Current variable-stage verification: **183/183** related synthetic tests passed.
Three-stage car-only intake and the existing pre-event browser flow passed at four
widths in both themes; a separate six-stage RS0-winner browser check also passed.
All provider requests were intercepted and writes rejected.

Earlier local verification: **187/187** related synthetic tests passed, including released
engine parity with scored NR/RS fixtures and a six-round, accepted provisional non-raw
RS source. Both raw-timing and normal entry-policy
browser modes passed all four widths in both themes, with no external traffic or writes.
The raw-timing mode was rerun with an explicit event-level NR association.

The synthetic 100/200/300 example checks RS4 and RS2 class winners at 15 points
each and event-only RS0 at zero and unranked, including RS0 P3 and P1 overall,
class P1, stage/gap graphs, and both profiles. A browser-only synthetic RS0 winner
preview checks classification ordering, gap, stage graph and profile. No historical
TEST row was changed. Event trophy and annual award eligibility are not implemented
or inferred by this championship scoring test.

`RS_RAW_TIMING_TEST=1 node tools/tests/rs-entry-policy-e2e.js` (set the variable using
the host shell's syntax) exercises calculated provisional results, retained entries,
RS0 P2, provisional season display and existing admin source/review controls at
320/390/768/1440 px in both themes. The normal invocation retains pre-event/launch
regressions. Both intercept all providers and reject writes/analytics.
Set `RS_VARIABLE_STAGES_TEST=1` alongside raw mode to exercise three-stage car-only
intake through the public and admin browser paths.

No supplied workbook or live marshals timing was validated. For release parity and PDF
layout only, existing published public classifications were read anonymously and not
modified. First-workbook acceptance must confirm cell formats/precision, complete sheet coverage,
exact crews/roles/classes/statuses, all totals and supported finality with the authorized
operator before any separately authorized publish. Ties, cancelled stages and
unsupported Excel-time formats remain held, not implicitly supported.

## Rally results loader

Set `RALLY_LOADER_ONLY=1` and run `node tools/tests/site-theme-e2e.js` with the
existing Playwright runtime. The focused run times the handoff after the ready route
is mounted, checks that the loader fades without moving, and tests slow/fast mocked
season responses, desktop light/mobile dark,
a deep link, in-page navigation, a stale failed request, reduced motion and failure
fallback. Set `RALLY_LOADER_SCREENSHOT_DIR` to an outside-Git directory for
review frames; use the uncaptured run for wall-clock timing.

## Approved public wording changes

The wording-only projection regressions use synthetic fixtures and verify that
approved NR/RS commentary is rewritten or filtered without mutating source records,
printed source title/status, results or scoring facts. Run:

```
node --test tools\tests\public-wording.test.js tools\tests\public-display.test.js tools\tests\getting-started.test.js tools\tests\season-readiness.test.js
node tools\tests\site-theme-e2e.js
node tools\tests\navigation-e2e.js
```

The browser suites require the existing Playwright setup described below. Keep its
provider/external-request interception enabled; never send synthetic events or
analytics to production. The pre-release public-data comparison and local-overlay
browser check used anonymous GET snapshots in memory only. They are not committed
fixtures, do not read protected records, and are not a substitute for post-deployment
verification of the exact Pages SHA and canonical routes/assets. Renderer filtering
does not remove the legacy source notes from public Firestore.

## RS pre-event received entries (synthetic)

Run the focused schema/projection/display/admin checks:

```powershell
node --test tools\tests\pre-event-entries.test.js tools\tests\public-display.test.js tools\tests\rallyesport.test.js tools\tests\entry-participation.test.js tools\tests\admin-logic.test.js tools\tests\ai-import.test.js tools\tests\season-readiness.test.js tools\tests\public-wording.test.js tools\tests\getting-started.test.js
node tools\tests\rs-entry-policy-e2e.js
node tools\tests\site-theme-e2e.js
node tools\tests\navigation-e2e.js
node tools\tests\admin-access-e2e.js
```

Use an externally installed Node/Playwright runtime if necessary; no dependencies,
provider captures, private test kits or real crew fixtures belong in Git.
`PLAYWRIGHT_MODULE` / `PLAYWRIGHT_EXECUTABLE_PATH` select existing installations.
All browser provider traffic is intercepted; no real Firebase or Analytics
collection is allowed. `RALLY_SCREENSHOT_DIR` can save synthetic screenshots outside
the checkout.

The focused tests exercise additions/edits/removals, empty/partial/missing lists,
missing optional fields, profile-ID/seat/car collisions, event/result ID namespace
separation, entered-class versus scoring-class isolation, no NR crew inheritance,
HTML escaping, public allowlisting, evidence-loss detection and result precedence
with retained entries. Date-boundary checks avoid claiming an event is still
upcoming on/after its date or when its date is unknown. NR and RS scoring, Home/Crews/starts and source results
remain identical when only received entries change. The real admin editor
stages valid rows and rejects invalid identities; its atomic request includes
versioned working/public/revision and attributed before/after History writes.
New admin with an older entry engine is blocked. Existing restore/undo/rebase
tests remain applicable to the whole season document.

The extended `rs-entry-policy-e2e.js` checks public/admin entry views at
320/390/768/1440 px, light/dark, keyboard-focusable responsive tables with no page
or entry-table overflow, task navigation and temporary edits/removals. Mock
public updates require reload, just like production's in-memory public models;
the same event URL then changes from entries to an official result while retaining
the list, and handles subsequent empty/missing-list updates. Existing theme,
source/result graphs, old result-ID links and admin access/History checks must
continue passing.

For human review, `node tools\tests\admin-review-preview.js --entries` starts a
loopback-only synthetic public/admin preview using real application assets.
The console prints both URLs. Configuration is replaced, external fetches and all
publication writes are rejected, and CSP prevents external connections. Source,
profiles, crews, times and remaining event metadata are synthetic; this is not
proof that an actual crew or deployed permissions are correct. Stop the preview
process when review is finished. **First-real-entry acceptance remains pending**;
see [the operational procedure](data-entry-guide.md#rs-entries-received).

For the separately authorized empty-entry release, anonymous public GETs also
verified the real existing event with no list/result, without creating an empty
list in Firebase. Public bundles stayed in memory. Compare complete engine outputs
against the approved wording baseline, allowing only the added empty RS received
list field; compare all Home/directory/profile/standings and published-result
sporting facts, excluding only intentional navigation/new display fields. Run the
empty-state browser checks with current assets and those in-memory bundles, reject
non-GET/external/Analytics traffic, and reread public documents to confirm stability.
After pushing, independently confirm the exact Pages SHA, canonical asset bytes and
the same anonymous public empty-state behavior. No protected access or data write
is needed or authorized for these checks.
Compare canonical response bytes with committed Git blobs, not Windows worktree
files whose CRLF conversion can differ. For repeated Firestore document reads,
normalize object-map key order while preserving array order and exact values,
and compare publication versions as well as payloads.

## Revised RS entry-based policy (synthetic)

National-entry context tests use synthetic reviewed event entries, not provider
data. They cover NR1–NR4, both credited roles, R1/NR0/DNS exclusions, ambiguous
or mismatched events, cars and identities, private-evidence removal, stale review
invalidation and unchanged scoring. Browser checks exercise the neutral disclosure
on classification, standings and Crews at four widths and both themes, and
exercise the admin review and invalidation flow. Production activation and
independently verified source data require separate authorization. The approved
three-record 2026 activation was separately completed and verified.

The Logic Explorer checks validate its immutable evidence ranges, representative
source anchors, connected topic graph, read-only rendering and unchanged draft and
projection. Admin browser tests visit every topic and exercise representative
topics across four widths and both themes. These
structural checks do not prove that the manual explanations cover every branch or
that external source evidence is true; re-audit after processing changes.

```
node --test tools\tests\rallyesport.test.js tools\tests\season-readiness.test.js tools\tests\admin-logic.test.js tools\tests\ai-import.test.js
node tools\tests\rs-entry-policy-e2e.js
node tools\tests\site-theme-e2e.js
node tools\tests\admin-access-e2e.js
```

`revisedRallyeSport()` in `tools/tests/ai-fixtures.js` is entirely synthetic. It
represents the preserved five event IDs, an unnumbered non-scoring launch, R1-R4
championship display numbers, three completed championship events and an unclassified
upcoming event (optionally with synthetic results). It does not assert live entrants,
dates, stages or venue truth. The launch's synthetic TEST crew has an explicit local
RS0 review; the same people score normally at subsequent events despite legacy
non-member/missing-licence/manual-exclusion and invitation evidence.

`node --test tools\tests\public-display.test.js tools\tests\rallyesport.test.js`
also checks RS location inheritance independently for venue and surface, RS precedence,
exact event/round links, unavailable or conflicting relationships and day metadata,
provenance and unchanged scoring. The public theme suite checks linked and unlinked
locations on Home, calendar and result views at its four widths and both themes.

Linked vehicle regressions exercise RS precedence, NR result/entry-list fallback,
both printed stable-role identities (not championship credits), exact event/round
scope, entry-day restrictions, missing links, duplicate/conflicting candidates,
case-only vehicle descriptions and immutable scoring/source models. Graph,
classification and both roles' Crews/profile histories share the resolved value.
Event-resource tests cover RS category preference, URL deduplication, accurate NR
classification labels and honest missing states. The public theme suite checks
unified links without contradictory empty messaging at all four widths/themes.

Shared profile regressions check that both histories omit the scoring column and
preserve visible NR role-credit differences, replacement/exclusion and MSA-only
starts. RS non-scoring exceptions remain visible; ordinary credited appearances
do not repeat a label. Models and scores stay unchanged.

Public start-count regressions implement the user's superseding source-authority
decision: official classified/DNF counts, even without times; DNS excludes.
Home/standings/Crews/profiles agree for both roles with exact counts and no missing-
observation red `!` or lower bound. Unknown/nonexistent classifications stay honest;
deduplication, launch exclusion, legacy TEST scope and zero-time/status precedence
remain covered. Immutable models ensure display never fills in source timing.
Superseded editorial no-time-DNF start assertions disappear from expanded notes
without losing adjacent vehicle/observation text or changing stored snapshots.
The scorer tests no-time DNF zeroes, unchanged starter minimum and conflict checks.
New `source-status-v1` snapshots reject eligible DNF-null or DNS-number awards;
legacy snapshots remain accepted unchanged without runtime private-rule guessing.
Responsive public/admin/entry-policy suites cover both contexts at
320/390/768/1440 px, light/dark. Actual anonymous-data policy simulations and live
checks stay outside Git; fresh private controls and atomic activation are a separate
coordinator operation. There is no reviewed-DNS schema or activation.

The public-display and admin browser regressions also cover current-finality review:
private evidence removal, source/status/row mutation invalidation, distinct NR/RS
display, superseded technical-check sentence suppression with compound-note text
retention, unreviewed/stale caveats, unchanged RS scoring/class-order digest,
and reversible admin confirmation. Responsive public checks cover both themes and all
four widths; the synthetic decision is not evidence about a real event.

Unit checks cover both roles, absent roster decisions, unchanged source/private evidence,
RS2/RS4 ranks/points, evidenced and unproven DNF, DNS, absent co-driver, three-ready/four-
counted provisional totals, all-four-ready still provisional, launch timing retention,
public/private agreement, projection privacy, unsupported policy/status/class/TEST
rejection and incompatible public markers. VM checks cover launch classifications,
graphs, profile/crew event versus championship appearances, championship table columns
and points bars. Matching RS contract 2 permits admin restore/publication checks; the
cached legacy contract is explicitly rejected. Existing legacy policy and NR regression
cases remain unchanged.

The browser runner intercepts every provider request and rejects writes/external traffic.
At 320/390/768/1440 px in both themes it visits revised public calendar, launch
classification/graph, standings and profile, plus admin policy/eligibility/source rows.
It checks preserved TEST/time evidence with effective RS0, no championship RS0 option,
no launch championship column, 45-point three-round totals, inactive roster/invitation
controls, allowed result-status options and explicit errors for cleared policy evidence.
It uses the externally installed Playwright module (`PLAYWRIGHT_MODULE`) and cleans up
its loopback server/browser. It does not access a private backup, live Auth/Firestore,
Pages, real analytics, actual competitor/source mappings or provider configuration.

## Admin workspace and logic explorer (synthetic)

```
node --test tools\tests\admin-logic.test.js
node tools\tests\admin-access-e2e.js
node tools\tests\site-theme-e2e.js
node tools\tests\ai-import-e2e.js
```

The catalogue test needs Node and local Git history for the pinned evidence revision.
It checks all 30 IDs, groups, connected paths, conditional outcomes and exact source ranges;
renders every topic and RS task in an instrumented VM; and compares serialized working
documents, NR scoring, public projection and validation before/after. It does not expose a
production test API or prove the prose matches every executable condition.

The admin browser suite checks all topics, evidence links/disclosures, search including no
matches, hash/heading focus, signed-out/non-admin deep links and unchanged full draft
backups. RS task paths run at 320/390/768/1440 px, light/dark: no horizontal page overflow,
no nested grids, native keyboard row expansion, retained select focus/disclosure state,
membership search and reversible controls. Existing edit, time-copy, identity/finality,
restore/merge/undo/simulation/rollover/publication checks remain in the same intercepted
runner. Optional `ADMIN_LOGIC_SCREENSHOT_DIR` saves synthetic review captures outside Git.
These checks do not certify every WCAG criterion or any provider/live data state.

For a human local review, `node tools\tests\admin-review-preview.js` starts a loopback-only
server at the printed ephemeral URL, with fictional 2026 records and a prominent synthetic
banner. It uses no installed package, live Auth, real credentials or Firestore traffic.
Its injected local-only adapter rejects all writes and external fetches; a self-only CSP
also restricts browser connections. Ordinary in-memory editing is temporary. Publishing
and admin-list saves must fail explicitly. Sign-in may land on Dashboard; choose RallyeSport
or Logic explorer afterwards. The preview adapter is never included in production HTML.
Stop this process when review is finished. Do not use it to inspect a real backup or claim
that a synthetic preview verifies deployed permissions.

## Quick checks (anyone, with Node.js 18 or later)

For authorized live data maintenance, use a privately stored backup (Admin → Dashboard →
Backups). Code-only development needs no live export. Then run:

```
node tools/validate.js nr-rally-backup-2026-11-06.json      # checks every season. Exits with code 1 if there are errors.
node tools/report.js 2026 nr-rally-backup-2026-11-06.json   # lists every override and note, for review
```

The admin runs the same per-round checks before it lets you publish.
For a private admin backup, `tools/validate.js` also recalculates RallyeSport from the
working season, prints the applied starter minimum/basis and each ready event's per-car
points, independently of any public scoring snapshot. Keep the backup and its output
private.

## AI Import regression checks (synthetic, no live database)

For small search-metadata/icon changes, run `node --test tools\tests\seo.test.js`
plus `node tools\tests\site-theme-e2e.js` and `node tools\tests\admin-access-e2e.js`.
The SEO checks cover unique static canonicals, evergreen titles/descriptions, CSP-safe
homepage WebSite microdata, only real canonical sitemap URLs, crawlable admin noindex,
and PNG signature/exact square dimensions with the original NR SVG retained in every
shell. Browser checks also verify the supplied header logo loads unchanged in public,
admin and static headers, including narrow admin layouts.
The public browser runner asserts the canonical/microdata/icon remain present and
no public noindex appears across responsive hash navigation and failure states.
Browser requests remain synthetic/intercepted. These are implementation regressions,
not a Search Console inspection or evidence of Google indexing/ranking.

```
node --test tools/tests/ai-import.test.js
node --test tools/tests/entry-participation.test.js
node tools/tests/ai-import-e2e.js
node tools/tests/site-theme-e2e.js
node --test tools/tests/rally-notice.test.js
node tools/tests/rally-notice-e2e.js
node --test tools/tests/analytics.test.js
node --test tools/tests/getting-started.test.js
node --test tools/tests/season-readiness.test.js
node tools/tests/analytics-e2e.js
node tools/tests/admin-access-e2e.js
```

The first command needs Node only. The browser test needs an existing Playwright installation (`PLAYWRIGHT_MODULE` may point to it). It serves the checkout locally, supplies fake authentication and intercepts Firestore requests with an in-process mock; other external requests are refused. Never run synthetic imports against live Firebase.

The rally-notice unit/browser runners also cover the distinct **Welcome to RallyeSport**
dialog in `display-context.js`. Synthetic clocks check first NR-to-RS selection, Continue,
Info and Escape acknowledgement, unchanged expiry across reloads, a new context carrying
only persisted storage (browser-restart equivalent), one millisecond before/exactly at
seven-day expiry, invalid stored values, read/write failures and page-only fallback.
Route cleanup must not acknowledge the welcome. Explicit manual reopening and shared
privacy-shell suppression remain available; the active-rally warning retains its separate
session bypass and manual reminder. The public theme suite keeps keyboard/focus and
responsive welcome checks, including suppressed repeat switches. No live database or
analytics requests are used.

Run `node tools\tests\navigation-e2e.js` for the responsive public header. It reuses
synthetic published fixtures and intercepts all external traffic. It checks full
navigation at 1440/1201 px and collapsed navigation at 1200/1199/1024/768/390/320 px,
both themes and NR/RS: all links, active route, year/theme controls, Enter/Space/Tab,
Escape/focus restoration, outside click/focus, selection closure, resize in both
directions, a visible MENU label and open/closed icons, and a short viewport with a
reachable last link. Header controls must not
overlap and navigation must not scroll horizontally on either side of the breakpoint.
Multi-year fixtures check that the selector stays visible on Getting started, preserves
context through reload/back/forward and return navigation, and never changes the shared
guide's content. Optional `NAVIGATION_SCREENSHOT_DIR` writes synthetic captures outside
Git. The NRC design reference was inspected separately in real Chromium at wide/narrow
viewports; no NRC code/assets are included.
The guide unit test checks the visible NRC/NR/RS comparison, retained National/Regional
distinction, club/standalone/selected-stage explanation, variable round programme,
qualified cost comparison, RS SSRs and event-specific requirements. It preserves the
dated existing RS source URL. The navigation browser runner verifies identical guide
copy in both NR/RS contexts and readable, overflow-free RS copy at every tested width.

### Season-readiness reproduction

`season-readiness.test.js` renders the actual public-site functions in an instrumented
Node VM, with synthetic season models and no boot/network/analytics. Production code
does not expose a test API. It verifies calendar-only/wholly empty seasons; useful Home
actions and omission of zero result statistics/leaders; missing/partial/complete-empty/
two-day entry counts and day scope; entry-only profiles; archived notes/MSA/results and
historical identities; strict invalid/leap dates; future/today/past/undated missing rounds;
selected-season Info links; and the guide header retaining its season control without an edition badge.
Populated synthetic 2026 models retain standings/points/status evidence unchanged.

Date assertions pin 21:59:59 UTC, 22:00:00 UTC and the following South African midnight,
not just midday examples. Round-date formatting explicitly uses UTC and status compares
South Africa UTC+02:00 calendar days, independent of visitor timezone. Reproduce in
different process timezones if changing the date implementation:

```powershell
node --test tools\tests\season-readiness.test.js tools\tests\getting-started.test.js
$env:TZ = 'Pacific/Honolulu'
node --test tools\tests\season-readiness.test.js
$env:TZ = 'Pacific/Kiritimati'
node --test tools\tests\season-readiness.test.js
Remove-Item Env:TZ
```

Review regressions also assert no leading separator for an unknown round day and
only one unknown-date label per calendar card/detail page. Valid statuses remain
visible. Info source-date tests cover valid ISO formatting, free-form dates/edition
text, invalid ISO preservation, escaped supplied text and absent dates. Calendar
status still rejects every non-ISO/invalid date. The browser regression verifies
unknown-date cards/detail pages alongside existing populated-season behavior.

The public theme browser regression adds a fictional 2027 bundle only in its mocked
Firestore responses. It changes the synthetic default, checks calendar-only states
and unknown metadata at 320/1440 px in light/dark themes, all date labels, missing-round
navigation, empty Sources/Crews/standings, selected-season Info switching, entry-only
crew/profile history and the guide's labelled 2026 sources without an edition warning. Existing wider route/theme/
guide/loading/error/print/privacy tests remain in that same runner. No 2027 data file,
live season, real competitor fixture or regulation claim is produced.

The same browser regression also renders a synthetic standalone 2027 RS classification
with no NR event, round or result, then opens its public RS result route. It asserts the
homepage remains NR-empty, the classification is visible, and the absent 2027 RS rules
produce no event points or standings.

RS public copy regressions keep user-review provenance out of the prominent event-points
summary, retain printed source qualification and technical-check status, and keep
provisional standings concise while identifying excluded events and their blocking reasons.
The synthetic public browser suite checks the RS standings points/split toggle at
320/390/768/1440 px in both themes. It compares all table values and ordering across
views, checks per-round RS2/RS4, class changes, DNF and RS0, and preserves split mode
across role/class navigation, history and reload. RS uses class points for overall
totals, not a second overall award. Browser traffic remains intercepted.
Mapped-class regressions check both source-category mappings across RS classifications,
expanded source notes, crews, profiles, graph legends/pickers and stage times at all
four widths in both themes. VM checks preserve source/model/scoring bytes and NR
rendering; unmapped categories and TEST remain unchanged rather than guessed.

These checks verify behavior, not the truth/currency of actual new SSRs or a private
database backup. The guide unit checks assert maintainer edition metadata, labelled sources
and absence of a visible edition notice even without
database context. Existing browser tests cover missing/unconfigured/unavailable results
and notice/analytics on guide navigation. No remote analytics is forwarded.

The admin access browser test covers signed-out and non-admin routes, authorized simulation and live
admin, reload, sign-out, authorization failures and delayed requests. It uses synthetic data and
intercepts all network access. The hosted app and its simulation are client-side: anyone can inspect
or download the public JavaScript. Interface gating is not code confidentiality. Private data is
protected by the deployed Firestore rules, not by hiding the interface; `docs/firestore.rules` specifies
verified-email allowlist checks for working data and writes. Verify the deployed rules separately.
It also verifies that enabled published analytics never loads the tag in live admin or simulation,
and that simulation analytics edits cannot change published settings.

The public theme test uses synthetic published documents and read-only mocked requests. It checks public routes at 320, 390, 768 and 1440 pixels (home, driver/co-driver standings and filters, rounds, all three round tabs, crews, profiles, info, season-specific sources and missing-page/round/profile states), saved light/dark preferences, primary-button WCAG AA contrast, final/provisional/unclear headings (including legacy page-count headings), consistent source badges, printed disclosure, loading/empty/unconfigured/database-failure links and JavaScript-free disclaimer access. The AI Import E2E also checks the persistent disclaimer link on dashboard, backup import, AI Import, results editing, calendar, competitors/profile editing, season settings, site info, history and review/publish. The link is static outside both apps' render roots, so route changes and sign-in/error rendering cannot remove it. These checks do not certify all WCAG criteria or replace visual review.

The public browser fixture also creates a synthetic 2026 RS season, derives its private
scoring before `AI.projectPublic`, and verifies that `buildSeason` consumes the published
snapshot without private membership/invitation inputs. It checks NR as the homepage
default; the keyboard-operable global NR/RS control; provisional labels;
standalone RS event cards; explicitly associated RS event badges without mixed results; and
RS access with NR results absent. When RS is selected, the prominent leader card uses
RS driver/co-driver leaders, preserves ties, and shows an unavailable state when a table
has no leader rows; NR remains the default. Provisional status is stated at section level,
not repeated beneath every RS row. It also checks RS-only profile history,
source technical-check qualifications remain visible, and each competition's
calendar retains its event/round order while explicitly labelling undated entries. These routes run
at desktop/mobile widths in light and dark themes, with all requests intercepted and no
database writes. Additional regressions cover persistent mode through all navigation,
reload/back/forward, season selection, legacy links and denied browser storage within
the app; verified/missing result associations; empty RS seasons; resolved versus
unresolved crew identities; RS-only standings, sources and cross-season profiles.
The synthetic 2026 RS fixture also includes a role with missing licence evidence.
Public assertions verify that its official class, position and result remain unchanged,
while scoring, standings, profile markers and the RS graph tooltip identify it as RS0
with zero championship points and no rank. No private membership evidence or identifiers
may appear in public HTML.
Public championship labels are binary: eligible roles retain RS2/RS4 and excluded roles
show "RS0 · Non-Scoring", not the private review reason. Synthetic browser checks pair
an RS0 person with an eligible partner and verify individual labels directly in Results,
unchanged official classified status/classes/positions, and independent zero/nonzero
points. Crews has a separate Championship status column; the shared SSR 6.1 explanation
does not assert non-membership merely because a role is Non-Scoring.
RS presentation checks now require the classification directly below its tabs, with no
introductory commentary wall; source/scoring notes and the secondary scoring-order table
start closed and remain keyboard-operable. Official classes, finish order, class positions,
totals/penalties and mixed-role points remain intact. Stage values are checked in Stage
times rather than repeated as classification columns. At mobile widths the classification
becomes labelled crew cards, with both names/statuses visible without horizontal scrolling.
Homepage tests keep the short provisional label, RS-only hero statistics and leader graph,
but exclude the repeated RS0 essay and non-scoring "class leaders".

The shared-profile regression switches a canonical synthetic person NR -> RS -> NR
without losing season/person context, photo, bio, social link or points chart. RS0 retains
its chart, zero points and selected-car graph; unsupported points are not rendered as zero.
An additional synthetic R2/R4-only appearance scenario preserves car numbers with no RS
vehicle and proves the NR vehicle is never borrowed. Optional source vehicles are validated,
projected and edited in the synthetic admin regression without changing scores.
`RS_PRESENTATION_SCREENSHOT_DIR` saves NR/RS Home, Rounds, Classification and Profile captures
at 1440/390 px outside Git. Set `RS_PRESENTATION_CAPTURE_ONLY=1` for captures only; that is
not a full-suite result. These use the same local server and intercepted synthetic requests.
The same graph UI is exercised for all six metrics, car selection, Top 5/All/Clear/class
filters, legend focus/highlighting, tooltips, head-to-head and stage tables. Tests assert
no NR/RS series mixing, independent standalone RS stage axes, official Final semantics,
hundredths precision and missing timing/ranks without interpolation or inferred totals.
Welcome tests cover repeated deliberate entry, no reopening on refresh/navigation,
label/description, Tab/Shift-Tab, Escape, Info and focus restoration. Palette invariants,
responsive brand/control separation and privacy-page mode continuity are covered.
Initial HTML loading is tested before a delayed script; delayed season loads and
unavailable data must replace loading with content or explicit errors.

Graph-discovery regressions click actual NR and RS homepage/calendar cards, rather
than proving only a directly entered `/graph` URL. At desktop/mobile widths both
standalone and explicitly linked RS events must open a rendered graph with all six
metrics, filters and two-car head-to-head. They traverse all three result tabs and
return with the selected cars/metric intact. Legacy bare result, championship listing
and profile event links must also reach a graph. Missing-timing and printed-rank
fixtures show explicit limitations while preserving official Final data.
Stage-times transitions wait for the destination URL and visible explanatory text before
asserting fastest-time highlighting; a click completing does not mean hash rendering
has completed. This avoids an assertion-before-render race without sleeps or weaker checks.

The RS engine regressions also cover explicitly reviewed driver/co-driver profile IDs
for identical printed names, unchanged source-row spellings, private identity-review
stripping, source finality qualifications that require an explicit user scoring review,
and public `finalityBasis` disclosure. The admin browser test fills the manual identity
and finality review controls using synthetic profiles; deselecting finality disables its
evidence field, and a forced input event cannot recreate the scoring review. The
shared-stage copy test accepts
a spelling difference only when stable crew identities have been reviewed, and proves a
matching car number alone remains unmatched.
Started DNF regressions distinguish source-evidenced rows (zero points in the private
calculation and projected public snapshot) from DNFs without row-level start evidence
(unavailable points even when an event starter count is reviewed), DNS and TEST rows.

The competition-display private local preview uses the actual public shell/assets and
only synthetic NR/RS fixtures, with a loopback-only server, fixture fetch shim and
self-only CSP. Preview tooling, dependencies and captures stay outside Git. Visual
review covers desktop/mobile, both competitions/themes, head-to-head and the welcome;
browser checks reject external requests and page errors and assert primary-button
contrast and no overflow. It is not a deployment or evidence about actual classifications.
The preview's richer three-stage synthetic times have matching synthetic official totals
for classified rows; a deliberately missing stage remains missing. Do not confuse the
unit/browser fixture's simpler one-stage result with a production rendering limitation.
Any separate private source-classification preview must report the production
validator's current result and distinguish structural validity from championship
readiness. Synthetic evidence cannot resolve starter counts, double-points bulletins
or missing future results.
The private source preview must show actual engine validation status and never hide an
identity error or fabricate standings. These private review artifacts and source files
must remain outside Git. The RS eligibility regressions use synthetic identities and
decision maps only; a private membership workbook is not a test fixture.

The getting-started unit checks cover the season and general event journey, official-source allowlist, unique working
topic anchors, a spectator-first opening without competition prerequisites, spectator safety,
no rally-raid or named event examples, no unverified TC target calculation, no quoted prices or hard-coded
minimum-start threshold, and coordinated script loading.
The public theme E2E also checks the guide at all four widths in both themes, native keyboard
expanders, topic focus/scroll below the header, print detail, homepage hero actions and guide-button
navigation, entry links and guide access with
missing/unconfigured/unavailable results. `PLAYWRIGHT_EXECUTABLE_PATH` may select an existing Edge
or Chromium installation. The analytics E2E verifies generic `getting-started` payloads even for
unknown/private-looking topic/query values, and the active-rally E2E retains its warning on guide
routes. All data and collection remain mocked; these tests do not verify official documents'
future currency. Recheck source links and regulations when reviewing guide content.

The active-rally tests verify absent/disabled defaults, exact safe HTTPS NRC destination validation,
malformed settings rejection, unchanged scoring and coordinated cache versions. Mocked browser checks
exercise staged enable/name/destination edits, atomic public projection and attributed History,
disable/reactivation, backup preservation, legacy restore, undo renewal, same-site conflicts and
unrelated revision rebase. Public checks cover initial deep links, visit-scoped dismissal, reloads,
fresh sessions, persistent reminders on routes and results failures, independently loaded settings,
disclaimer access (including no JavaScript), admin exemption, modal focus/Tab/Escape, both themes,
320-1440 px layouts, print disclosure and storage-denied behavior. All database writes are mocked;
synthetic fixtures only. `PLAYWRIGHT_EXECUTABLE_PATH` can select an existing Chromium/Edge binary
for this test. `RALLY_SCREENSHOT_DIR` optionally saves synthetic desktop/mobile previews outside
the repository. Database unavailability cannot reveal whether a rally is active; this is not an
offline blocker or a substitute for an official event portal.

The GA4 checks use generated synthetic Measurement IDs, a fake Google tag/collector, mocked
Firestore and fake authentication. They cover absent/disabled/unconfigured/malformed settings,
strict ID format and safe errors, staged enable/disable/ID updates, public projection, attributed
History, backup/legacy restore/undo, same-site conflicts, unrelated-document rebase and invalid
rebase rejection, plus cache contract/version checks. Browser tests cover exactly one initial
pageview, hash navigation/back/forward, query/filter rerenders, generic profile/round categories,
fixed titles and empty referrers, private/auth/admin exclusions, advertising flags, dedicated
privacy links from Info/footer (no popup), 320-1440 px layouts in both color schemes, cookie cleanup,
reversible persistent opt-out across loads/tabs, cross-tab storage changes, pending-load opt-out,
tag failure with active-rally notice/results, storage denial, missing settings/results and no-JS
privacy access. All external requests are intercepted; no GA/Firebase account or live database is
used. The fake tag checks commands and mocked payloads, not Google's real SDK. Stream-side
Enhanced Measurement, actual provider requests, Realtime and consent requirements require the
separate post-deployment checks in [runbook.md](runbook.md#google-analytics-4).

### Optional actual Google runtime check

`analytics-runtime-e2e.js` runs Google's actual JavaScript against synthetic HTTPS origins,
generated settings and synthetic Firestore fixtures. Unlike the usual mock suite, it requires a
separately downloaded runtime, normally for the generated all-A test ID. Keep Google's script outside the repo;
it is not a dependency to commit, and can change independently of this code.

PowerShell example (use an existing Node/Playwright installation):

```powershell
$fake = 'G-' + ('A' * 10)
curl.exe --fail --silent --show-error ("https://www.googletagmanager.com/gtag/js?id=" + $fake) --output <scratch>\synthetic-gtag.js
$env:GA_SYNTHETIC_RUNTIME = '<scratch>\synthetic-gtag.js'
node tools\tests\analytics-runtime-e2e.js
```

The usual external download is this generated-ID script. Every browser request is intercepted:
local assets and Firestore are synthetic, the downloaded runtime is fulfilled locally, collection
is recorded and fulfilled without forwarding, and all other destinations are aborted. Service
workers are blocked. By default the script refuses any runtime containing another GA4 Measurement ID.
For an explicitly authorized **offline replay** of a captured configured stream, pass its external
scratch path in `GA_SYNTHETIC_RUNTIME` and set `GA_OFFLINE_REDACT_IDS=1`. Property IDs are replaced
with the generated ID in memory before execution; the original is not printed or committed.
This mode never downloads, forwards, creates or edits a stream; all browser requests remain
intercepted. Do not commit captured provider scripts or property configuration.
It prints a hash of the executed, ID-substituted content so a passing run identifies the snapshot.
Allow several minutes: the actual SDK batches subsequent collection requests, so immediate mock-style timing
is insufficient.

The check verifies one initial view, route/profile/round/history navigation, no query/replaceState
duplicates, standalone privacy/disclaimer, category-only `dl`, fixed `dt`, empty `dr` in **each raw
query and event-body field** as well as effective events, suppressed
HTTP Referer, no User-ID or private synthetic markers in any captured request, no additional CSP
requirements, and opt-out unloading/cookie removal. Click/form/scroll probes do not produce
enhanced events with the downloaded fake-container runtime. A deliberately issued
`user_engagement` event probes actual SDK default parameters and latest-category global defaults; it is not evidence that the fake
container auto-fired engagement. First-visit/session flags and browser/cookie identifiers still
appear, as expected for analytics.

On 2026-11-07 the actual-runtime check passed with snapshot SHA256
`affda88a3989d647cf5aafe9313025cad825bff95f47f3e716d0d0335878f573`.
That generated-ID container did **not** reproduce a real configured container's initialization.
A later offline captured-container replay exposed two initial views: a raw document URL/query,
DOM title and document.referrer, followed by the safe manual view. Moving only per-stream config
before script insertion did not fix it. `ga-3` queues global `send_page_view:false` and sanitized
page context before `js`, config and script insertion, and refreshes global context on navigation.
The safe context is not pinned in per-stream config, and pending global suppression is not
discarded on excluded routes: regressions cover both stale default-event categories and deferred
raw initialization on return to a public route.
The configured-container regression passes with executed ID-substituted snapshot SHA256
`642fa549563ccf17f0f6d321c883e583163df1768b6cbfd4041b9a6506dc49d8`.
The mock now simulates independent automatic initialization unless global suppression was already
queued, preventing the original timing error from passing that suite. Actual-container replay also
checks excluded navigation and opt-out while the script is pending.
No CSP expansion is required. These checks do **not** verify later remotely supplied Enhanced Measurement,
automatic-event configuration, connected destinations, server processing or Realtime. Turning on history/search/
form/link enhancements can supply their own event parameters and defeat the manual-only privacy
design; keep the actual stream's Enhanced Measurement off and perform the live checks separately.

Coverage includes schema/version/unsafe-field rejection, evidence and unsupported rules, large entry batches, identity ambiguity and slug collisions, entry-only zero starts, cancelled stages and DNF/DNS, exact arithmetic, scoped/idempotent amendments, same-car/different-crew overrides, private metadata projection, stale review and resumable drafts, explicit publishing, public standings, undo, document limits and validation after rebase. The 1,500-exact-identity batch must complete within 10 seconds.

Continue running the private engine/importer and admin/site regressions below: the synthetic suite does not replace established 2026 coverage. No real competitor fixtures or documents belong in this repository.

Focused review regressions also cover same-person crew roles, duplicate crew/credit assignments across cars, new/retained extra-start conflicts, valid credit swaps and suppressed co-driver credit, printed alias preservation, independent provisional-finality acknowledgment, and incomplete/duplicate page/batch rejection versus complete combined classification reimports.

Entry participation checks cover entry-only stable profiles, explicit DNS evidence, classification/DNF
deduplication, aliases and substituted partners, event-only versus explicit day coverage, unknown/partial
sources, repeated entry/classification imports, unchanged scoring and MSA confirmations, rejection of
private/scoring fields, backup compatibility and whole-document undo. Mocked browser tests also exercise
entry-pack download/resume, manual editing, atomic public projection, History undo, older-backup loss
confirmation and entry validation after concurrent rebase. Public tests cover stable entry-only profile
links at 320 px, understated counts, unknown day wording, classification DNS excluded from Starts and
the no-scored-starts home state. All external writes remain intercepted.
Review regressions additionally cover URL-significant and attribute-breaking stable profile IDs;
explicit manual alias/new-person decisions, classification-only legacy auto-add and concurrent entry
identity rebase; same-count/different-crew and reduced-scope backup loss versus no-loss restore;
mixed cached engine/import contracts; and upcoming two-day calendar counts with one-day-only,
unknown-scope, partial and missing entry evidence.
Public event cards show concise NR entry counts after the surface, qualify partial lists, and
suppress the event summary for missing or empty partial lists rather than inventing zero.
Where entry evidence exists, round-level partial/unknown coverage and source links remain.
Checks cover event-level
crew deduplication across days, known-empty complete lists, retained entry-source links, and removal
of the homepage entry-summary/points callout and the Crews entry-versus-start sentence. Detailed
points and participation explanations remain on the relevant standings, sources and profile views.
Concise homepage, rounds, standings and Crews introductions and profile entry summaries are checked
against their displayed wording. Round source/discrepancy notes stay collapsed behind "Source & notes"
on all three tabs; browser checks verify keyboard expansion/collapse, preserved source/PDF links and
escaped round/crew evidence, visible status badges, tab navigation, and both themes at 320/1440 px.

## RallyeSport regressions (synthetic only)

Run:

```
node --test tools/tests/rallyesport.test.js tools/tests/season-readiness.test.js
```

Fixtures are synthetic. Engine coverage asserts the 2026 class scale, the distinct
event-invitation exclusion and per-person season toggle, asymmetric driver/co-driver
re-ranking and toggle reversal, role-specific membership exclusions and RS0 zero-point
rows, identity-review resolution before eligibility lookup and canonical accumulation,
missing/ambiguous membership statuses and strict private override evidence, the original
15-starter SSR baseline and evidence-backed six-starter review (including exactly five,
six and fourteen starters), source-evidenced TEST/invitation starter counting and DNS/
unknown-DNF boundaries, malformed reviews and 2027 non-inheritance, blocked round-tie
cases, unconfigured years/classes, standalone RS-only validation, private-field
projection, one-time explicit NR stage-time snapshots and two-way NR/RS isolation. Synthetic cases
also cover a user-confirmed pre-issue 2026 event, preserving a `Final Results` heading
and TEST row without rewriting their source status or awarding championship points,
consistent per-class ordering when class positions are partial, separate printed class
positions under tied overall order, unresolved within-class ties and a later DNF stage
time after an earlier missing observation. RS graph tests cover non-prefix stage values
and hundredth-second differences without changing NR precision. The public VM regression
checks the working-to-public-to-builder scoring path, public source preservation and
review-evidence stripping, R1-R4 event points with R2-R4 unchanged and four-round
championship incompleteness, ready and blocked states,
provisional tables with excluded rounds disclosed, unchanged NR graph defaults, a mapped
dashed RS overlay, separate RS tables and RS-only events absent from NR Home or standings.
Homepage regressions also cover the three visible, keyboard-operable NR/RS switches
staying synchronized when any is clicked, legacy partial RS links, browser history and
back navigation, the compact provisional label, five-row RS leader cards with links to
full tables, and merged
NR-only, RS-only and explicitly shared calendar entries ordered by available dates
without duplicating shared events or guessing undated order. A linked RS-only calendar
view may display the linked NR event's exact date when RS dates are absent; that
display-only fallback never writes an RS scoring date.

The public RS parity regression extends `site-theme-e2e.js`: homepage driver and
co-driver leader rows carry their class badges and evidence-based round-start counts.
Class leaders count classified and evidenced-DNF starts, do not count DNS, mark an
unproven DNF unavailable, and exclude the launch. Standings use the shared class badges,
NR's "Pos" heading and a centered compact position column. RS2 uses the NR2 blue and
RS4 the NR1 red in both themes. Calendar checks cover the shared year heading, source
links from an explicitly related NR event only, and no invented link block when the
related NR event has no published links. The RS round-winners table uses source
classifications, withholding winners for pending or unfinalized results and upcoming
events while labelling the launch as non-scoring. Crews tests preserve both genuine
RS2/RS4 source classes while ensuring an overlapping scoring class is not rendered as
a duplicate badge. Crews are also checked for distinct-event counts and labelled
narrow-screen cards. The full public theme runner exercises these routes at
320/390/768/1440 px in both themes; all provider requests remain synthetic/read-only.
Run it with
`node tools\tests\site-theme-e2e.js`. The separate `rs-entry-policy-e2e.js` and
RallyeSport engine regressions remain required to confirm that presentation changes
do not alter the 2026 entry-based policy, launch exclusion, or NR scoring.

The approved local display-consolidation phases 1-2 replace both Home markup paths with
one renderer. `public-display.test.js` adds seven focused adapter/component contracts,
covering immutable independent facts, real multi-class membership, source-evidenced
starts without repeated-car inflation, unknown vs zero, missing published snapshots,
identical presentation for identical facts, ties/missing roles, escaped text, scoped
links and accessible gap/zero chart labels. `season-readiness.test.js` keeps the
featured heading/points/classes/starts/bar/co-driver regression and checks calendar-
only four-stat placeholders without invented scores. Run:
`node --test tools\tests\public-display.test.js tools\tests\season-readiness.test.js tools\tests\rallyesport.test.js tools\tests\entry-participation.test.js tools\tests\getting-started.test.js tools\tests\analytics.test.js`
(114 tests after phase 6).

`site-theme-e2e.js` compares fixed Home DOM/wording and computed display, padding,
margin, gap, typography and alignment across NR/RS at all four widths and both themes,
excluding deliberately distinct colours. It checks keyboard scoring disclosures,
real role/class links, launch exclusion from championship round counts, and known/
missing/provisional/empty facts. Run it plus `navigation-e2e.js` and
`rs-entry-policy-e2e.js`; source classification, graphs and later-page regressions
remain in those suites. The [phase record](display-consolidation-plan.md) describes
the remaining calendar and later-page work, which is not part of phases 1-2.

Phase 3 adds five calendar contracts to that same test file: exact common calendar/
Rounds HTML from equivalent NR/RS adapter facts; stable date-first ordering and strict
invalid/undated/month-only handling; dynamic own/related link ownership and no guessed
RS dates/results; NR multi-day and combined-mode explicit mapping including misleading
RS IDs; and source/mapped class winners, ties, DNS, technical/finality holds and
upcoming unavailable values. Home, Rounds and Info's event section share calendar
output. The theme suite compares actual NR/RS event-card DOM, computed typography,
padding/margins/gaps/alignment and responsive column count at 320/390/768/1440 in
light/dark, excluding data-dependent geometry and deliberately distinct colours.
Existing future/today/past/unknown-day, source link, winner, launch and two-day entry
coverage regressions remain active. `navigation-e2e.js` and `rs-entry-policy-e2e.js`
also cover the unchanged route/theme/policy behavior with synthetic providers only.

Phase 4 adds six standings contracts: exact NR engine order/countback/eligibility,
class-only and filtered-overall components; authoritative RS overall/class ranks and
ties; both roles and real multi-class entries; known zero/recorded versus unproven DNF;
unavailable starts; legacy RS0; launch/future column exclusion; missing/blocked versus
ready/four-round provisional snapshots; source starts without class points;
immutability, public facts, escaping and exact
common markup for equivalent contracts. The VM test explicitly covers all six legacy
RS cumulative tables. Existing scoring suites remain unchanged and required.

The public theme suite compares equivalent NR/RS standings rows/round fields for
common headings, DOM/headers/field slots, computed typography/spacing, centered Pos
and sticky/mobile policy at 320/390/768/1440px in light/dark, excluding theme colours
and genuine data-dependent geometry. It exercises table focus/keyboard horizontal
scroll, native active controls, both competitions' class/role/breakdown preservation,
back/reload and visible provisional/MSA qualifications. Optional presentation captures
now include Standings. Navigation and RS entry-policy public/admin checks remain
required; no live provider read/write is part of these tests.

Phase 5 adds nine result contracts and a VM missing-total comparison regression:
NR printed/credited identities, class-only/no-credit/DNF/DNS awards; RS independent
class-role ranks, printed hundredths and technical holds; exact shared shell/
classification/control/stage structure; independent sparse axes and every engine
metric; launch/pending/blocked states; historical tab/query/source ownership;
missing stages with printed positions and stages named Final; escaping/privacy;
and unavailable immediately previous totals without losing a known leader gap.

The full public suite compares equivalent result headers, fields, DOM and computed
spacing/responsive policy in both contexts at 320/390/768/1440px in light/dark.
It exercises keyboard car/class/metric controls, legend highlighting, source
disclosures, focusable tables, car/metric retention through every tab, tooltips
(including a source stage named Final), shared line style and unchanged RS
hundredths/independent axes. Run the targeted command above plus
`node tools\tests\site-theme-e2e.js`, `node tools\tests\navigation-e2e.js`,
`node tools\tests\rs-entry-policy-e2e.js` and `node tools\tests\ai-import-e2e.js`.
All pass locally with synthetic intercepted providers. Optional
`RS_PRESENTATION_SCREENSHOT_DIR` captures Home/Rounds/Standings/results/graphs/stages/
profiles at 390/1440px in both themes; `RS_PRESENTATION_CAPTURE_ONLY=1` stops after
checking those captures for overflow, unexpected requests and page errors.
Keep screenshots/dependencies outside Git. These checks do not certify live data.

Phase 6 adds seven focused contracts for directory/profile/Sources/Info facts:
unique multi-class badges and unresolved source identities; unproven DNF/blocked
awards versus zero; NR two-day event/round counts, printed versus credited roles and
MSA-only starts; immutable cross-season roles without global context switching;
exact equivalent directory/history structure; explicit document ownership; and
source finality, pending/confirmed MSA qualifications, notes and privacy. Existing
entry-only, unusual-identity, archived-source, missing-role, DNS/DNF and legacy
cached-engine regressions remain active. Missing coverage keeps the common field
with an unavailable value rather than removing it or supplying zero.

The public browser suite now compares actual Crews/profile/Sources/Info fields,
scoped headers and computed spacing/typography/layout at 320/390/768/1440px in
light/dark. It exercises labelled search (including no matches on mobile grids),
keyboard focus on scrollable regions, canonical identity links/escaping, archived
profiles, source/finality badges, RS-only rules ownership and the unchanged guide
CTA. Full public, navigation, revised entry-policy public/admin and AI-import suites
pass on the completed runtime, with synthetic intercepted providers only.
The targeted command passes **114/114**. Eighty synthetic presentation captures
cover twenty NR/RS routes at 390/1440px in both themes; representative Crews,
profile, Sources and Info screens were inspected outside Git. Capture mode now
includes Crews/Sources/Info; long Crews captures use the viewport for legibility.
No unexpected requests, page errors or horizontal viewport overflow were accepted.
These are focused accessibility/interaction checks, not a complete WCAG audit or
certification of live/private data. No provider access, data write or release occurs.

## Compact standings, Crews and classification display

The compact follow-up adds synthetic contracts for conditional accessible eligibility
markers/footnotes, role-aware combined Crew standings, one deduplicated championship
Starts count, and equal driver/co-driver points. Edge cases include multiple cars and
roles in a round, NR multi-day rounds, RS launch exclusion, DNS-only and unsupported/
unproven starts, unavailable identities, genuine zero points, unequal/missing awards,
and RS0/non-scoring roles. Unknown data remains `—`; roles are merged only when both
numeric awards are equal and neither has role-specific qualification.

The targeted Node command passes **122/122**:

```
node --test tools\tests\public-display.test.js tools\tests\season-readiness.test.js tools\tests\rallyesport.test.js tools\tests\entry-participation.test.js tools\tests\getting-started.test.js tools\tests\analytics.test.js
```

`site-theme-e2e.js` passes at 320/390/768/1440px in light/dark and checks the actual
standings, Crews and classification views, exact shared headers, ineligible-only
asterisks and footnotes, keyboard/table focus, visual one-number equal points and
accessible role labels. It also checks the Home treatment across leader, co-driver,
class and featured/tied rows, conditional note, accessible description, unknown RS
eligibility and no repeated labels at all responsive widths and both themes.
Navigation, revised RS entry-policy public/admin, AI Import and admin access browser
suites also pass with synthetic intercepted data. No live provider or Firebase
requests/writes are part of these checks.

For calculated RS source-class positions, test the reviewed snapshot contract with
synthetic results only. Exercise source and row edits, incomplete reviews, printed versus
calculated positions, ties, missing or ambiguous source categories, DNS/DNF and
conflicting official positions. Check the same value and accessible conditional
explanation in result classification and profile history without using points or
role-specific eligibility. A provisional source and a final source pending technical
checks must retain their original notices. Responsive checks must cover both themes
and narrow and wide layouts. Absence of review must preserve legacy unavailable states.
The targeted Node suites exercise the canonical SHA-256 vectors, private-evidence
projection, source/row invalidation, both roles and three independently reviewed
synthetic rounds, mapped classes, printed positions, missing/non-classified rows,
legacy snapshots and unchanged scoring. The public browser runner checks described-by
footnotes in both role profiles and classifications at 320/390/768/1440 px, light and
dark. The RS admin browser runner confirms the explicit review, then changes a source
and verifies the stale-review publication error before removing it. All data and
provider responses in these runners are synthetic.

Synthetic RS identity regressions exercise private role review through public projection
and model construction, checking distinct role IDs, unchanged printed names, omitted
private evidence and unchanged NR results. Started-DNF regressions verify zero points
only for resolved eligible roles in supported classes; invitations, non-scoring people,
unknown identities and unsupported classes remain unavailable.
Mocked admin tests exercise the real selective-copy preview (matched, conflicting,
missing and RS-only crews), the copy button, no mutation on cancellation/error, file-only
sources and TEST entry, backup/undo warnings, profile merges and demo projection
boundaries. These tests do not certify unresolved SSR clauses or a live dataset.

## Manual check after a publish

1. Open the changed round on the site and compare the Classification tab with the official PDF.
2. Check the standings and one crew's profile page.
3. If MSA has published standings that include the round, compare the points.

## Full test kit (private)

The full test kit is in the private project archive, in `test-kit/`. It's private because its test data includes licence numbers and other details from the official sheets. "Code" below means a copy of the repository (GitHub → Code → Download ZIP, unzipped).

Extract the archive outside the repository and run the commands from that private directory, passing the code checkout as `<code>`. Install Playwright there, not in the public checkout. Backups and fixtures must stay private even when a test fails. Node.js is only needed for development checks, not for hosting the site.

| Test | Command | What it proves |
|---|---|---|
| Data check, engine regression and importer | `node test-kit/run-all.js <code> [backup.json]` | The data is consistent. The engine still produces the verified 2026 results, which were checked against MSA's published R1–R5 points. Pasted text from the official PDFs is read correctly. |
| Admin and site end-to-end | `node test-kit/admin-e2e.js <code>` | Runs against a simulated database and a fake Google sign-in, so it never touches the real project. Covers the site holding no data of its own, the first load from a backup, publish, the public site reading only published data, edits and checks, a new season with a PDF import, refusal of an unknown layout, the spreadsheet template and its checks, look-alike names, photos, undo, both kinds of concurrent edit, the admin list, a stranger being refused, backups and demo mode. Needs Playwright (`npm i -D playwright` then `npx playwright install chromium`). |

**What the tests can't cover:** the real Google sign-in pop-up and the real database rules. Check those by hand after a change to sign-in or to `docs/firestore.rules`:

1. Sign in as an admin.
2. In a private window, check that the public site loads.
3. Sign in with a Google account that isn't on the admin list, and check that it's refused.

## Rule for code changes

- **Before EVERY push:** update affected documentation and recovery/release records, including
  the actual validation performed and limitations. Use [releases.md](releases.md#before-every-push).
- **Before changing `assets/engine.js`:** run the engine regression. Any change in 2026 points is a bug, unless a deliberate data correction explains it. If one does, record it in `decisions.md`.
- **After changing `assets/admin.js` or `assets/site.js`:** run the end-to-end test.
