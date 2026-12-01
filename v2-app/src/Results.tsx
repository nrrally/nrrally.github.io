import { useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import * as api from './api';
import * as browserPdf from './synthetic-browser-pdf-client';
import * as effectivePdf from './synthetic-effective-pdf-client';
import type { AppContext, HistoricalStartDecision, Programme, Result, Standing } from './types';
import { competition, competitionLabel } from './competition';
import { publicRoute } from './public-route';
import { Button, Card, Empty, Field, Notice, fieldText, show } from './ui';
import { EntryEditor } from './Timing';
import FormRecovery from './FormRecovery';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function archivedStarts(programme: Programme) {
  const metadata = programme.sourceEvidence?.archivedMetadata;
  return isRecord(metadata) && Array.isArray(metadata.extraStarts) ?
    metadata.extraStarts.map((row: unknown, index: number) => ({ index, row })).filter(item => isRecord(item.row)) : [];
}

function readableArchivedRole(row: Record<string, unknown>, role: string) {
  const value = row[role];
  return typeof value === 'string' && Boolean(value.trim());
}

function invalidArchivedStarts(programme: Programme) {
  const metadata = programme.sourceEvidence?.archivedMetadata;
  if (metadata === undefined) return false;
  if (!isRecord(metadata)) return true;
  if (!Object.prototype.hasOwnProperty.call(metadata, 'extraStarts')) return false;
  if (!Array.isArray(metadata.extraStarts)) return true;
  return metadata.extraStarts.some((row: unknown) => !isRecord(row) ||
    !['driver', 'codriver'].some(role => readableArchivedRole(row, role)) ||
    ['driver', 'codriver'].some(role => row[role] != null && typeof row[role] !== 'string'));
}

function startDecision(value: string): HistoricalStartDecision {
  return value === '@unknown' ? { mode: 'unknown', personId: null } :
    value === '@none' ? { mode: 'none', personId: null } : { mode: 'credit', personId: value };
}

function ArchivedStartEditor({ ctx, programme, sourceIndex, row, onSaved }: {
  ctx: AppContext; programme: Programme; sourceIndex: number; row: Record<string, unknown>; onSaved: () => void;
}) {
  const [openedRevision] = useState(ctx.snapshot.revision);
  const stale = openedRevision !== ctx.snapshot.revision;
  const saved = programme.historicalStarts?.find(item => item.sourceIndex === sourceIndex);
  const people = ctx.snapshot.state.people.filter(person => !person.mergedInto);
  function source(role: 'driver' | 'codriver') {
    return typeof row[role] === 'string' ? row[role].trim() : '';
  }
  function selected(role: 'driver' | 'codriver') {
    const decision = saved?.[role];
    return decision?.mode === 'credit' ? decision.personId || '@unknown' :
      decision?.mode === 'none' || !source(role) ? '@none' : '@unknown';
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (stale) return;
    const form = new FormData(event.currentTarget);
    void ctx.propose({ type: 'historicalStart.review', programmeId: programme.id, sourceIndex,
      driver: source('driver') ? startDecision(fieldText(form, 'driver')) : { mode: 'none', personId: null },
      codriver: source('codriver') ? startDecision(fieldText(form, 'codriver')) : { mode: 'none', personId: null }
    }, onSaved);
  }
  return <FormRecovery ctx={ctx} formKey={`historical-start:${programme.id}:${sourceIndex}`}
    base={String(openedRevision)} label="archived start credits" locked={stale} className="form-grid" onSubmit={submit}>
    {stale && <div className="wide"><Notice kind="warning">The draft changed. Preserve unfinished inputs, then reopen this review.</Notice></div>}
    {(['driver', 'codriver'] as const).map(role => {
      const current = selected(role);
      const oldPerson = ctx.snapshot.state.people.find(person => person.id === current && person.mergedInto);
      return source(role) ? <Field key={role} label={`Archived ${role === 'driver' ? 'driver' : 'co-driver'} credit`}
        hint={`Source: ${source(role)}`}>{id => <select id={id} name={role} defaultValue={current}>
        <option value="@unknown">Not reviewed</option><option value="@none">No championship credit</option>
        {oldPerson && <option value={oldPerson.id} disabled>{oldPerson.name} (merged; select an active person)</option>}
        {people.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
      </select>}</Field> : <p key={role}>{row[role] != null && typeof row[role] !== 'string' ?
        `The archived ${role === 'driver' ? 'driver' : 'co-driver'} value is invalid; its credit remains held.` :
        `No ${role === 'driver' ? 'driver' : 'co-driver'} was recorded in this source.`}</p>;
    })}
    <div className="wide"><Button variant="primary" disabled={ctx.busy || stale}>Review archived start credit</Button></div>
  </FormRecovery>;
}

function ArchivedStartReview({ ctx, programme, sourceIndex, row }: {
  ctx: AppContext; programme: Programme; sourceIndex: number; row: Record<string, unknown>;
}) {
  const [editing, setEditing] = useState(false);
  const saved = programme.historicalStarts?.find(item => item.sourceIndex === sourceIndex);
  const value = (key: string) => typeof row[key] === 'string' || typeof row[key] === 'number' ? String(row[key]) : '';
  const hasReadableRole = ['driver', 'codriver'].some(role => readableArchivedRole(row, role));
  return <div className="review-row">
    <strong>{programme.name} · car {show(value('car'))} · class {show(value('class'))}</strong>
    <p>Source: {show(value('driver'))} / {show(value('codriver'))}</p>
    <p>{saved ? 'Role decisions saved; review or change them below.' : 'Role credits have not been reviewed.'}</p>
    {!hasReadableRole ? <p>No readable crew roles are available; recover the archived source before review.</p> :
      editing ? <ArchivedStartEditor ctx={ctx} programme={programme} sourceIndex={sourceIndex} row={row}
      onSaved={() => setEditing(false)} /> :
      <Button type="button" disabled={ctx.busy} onClick={() => setEditing(true)}>Review this archived start</Button>}
    {editing && <Button type="button" onClick={() => setEditing(false)}>Close review</Button>}
  </div>;
}

function resultIssues(row: Result) {
  return [...row.issues, ...(row.ties ? ['Time tie needs review'] : []),
    ...Object.entries(row.sourceComparison).filter(([, value]) => value === 'differs').map(([key]) =>
      `Source ${key} differs${row.sourceResolutions[key] ? ' (reviewed)' : ''}`),
    ...(['driver', 'codriver'] as const).flatMap(role =>
      row.points[role].total === null && row.points[role].reason !== 'No person in this role.' ?
        [`${role === 'driver' ? 'Driver' : 'Co-driver'} points: ${row.points[role].reason}`] : [])];
}

function StandingsTable({ rows, programmes, unresolvedCredits }: {
  rows: Standing[]; programmes: AppContext['snapshot']['state']['programmes']; unresolvedCredits: boolean;
}) {
  if (!rows.length) return <Empty>No credited points to show yet.</Empty>;
  return <div className="table-scroll"><table>
    <thead><tr><th>Rank</th><th>Person</th><th>{unresolvedCredits ? 'Points (assigned credits only)' : 'Points'}</th><th>Starts</th><th>Eligibility</th><th>Rounds</th></tr></thead>
    <tbody>{rows.map(row => <tr key={row.personId}>
      <td>{row.rank === null ? `~${row.provisionalRank}` : row.rank}</td>
      <td>{row.name}</td><td>{row.pending ? `${row.provisionalTotal} + pending` : show(row.total)}</td>
      <td>{show(row.starts)}</td><td>{row.eligibility}</td>
      <td><details><summary>{row.rounds.length} contributions</summary><ul className="plain-list">
        {row.rounds.map((round, index) => <li key={`${round.programmeId}-${index}`}>
          {programmes.find(item => item.id === round.programmeId)?.name || 'Programme'}: {show(round.points)}
          {round.reason && ` · ${round.reason}`}
        </li>)}
      </ul></details></td>
    </tr>)}</tbody>
  </table></div>;
}

function SyntheticPublishedPdf() {
  const [catalog, setCatalog] = useState<Awaited<ReturnType<typeof api.syntheticPdfCatalog>> | null>(null);
  const [selected, setSelected] = useState('');
  const [includeNumbers, setIncludeNumbers] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function load() {
    setBusy(true); setCatalog(null); setSelected(''); setMessage('');
    try {
      const current = await api.syntheticPdfCatalog();
      setCatalog(current);
      if (!current.choices.length) setMessage('No synthetic published classifications are available.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Synthetic fixture unavailable.'); }
    finally { setBusy(false); }
  }
  async function download() {
    const choice = catalog?.choices[Number(selected)];
    if (!catalog || selected === '' || !choice) return;
    setBusy(true); setMessage('');
    try {
      const result = await api.syntheticPublishedPdf({ mode: choice.mode, id: choice.id,
        revision: catalog.revision, authorization: catalog.authorization, publication: catalog.publication, includeNumbers });
      const bytes = Uint8Array.from(atob(result.pdf), value => value.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
      const anchor = document.createElement('a');
      anchor.href = url; anchor.download = `synthetic-${choice.mode}-classification.pdf`;
      document.body.appendChild(anchor); anchor.click(); anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage('Synthetic fixture PDF downloaded; it is not official.');
    } catch (error) {
      setCatalog(null); setSelected('');
      setMessage(error instanceof Error ? error.message : 'Synthetic export failed.');
    } finally { setBusy(false); }
  }
  return <Card title="Synthetic published PDF rehearsal">
    <p>Test fixtures only, not a production export. Draft data is never included.</p>
    <Button type="button" disabled={busy} onClick={() => void load()}>Load synthetic published fixtures</Button>
    {catalog && <div className="form-grid">
      <Field label="Synthetic published classification">{id => <select id={id} value={selected}
        onChange={event => setSelected(event.target.value)}>
        <option value="">Select a classification</option>
        {catalog.choices.map((choice, index) => <option key={`${choice.mode}:${choice.id}`} value={String(index)}>
          {choice.mode.toUpperCase()} · {choice.name}
        </option>)}
      </select>}</Field>
      <label><input type="checkbox" checked={includeNumbers} onChange={event => setIncludeNumbers(event.target.checked)} />
        Include matched fictional private numbers</label>
      <Button type="button" disabled={busy || selected === ''} onClick={() => void download()}>Download synthetic PDF</Button>
    </div>}
    {message && <Notice>{message}</Notice>}
  </Card>;
}

function SyntheticBrowserPublishedPdf() {
  const [catalog, setCatalog] = useState<browserPdf.Catalog | null>(null);
  const [selected, setSelected] = useState('');
  const [includeNumbers, setIncludeNumbers] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function load() {
    setBusy(true); setCatalog(null); setSelected(''); setMessage('');
    try {
      const current = await browserPdf.catalog();
      setCatalog(current);
      if (!current.choices.length) setMessage('No synthetic published classifications are available.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Synthetic fixture unavailable.'); }
    finally { setBusy(false); }
  }
  async function download() {
    const choice = catalog?.choices[Number(selected)];
    if (!catalog || selected === '' || !choice) return;
    setBusy(true); setMessage('');
    try {
      const result = await browserPdf.generate(catalog, choice, includeNumbers);
      const url = URL.createObjectURL(new Blob([result.bytes], { type: 'application/pdf' }));
      const anchor = document.createElement('a');
      anchor.href = url; anchor.download = `browser-synthetic-${choice.mode}-classification.pdf`;
      document.body.appendChild(anchor); anchor.click(); anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage('Browser synthetic fixture PDF downloaded; it is not official.');
    } catch (error) {
      setCatalog(null); setSelected('');
      setMessage(error instanceof Error ? error.message : 'Synthetic browser export failed.');
    } finally { setBusy(false); }
  }
  return <Card title="Browser synthetic PDF rehearsal">
    <p>Fictional fixture only, generated in this browser; not an authenticated or production export.</p>
    <Button type="button" disabled={busy} onClick={() => void load()}>Load browser synthetic fixtures</Button>
    {catalog && <div className="form-grid">
      <Field label="Browser synthetic classification">{id => <select id={id} value={selected}
        onChange={event => setSelected(event.target.value)}>
        <option value="">Select a classification</option>
        {catalog.choices.map((choice, index) => <option key={`${choice.mode}:${choice.id}`} value={String(index)}>
          {choice.mode.toUpperCase()} · {choice.name}
        </option>)}
      </select>}</Field>
      <label><input type="checkbox" checked={includeNumbers} onChange={event => setIncludeNumbers(event.target.checked)} />
        Include browser fixture private numbers</label>
      <Button type="button" disabled={busy || selected === ''} onClick={() => void download()}>Download browser synthetic PDF</Button>
    </div>}
    {message && <Notice>{message}</Notice>}
  </Card>;
}

function SyntheticEffectivePdf() {
  const [catalog, setCatalog] = useState<effectivePdf.Catalog | null>(null);
  const [selected, setSelected] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function load() {
    setBusy(true); setCatalog(null); setSelected(''); setMessage('');
    try {
      const current = await effectivePdf.catalog();
      setCatalog(current);
      if (!current.choices.length) setMessage('No fictional incomplete classifications are available.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Fictional fixture unavailable.'); }
    finally { setBusy(false); }
  }
  async function download() {
    const choice = catalog?.choices[Number(selected)];
    if (!catalog || selected === '' || !choice) return;
    setBusy(true); setMessage('');
    try {
      const result = await effectivePdf.generate(catalog, choice);
      if (result.completePublication !== false) throw new Error('The incomplete fixture boundary changed.');
      const url = URL.createObjectURL(new Blob([result.bytes], { type: 'application/pdf' }));
      const anchor = document.createElement('a');
      anchor.href = url; anchor.download = `fictional-incomplete-${choice.mode}-classification.pdf`;
      document.body.appendChild(anchor); anchor.click(); anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage('Fictional incomplete fixture downloaded; it is not official.');
    } catch (error) {
      setCatalog(null); setSelected('');
      setMessage(error instanceof Error ? error.message : 'Fictional export failed.');
    } finally { setBusy(false); }
  }
  if (!effectivePdf.available()) return null;
  return <Card title="Incomplete effective PDF fixture">
    <p>Fictional protocol rehearsal only. This is not a complete publication or an official export;
      private numbers are omitted. The fixture provider is not production authentication.</p>
    <Button type="button" disabled={busy} onClick={() => void load()}>Load incomplete PDF fixtures</Button>
    {catalog && <div className="form-grid">
      <Field label="Incomplete fictional classification">{id => <select id={id} value={selected}
        onChange={event => setSelected(event.target.value)}>
        <option value="">Select a classification</option>
        {catalog.choices.map((choice, index) => <option key={`${choice.mode}:${choice.programmeId}`} value={String(index)}>
          {choice.mode.toUpperCase()} · {choice.programmeId}
        </option>)}
      </select>}</Field>
      <Button type="button" disabled={busy || selected === ''} onClick={() => void download()}>
        Download incomplete fixture PDF
      </Button>
    </div>}
    {message && <Notice>{message}</Notice>}
  </Card>;
}

export default function Results({ ctx }: { ctx: AppContext }) {
  const [role, setRole] = useState<'driver' | 'codriver'>('driver');
  const [view, setView] = useState('overall');
  const [reviewEntryId, setReviewEntryId] = useState('');
  const programme = ctx.programme, season = ctx.season;
  const derived = programme && ctx.snapshot.derived.programmes[programme.id];
  const standings = season && ctx.snapshot.derived.standings[season.id];
  const byEntry = new Map(ctx.entries.map(entry => [entry.id, entry]));
  const rows = [...(derived?.results || [])].sort((a, b) =>
    (a.overallRank ?? Number.MAX_SAFE_INTEGER) - (b.overallRank ?? Number.MAX_SAFE_INTEGER) ||
    (byEntry.get(a.entryId)?.car || '').localeCompare(byEntry.get(b.entryId)?.car || '', undefined, { numeric: true }));
  const classes = standings ? Object.keys(standings.classStandings[role]).sort() : [];
  const table = standings ? view === 'overall' ? standings[role] : standings.classStandings[role][view] || [] : [];
  const activeRuns = programme?.runs.filter(run => !run.retired) || [];
  const workingFinality = typeof programme?.sourceEvidence?.workingFinality === 'string'
    ? programme.sourceEvidence.workingFinality : null;
  const mode = season && competition(season.league);
  const seasonProgrammes = ctx.snapshot.state.programmes.filter(item => item.seasonId === season?.id);
  const unresolvedEntries = ctx.snapshot.state.entries.filter(entry => {
    const owner = seasonProgrammes.find(item => item.id === entry.programmeId);
    return owner && owner.countsForChampionship !== false && !standings?.upcomingProgrammeIds.includes(owner.id) &&
      !['DNS', 'withdrawn', 'TEST'].includes(entry.status) &&
      Boolean(entry[`${role}Id`] || entry[`${role}Label`]) &&
      (entry[`${role}CreditMode`] === 'unknown' || entry[`${role}Eligibility`] === 'unknown');
  });
  const reviewEntry = unresolvedEntries.find(entry => entry.id === reviewEntryId);
  const reviewProgramme = seasonProgrammes.find(item => item.id === reviewEntry?.programmeId);
  const reviewContext = reviewProgramme ? { ...ctx, programme: reviewProgramme,
    entries: ctx.snapshot.state.entries.filter(entry => entry.programmeId === reviewProgramme.id) } : null;
  const classView = season?.sourceEvidence?.classView;
  const mayReviewStarts = !ctx.integrated && season?.id === 'season:nr:2026' && season.year === '2026' && mode === 'NR' &&
    ctx.snapshot.state.source.kind === 'offline-sports-snapshot' && isRecord(classView) &&
    classView.mode === 'season-overall' && classView.hasExtraStarts === true;
  const startRows = mayReviewStarts ? seasonProgrammes.flatMap(item =>
    archivedStarts(item).map(source => ({ programme: item, ...source }))) : [];
  function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!programme) return;
    const form = new FormData(event.currentTarget);
    void ctx.propose({ type: 'programme.confirmFinal', programmeId: programme.id, note: fieldText(form, 'note'),
      acknowledgeSourceDifferences: true });
  }
  function confirmWorking(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!programme) return;
    const form = new FormData(event.currentTarget);
    void ctx.propose({ type: 'finality.confirm', programmeId: programme.id,
      note: fieldText(form, 'finalityNote'), confirmFinal: form.get('confirmFinal') === 'on' });
  }
  return <div className="stack">
    <div className="intro"><p className="eyebrow">DERIVED, NEVER RE-TYPED</p><h1>Results & standings</h1>
      <p>Stage inputs and adjustments produce totals, positions and points. Reported source figures remain separate evidence.</p></div>
    {!ctx.integrated && <>
      <SyntheticPublishedPdf />
      <SyntheticBrowserPublishedPdf />
      <SyntheticEffectivePdf />
    </>}
    {!programme ? <Notice>Select a programme to see its results.</Notice> : <Card title={`Results · ${programme.name}`}
      actions={<span className="local-badge">{ctx.integrated ? workingFinality || 'unavailable' : derived?.finality || 'provisional'}</span>}>
      <p className="muted">Rankings are calculated from the recorded times and explicit statuses. Incomplete or tied rows need review; nothing here publishes to the live site.</p>
      <p><Button type="button" disabled={ctx.busy || !rows.length} onClick={() => window.print()}>Print or save draft PDF</Button>
        {' '}<small>Only saved local results are included. This is not a published or official classification.</small></p>
      {!ctx.integrated && (season && mode ? <p><a className="button button-secondary"
        href={publicRoute(mode.toLowerCase() === 'nr' ? 'nr' : 'rs', season.id, programme.id)}>
        Open local public-view rehearsal</a></p> :
        <p className="muted">The public-view rehearsal is held until this season has a known competition.</p>)}
      {rows.length ? <div className="table-scroll"><table>
        <thead><tr><th>Overall</th><th>Class</th><th>Car</th><th>Driver / co-driver</th><th>Status</th>
          <th>Total</th><th>Driver points</th><th>Co-driver points</th><th>Checks</th></tr></thead>
        <tbody>{rows.map(row => {
          const entry = byEntry.get(row.entryId);
          if (!entry) return null;
          const driver = ctx.snapshot.state.people.find(person => person.id === entry.driverId)?.name || entry.driverLabel;
          const codriver = ctx.snapshot.state.people.find(person => person.id === entry.codriverId)?.name || entry.codriverLabel;
          const issues = resultIssues(row);
          return <tr key={row.entryId}>
            <td>{show(row.overallRank)}</td><td>{show(row.classRank)} {entry.className}</td><td>{show(entry.car)}</td>
            <td>{driver}{codriver && ` / ${codriver}`}</td><td>{entry.status}</td><td>{show(row.total)}</td>
            <td title={row.points.driver.reason}>{show(row.points.driver.total)}</td>
            <td title={row.points.codriver.reason}>{show(row.points.codriver.total)}</td>
            <td>{issues.length ? issues.join('; ') : '—'}</td>
          </tr>;
        })}</tbody>
      </table></div> : <Empty>No entrants in this programme.</Empty>}
      {!ctx.integrated && !programme.linkedTiming && <details><summary>Confirm local finality</summary>
        <p>Confirmation is local only. It requires reviewed statuses, complete classified timing and no unresolved ties.
          Source differences are shown together for review; a separate explanation is optional.
          Any subsequent sporting correction invalidates finality.</p>
        <form className="inline-form" onSubmit={confirm}>
          <Field label="Optional note">{id => <input id={id} name="note" />}</Field>
          <Button disabled={ctx.busy}>Review local confirmation</Button>
        </form></details>}
      {ctx.integrated && typeof programme.sourceEvidence?.sourceId === 'string' &&
        programme.sourceEvidence.currentFinalityConfirmed !== true && <details><summary>Confirm current classification final</summary>
        <p>Confirm only after reviewing the classification. This does not change the printed source,
          establish external technical checks or configure points. Later sporting edits invalidate the confirmation.</p>
        <form className="stack" onSubmit={confirmWorking}>
          <Field label="Optional finality note">{id => <input id={id} name="finalityNote" maxLength={800} />}</Field>
          <label className="check"><input type="checkbox" name="confirmFinal" required />
            I confirm this exact classification is final.</label>
          <Button disabled={ctx.busy || !rows.length}>Review finality confirmation</Button>
        </form></details>}
      {ctx.integrated ? <Notice>These are unpublished working-copy calculations. Confirm finality when appropriate;
        points remain unavailable until scoring is configured.</Notice> :
        programme.linkedTiming && <Notice>Confirm this linked RS round from its NR master.</Notice>}
    </Card>}
    {season && standings && <Card title={`Season standings · ${season.name}`}>
      <Notice kind="warning">These are local provisional standings. A tilde marks an illustrative rank that is not confirmed;
        unresolved identities, rules, starts, tied totals or unscored rounds can change the order.</Notice>
      {standings.upcomingProgrammeIds.length > 0 && <div>
        <p>Upcoming unstarted rounds (not included in standings):</p>
        <ul className="plain-list">{seasonProgrammes.filter(item => standings.upcomingProgrammeIds.includes(item.id))
          .map(item => <li key={item.id}>{item.name}</li>)}</ul>
      </div>}
      {standings.unresolvedEmptyProgrammeIds.length > 0 && <Notice kind="warning">
        Some rounds have no entries but contain started, cancelled or unresolved evidence. Their effect is unknown and ranks are held:
        {' '}{seasonProgrammes.filter(item => standings.unresolvedEmptyProgrammeIds.includes(item.id)).map(item => item.name).join(', ')}.
      </Notice>}
      <div className="form-grid">
        <Field label="Crew role">{id => <select id={id} value={role} onChange={event => {
          setRole(event.target.value as 'driver' | 'codriver'); setView('overall');
        }}><option value="driver">Drivers</option><option value="codriver">Co-drivers</option></select>}</Field>
        <Field label="Table">{id => <select id={id} value={view} onChange={event => setView(event.target.value)}>
          <option value="overall">Overall</option>{classes.map(value => <option key={value} value={value}>Class {value}</option>)}</select>}</Field>
      </div>
      {standings.unresolvedCredits[role] > 0 && <Notice kind="warning">
        {standings.unresolvedCredits[role]} unresolved role credits cannot yet be attributed to a person.
        Displayed totals include assigned credits only and may be incomplete; confirmed ranks are held.
      </Notice>}
      {standings.unresolvedAwards[role] > 0 && <p className="muted">{standings.unresolvedAwards[role]} unresolved ineligible-role awards could change the order; ranks are held.</p>}
      {standings.historicalStartsPending[role] > 0 && <Notice kind="warning">
        {standings.historicalStartsPending[role]} recorded start {standings.historicalStartsPending[role] === 1 ? 'credit needs' : 'credits need'} review;
        confirmed ranks are held.
      </Notice>}
      {mayReviewStarts && seasonProgrammes.some(invalidArchivedStarts) && <Notice kind="warning">
        Some archived start source data is invalid or incomplete. Recover a verified source before resolving the affected credits.
      </Notice>}
      {!season.standingsPolicy && <p className="muted">Season start and ranking rules are not reviewed; ranks are illustrative only.</p>}
      {view !== 'overall' && standings.classViewBasis === 'season-overall' &&
        <p className="muted">Archived season class filters the whole-season total. Class order is illustrative;
          {standings.unresolvedSeasonClasses[role] > 0 && ` ${standings.unresolvedSeasonClasses[role]} unresolved season classes are excluded.`}
          {standings.historicalExtraStartsUnrepresented && ' Some archived start credits remain unreviewed.'}</p>}
      {view !== 'overall' && standings.classViewBasis !== 'season-overall' && season.standingsPolicy?.classAggregation !== 'per-event-class' &&
        <p className="muted">Class aggregation is not confirmed. These are grouped event contributions, not an official class table.</p>}
      <StandingsTable rows={table} programmes={ctx.snapshot.state.programmes} unresolvedCredits={standings.unresolvedCredits[role] > 0} />
      {standings.historicalNonScoring[role].length > 0 && <details>
        <summary>Recorded archived RS0 non-scoring participants ({standings.historicalNonScoring[role].length})</summary>
        <p>These are zero-point RS0 results, not championship ranks or start counts. Other unreviewed appearances may change standings.</p>
        <ul className="plain-list">{standings.historicalNonScoring[role].map(person => <li key={person.personId}>
          {person.name} · {person.rounds.length} recorded {person.rounds.length === 1 ? 'result' : 'results'}
        </li>)}</ul>
      </details>}
      {!ctx.integrated && unresolvedEntries.length > 0 && <details><summary>Review unresolved {role === 'driver' ? 'driver' : 'co-driver'} identities and credits ({unresolvedEntries.length})</summary>
        <p>Choose the correct person and championship credit, or leave them not reviewed. Results and standings are previewed before saving.</p>
        <div className="review-list">{unresolvedEntries.map(entry => {
          const owner = seasonProgrammes.find(item => item.id === entry.programmeId);
          if (!owner) return null;
          const link = owner.linkedTiming;
          return <div className="review-row" key={entry.id}>
            <strong>{owner.name} · car {show(entry.car)} · {show(entry[`${role}Label`])}</strong>
            <p>Identity: {entry[`${role}Id`] ? 'selected' : 'unresolved'} · credit: {entry[`${role}CreditMode`]}
              {' · '}eligibility: {entry[`${role}Eligibility`]}</p>
            {link ? <Button type="button" onClick={() => ctx.openProgramme(link.masterProgrammeId, 'setup')}>
              Open NR master to review linked RS entrant</Button> :
              <Button type="button" onClick={() => setReviewEntryId(entry.id)}>Review this entry</Button>}
          </div>;
        })}</div>
        {reviewEntry && reviewProgramme && !reviewProgramme.linkedTiming && reviewContext && <section className="inset">
          <h3>Review entry · {reviewProgramme.name} · car {show(reviewEntry.car)}</h3>
          <EntryEditor key={reviewEntry.id} ctx={reviewContext} entry={reviewEntry} onSaved={() => setReviewEntryId('')} />
          <Button type="button" onClick={() => setReviewEntryId('')}>Close entry review</Button>
        </section>}
      </details>}
      {startRows.length > 0 && <details><summary>Review archived starts ({startRows.length})</summary>
        <p>These starts were recorded separately from classifications. Each reviewed credit adds a DNF start with zero points;
          no result or source row is created or overwritten. Leave uncertain people not reviewed.</p>
        {startRows.map(({ programme: owner, index, row }) => isRecord(row) &&
          <ArchivedStartReview key={`${owner.id}:${index}`} ctx={ctx} programme={owner} sourceIndex={index} row={row} />)}
      </details>}
    </Card>}
    {programme && season && derived && createPortal(<article className="offline-print">
      <h1>LOCAL WORKING COPY — NOT OFFICIAL</h1>
      <p>{competitionLabel(season.league)} · {season.year || 'Year unknown'} · {season.name}<br />
        {ctx.snapshot.state.events.find(event => event.id === programme.eventId)?.name || 'Rally'} · {programme.name}<br />
        Saved local revision {ctx.snapshot.revision} · local status: {derived.finality}</p>
      <p>Saved inputs only; unsaved timing and other buffers are not included. Blank values are unknown, not zero.
        This draft is not published and is not an official classification.</p>
      <p>Stages: {activeRuns.map(run => `${run.label} (${run.status}, ${run.included ? 'counts' : 'excluded'})`).join(' · ') || 'None'}</p>
      <table><thead><tr><th>Car / crew</th><th>Status / class</th><th>Stage times and active adjustments</th>
        <th>Calculated result</th></tr></thead><tbody>
        {rows.map(row => {
          const entry = byEntry.get(row.entryId);
          if (!entry) return null;
          const driver = ctx.snapshot.state.people.find(person => person.id === entry.driverId)?.name || entry.driverLabel;
          const codriver = ctx.snapshot.state.people.find(person => person.id === entry.codriverId)?.name || entry.codriverLabel;
          const adjustments = entry.penalties.filter(penalty => penalty.active).map(penalty => {
            const stage = activeRuns.find(run => run.id === penalty.runId);
            return `${penalty.scope === 'event' ? 'Event' : stage?.label || 'Other stage'}: ${penalty.value}`;
          });
          return <tr key={entry.id}><td>{show(entry.car)} · {show(driver)}{codriver && ` / ${codriver}`}</td>
            <td>{entry.status} · {show(entry.className)}</td>
            <td>{activeRuns.map(run => `${run.label}: ${show(entry.cells[run.id]?.value)}`).join(' · ') || 'No stages'}
              {adjustments.length > 0 && <><br />Adjustments: {adjustments.join(' · ')}</>}</td>
            <td>Total: {show(row.total)}<br />Overall: {show(row.overallRank)} · Class: {show(row.classRank)}<br />
              Driver points: {show(row.points.driver.total)} · Co-driver points: {show(row.points.codriver.total)}
              {resultIssues(row).length > 0 && <><br />Checks: {resultIssues(row).join('; ')}</>}</td></tr>;
        })}
      </tbody></table>
    </article>, document.body)}
  </div>;
}
