import { useId, useRef, useState } from 'react';
import { Button, Card, Field, Notice } from './ui';

const destinations = {
  setup: 'Season & rallies', people: 'People & vehicles', timing: 'Entries & timing',
  results: 'Results & standings', publication: 'Review & publish',
  'pdf-exports': 'PDF exports', recovery: 'Content & recovery'
} as const;
export type GuideDestination = keyof typeof destinations;

type Topic = {
  id: string; title: string; summary: string; steps: string[];
  see: string; caution: string; destinations: GuideDestination[];
};

const topics: Topic[] = [
  {
    id: 'start', title: '1. Start here: from empty to live',
    summary: 'An empty database and a new season are different starting points.',
    steps: [
      'Close previously open admin tabs. Sign in with an authorized Google account. If an existing site opens normally, skip first-time recovery and start with a season below.',
      'If the screen says First-time setup, open Restore a protected working backup. Choose a trusted working-backup JSON and select Review backup restore. Inspect the replacement, then Publish to the website and choose Open admin workspace. This is a whole-site operation, not a way to create a blank season.',
      'If storage is truly empty and there is no verified baseline or backup, stop at setup. V2 does not fabricate a starting database or authorize an account. Have the site owner recover access and the approved baseline; do not restore an unrelated or fictional backup.',
      'For a normal new year: prepare the season and calendar, verify crews and entry evidence, prepare the rounds and stages, record official classifications, configure scoring from approved rules, and check the published site. You can save private preparation in small batches along the way.'
    ],
    see: 'Use Season and Programme at the top of the workspace to select the competition/year and actual round. A rally can have more than one NR classification. RS can use a different stage programme.',
    caution: 'Keep source sheets, confirmed rules, public links and a protected backup. Do not copy a previous calendar, sporting decision or entrant into a future season as if verified.',
    destinations: ['publication', 'setup']
  },
  {
    id: 'review', title: '2. Understand every review gate',
    summary: 'Typed, previewed, staged, privately saved and published are different states.',
    steps: [
      'Type or paste into the form. It is not saved. A read or preview action (for instance reading a spreadsheet) only interprets the input. Check target year, competition, rally, programme, source and any replacement rows.',
      'Use the form’s Review button. The operation preview shows the requested changes and, where applicable, affected crews, timing before/after, linked results, award/rank changes or source differences. Open the relevant details. Back to editing declines the proposed change; it does not discard other staged work.',
      'Choose Stage reviewed changes only once the preview is right. It becomes part of the current working copy, not Firestore or the public site. You can use it in another review, but closing or reloading the tab is not a substitute for saving. Some advanced tools stage inside their own screen; Return to v2 review takes you back without publishing.',
      'Open Review & publish. Expand each Changed, New or Removed document, read Fix before publishing and Checks to review, verify auto-created or unresolved identities, and check the History description. A reason recorded on an earlier review can lock that description. Keep batches small if combined reasons exceed the limit.',
      'Use Save private changes if shown: it stores private data with attribution and does not change the website. Publish to the website saves all staged changes in the batch, updates the public copy and records History. The button depends on the batch; opening the page does not commit anything. Unreviewed form inputs are excluded.',
      'If a result was final, later sporting changes can invalidate its confirmation. Reconfirm the exact corrected classification separately; finality is not stage review, publication, a sporting decision about points, or a substitute for the official result.'
    ],
    see: 'The left-hand badge says UNPUBLISHED WORKING COPY even when some data was previously published. The publication screen lists staged changes, or says that there are none.',
    caution: 'Discard staged changes asks for confirmation and discards the entire staged batch, not a single row. If a submission outcome is uncertain, check History and readback before retrying.',
    destinations: ['publication', 'results']
  },
  {
    id: 'season', title: '3. Create and select a season and competition',
    summary: 'A private plan, a working calendar and an active public season are separate.',
    steps: [
      'In Season & rallies, open Plan another season. Enter Season name, Competition (Northern Regions Rally or RallyeSport), and a four-digit Year. Choose Review private season, then stage it. Save the private batch in Review & publish if you want to resume later.',
      'For a year that does not yet exist on the site, select the plan and open Create an empty working season for that year. Choose Copy placeholder settings from, confirm that the settings are placeholders, and use Review empty working season. Tick the public default option only if the year should replace the current landing season.',
      'Inspect and publish the new working year. Use the actual NR or RS season in the top selector for existing calendar and results. The private plan is for preparation; do not create a duplicate year to switch competitions. A working-calendar label means it is not itself a classification.',
      'Use Advanced season settings only for supported authoritative settings not shown in the ordinary workspace. Return to v2 review and check the change before publishing. Retain the approved rule source for the specific year and competition.'
    ],
    see: 'An empty working season can receive results even before championship points are configured.',
    caution: 'The copied defaults do not bring over approved rules, calendar, results or RS policies. Historical 2026 scoring and intake stay in place unless an explicit supported transition is reviewed.',
    destinations: ['setup', 'publication']
  },
  {
    id: 'people', title: '4. Competitors, identities, cars and vehicles',
    summary: 'A person is a stable profile. A crew, seat, car number and class are round-specific.',
    steps: [
      'In People & vehicles, search for both names before adding anyone. Check existing spellings and aliases. Choose the correct person rather than creating a duplicate for a spelling variation or a change from driver to co-driver.',
      'Use Add a competitor only for a genuinely new person, then Review new competitor. Review name and spellings separately from biography and photo changes. Protected photos should be backed up before replacement or removal.',
      'If identities really duplicate, use the profile’s Advanced identity review. Inspect both roles and affected credits; a similar name is not proof. Original source spelling remains evidence. Return to v2 review before saving.',
      'Use Vehicles for preparation vehicle defaults where available. In a programme, choose the actual occupants and enter the printed car number, class and vehicle for this result. A new car number does not create a new person.',
      'Review private numbers only for verified profiles. MSA/RS identifiers are protected registration details, not a points gate. Public output does not contain them; authorized 2026 classification PDFs can include verified saved numbers.'
    ],
    see: 'An existing competitor can appear in either seat and different classes or cars across programmes.',
    caution: 'Do not put a membership number in a public biography, alias, sporting source or entry-list field.',
    destinations: ['people', 'timing']
  },
  {
    id: 'calendar', title: '5. Rallies, rounds, programmes and stages',
    summary: 'The rally is the calendar event. The round or programme is the timing/classification scope.',
    steps: [
      'In Season & rallies, choose the year and competition and open Add a rally. Enter verified Rally name, Date and Venue, then Review new rally. Treat a planned rally as private until you review a working calendar target; match an existing calendar rally instead of duplicating it.',
      'For an existing NR rally, select Rally to edit and open Add a round to this rally. Enter the optional day label and verified round date, then Review new round. It adds a calendar round without changing the existing rounds or results.',
      'Open Add a programme to the chosen rally to prepare stage definitions. Enter Programme name, Round date, Round location and Number of stages (1–100). The initial labels are SS1 onward. Review new programme, then use Stage runs to rename, reorder, include or add planned runs before results.',
      'For an existing calendar rally, Enter results for this rally lets you choose the actual NR round or RS event and start or resume a results worksheet. For a private plan, Entries & timing can offer Create a working calendar target from this plan; review the target identity before creating it.',
      'Use Rally links for official result, entry-list or noticeboard links where offered. For RS, open RS round and championship details to review the round number, associated NR event, explicit championship status and evidence. A calendar association is not a timing link.'
    ],
    see: 'The selected rally can contain multiple NR days. The stage count is specific to the programme, not a count copied between competitions.',
    caution: 'Changing a planned stage is different from correcting or cancelling a saved stage. Do not use calendar labels to shift timing observations.',
    destinations: ['setup', 'timing']
  },
  {
    id: 'entries', title: '6. Official entry lists, draft crews and participation',
    summary: 'A link, official entry evidence, a draft start order and a classified result are four different records.',
    steps: [
      'Get the correct event-linked official entry list or Sportity bulletin. In Season & rallies, select Rally to edit, open Official entry evidence, and use Record official entries or Edit entry evidence. Enter the source title/date and its public URL when required; mark Complete as of source date only if verified.',
      'For NR, transcribe printed names, car/class, participation evidence and row locator. Check Source round coverage and Crew round coverage only for the days the source actually supports. Leave rounds unchecked for event-only evidence. Official DNS or withdrawal requires evidence.',
      'For RS, select the verified driver and optional co-driver profiles (add missing people first), then enter any supplied car, entered class and vehicle. RS evidence is independent of NR and does not establish a start. Add or remove rows, Review entry evidence, stage and publish. Review removing entry list deliberately removes the evidence list, not the result.',
      'For timing preparation, use Add competitors by name in Entries & timing, check the selected profiles, then Review adding this crew. The Draft start list, where shown, orders preparation entrants; it neither publishes official list evidence nor proves a start.',
      'When results exist, review participation against the official classification. Use Review status for a supported saved status change. Do not infer DNS, DNF, withdrawal or starts from a blank time, a no-show anecdote or an entry list.'
    ],
    see: 'The editor calls entry class “Entered class (not scoring)”. A working entry-only programme is not the final result.',
    caution: 'Check the source date when amending a list. A link to an entry-list PDF does not import the rows.',
    destinations: ['setup', 'people', 'timing']
  },
  {
    id: 'intake', title: '7. First results: manual, RS spreadsheet or NR import',
    summary: 'Start with the exact source and choose the intake path for the competition.',
    steps: [
      'For manual results, launch Enter results for this rally or the matching private worksheet. Review starting worksheet or Review creating worksheet, then stage it. Compare stage labels and order before entering rows.',
      'In Private results worksheet, enter the printed car, crew, class, vehicle, status, position, times, penalty and total where supplied. Use Review adding a row or Review worksheet changes and stage the reviewed worksheet. A source title/link can document evidence; neither a PDF upload nor AI is required.',
      'For a new RS result you can open Import a spreadsheet into this worksheet. Paste CSV or tab-separated rows, or choose the text file. Provide car, driver, class, total, status or position and the worksheet’s exact stage headers in order. Read the preview, check rejected rows, warnings and replacements, then explicitly confirm and Review imported worksheet. Save the original privately.',
      'When the worksheet is complete and saved, use Review classification. Check the actual target and retained source, review every classification row and stage, then stage the working classification. Verify Results & standings and finality before publishing.',
      'For official NR only, use Season & rallies → Advanced season settings → Import NR classification. Choose the exact target round, paste supported official PDF text or supply CSV, read the parsed output and inspect partial stage rows, totals, penalties and identity matches. Return to v2 review to inspect the staged changes.'
    ],
    see: 'A new worksheet can stay private before conversion. Working classified results and published classifications are separate. Unsupported imports fail rather than guess.',
    caution: 'No arbitrary RS PDF ingestion or CSV overwrite of an existing RS result. NR replacement is held when it would discard protected original timing or a linked RS result. Historical RS spreadsheet intake has its own 2026 contract.',
    destinations: ['setup', 'timing', 'results', 'publication']
  },
  {
    id: 'corrections', title: '8. Timing edits, penalties, cancellations and finality',
    summary: 'Change the effective result through review. Never rewrite printed evidence to make a review pass.',
    steps: [
      'Open Entries & timing for the exact saved programme. In Timing sheet, Tab moves between cells; arrows and Enter move in the grid. A pasted rectangle follows displayed crew and stage order, and blank pasted cells leave existing times unchanged. Use the time precision from the source; blank does not mean zero.',
      'Choose Review & save timing and record the reason requested. Verify each affected row, recalculated total and position, and any linked RS impact. If the record changed, compare the stale input with the refreshed context before deliberately reviewing it again.',
      'Select the crew for an adjustment. Record which event or stage the decision applies to, its amount and reason, then Review adjustment. Do not also bake the same adjustment into the stage time. If saved detail conflicts with the current aggregate, reconcile or archive it through the reviewed controls instead of stripping evidence.',
      'For supported crew changes, use Correct car, crew or vehicle and choose stable profiles. For label-only changes, use Correct a saved stage label in Season & rallies. Check existing assignments and penalties in the preview. Supported stage or crew additions request explicit rows/times and do not silently fill missing observations.',
      'For a supported stage cancellation, choose the active stage and enter a Cancellation reason, then Review stage cancellation. Verify remaining totals and the linked effect. At least one active stage must remain. Saved active or withdrawn adjustment evidence on the stage cannot be silently discarded or reassigned.',
      'In Results & standings, open Confirm current classification final when the exact classification is officially ready. Compare the working order, times and source differences, optionally note the decision, tick I confirm this exact classification is final, then Review finality confirmation and stage it. Reconfirm each affected previously final result when required.'
    ],
    see: 'Reported source evidence is read-only. Working totals can move as corrections are reviewed, and the finality gate verifies the exact current classification.',
    caution: 'Source-backed RS car-key and stage-label edits are held for reader compatibility; some NR car remaps into source-backed linked RS are held too. Do not remove raw evidence. Manual results and supported profile/vehicle corrections have different limits.',
    destinations: ['timing', 'setup', 'results', 'publication']
  },
  {
    id: 'linking', title: '9. Link NR and RS, or keep an independent snapshot',
    summary: 'An ongoing link follows NR for mapped times. A one-time copy does not.',
    steps: [
      'Prepare both results first in the correct year. For an ongoing supported manual link (2027 onward), start in the NR master’s Season & rallies view and open Link an RS round to this NR master. Select the intended independent manual RS target. Resolve any prior snapshot association first.',
      'Map every RS stage and crew to the verified NR equivalent. Match both identities, not just car numbers. Inspect retained RS timing differences and stage states, check the confirmation, give the reason and Review link. Check the coupled change before staging and publishing.',
      'While linked, RS stage timing is read-only. Correct shared times or driver/co-driver in the NR master. RS status, class and penalties are separately reviewable; a link does not copy NR awards or adjustments. Correct an allowed RS-only label/car/vehicle in RS, without detaching for an ordinary correction.',
      'If you need an independent copy instead, use One-time copy to a manual RS result. Map only shared stages and choose whether to fill blank RS cells. Review independent snapshot. Nonblank RS times, reported totals, positions and penalties remain RS values. Later NR edits will not flow through.',
      'For a structural change not supported in place, open Unlink this RS round, confirm the effect and reason, then Review unlink. For a manual link, the independent RS result retains current effective times and the prior source is archived. Review the detached result and any valid adjustment effects before editing or relinking; the new link has its own baseline.'
    ],
    see: 'The linked card names the RS target. The NR master and RS result can still have different stages, crew identifiers, adjustments and finality.',
    caution: 'Detaching is not a general crew/stage deletion tool. General removal and ambiguous cancelled-stage adjustment evidence remain held. Resolve a tied/incomplete classification from officials before linking; never copy over a separately maintained RS result to get past a hold.',
    destinations: ['setup', 'timing', 'results']
  },
  {
    id: 'scoring', title: '10. Class decisions and scoring overrides',
    summary: 'Changing a crew’s class and replacing the points scale are separate reviewed decisions.',
    steps: [
      'For a supported saved result, select the crew in Entries & timing and open Assign class. Check the source class and the approved competition class. Review class draft and stage it. Then use Review saved classes for publication to apply the assignments; drafting alone is not a public change.',
      'To configure or replace a points scale, select the exact season and NR or RS, then open Season & rallies → Points profiles → Create a reviewed profile version. Enter Class points and Overall points from first place onward, comma-separated. A single 0 disables that component. Use Different points for a class for an explicit override, one class per line (format: RS2: 15, 12, 10; example only).',
      'Choose Review new points profile and stage the new version. Creating a version is not applying it. Use Preview simple points where offered to inspect the selected result; return to Points profiles and choose Review points and class changes on the intended version to apply it.',
      'Inspect Scoring change against the current working season and Season standings also change. Verify changed classes, points and ranks for both driver and co-driver. Back to editing if it touches unexpected rounds or profiles. Stage and publish only the approved transition.',
      'For older results including 2026, do not overwrite archived rules just to make a class edit work. Archived RS can require an explicit simple-points transition before changing an individual class. Use authorized advanced rules settings only where the season policy is supported.'
    ],
    see: 'Unconfigured future seasons can show valid classifications with unavailable points. A new profile does not invent awards for a tie or positions beyond the scale.',
    caution: 'Avoid treating unconfigured as zero or filling holes with 2026 values. An unknown rule, tie or official eligibility question is a hold for a sporting decision.',
    destinations: ['setup', 'timing', 'results', 'publication']
  },
  {
    id: 'publish', title: '11. Publish, inspect the website and export PDFs',
    summary: 'The public site reads published data only. Your open working tab is not proof of publication.',
    steps: [
      'Before publishing, open Review & publish and check every staged document, the signed-in actor, the History description and any warnings. Make sure a private numbers save is separate from results if you want an independent review.',
      'After publishing, open the public site in a separate tab and select the correct year and NR/RS. Compare the official classification: scope, status, crew, order, times and penalties. Check stage graphs and both role standings where configured. Check calendar and entries under the same competition.',
      'In PDF exports, choose Export season, Competition and Published event or round. Check Published status. If it changed, use Refresh published results. Upcoming and empty classifications cannot be downloaded.',
      'Choose Export Classification PDF. Check its event/round, source status, stage columns and totals before distributing it. Authorized 2026 files can include verified protected competitor numbers; keep those copies private. A download never publishes or includes unpublished timing.'
    ],
    see: 'The v2 PDF sheet uses the Classic layout and filename. NR and RS each have their own classifications.',
    caution: 'If expected changes are absent, verify that the action said Published, not Private changes saved. Do not retry an uncertain publish just because the public page has not refreshed.',
    destinations: ['publication', 'pdf-exports', 'results']
  },
  {
    id: 'content', title: '12. Maintain site content and noticeboards',
    summary: 'Treat public text, links and notices as reviewed edits, not as results or permissions.',
    steps: [
      'In Content & recovery, use Rally in progress to review the notice, Site text and contact for public details, and Social and useful links for the supported links. Check the exact text and URL, then stage and publish.',
      'Keep event-specific noticeboard, entry and results links with the correct rally under Season & rallies. For additional supported document edits, use Open document import or Open advanced site settings if needed, then Return to v2 review.',
      'Keep private meeting notes, licence lists and backups out of public links and descriptions. Check the live link in a separate tab after publication.',
      'Use Classic admin fallback only for an exceptional operation not available in v2. Preserve unfinished inputs and any staged changes before switching; do not use Classic to bypass a sporting or compatibility hold.'
    ],
    see: 'An active-rally notice does not create a calendar event, publish live timing or affect points.',
    caution: 'Site/admin access and provider recovery are operational tasks for the authorized owner, not ordinary results edits.',
    destinations: ['recovery', 'setup', 'publication']
  },
  {
    id: 'recovery', title: '13. History, backups, exact undo and troubleshooting',
    summary: 'Recover the smallest safe change. A full restore is a separate, site-wide decision.',
    steps: [
      'Before a large import, structural change, photo change or recovery, use Review & publish → Download a working backup. Keep it protected and clearly identify the revision/date. The working backup can include private numbers and staged work; it is not an Auth, DNS, rules or provider backup.',
      'Use Load History and open the attributed record that matches the change. Review undo appears only when the current content still matches the saved change and the working copy is clear. It stages the exact supported inverse; inspect Review & publish and commit separately. Later changes, notes or photo bytes may require another recovery route.',
      'For full recovery, clear other staged changes deliberately, verify the trusted backup’s source and scope, and use Restore a protected working backup → Review backup restore. Inspect the full replacement before publishing. This is not a merge, an ordinary undo or proof that provider settings were restored.',
      'For a conflict or stale editor, preserve unfinished inputs, use Refresh working copy when safe and compare the latest values before restarting the review. Close old tabs after an upgrade. If the host/frame versions disagree, do not edit from the stale tab.',
      'If saving is paused or the outcome is uncertain, preserve a protected backup, inspect History and the public result, and verify whether the exact batch was saved before attempting any retry. If access or provider authorization is blocked, stop and use the owner’s approved recovery route.',
      'When a validation error cannot be reconciled, keep the source and record which year, competition, rally, stage and car are affected. Do not invent a status or clear adjustments to make the button available.'
    ],
    see: 'History identifies the actor, time, description and changed documents. Undo can be unavailable even while the history record is visible.',
    caution: 'Never use an older code/data reader to bypass a hold, share a protected backup publicly, or publish a full restore to test recovery.',
    destinations: ['publication', 'recovery']
  }
];

export default function AdminGuide({ onNavigate, onBack, bootstrap = false }: {
  onNavigate(destination: GuideDestination): void; onBack?: () => void; bootstrap?: boolean;
}) {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(topics[0].id);
  const titleId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const matches = topics.filter(topic => {
    const text = [topic.title, topic.summary, ...topic.steps, topic.see, topic.caution].join(' ').toLowerCase();
    return words.every(word => text.includes(word));
  });
  const current = matches.find(topic => topic.id === selected) || matches[0];
  return <section className="stack" aria-labelledby={titleId}>
    <h1 id={titleId}>Admin guide</h1>
    <p>Start at the beginning for a new season, or search for the step you are doing now. Opening a workspace from here does not stage or publish anything.</p>
    {bootstrap && <Notice>The database is not initialized. You can read every topic, but only first-time setup is available until a verified backup has been restored.</Notice>}
    {onBack && <div><Button type="button" onClick={onBack}>Return to first-time setup</Button></div>}
    <Field label="Search the admin guide" hint="Try entry list, penalties, points, unlink, or undo.">{id =>
      <input id={id} type="search" value={query} onChange={event => setQuery(event.currentTarget.value)} />
    }</Field>
    <p role="status">{matches.length} {matches.length === 1 ? 'topic' : 'topics'}{words.length ? ' found' : ''}</p>
    {current ? <>
      <Card title="Contents">
        <nav className="button-row" aria-label="Guide topics">
          {matches.map(topic => <Button key={topic.id} type="button"
            variant={topic.id === current.id ? 'primary' : 'secondary'}
            aria-current={topic.id === current.id ? 'location' : undefined}
            onClick={() => {
              setSelected(topic.id);
              requestAnimationFrame(() => heading.current?.focus());
            }}>{topic.title}</Button>)}
        </nav>
      </Card>
      <article className="card stack">
        <h2 tabIndex={-1} ref={heading}>{current.title}</h2>
        <p>{current.summary}</p>
        <ol className="stack">{current.steps.map(step => <li key={step}>{step}</li>)}</ol>
        <p><strong>What you’ll see:</strong> {current.see}</p>
        <p><strong>Common mistake:</strong> {current.caution}</p>
        <div className="button-row">{current.destinations.filter(key => !bootstrap || key === 'publication').map(key =>
          <Button type="button" key={key} onClick={() => onNavigate(key)}>
            {bootstrap ? 'Open first-time setup review' : `Open ${destinations[key]}`}
          </Button>)}</div>
      </article>
    </> : <Notice>No matching topics. Try fewer words or clear the search.</Notice>}
  </section>;
}
