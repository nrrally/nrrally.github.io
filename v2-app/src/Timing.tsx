import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent } from 'react';
import * as api from './api';
import type { AppContext, Entry, LocalState, PreparationWorksheet, PreparationWorksheetRow, Programme, Result, TimingBuffer, TimingChange } from './types';
import { Button, Card, Empty, Field, Notice, StaleFormNotice, fieldText, newId, orderProgrammeEntries, show, useRecordGuard } from './ui';
import FormRecovery from './FormRecovery';
import CompetitorEntry from './CompetitorEntry';
import { prepareWorksheetImport } from '../server/worksheet-import.cjs';

const cellKey = (entryId: string, runId: string) => JSON.stringify([entryId, runId]);
type Draft = Record<string, TimingChange>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function cellContext(entry: Entry, programme: Programme, runId: string, state: LocalState): string {
  const run = programme.runs.find(item => item.id === runId);
  return JSON.stringify({
    run: run ? { label: run.label, status: run.status, included: run.included, retired: Boolean(run.retired) } : null,
    entry: { car: entry.car, status: entry.status, className: entry.className,
      driverId: entry.driverId, codriverId: entry.codriverId,
      driverCreditMode: entry.driverCreditMode, codriverCreditMode: entry.codriverCreditMode,
      driverCreditId: entry.driverCreditId, codriverCreditId: entry.codriverCreditId,
      driverScoringClass: entry.driverScoringClass, codriverScoringClass: entry.codriverScoringClass,
      driverEligibility: entry.driverEligibility, codriverEligibility: entry.codriverEligibility,
      penalties: entry.penalties.map(item => ({ id: item.id, value: item.value, scope: item.scope,
        runId: item.runId, active: item.active })) },
    programme: { policyId: programme.policyId, multiplier: programme.multiplier,
      countsForChampionship: programme.countsForChampionship,
      runs: programme.runs.map(item => ({ id: item.id, status: item.status, included: item.included, retired: Boolean(item.retired) })) },
    eventStatus: state.events.find(item => item.id === programme.eventId)?.status || 'unknown',
    seasonStandingsPolicy: state.seasons.find(item => item.id === programme.seasonId)?.standingsPolicy || null
  });
}

export function ClassAssignmentEditor({ ctx, entry, onSaved }: { ctx: AppContext; entry: Entry; onSaved: () => void }) {
  const [openedRevision] = useState(ctx.snapshot.revision);
  const [confirmed, setConfirmed] = useState(false);
  const stale = openedRevision !== ctx.snapshot.revision;
  const assignment = ctx.snapshot.state.source.classAssignments?.find(item => item.entryId === entry.id);
  function save(className: string) {
    void ctx.propose({ type: 'classAssignment.set', entryId: entry.id, className,
      confirmReplace: confirmed }, onSaved);
  }
  return <section className="inset">
    <h3>Assign class to car {entry.car}</h3>
    <p>Current scoring class: {show(entry.className)}. This saves a private draft only; it does not yet change results or points.</p>
    {assignment?.stale && <Notice kind="warning">The source crew or class changed since this draft was saved.
      Compare the current entry before replacing or removing the draft assignment.</Notice>}
    {stale && <Notice kind="warning">The workspace changed. Close and reopen this entry before saving.</Notice>}
    <FormRecovery ctx={ctx} formKey={`entry:${entry.id}:class-assignment`} base={String(openedRevision)}
      label="class assignment" locked={stale} className="form-grid" onSubmit={event => {
        event.preventDefault();
        if (!stale && (!assignment?.stale || confirmed)) save(fieldText(new FormData(event.currentTarget), 'className'));
      }}>
      <Field label="Assigned class">{id => <input id={id} name="className"
        defaultValue={assignment?.className || entry.className} required maxLength={80}
        list={`class-options-${entry.id}`} />}</Field>
      <datalist id={`class-options-${entry.id}`}>{(ctx.season?.classes || []).map(value =>
        <option key={value} value={value} />)}</datalist>
      {assignment?.stale && <label className="check wide"><input type="checkbox" checked={confirmed}
        onChange={event => setConfirmed(event.target.checked)} /> I compared the current source crew and class.</label>}
      <div className="wide button-row">
        <Button disabled={ctx.busy || stale || Boolean(assignment?.stale && !confirmed)}>Review class draft</Button>
        {assignment && <Button type="button" disabled={ctx.busy || stale || Boolean(assignment.stale && !confirmed)}
          onClick={() => save('')}>Remove class draft</Button>}
        {assignment && ctx.season &&
          <Button type="button" disabled={ctx.busy || stale || Boolean(assignment.stale)}
            onClick={() => void ctx.propose({ type: 'classAssignment.apply', seasonId: ctx.season?.id }, onSaved)}>
            Review saved classes for publication</Button>}
      </div>
    </FormRecovery>
  </section>;
}

export function SimplePointsPreview({ ctx, programme }: { ctx: AppContext; programme: Programme }) {
  const [policyId, setPolicyId] = useState('');
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof api.simplePointsPreview>> | null>(null);
  const [loading, setLoading] = useState(false);
  const policies = ctx.snapshot.state.policies.filter(policy =>
    policy.seasonId === programme.seasonId && policy.kind === 'simple-v1' && policy.privatePreparation);
  if (!policies.length) return null;
  const current = preview && preview.revision === ctx.snapshot.revision ? preview : null;
  async function calculate() {
    setLoading(true);
    setPreview(null);
    try { setPreview(await api.simplePointsPreview(ctx.snapshot.revision, programme.id, policyId)); }
    catch (error) { ctx.notify(error instanceof Error ? error.message : 'Points preview failed.', 'error'); }
    finally { setLoading(false); }
  }
  return <Card title="Preview simple points">
    <Notice>This private calculation uses the saved stage times, the selected points draft and any saved class drafts.
      It does not activate a profile or change published results. Compare its order and totals with the official classification.
      Apply the profile under Season &amp; rallies when ready to publish points; results can be published separately.</Notice>
    <p>Current round multiplier: {programme.multiplier == null ? 'not set (preview uses 1)' : programme.multiplier}.</p>
    <Field label="Points draft">{id => <select id={id} value={policyId} onChange={event => {
      setPolicyId(event.target.value); setPreview(null);
    }}><option value="">Select a points draft</option>
      {policies.map(policy => <option key={policy.id} value={policy.id}>{policy.name}</option>)}</select>}</Field>
    <Button type="button" disabled={!policyId || loading || ctx.busy} onClick={() => void calculate()}>Calculate private preview</Button>
    {preview && !current && <Notice kind="warning">The working copy changed. Calculate the preview again.</Notice>}
    {current && <div className="table-scroll"><table><thead><tr><th>Car</th><th>Class</th><th>Total time</th>
      <th>Overall</th><th>Class</th><th>Points</th><th>Notes</th></tr></thead><tbody>
      {current.result.results.map(row => {
        const entry = ctx.entries.find(item => item.id === row.entryId);
        const comparison = Object.entries(row.sourceComparison).filter(([, value]) => value === 'differs')
          .map(([key]) => `Source ${key} differs`);
        return <tr key={row.entryId}><td>{show(entry?.car)}</td><td>{show(current.classes[row.entryId])}</td>
          <td>{show(row.total)}</td><td>{show(row.overallRank)}</td><td>{show(row.classRank)}</td>
          <td>{show(row.points.driver.total)}</td><td>{[row.points.driver.reason, ...row.issues, ...comparison]
            .filter(Boolean).join(' · ') || '—'}</td></tr>;
      })}</tbody></table></div>}
  </Card>;
}

export function AdjustmentEditor({ ctx, entry, onSaved }: { ctx: AppContext; entry: Entry; onSaved: () => void }) {
  const [openedRevision] = useState(ctx.snapshot.revision);
  const stale = openedRevision !== ctx.snapshot.revision;
  const programme = ctx.programme;
  if (!programme) return null;
  const masterProgrammeId = programme.linkedTiming?.masterProgrammeId;
  const conflicts = programme.staleAdjustments;
  const archive = programme.adjustmentArchive;
  const blocked = ctx.integrated && Array.isArray(conflicts) && conflicts.length > 0;
  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (stale || blocked) return;
    const form = new FormData(event.currentTarget);
    void ctx.propose({ type: 'penalty.add', id: newId('penalty'), entryId: entry.id,
      value: fieldText(form, 'value'), scope: fieldText(form, 'scope'),
      runId: fieldText(form, 'runId') || null, reason: fieldText(form, 'reason'),
      ...(ctx.integrated && masterProgrammeId ? { masterProgrammeId } : {})
    }, ctx.integrated ? onSaved : undefined);
  }
  return <section className="inset">
    <h3>Time adjustments</h3>
    {ctx.integrated && <p>Each adjustment is retained privately with its reason and scope. The classification stores
      their combined penalty. Use Review &amp; publish to make changes public.</p>}
    {blocked && <Notice kind="warning">Saved adjustment details no longer match this classification.
      No details were overwritten. Compare the retained details with the current classification. Archiving
      retains the old record privately and treats the current classification aggregate as the starting value.
      {conflicts.filter(isRecord).map(record => typeof record.car === 'string' && <div key={record.car}>
        <pre>{JSON.stringify(record, null, 2)}</pre>
        <FormRecovery ctx={ctx} formKey={`programme:${programme.id}:adjustment-conflict:${record.car}`}
          base={String(openedRevision)} label="adjustment reconciliation" locked={stale} className="form-grid"
          onSubmit={event => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            void ctx.propose({ type: 'penalty.reconcile', programmeId: programme.id, car: record.car,
              confirmArchive: form.get('confirm') === 'on', reason: fieldText(form, 'reason') }, onSaved);
          }}>
          <Field label={`Reason to archive details for car ${record.car}`}>{id =>
            <input id={id} name="reason" required maxLength={150} />}</Field>
          <label className="check"><input type="checkbox" name="confirm" required />
            I compared these details with the current classification.</label>
          <Button disabled={ctx.busy || stale}>Review archive and use current aggregate</Button>
        </FormRecovery>
      </div>)}</Notice>}
    {ctx.integrated && Array.isArray(archive) && archive.length > 0 && <details>
      <summary>Archived adjustment details ({archive.length})</summary>
      <pre>{JSON.stringify(archive, null, 2)}</pre>
    </details>}
    {stale && <Notice kind="warning">This editor is out of date. Close and reopen it before making changes.</Notice>}
    {entry.penalties.length ? <ul className="plain-list">{entry.penalties.map(item => <li key={item.id}>
      {item.value} · {item.scope === 'stage' ? programme.runs.find(run => run.id === item.runId)?.label || 'stage' : 'event'}
      {' · '}{item.reason || 'No reason recorded'} · {item.active ? 'included' : 'excluded'}{' '}
      {ctx.integrated ? <FormRecovery ctx={ctx} formKey={`entry:${entry.id}:adjustment:${item.id}`}
        base={String(openedRevision)} label="adjustment decision" locked={stale || blocked} className="inline-form"
        onSubmit={event => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          void ctx.propose({ type: 'penalty.setActive', entryId: entry.id, penaltyId: item.id,
            active: !item.active, reason: fieldText(form, 'reason'),
            ...(programme.linkedTiming ? { masterProgrammeId: programme.linkedTiming.masterProgrammeId } : {})
          }, onSaved);
        }}>
        <Field label={`Reason to ${item.active ? 'exclude' : 'reinstate'} ${item.value}`}>{id =>
          <input id={id} name="reason" required maxLength={150} />}</Field>
        <Button disabled={ctx.busy || stale || blocked}>{item.active ? 'Review exclusion' : 'Review reinstatement'}</Button>
      </FormRecovery> : <Button type="button" disabled={ctx.busy || stale} onClick={() => void ctx.propose({
        type: 'penalty.setActive', entryId: entry.id, penaltyId: item.id, active: !item.active
      })}>{item.active ? 'Exclude' : 'Reinstate'}</Button>}
    </li>)}</ul> : <p className="muted">No adjustments recorded. Blank is not an official confirmation of zero.</p>}
    <FormRecovery ctx={ctx} formKey={`entry:${entry.id}:penalty`} base={String(openedRevision)}
      label="time adjustment" locked={stale || blocked} className="form-grid" onSubmit={add}>
      <Field label="Adjustment" hint="M:SS or H:MM:SS; a negative value is a correction.">{id =>
        <input id={id} name="value" placeholder="2:00" required />}</Field>
      <Field label="Scope">{id => <select id={id} name="scope"><option value="event">Event</option><option value="stage">Stage</option></select>}</Field>
      <Field label="Stage (for stage scope)">{id => <select id={id} name="runId"><option value="">Select stage</option>
        {programme.runs.filter(run => !run.retired && (!ctx.integrated || run.included && run.status === 'run'))
          .map(run => <option key={run.id} value={run.id}>{run.label}</option>)}</select>}</Field>
      <Field label="Reason / source">{id => <input id={id} name="reason" required maxLength={ctx.integrated ? 150 : 1000} />}</Field>
      <div className="wide"><Button disabled={ctx.busy || stale || blocked}>Review adjustment</Button></div>
    </FormRecovery>
  </section>;
}

export function StatusEditor({ ctx, entry, onSaved, blocked = false }: {
  ctx: AppContext; entry: Entry; onSaved: () => void; blocked?: boolean
}) {
  const [status, setStatus] = useState('');
  const [reason, setReason] = useState('');
  const [openedRevision] = useState(ctx.snapshot.revision);
  return <section className="inset">
    <h3>Classification status</h3>
    <p>Current: {entry.status}. Changing status recalculates the classification and requires finality to be confirmed again.</p>
    {blocked && <Notice kind="warning">Save or discard unfinished timing before changing status.</Notice>}
    <Field label="New classification status">{id => <select id={id} value={status}
      onChange={event => setStatus(event.target.value)}>
      <option value="">Select a status</option><option value="classified">Classified</option>
      <option value="DNF">DNF</option><option value="DNS">DNS</option>
    </select>}</Field>
    <Field label="Reason for status change">{id => <input id={id} value={reason} maxLength={150}
      onChange={event => setReason(event.target.value)} />}</Field>
    <Button disabled={ctx.busy || blocked || openedRevision !== ctx.snapshot.revision ||
      !status || status === entry.status || !reason.trim()} onClick={() => void ctx.propose({
      type: 'entries.setStatus', programmeId: entry.programmeId, entryIds: [entry.id], status,
      reason: reason.trim(), ...(ctx.programme?.linkedTiming ?
        { masterProgrammeId: ctx.programme.linkedTiming.masterProgrammeId } : {})
    }, onSaved)}>Review status</Button>
  </section>;
}

export function SavedEntryDetails({ ctx, entry, onSaved }: { ctx: AppContext; entry: Entry; onSaved: () => void }) {
  const people = ctx.snapshot.state.people.filter(person => person.sourceId && !person.mergedInto);
  const sourceId = (id: string | null) => people.find(person => person.id === id)?.sourceId || '';
  const linked = Boolean(ctx.programme?.linkedTiming);
  return <details><summary>Correct car, crew or vehicle</summary>
    <p>{linked ? 'Correct the RS car or vehicle here. Correct shared driver and co-driver identities on the NR master.' :
      'Original values remain in History. Shared crew corrections follow the reviewed NR-to-RS link.'}</p>
    <form className="form-grid" onSubmit={event => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      void ctx.propose({ type: 'classification.correct', programmeId: ctx.programme?.id,
        reason: fieldText(form, 'reason'), change: { kind: 'entry', car: String(entry.car || ''),
          newCar: fieldText(form, 'car'), driverId: linked ? sourceId(entry.driverId) : fieldText(form, 'driver'),
          codriverId: linked ? sourceId(entry.codriverId) :
            fieldText(form, 'codriver') === '__none__' ? '' : fieldText(form, 'codriver'),
          vehicle: fieldText(form, 'vehicle') } }, onSaved);
    }}>
      <Field label="Corrected car number">{id => <input id={id} name="car" required pattern="[0-9]{1,8}" defaultValue={entry.car || ''} />}</Field>
      {!linked && <><Field label="Corrected driver">{id => <select id={id} name="driver" required defaultValue={sourceId(entry.driverId)}>
        <option value="">Select a competitor</option>{people.map(person =>
          <option key={person.id} value={person.sourceId || ''}>{person.name}</option>)}</select>}</Field>
      <Field label="Corrected co-driver">{id => <select id={id} name="codriver" required
        defaultValue={sourceId(entry.codriverId) || (entry.codriverLabel ? '' : '__none__')}>
        <option value="">Select a competitor or no co-driver</option><option value="__none__">No co-driver</option>{people.map(person =>
          <option key={person.id} value={person.sourceId || ''}>{person.name}</option>)}</select>}</Field></>}
      <Field label="Corrected vehicle">{id => <input id={id} name="vehicle" maxLength={200} defaultValue={entry.vehicleLabel || ''} />}</Field>
      <Field label="Reason for entry correction">{id => <input id={id} name="reason" required maxLength={150} />}</Field>
      <Button disabled={ctx.busy}>Review entry correction</Button>
    </form>
  </details>;
}

export function EntryEditor({ ctx, entry, onSaved }: { ctx: AppContext; entry: Entry; onSaved: () => void }) {
  const [openedRevision] = useState(ctx.snapshot.revision);
  const stale = openedRevision !== ctx.snapshot.revision;
  const people = ctx.snapshot.state.people.filter(person => !person.mergedInto);
  const programme = ctx.programme;
  if (!programme) return null;
  const sourceResult = ctx.snapshot.derived.programmes[programme.id]?.results.find(row => row.entryId === entry.id);
  const identity = entry.sourceEvidence.reportedPublicIdentity;
  const archived = entry.sourceEvidence.archivedEntry;
  const archivedIdentity = isRecord(archived) ? archived.publicIdentity : undefined;
  function archivedCandidate(role: 'driver' | 'codriver') {
    if (!isRecord(identity)) return null;
    const sourceId = identity[`${role}Id`];
    if (typeof sourceId !== 'string' || !sourceId) return null;
    if (isRecord(archived) && (!isRecord(archivedIdentity) || archivedIdentity[`${role}Id`] !== sourceId)) return null;
    const matches = ctx.snapshot.state.people.filter(person => person.sourceId === sourceId);
    if (matches.length !== 1) return null;
    const person = matches[0].mergedInto ?
      people.find(value => value.id === matches[0].mergedInto) : matches[0];
    return person && person.id !== entry[role === 'driver' ? 'codriverId' : 'driverId'] ? person : null;
  }
  const recordedCandidates = (['driver', 'codriver'] as const).map(role => ({ role, person: archivedCandidate(role) }))
    .filter(item => item.person);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (stale) {
      ctx.notify('This entry changed while the editor was open. Copy any unfinished edits, then close and reopen it.', 'error');
      return;
    }
    const form = new FormData(event.currentTarget);
    void ctx.propose({ type: 'entry.update', entryId: entry.id, patch: {
      car: fieldText(form, 'car'), driverLabel: fieldText(form, 'driverLabel'),
      driverId: fieldText(form, 'driverId') || null, codriverLabel: fieldText(form, 'codriverLabel'),
      codriverId: fieldText(form, 'codriverId') || null, className: fieldText(form, 'class'),
      driverScoringClass: fieldText(form, 'driverClass'), codriverScoringClass: fieldText(form, 'codriverClass'),
      vehicleId: fieldText(form, 'vehicleId') || null, vehicleLabel: fieldText(form, 'vehicleLabel'),
      status: fieldText(form, 'status'), driverEligibility: fieldText(form, 'driverEligibility'),
      codriverEligibility: fieldText(form, 'codriverEligibility'),
      driverCreditMode: fieldText(form, 'driverCreditMode'), driverCreditId: fieldText(form, 'driverCreditId') || null,
      codriverCreditMode: fieldText(form, 'codriverCreditMode'), codriverCreditId: fieldText(form, 'codriverCreditId') || null
    }, allowDuplicateCar: form.get('allowDuplicateCar') === 'on' }, onSaved);
  }
  function resolveSource(event: FormEvent<HTMLFormElement>, field: string) {
    event.preventDefault();
    if (stale) return;
    const form = new FormData(event.currentTarget);
    void ctx.propose({ type: 'source.resolveDiscrepancy', entryId: entry.id, field,
      reason: fieldText(form, 'reason') }, onSaved);
  }
  const personOptions = people.map(person => <option key={person.id} value={person.id}>{person.name}</option>);
  return <div className="stack">
    {stale && <Notice kind="warning">The local revision changed while this editor was open. Copy any unfinished edits, then close and reopen the entry.</Notice>}
    {recordedCandidates.length > 0 && <Notice>
      Archived reviewed identity: {recordedCandidates.map(item =>
        `${item.role === 'driver' ? 'Driver' : 'Co-driver'} · ${item.person?.name}`).join('; ')}.
      {' '}Compare the source name and select the identity and credit below; nothing is changed automatically in this draft.
    </Notice>}
    <FormRecovery ctx={ctx} formKey={`entry:${entry.id}:edit`} base={String(openedRevision)} label="entry inputs"
      locked={stale} className="form-grid" onSubmit={submit} key={entry.id}>
      <Field label="Car number">{id => <input id={id} name="car" defaultValue={entry.car} />}</Field>
      <Field label="Participation status">{id => <select id={id} name="status" defaultValue={entry.status}>
        <option value="active">Active / not yet classified</option><option value="classified">Classified</option>
        <option value="DNF">DNF</option><option value="DNS">DNS</option><option value="DSQ">DSQ</option>
        <option value="withdrawn">Withdrawn</option><option value="TEST">TEST</option><option value="unknown">Unknown</option></select>}</Field>
      <Field label="Driver display label">{id => <input id={id} name="driverLabel" defaultValue={entry.driverLabel} />}</Field>
      <Field label="Driver identity">{id => <select id={id} name="driverId" defaultValue={entry.driverId || ''}>
        <option value="">Unresolved</option>{personOptions}</select>}</Field>
      <Field label="Co-driver display label">{id => <input id={id} name="codriverLabel" defaultValue={entry.codriverLabel} />}</Field>
      <Field label="Co-driver identity">{id => <select id={id} name="codriverId" defaultValue={entry.codriverId || ''}>
        <option value="">Unresolved / none</option>{personOptions}</select>}</Field>
      <Field label="Entered class">{id => <input id={id} name="class" defaultValue={entry.className} />}</Field>
      <Field label="Vehicle label">{id => <input id={id} name="vehicleLabel" defaultValue={entry.vehicleLabel} />}</Field>
      <Field label="Vehicle identity">{id => <select id={id} name="vehicleId" defaultValue={entry.vehicleId || ''}>
        <option value="">Unresolved / not selected</option>
        {ctx.snapshot.state.vehicles.map(vehicle => <option key={vehicle.id} value={vehicle.id}>{vehicle.name}</option>)}</select>}</Field>
      <Field label="Driver scoring class" hint="Blank uses the entered class.">{id =>
        <input id={id} name="driverClass" defaultValue={entry.driverScoringClass} />}</Field>
      <Field label="Co-driver scoring class" hint="Blank uses the entered class.">{id =>
        <input id={id} name="codriverClass" defaultValue={entry.codriverScoringClass} />}</Field>
      {(['driver', 'codriver'] as const).map(role => <fieldset className="wide inset" key={role}>
        <legend>{role === 'driver' ? 'Driver' : 'Co-driver'} championship participation</legend>
        <div className="form-grid">
          <Field label="Eligibility">{id => <select id={id} name={`${role}Eligibility`} defaultValue={entry[`${role}Eligibility`]}>
            <option value="unknown">Not reviewed</option><option value="eligible">Eligible</option>
            <option value="ineligible">Ineligible / non-scoring</option></select>}</Field>
          <Field label="Credit to">{id => <select id={id} name={`${role}CreditMode`} defaultValue={entry[`${role}CreditMode`]}>
            <option value="unknown">Not reviewed</option><option value="crew">Selected crew member</option>
            <option value="different">Different person</option><option value="none">No credit</option></select>}</Field>
          <Field label="Different credited person" hint="Only needed when credit is assigned to someone else.">{id =>
            <select id={id} name={`${role}CreditId`} defaultValue={entry[`${role}CreditId`] || ''}>
              <option value="">None selected</option>{personOptions}</select>}</Field>
        </div>
      </fieldset>)}
      <label className="check wide"><input type="checkbox" name="allowDuplicateCar" />
        I reviewed any repeated car number as a separate entry.</label>
      <div className="wide"><Button variant="primary" disabled={ctx.busy || stale}>Review entry changes</Button></div>
    </FormRecovery>
    <details><summary>Reported source evidence (not editable totals or positions)</summary>
      <dl className="evidence-grid">
        <dt>Original driver</dt><dd>{show(typeof entry.sourceEvidence.originalDriverLabel === 'string' ? entry.sourceEvidence.originalDriverLabel : null)}</dd>
        <dt>Original co-driver</dt><dd>{show(typeof entry.sourceEvidence.originalCodriverLabel === 'string' ? entry.sourceEvidence.originalCodriverLabel : null)}</dd>
        <dt>Reported total</dt><dd>{show(entry.sourceEvidence.total)}</dd>
        <dt>Reported overall position</dt><dd>{show(entry.sourceEvidence.overallPosition)}</dd>
        <dt>Reported class position</dt><dd>{show(entry.sourceEvidence.classPosition)}</dd>
        <dt>Reported penalty</dt><dd>{show(entry.sourceEvidence.reportedPenalty)}</dd>
      </dl>
      {sourceResult && Object.entries(sourceResult.sourceComparison).filter(([, value]) => value === 'differs')
        .map(([field]) => <div className="inset" key={field}>
          <strong>Reported {field} differs from the calculation.</strong>
          {sourceResult.sourceResolutions[field] ? <p>Reviewed: {sourceResult.sourceResolutions[field].reason}</p> :
            <FormRecovery ctx={ctx} formKey={`entry:${entry.id}:source:${field}`} base={String(openedRevision)}
              label="source decision" locked={stale} className="inline-form" onSubmit={event => resolveSource(event, field)}>
              <Field label={`Evidence for ${field} discrepancy`}>{id => <input id={id} name="reason" required />}</Field>
              <Button disabled={ctx.busy || stale}>Review source decision</Button>
            </FormRecovery>}
          <p className="muted">The reported source and calculated result remain separate and unchanged. A later sporting change requires a fresh decision.</p>
        </div>)}
    </details>
    <AdjustmentEditor ctx={ctx} entry={entry} onSaved={onSaved} />
  </div>;
}

function AddEntries({ ctx }: { ctx: AppContext }) {
  const programme = ctx.programme;
  if (!programme) return null;
  const bulk = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget), raw = fieldText(form, 'rows');
    const lines = raw.split(/\r?\n/).filter(line => line.trim());
    if (!lines.length) { ctx.notify('Paste at least one entrant row.', 'error'); return; }
    const entries = lines.map(line => {
      const cells = line.split('\t').map(value => value.trim());
      if (cells.length < 2 || cells.length > 5 || !cells[1]) throw new Error('Each row needs car and driver columns, then optional co-driver, class and vehicle.');
      return { id: newId('entry'), car: cells[0], driverLabel: cells[1], codriverLabel: cells[2] || '',
        className: cells[3] || '', vehicleLabel: cells[4] || '' };
    });
    const existing = new Set(ctx.entries.map(entry => entry.car.toLocaleLowerCase()).filter(Boolean));
    const seen = new Set<string>();
    const duplicate = entries.some(entry => {
      const car = entry.car.toLocaleLowerCase();
      if (!car) return false;
      const found = existing.has(car) || seen.has(car);
      seen.add(car);
      return found;
    });
    if (duplicate && form.get('allowDuplicate') !== 'on') {
      ctx.notify('A car number repeats on this sheet. Review it or explicitly allow a separate entry.', 'error');
      return;
    };
    void ctx.propose({ type: 'entries.add', programmeId: programme.id, entries,
      allowDuplicateCar: form.get('allowDuplicate') === 'on' });
  }
  function safeBulk(event: FormEvent<HTMLFormElement>) {
    try { bulk(event); }
    catch (error) { ctx.notify(error instanceof Error ? error.message : 'Entrant rows are invalid.', 'error'); }
  }
  return <><CompetitorEntry ctx={ctx} key={programme.id} /><details>
    <summary>Add entrants in one paste</summary>
    <FormRecovery ctx={ctx} formKey={`entries:${programme.id}:bulk`} base={String(ctx.snapshot.revision)}
      label="entrant rows" className="stack" onSubmit={safeBulk}>
      <Field label="Entrant rows" hint="Paste tab-separated columns: car, driver, co-driver, class, vehicle. One entrant per line.">
        {id => <textarea id={id} name="rows" rows={6} placeholder={'101\\tDriver name\\tCo-driver name\\tClass\\tVehicle'} required />}</Field>
      <p className="muted">New names remain identity-pending until matched to a person; no identity is guessed from a name.</p>
      <label className="check"><input type="checkbox" name="allowDuplicate" /> I reviewed any repeated car numbers as separate entries.</label>
      <div><Button disabled={ctx.busy}>Review entrant rows</Button></div>
    </FormRecovery>
  </details></>;
}

export function StartList({ ctx, programme, entries }: { ctx: AppContext; programme: Programme; entries: Entry[] }) {
  const current = JSON.stringify(programme.startList ?? null);
  const [base, setBase] = useState(current);
  const [order, setOrder] = useState(() => programme.startList?.slice() || entries.map(entry => entry.id));
  const byId = new Map(entries.map(entry => [entry.id, entry]));
  const selected = new Set(order), stale = base !== current;
  const unlisted = entries.filter(entry => !selected.has(entry.id));
  const changed = programme.startList === undefined || JSON.stringify(order) !== current;
  useEffect(() => {
    if (base !== current && JSON.stringify(order) === base) {
      setBase(current);
      setOrder(programme.startList?.slice() || []);
    }
  }, [base, current, order, programme.startList]);
  function move(index: number, delta: number) {
    const next = index + delta;
    if (next < 0 || next >= order.length) return;
    setOrder(previous => {
      const reordered = previous.slice();
      [reordered[index], reordered[next]] = [reordered[next], reordered[index]];
      return reordered;
    });
  }
  function save() {
    void ctx.propose({ type: 'startList.set', programmeId: programme.id, entryIds: order }, snapshot => {
      const saved = snapshot.state.programmes.find(value => value.id === programme.id)?.startList || [];
      setBase(JSON.stringify(saved));
      setOrder(saved.slice());
    });
  }
  return <Card title="Draft start list">
    <FormRecovery ctx={ctx} formKey={`startlist:${programme.id}:edit`}
      base={JSON.stringify({ startList: programme.startList ?? null, entries: entries.map(entry => entry.id) })}
      label="start-list order" locked={stale} watch={JSON.stringify(order)} onSubmit={event => event.preventDefault()}
      onRestore={saved => {
        try {
          const value: unknown = JSON.parse(saved.find(field => field.name === 'order')?.value || '');
          if (!Array.isArray(value) || value.some(id => typeof id !== 'string' || !byId.has(id)) ||
              new Set(value).size !== value.length) throw new Error('The saved order is not valid for these entrants.');
          setOrder(value);
        } catch (error) {
          ctx.notify(error instanceof Error ? error.message : 'The saved order could not be restored.', 'error');
        }
      }}>
    <input className="sr-only" aria-label="Draft start-list IDs" name="order" value={JSON.stringify(order)} readOnly tabIndex={-1} />
    <p>Order entrants before rally day. This is a draft sequence, not evidence that anyone started or an official start list.</p>
    {stale && <Notice kind="warning">The saved start list changed while this editor was open. Your unfinished order remains visible.
      {' '}<Button type="button" onClick={() => { setBase(current); setOrder(programme.startList?.slice() || []); }}>
        Reload saved order</Button>
    </Notice>}
    {order.length ? <div className="table-scroll"><table><thead><tr><th>Order</th><th>Car</th><th>Entrant</th>{!programme.privatePreparation && <th>Status</th>}<th>Change order</th></tr></thead>
      <tbody>{order.map((entryId, index) => {
        const entry = byId.get(entryId);
        return <tr key={entryId}><td>{index + 1}</td><td>{show(entry?.car)}</td><td>{show(entry?.driverLabel)}</td>
          {!programme.privatePreparation && <td>{show(entry?.status)}</td>}<td className="button-row">
            <Button type="button" disabled={stale || index === 0} aria-label={`Move car ${show(entry?.car)} earlier`}
              onClick={() => move(index, -1)}>↑</Button>
            <Button type="button" disabled={stale || index === order.length - 1} aria-label={`Move car ${show(entry?.car)} later`}
              onClick={() => move(index, 1)}>↓</Button>
            <Button type="button" disabled={stale} aria-label={`Remove car ${show(entry?.car)} from start list`}
              onClick={() => setOrder(previous => previous.filter(id => id !== entryId))}>Remove</Button>
          </td></tr>;
      })}</tbody></table></div> : <Empty>No entrants in this draft start list.</Empty>}
    {unlisted.length > 0 && <details><summary>Add unlisted entrants ({unlisted.length})</summary>
      <div className="selection-list">{unlisted.map(entry => <div className="button-row" key={entry.id}>
        <span>Car {show(entry.car)} · {show(entry.driverLabel)}{!programme.privatePreparation && ` · ${entry.status}`}</span>
        <Button type="button" disabled={stale} onClick={() => setOrder(previous => [...previous, entry.id])}>
          Add car {show(entry.car)}</Button>
      </div>)}</div>
      <Button type="button" disabled={stale} onClick={() => setOrder(previous => [...previous, ...unlisted.map(entry => entry.id)])}>
        Add all unlisted entrants</Button>
    </details>}
    <div className="button-row"><Button variant="primary" type="button" disabled={ctx.busy || stale || !changed} onClick={save}>
      Review start list</Button>
      <span className="muted">{changed ? 'Unfinished order; not saved.' : 'Draft order saved.'}</span>
    </div>
    </FormRecovery>
  </Card>;
}

function PreparedCrewEditor({ ctx, entry }: { ctx: AppContext; entry: Entry }) {
  const guard = useRecordGuard(entry);
  const people = ctx.snapshot.state.people.filter(person => !person.mergedInto);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void ctx.propose({ type: 'entry.update', entryId: entry.id, allowDuplicateCar: form.get('allowDuplicateCar') === 'on',
      patch: { car: fieldText(form, 'car'), driverId: fieldText(form, 'driverId') || null,
        driverLabel: fieldText(form, 'driverLabel'), codriverId: fieldText(form, 'codriverId') || null,
        codriverLabel: fieldText(form, 'codriverLabel'), className: fieldText(form, 'className'),
        vehicleLabel: fieldText(form, 'vehicleLabel') }
    }, snapshot => guard.accept(snapshot.state.entries.find(item => item.id === entry.id) || entry));
  }
  return <details><summary>Car {show(entry.car)} · {show(entry.driverLabel)} / {show(entry.codriverLabel)}</summary>
    {guard.stale && <StaleFormNotice label="draft crew" reload={guard.reload} />}
    <FormRecovery ctx={ctx} formKey={`prepared-crew:${entry.id}`} base={guard.base} label="draft crew inputs"
      locked={guard.stale} className="form-grid" onSubmit={submit} key={guard.formKey}>
      <Field label="Car">{id => <input id={id} name="car" defaultValue={entry.car} />}</Field>
      <Field label="Driver name">{id => <input id={id} name="driverLabel" defaultValue={entry.driverLabel} />}</Field>
      <Field label="Driver identity">{id => <select id={id} name="driverId" defaultValue={entry.driverId || ''}>
        <option value="">Not matched</option>{people.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
      </select>}</Field>
      <Field label="Co-driver name">{id => <input id={id} name="codriverLabel" defaultValue={entry.codriverLabel} />}</Field>
      <Field label="Co-driver identity">{id => <select id={id} name="codriverId" defaultValue={entry.codriverId || ''}>
        <option value="">Not matched</option>{people.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
      </select>}</Field>
      <Field label="Class">{id => <input id={id} name="className" defaultValue={entry.className} />}</Field>
      <Field label="Vehicle">{id => <input id={id} name="vehicleLabel" defaultValue={entry.vehicleLabel} />}</Field>
      <label className="check"><input type="checkbox" name="allowDuplicateCar" /> I reviewed a repeated car number.</label>
      <div className="wide"><Button disabled={ctx.busy || guard.stale}>Review crew changes</Button></div>
    </FormRecovery>
  </details>;
}

function WorksheetEditor({ ctx, worksheet, canConvert }: {
  ctx: AppContext; worksheet: PreparationWorksheet; canConvert: boolean
}) {
  const guard = useRecordGuard(worksheet);
  const [dirty, setDirty] = useState(false);
  const [importText, setImportText] = useState('');
  const [importPreview, setImportPreview] = useState<{
    base: string; worksheet: PreparationWorksheet; warnings: string[]
  } | null>(null);
  const [importConfirmed, setImportConfirmed] = useState(false);
  const importRead = useRef(0);
  const currentImport = importPreview?.base === JSON.stringify(worksheet) ? importPreview : null;
  const text = (form: FormData, name: string) => {
    const value = form.get(name);
    return typeof value === 'string' ? value : '';
  };
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const action = submitter instanceof HTMLButtonElement ? submitter.value : '';
    if (worksheet.entries.some((_, index) =>
      !['unreviewed', 'classified', 'DNF', 'DNS'].includes(text(form, `row:${index}:status`)))) {
      ctx.notify('Choose a supported status for every row.', 'error');
      return;
    }
    const entries = worksheet.entries.map((row, index): PreparationWorksheetRow => {
      const field = (name: string) => text(form, `row:${index}:${name}`);
      const status = field('status');
      return { car: field('car'), driver: field('driver'), codriver: field('codriver'),
        class: field('class'), vehicle: field('vehicle'),
        status: status as PreparationWorksheetRow['status'], pos: field('pos'), classPos: field('classPos'),
        times: row.times.map((_, stage) => field(`time:${stage}`)),
        stagePos: row.stagePos.map((_, stage) => field(`stagePos:${stage}`)),
        penalty: field('penalty'), total: field('total') };
    });
    if (action === 'add') entries.push({ car: '', driver: '', codriver: '', class: '', vehicle: '',
      status: 'unreviewed', pos: '', classPos: '', times: worksheet.stages.map(() => ''),
      stagePos: worksheet.stages.map(() => ''), penalty: '', total: '' });
    if (action.startsWith('remove:')) entries.splice(Number(action.slice(7)), 1);
    void ctx.propose({ type: 'worksheet.update', programmeId: worksheet.programmeId, worksheet: {
      ...worksheet, title: text(form, 'title'), status: text(form, 'status'),
      sourceFile: text(form, 'sourceFile'), sourceUrl: text(form, 'sourceUrl'),
      sourceDescription: text(form, 'sourceDescription'), entries
    } }, snapshot => {
      const saved = snapshot.state.source.preparationWorksheets?.find(item => item.programmeId === worksheet.programmeId);
      if (saved) { guard.accept(saved); setDirty(false); }
    });
  }
  const metadata = [
    ['title', 'Classification title'], ['status', 'Classification status'],
    ['sourceFile', 'Source title (optional)'], ['sourceUrl', 'Source URL (optional)'],
    ['sourceDescription', 'Source description (optional)']
  ] as const;
  return <Card title="Private results worksheet">
    <Notice>This worksheet is private, not a classification or start list. Enter actual results explicitly;
      source documents and links are optional. Save unfinished work through Review &amp; publish.</Notice>
    {guard.stale && <StaleFormNotice label="worksheet" reload={() => { guard.reload(); setDirty(false); }} />}
    {worksheet.mode === 'rs' && <details>
      <summary>Import a spreadsheet into this worksheet</summary>
      <p>Paste a complete CSV or tab-separated classification. Stage columns must match the worksheet exactly.
        This replaces its {worksheet.entries.length} saved rows only after review; it does not publish a result.
        Keep the original file privately and record its title and link in the worksheet.</p>
      <Field label="Classification spreadsheet">{id => <textarea id={id} rows={6} value={importText}
        onChange={event => { importRead.current++; setImportText(event.target.value); setImportPreview(null); setImportConfirmed(false); }} />}</Field>
      <Field label="Choose CSV or TSV file">{id => <input id={id} type="file" accept=".csv,.tsv,.txt,text/csv,text/plain"
        onChange={event => {
          const file = event.target.files?.[0];
          const sequence = ++importRead.current;
          setImportPreview(null); setImportConfirmed(false);
          if (!file) return;
          if (file.size > 4 * 1024 * 1024) { ctx.notify('The spreadsheet is too large to import.', 'error'); return; }
          void file.text().then(text => { if (sequence === importRead.current) setImportText(text); })
            .catch(error => { if (sequence === importRead.current)
              ctx.notify(error instanceof Error ? error.message : 'Could not read the spreadsheet.', 'error'); });
        }} />}</Field>
      <Button type="button" disabled={ctx.busy || guard.stale || dirty || !importText.trim()} onClick={() => {
        try {
          const preview = prepareWorksheetImport(worksheet, importText);
          setImportPreview({ ...preview, base: JSON.stringify(worksheet) });
          setImportConfirmed(false);
        } catch (error) {
          setImportPreview(null);
          ctx.notify(error instanceof Error ? error.message : 'Could not read the spreadsheet.', 'error');
        }
      }}>Read spreadsheet</Button>
      {dirty && <Notice kind="warning">Save or discard unfinished worksheet edits before importing.</Notice>}
      {importPreview && !currentImport && <Notice kind="warning">The worksheet changed; read the spreadsheet again.</Notice>}
      {currentImport && <>
        {currentImport.warnings.map(warning => <Notice key={warning} kind="warning">{warning}</Notice>)}
        <p>Compare every imported value with the complete original classification. A numeric position indicates
          classified where no status is supplied; unsupported statuses are refused. No points or finality are inferred.</p>
        <div className="table-scroll"><table><thead><tr><th>Car</th><th>Crew</th><th>Class / vehicle</th><th>Status</th>
          <th>Position / class</th>{worksheet.stages.map(stage => <th key={stage.id}>{stage.label} / position</th>)}
          <th>Penalty</th><th>Total</th></tr></thead><tbody>
          {currentImport.worksheet.entries.map((entry, index) => <tr key={`${entry.car}:${index}`}>
            <td>{show(entry.car)}</td><td>{show(entry.driver)} / {show(entry.codriver)}</td>
            <td>{show(entry.class)} / {show(entry.vehicle)}</td><td>{entry.status}</td>
            <td>{show(entry.pos)} / {show(entry.classPos)}</td>
            {entry.times.map((time, stage) => <td key={worksheet.stages[stage].id}>
              {show(time)} / {show(entry.stagePos[stage])}</td>)}
            <td>{show(entry.penalty)}</td><td>{show(entry.total)}</td>
          </tr>)}
        </tbody></table></div>
        <label className="check"><input type="checkbox" checked={importConfirmed}
          onChange={event => setImportConfirmed(event.target.checked)} />
          I compared every row and understand the existing worksheet rows will be replaced.</label>
        <Button type="button" disabled={!importConfirmed || ctx.busy || guard.stale || dirty} onClick={() =>
          void ctx.propose({ type: 'worksheet.update', programmeId: worksheet.programmeId, worksheet: currentImport.worksheet },
            snapshot => {
              const saved = snapshot.state.source.preparationWorksheets?.find(item => item.programmeId === worksheet.programmeId);
              if (saved) { guard.accept(saved); setDirty(false); setImportPreview(null); setImportConfirmed(false); }
            })}>Review imported worksheet</Button>
      </>}
    </details>}
    <div onChange={() => setDirty(true)}><FormRecovery key={`${JSON.stringify(worksheet)}:${guard.formKey}`} ctx={ctx} formKey={`worksheet:${worksheet.programmeId}`}
      base={guard.base} label="worksheet inputs" locked={guard.stale} className="stack" onSubmit={submit}
      onRestore={() => setDirty(true)}>
      <div className="form-grid">{metadata.map(([name, label]) => <Field label={label} key={name}>{id =>
        <input id={id} name={name} defaultValue={worksheet[name]} />}</Field>)}</div>
      <p>Target: {worksheet.mode.toUpperCase()} · {worksheet.year} · {worksheet.targetId}. Stages: {worksheet.stages.map(stage => stage.label).join(', ')}</p>
      {worksheet.entries.map((row, index) => <details key={index} open>
        <summary>Row {index + 1} · {show(row.car)} · {show(row.driver)}</summary>
        <div className="form-grid">{([
          ['car', 'Car'], ['driver', 'Driver'], ['codriver', 'Co-driver'],
          ['class', 'Class'], ['vehicle', 'Vehicle'], ['pos', 'Overall position'],
          ['classPos', 'Class position'], ['penalty', 'Penalty'], ['total', 'Total']
        ] as const).map(([name, label]) => <Field label={`${label} ${index + 1}`} key={name}>{id =>
          <input id={id} name={`row:${index}:${name}`} defaultValue={row[name]} />}</Field>)}
          <Field label={`Status ${index + 1}`}>{id => <select id={id} name={`row:${index}:status`} defaultValue={row.status}>
            <option value="unreviewed">Not reviewed</option><option value="classified">Classified</option>
            <option value="DNF">DNF</option><option value="DNS">DNS</option>
          </select>}</Field>
          {worksheet.stages.map((stage, stageIndex) => <div className="form-grid wide" key={stage.id}>
            <Field label={`${stage.label} time ${index + 1}`}>{id =>
              <input id={id} name={`row:${index}:time:${stageIndex}`} defaultValue={row.times[stageIndex]} />}</Field>
            <Field label={`${stage.label} position ${index + 1}`}>{id =>
              <input id={id} name={`row:${index}:stagePos:${stageIndex}`} defaultValue={row.stagePos[stageIndex]} />}</Field>
          </div>)}
        </div>
        <Button type="submit" value={`remove:${index}`} disabled={ctx.busy || guard.stale}>
          Review removing row {index + 1}
        </Button>
      </details>)}
      <div className="button-row">
        <Button type="submit" value="save" variant="primary" disabled={ctx.busy || guard.stale}>Review worksheet changes</Button>
        <Button type="submit" value="add" disabled={ctx.busy || guard.stale || worksheet.entries.length >= 1000}>Review adding a row</Button>
      </div>
    </FormRecovery></div>
    <form className="stack" onSubmit={event => {
      event.preventDefault();
      void ctx.propose({ type: 'worksheet.convert', programmeId: worksheet.programmeId, confirmComplete: true });
    }}>
      <p>Creating a working classification does not publish it. The saved private worksheet remains available.</p>
      {dirty && <Notice kind="warning">Review and save the worksheet changes before creating a classification.
        {' '}<Button type="button" onClick={() => {
          if (window.confirm('Discard the unfinished worksheet inputs and return to the saved worksheet?')) {
            guard.reload(); setDirty(false);
          }
        }}>Discard unfinished inputs</Button></Notice>}
      {!canConvert && <Notice kind="warning">This target is no longer available for a new classification. The worksheet is retained.</Notice>}
      <label className="check"><input type="checkbox" required disabled={ctx.busy || guard.stale || dirty || !canConvert} />
        I reviewed the complete classification, including each crew, status, stage time, total and position.</label>
      <Button type="submit" disabled={ctx.busy || guard.stale || dirty || !canConvert}>Review classification</Button>
    </form>
  </Card>;
}

function PreparedTiming({ ctx, programme }: { ctx: AppContext; programme: Programme }) {
  const sheet = ctx.snapshot.state.source.preparationWorksheets?.find(item => item.programmeId === programme.id);
  const target = ctx.snapshot.state.source.preparationTargets?.find(item => item.programmeId === programme.id);
  const plannedRally = ctx.snapshot.state.events.find(item => item.id === programme.eventId && item.privatePreparation);
  return <div className="stack">
    <h1>Draft crews & stages · {programme.name}</h1>
    <Notice>This is private preparation, not a classification, start list or evidence that anyone started.
      Enter actual results in the worksheet below and review them before creating a working classification.</Notice>
    {ctx.season?.privatePreparation && !ctx.season.workingSeasonExists && <Notice>Create the empty working season in Season &amp; rallies first.
      Scoring can be configured later. This private plan does not create a public season or a result.
      {' '}<Button type="button" disabled={ctx.busy} onClick={() => ctx.openProgramme(programme.id, 'setup')}>Open season setup</Button></Notice>}
    {sheet ? <WorksheetEditor ctx={ctx} worksheet={sheet}
      canConvert={Boolean(target?.targets.some(item => item.id === sheet.targetId))} /> : target && <Card title="Create a private results worksheet">
      <p>Choose an existing working round or event. Crews and stages are copied; no times, starts or statuses are inferred.</p>
      {target.targets.length ? <FormRecovery ctx={ctx} formKey={`worksheet:${programme.id}:create`}
        base={String(ctx.snapshot.revision)} label="worksheet target" onSubmit={event => {
          event.preventDefault();
          void ctx.propose({ type: 'worksheet.create', programmeId: programme.id,
            targetId: fieldText(new FormData(event.currentTarget), 'targetId') });
        }}>
        <Field label="Working round or event">{id => <select id={id} name="targetId" defaultValue="" required>
          <option value="" disabled>Choose a target</option>
          {target.targets.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>}</Field>
        <Button disabled={ctx.busy}>Review creating worksheet</Button>
      </FormRecovery> : <Empty>No working round or event without a classification is available.</Empty>}
      {plannedRally && <details><summary>Create a working calendar target from this plan</summary>
        <p>This stages the rally and {target.mode === 'nr' ? 'round' : 'event'} with the private worksheet.
          Dates and crews come from your plan; no results or points are inferred.</p>
        <form className="stack" onSubmit={event => {
          event.preventDefault();
          const value = new FormData(event.currentTarget).get('championship');
          void ctx.propose({ type: 'worksheet.createCalendar', programmeId: programme.id,
            championship: target.mode === 'nr' || value === 'unknown' ? null : value === 'yes' });
        }}>
          {target.mode === 'rs' && <Field label="Championship event?">{id => <select id={id} name="championship" defaultValue="unknown">
            <option value="unknown">Not decided</option><option value="yes">Yes</option><option value="no">No</option>
          </select>}</Field>}
          <Button type="submit" disabled={ctx.busy}>Review calendar and worksheet</Button>
        </form>
      </details>}
    </Card>}
    <Card title="Planned stages"><p>{programme.runs.filter(run => !run.retired)
      .map(run => `${run.label}${run.included ? '' : ' (excluded)'}`).join(' · ') || 'No planned stages.'}</p>
      <Button onClick={() => ctx.openProgramme(programme.id, 'setup')}>Edit planned stages</Button></Card>
    <StartList key={programme.id} ctx={ctx} programme={programme} entries={ctx.entries} />
    <Card title="Draft crews">
      {ctx.entries.map(entry => <PreparedCrewEditor key={entry.id} ctx={ctx} entry={entry} />)}
      {!ctx.entries.length && <Empty>No crews prepared yet.</Empty>}
      <AddEntries ctx={ctx} />
    </Card>
  </div>;
}

export default function Timing({ ctx }: { ctx: AppContext }) {
  if (!ctx.programme) return <div className="stack"><h1>Entries & timing</h1><Notice>Create or select a programme first.</Notice></div>;
  if (ctx.integrated && ctx.programme.privatePreparation) return <PreparedTiming ctx={ctx} programme={ctx.programme} />;
  return <TimingSheet ctx={ctx} programme={ctx.programme} />;
}

function TimingSheet({ ctx, programme }: { ctx: AppContext; programme: Programme }) {
  const entries = orderProgrammeEntries(programme, ctx.entries);
  const runs = programme.runs.filter(run => !run.retired);
  const [selectedId, setSelectedId] = useState('');
  const [statusSelection, setStatusSelection] = useState<string[]>([]);
  const [batchStatus, setBatchStatus] = useState('');
  const [draft, setDraft] = useState<Draft>({});
  const [reason, setReason] = useState('');
  const [baseRevision, setBaseRevision] = useState(ctx.snapshot.revision);
  const [requiresReview, setRequiresReview] = useState(false);
  const [previewResults, setPreviewResults] = useState<Record<string, Result>>({});
  const [previewError, setPreviewError] = useState('');
  const [previewBusy, setPreviewBusy] = useState(false);
  const [bufferStatus, setBufferStatus] = useState('');
  const [clearing, setClearing] = useState(false);
  const [buffers, setBuffers] = useState<TimingBuffer[]>([]);
  const [reviewedRebase, setReviewedRebase] = useState(false);
  const [clientId] = useState(() => newId('buffer'));
  const sequence = useRef(0);
  const editGeneration = useRef(0);
  const clearingRef = useRef(false);
  const liveRevision = useRef(ctx.snapshot.revision);
  liveRevision.current = ctx.snapshot.revision;
  const queued = useRef<Promise<void>>(Promise.resolve());
  const timer = useRef<number | null>(null);
  const latest = useRef({ draft, reason, baseRevision, requiresReview });
  latest.current = { draft, reason, baseRevision, requiresReview };
  const changes = Object.values(draft);
  const selected = entries.find(entry => entry.id === selectedId);
  const selectedStatusEntries = entries.filter(entry => statusSelection.includes(entry.id));

  useEffect(() => { setStatusSelection([]); setBatchStatus(''); }, [programme.id]);

  useEffect(() => {
    if (!changes.length) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [changes.length]);

  async function refreshBuffers() {
    try {
      const result = await api.listBuffers();
      setBuffers(result.buffers.filter(buffer => buffer.programmeId === programme?.id));
    } catch (error) { ctx.notify(error instanceof Error ? error.message : 'Could not read unfinished drafts.', 'error'); }
  }
  useEffect(() => { void refreshBuffers(); }, [programme?.id]);

  useEffect(() => {
    if (!programme || (!changes.length && sequence.current === 0)) return;
    const payload = {
      clientId, programmeId: programme.id, baseRevision, sequence: ++sequence.current, reason, changes, requiresReview
    };
    setBufferStatus('Saving unfinished cells locally…');
    timer.current = window.setTimeout(() => {
      timer.current = null;
      queued.current = queued.current.then(async () => {
        try {
          const result = await api.saveBuffer(payload);
          if (!result.saved) throw new Error('A newer unfinished draft already exists.');
          if (payload.sequence === sequence.current) {
            setBufferStatus(payload.changes.length ? 'Unfinished cells saved locally.' : '');
          }
        } catch (error) {
          if (payload.sequence === sequence.current) setBufferStatus('Unfinished cells could not be saved.');
          ctx.notify(error instanceof Error ? error.message : 'Could not save unfinished cells.', 'error');
        }
      });
    }, 350);
    return () => { if (timer.current !== null) window.clearTimeout(timer.current); timer.current = null; };
  }, [draft, reason, baseRevision, requiresReview, programme?.id, clientId]);

  useEffect(() => () => {
    if (!programme || clearingRef.current) return;
    if (timer.current !== null) window.clearTimeout(timer.current);
    const current = latest.current, remaining = Object.values(current.draft);
    if (!remaining.length) return;
    const payload = { clientId, programmeId: programme.id, baseRevision: current.baseRevision,
      sequence: ++sequence.current, reason: current.reason, changes: remaining, requiresReview: current.requiresReview };
    queued.current = queued.current.then(async () => {
      const result = await api.saveBuffer(payload);
      if (!result.saved) throw new Error('Unfinished draft sequence conflicted.');
    }).catch(error => ctx.notify(error instanceof Error ? error.message : 'Could not preserve unfinished cells.', 'error'));
  }, []);

  useEffect(() => {
    if (!programme || !changes.length || baseRevision !== ctx.snapshot.revision || requiresReview) {
      setPreviewResults({});
      setPreviewError('');
      setPreviewBusy(false);
      return;
    }
    let active = true;
    setPreviewBusy(true);
    const wait = window.setTimeout(() => {
      void api.preview({
        operationId: newId('timing-preview'), expectedRevision: baseRevision,
        command: { type: 'times.set', programmeId: programme.id,
          changes: changes.map(change => ({ ...change, value: change.value.trim() || null })), reason }
      }).then(preview => {
        if (!active) return;
        const impacted = preview.impact.programmes.find(value => value.programmeId === programme.id);
        setPreviewResults(Object.fromEntries((impacted?.changes || []).map(change => [change.entryId, change.after])));
        setPreviewError('');
      }).catch(error => {
        if (!active) return;
        setPreviewResults({});
        setPreviewError(error instanceof Error ? error.message : 'Could not calculate the timing preview.');
        if (error instanceof api.LocalApiError && error.code === 'revision_conflict') {
          void ctx.refresh().catch(refreshError => ctx.notify(
            refreshError instanceof Error ? refreshError.message : 'Could not refresh the local draft.', 'error'));
        }
      }).finally(() => { if (active) setPreviewBusy(false); });
    }, 250);
    return () => { active = false; window.clearTimeout(wait); };
  }, [draft, reason, baseRevision, requiresReview, programme?.id, ctx.snapshot.revision]);

  const savedResults = ctx.snapshot.derived.programmes[programme.id];
  const savedById = new Map((savedResults?.results || []).map(result => [result.entryId, result]));
  const stale = changes.length > 0 && (baseRevision !== ctx.snapshot.revision || requiresReview);

  function setCells(values: TimingChange[]) {
    if (clearingRef.current || ctx.busy || stale) return;
    if (!changes.length) setBaseRevision(ctx.snapshot.revision);
    editGeneration.current++;
    setDraft(current => {
      const next = { ...current };
      for (const change of values) {
        const entry = entries.find(item => item.id === change.entryId);
        if (!entry) continue;
        const key = cellKey(change.entryId, change.runId);
        const saved = entry.cells[change.runId]?.value || '';
        if (change.value === saved) delete next[key]; else next[key] = {
          ...change,
          baseValue: next[key]?.baseValue ?? saved,
          baseContext: next[key]?.baseContext ?? cellContext(entry, programme, change.runId, ctx.snapshot.state)
        };
      }
      return next;
    });
  }
  function moveFocus(event: KeyboardEvent<HTMLInputElement>, row: number, col: number) {
    let nextRow = row, nextCol = col;
    if (event.key === 'ArrowDown' || event.key === 'Enter') nextRow++;
    else if (event.key === 'ArrowUp') nextRow--;
    else if (event.key === 'ArrowRight' && event.currentTarget.selectionStart === event.currentTarget.value.length) nextCol++;
    else if (event.key === 'ArrowLeft' && event.currentTarget.selectionStart === 0) nextCol--;
    else return;
    const target = document.querySelector<HTMLInputElement>(`[data-timing-row="${nextRow}"][data-timing-col="${nextCol}"]`);
    if (target) { event.preventDefault(); target.focus(); target.select(); }
  }
  function paste(event: ClipboardEvent<HTMLInputElement>, row: number, col: number) {
    const text = event.clipboardData.getData('text/plain');
    if (!text.includes('\t') && !text.includes('\n') && !text.includes('\r')) return;
    event.preventDefault();
    const rows = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    if (rows.at(-1) === '') rows.pop();
    const cells = rows.map(line => line.split('\t'));
    if (!cells.length || cells.some(line => line.length !== cells[0].length) ||
        row + cells.length > entries.length || col + cells[0].length > runs.length) {
      ctx.notify('Paste a rectangular selection that fits within the existing entrant rows and stage columns.', 'error');
      return;
    }
    const updates: TimingChange[] = [];
    cells.forEach((line, r) => line.forEach((value, c) => {
      if (value.trim()) updates.push({
        entryId: entries[row + r].id, runId: runs[col + c].id, value: value.trim()
      });
    }));
    if (!updates.length) {
      ctx.notify('Blank clipboard cells leave existing times unchanged.', 'info');
      return;
    }
    if (stale) {
      ctx.notify('Rebase the unfinished sheet before pasting more cells.', 'error');
      return;
    }
    const candidate = { ...draft };
    for (const change of updates) {
      const entry = entries.find(item => item.id === change.entryId);
      const key = cellKey(change.entryId, change.runId);
      if (change.value === (entry?.cells[change.runId]?.value || '')) delete candidate[key];
      else candidate[key] = change;
    }
    const next = Object.values(candidate);
    if (!next.length) { setCells(updates); return; }
    const generation = editGeneration.current, revision = ctx.snapshot.revision;
    void api.preview({
      operationId: newId('paste-validation'), expectedRevision: ctx.snapshot.revision,
      command: { type: 'times.set', programmeId: programme.id,
        changes: next.map(change => ({ ...change, value: change.value.trim() || null })),
        reason: 'Uncommitted clipboard validation' }
    }).then(() => {
      if (generation !== editGeneration.current || revision !== liveRevision.current) {
        ctx.notify('The sheet changed while the paste was checked. Paste again after reviewing the current sheet.', 'error');
        return;
      }
      setCells(updates);
      ctx.notify(`Validated ${updates.length} pasted ${updates.length === 1 ? 'cell' : 'cells'} in the unfinished sheet.`, 'info');
    }).catch(error => ctx.notify(error instanceof Error ? error.message : 'The pasted cells are invalid.', 'error'));
  }
  async function clearCurrentBuffer() {
    if (clearingRef.current) throw new Error('The unfinished timing buffer is already being cleared.');
    clearingRef.current = true;
    setClearing(true);
    editGeneration.current++;
    try {
      if (timer.current !== null) { window.clearTimeout(timer.current); timer.current = null; }
      await queued.current;
      const current = latest.current, remaining = Object.values(current.draft);
      if (remaining.length) {
        const preserved = await api.saveBuffer({ clientId, programmeId: programme.id, baseRevision: current.baseRevision,
          sequence: ++sequence.current, reason: current.reason, changes: remaining, requiresReview: current.requiresReview });
        if (!preserved.saved) throw new Error('The unfinished buffer could not be verified before clearing.');
      }
      const result = await api.saveBuffer({ clientId, programmeId: programme.id, baseRevision: current.baseRevision,
        sequence: ++sequence.current, reason: '', changes: [] });
      if (!result.saved) throw new Error('The saved unfinished buffer could not be cleared.');
      setDraft({});
      setReason('');
      setRequiresReview(false);
      setBufferStatus('');
      await refreshBuffers();
    } catch (error) {
      setBufferStatus('Unfinished cells could not be cleared.');
      throw error;
    } finally {
      clearingRef.current = false;
      setClearing(false);
    }
  }
  function reviewTiming() {
    if (!changes.length || stale || previewBusy || previewError) return;
    void ctx.propose({ type: 'times.set', programmeId: programme.id,
      changes: changes.map(change => ({ ...change, value: change.value.trim() || null })), reason }, clearCurrentBuffer);
  }
  function restoreBuffer(buffer: TimingBuffer) {
    if (changes.length) {
      ctx.notify('Finish or discard the current unfinished cells before restoring another draft.', 'error');
      return;
    }
    setBaseRevision(buffer.baseRevision);
    setReason(buffer.reason);
    setRequiresReview(buffer.requiresReview === true);
    setDraft(Object.fromEntries(buffer.changes.map(change => [cellKey(change.entryId, change.runId), change])));
    editGeneration.current++;
    ctx.notify('Unfinished cells restored. Review them before saving.', 'info');
  }
  async function discardBuffer(buffer: TimingBuffer) {
    try {
      const result = await api.saveBuffer({ clientId: buffer.clientId, programmeId: buffer.programmeId,
        baseRevision: buffer.baseRevision, sequence: buffer.sequence + 1, reason: '', changes: [] });
      if (!result.saved) throw new Error('That buffer changed in another window; refresh before discarding it.');
      await refreshBuffers();
      ctx.notify('Saved unfinished buffer discarded; committed results were not changed.', 'success');
    } catch (error) { ctx.notify(error instanceof Error ? error.message : 'Could not discard the buffer.', 'error'); }
  }
  function rebase() {
    if (!reviewedRebase) return;
    const next: Draft = {};
    for (const change of changes) {
      const entry = entries.find(item => item.id === change.entryId);
      if (!entry || !programme.runs.some(run => run.id === change.runId && !run.retired)) {
        ctx.notify('An edited entry is missing or its stage is retired. Preserve this buffer and restore the stage before rebasing.', 'error');
        return;
      }
      const current = entry.cells[change.runId]?.value || '';
      if (change.value !== current) next[cellKey(change.entryId, change.runId)] = {
        ...change, baseValue: current, baseContext: cellContext(entry, programme, change.runId, ctx.snapshot.state)
      };
    }
    editGeneration.current++;
    setDraft(next);
    setBaseRevision(ctx.snapshot.revision);
    setRequiresReview(false);
    setReviewedRebase(false);
  }
  return <div className="stack">
    <div className="intro"><p className="eyebrow">READY WHEN THE STAGES START</p><h1>Entries & timing</h1>
      <p>{programme.name} · {entries.length} entrants · {runs.length} stage runs</p></div>
    <Notice>Type M:SS or H:MM:SS, optionally with up to six decimals. Blank means not entered, not zero or DNF.
      Results below recalculate automatically as a local preview.</Notice>
    {!ctx.integrated && <StartList key={programme.id} ctx={ctx} programme={programme} entries={ctx.entries} />}
    {ctx.integrated && <Notice>Manage official entry evidence from Season &amp; rallies; it does not change this classification.
      Select an entrant to review its status, a private class draft or individual time adjustments.</Notice>}
    <Card title="Timing sheet" actions={<span className="muted">{ctx.integrated ?
      typeof programme.sourceEvidence?.workingFinality === 'string' ? programme.sourceEvidence.workingFinality : 'unavailable' :
      savedResults?.finality || 'provisional'}</span>}>
      <div className="button-row spread">
        <div><strong>{changes.length}</strong> unfinished {changes.length === 1 ? 'cell' : 'cells'} · {bufferStatus || 'no unsaved timing edits'}</div>
        <Button variant="primary" disabled={ctx.busy || clearing || !changes.length || stale || previewBusy || Boolean(previewError)}
          onClick={reviewTiming}>Review & save timing</Button>
      </div>
      {changes.length > 0 && <Field label="Reason for corrections" hint={ctx.integrated ?
        'Required; this reason is bound to the existing attributed publication History.' :
        'Optional; the before and after values are retained in local history.'}>
        {id => <input id={id} value={reason} required={ctx.integrated} maxLength={ctx.integrated ? 150 : undefined}
          disabled={ctx.busy || clearing} onChange={event => setReason(event.target.value)} />}</Field>}
      {changes.some(change => programme.runs.find(run => run.id === change.runId)?.retired) && <Notice kind="warning">
        An unfinished cell belongs to a retired stage. Its value is preserved; restore that stage in Season & rallies before rebasing or saving.
      </Notice>}
      {stale && <Notice kind="warning">
        <p>{requiresReview ? 'This buffer was copied from a backup and always requires comparison, even if revision numbers coincide. ' : ''}
          This unfinished sheet started at revision {baseRevision}; the draft is now revision {ctx.snapshot.revision}.
          Compare each saved value and its context before rebasing. Other entrants may also have changed; review the new ripple preview.
          No changes will be saved automatically.</p>
        <div className="table-scroll"><table><thead><tr><th>Entry / stage</th><th>Originally saved</th>
          <th>Saved now</th><th>Your unfinished value</th><th>Context</th></tr></thead><tbody>
          {changes.map(change => {
            const entry = entries.find(item => item.id === change.entryId);
            const run = programme.runs.find(item => item.id === change.runId);
            const currentContext = entry ? cellContext(entry, programme, change.runId, ctx.snapshot.state) : '';
            return <tr key={cellKey(change.entryId, change.runId)}>
              <td>{show(entry?.car)} · {show(run?.label)}</td>
              <td>{change.baseValue === undefined ? 'Not captured' : show(change.baseValue)}</td>
              <td>{entry ? show(entry.cells[change.runId]?.value) : 'Entry missing'}</td>
              <td>{show(change.value)}</td>
              <td>{change.baseContext === undefined ? 'Original context not captured; inspect manually.' :
                change.baseContext === currentContext ? 'Unchanged' :
                  <details><summary>Changed: compare</summary><p>Originally: {change.baseContext}</p><p>Now: {currentContext || 'Entry missing'}</p></details>}</td>
            </tr>;
          })}
        </tbody></table></div>
        <label className="check"><input type="checkbox" checked={reviewedRebase}
          disabled={ctx.busy || clearing} onChange={event => setReviewedRebase(event.target.checked)} /> I compared the values and changed context.</label>{' '}
        <Button type="button" disabled={ctx.busy || clearing || !reviewedRebase} onClick={rebase}>Rebase and preview against current data</Button>
      </Notice>}
      {previewError && <Notice kind="error">{previewError}</Notice>}
      {changes.length > 0 && <p className="muted">{previewBusy ? 'Calculating preview…' : previewError || stale
        ? 'The saved totals remain unchanged until the input can be previewed.' : 'Showing automatic preview; not saved yet.'}</p>}
      {entries.length && runs.length ? <div className="table-scroll"><table className="timing-table">
        <thead><tr><th scope="col">Car / entrant</th>{runs.map(run => <th scope="col" key={run.id}>
          {run.label}{!run.included && <small> excluded</small>}</th>)}
          <th scope="col">Total</th><th scope="col">Overall</th><th scope="col">Class</th><th scope="col">Driver pts</th></tr></thead>
        <tbody>{entries.map((entry, row) => {
          const result = previewResults[entry.id] || savedById.get(entry.id);
          const name = ctx.snapshot.state.people.find(person => person.id === entry.driverId)?.name || entry.driverLabel;
          return <tr key={entry.id}>
            <th scope="row"><Button variant="quiet" type="button" onClick={() => setSelectedId(entry.id)}>
              <strong>{show(entry.car)}</strong> {name}</Button><small>{entry.className || 'Class unknown'} · {entry.status}</small></th>
            {runs.map((run, col) => {
              const value = draft[cellKey(entry.id, run.id)]?.value ?? entry.cells[run.id]?.value ?? '';
              return <td key={run.id}><input className="time-input" aria-label={`${show(entry.car)} ${name} ${run.label} time`}
                data-timing-row={row} data-timing-col={col} inputMode="decimal" autoComplete="off"
                disabled={stale || ctx.busy || clearing || Boolean(ctx.integrated && (!run.included || run.status !== 'run'))}
                value={value} onChange={event => setCells([{ entryId: entry.id, runId: run.id, value: event.target.value }])}
                onKeyDown={event => moveFocus(event, row, col)} onPaste={event => paste(event, row, col)} /></td>;
            })}
            <td>{show(result?.total)}</td><td>{show(result?.overallRank)}</td><td>{show(result?.classRank)}</td>
            <td>{show(result?.points.driver.total)}</td>
          </tr>;
        })}</tbody>
      </table></div> : <Empty>Add entrants and stage runs, or pre-stage them from an existing programme.</Empty>}
      <p className="muted">Tab moves across cells; arrow keys and Enter move through the grid. Paste a rectangular block from a spreadsheet; blank pasted cells leave existing times unchanged. Review validation and the ripple before saving.</p>
      {changes.length > 0 && <Button disabled={ctx.busy || clearing} onClick={() => {
        void clearCurrentBuffer().then(() => ctx.notify('Unfinished cells discarded; saved results are unchanged.', 'info'))
          .catch(error => ctx.notify(error instanceof Error ? error.message : 'Could not discard unfinished cells.', 'error'));
      }}>Discard unfinished cells</Button>}
      <details><summary>Recover unfinished timing ({buffers.length} saved {buffers.length === 1 ? 'buffer' : 'buffers'})</summary>
        <p>These are separate from the committed draft. {ctx.integrated ? 'Buffers exist only while this v2 workspace is open; they are not included in backups.' :
          ctx.snapshot.durability === 'synthetic-indexeddb-not-guaranteed'
          ? 'Backup is unavailable in this fictional browser rehearsal.'
          : 'Saved buffers are included in private backups.'} A buffer may belong to another open window; restore or discard it deliberately.</p>
        <Button type="button" onClick={() => void refreshBuffers()}>Refresh saved buffers</Button>
        {buffers.map(buffer => <div className="buffer-row" key={`${buffer.clientId}-${buffer.programmeId}`}>
          <span>{buffer.changes.length} cells · base revision {buffer.baseRevision} · {buffer.updatedAt}</span>
          <Button type="button" disabled={ctx.busy || clearing || changes.length > 0} onClick={() => restoreBuffer(buffer)}>Restore</Button>
          <Button type="button" disabled={ctx.busy || clearing} onClick={() => void discardBuffer(buffer)}>Discard saved buffer</Button>
        </div>)}
        {!buffers.length && <Empty>No unfinished buffers found.</Empty>}
      </details>
    </Card>
    {!ctx.integrated && <Card title="Entrants">
      <AddEntries ctx={ctx} />
      {entries.length > 0 && <div className="stack">
        <label className="check"><input type="checkbox" checked={selectedStatusEntries.length === entries.length}
          onChange={event => setStatusSelection(event.target.checked ? entries.map(entry => entry.id) : [])} />
          Select all entrants for a status change</label>
        <Field label="Status for selected entrants">{id => <select id={id} value={batchStatus}
          onChange={event => setBatchStatus(event.target.value)}>
          <option value="">Choose a status</option><option value="active">Active / not yet classified</option>
          <option value="classified">Classified</option><option value="DNF">DNF</option>
          <option value="DNS">DNS</option><option value="DSQ">DSQ</option>
          <option value="withdrawn">Withdrawn</option><option value="TEST">TEST</option>
          <option value="unknown">Unknown</option>
        </select>}</Field>
        <Button type="button" disabled={ctx.busy || clearing || changes.length > 0 || !selectedStatusEntries.length || !batchStatus}
          onClick={() => void ctx.propose({ type: 'entries.setStatus', programmeId: programme.id,
            entryIds: selectedStatusEntries.map(entry => entry.id), status: batchStatus },
          () => { setStatusSelection([]); setBatchStatus(''); })}>
          Review selected statuses ({selectedStatusEntries.length})
        </Button>
        {changes.length > 0 && <p className="muted">Save or discard unfinished timing before changing statuses.</p>}
      </div>}
      {entries.length ? <div className="table-scroll"><table><thead><tr><th>Select</th><th>Car</th><th>Driver / co-driver</th><th>Class</th><th>Status</th><th /></tr></thead>
        <tbody>{entries.map(entry => <tr key={entry.id}><td><input type="checkbox"
          aria-label={`Select car ${show(entry.car)} ${show(entry.driverLabel)} for status change`}
          checked={statusSelection.includes(entry.id)} onChange={event => setStatusSelection(current =>
            event.target.checked ? [...current, entry.id] : current.filter(id => id !== entry.id))} /></td><td>{show(entry.car)}</td>
          <td>{entry.driverLabel}{entry.codriverLabel && ` / ${entry.codriverLabel}`}</td>
          <td>{show(entry.className)}</td><td>{entry.status}</td>
          <td><Button type="button" onClick={() => setSelectedId(entry.id)}>Edit</Button></td></tr>)}</tbody></table></div> :
        <Empty>No entrants. Add them in a paste or copy an existing roster from Season & rallies.</Empty>}
    </Card>}
    {ctx.integrated && <SimplePointsPreview key={programme.id} ctx={ctx} programme={programme} />}
    {selected && <Card title={`Edit entry · ${show(selected.car)} ${selected.driverLabel}`}
      actions={<Button type="button" onClick={() => setSelectedId('')}>Close</Button>}>
      {ctx.integrated ? <><StatusEditor key={`status:${selected.id}`} ctx={ctx} entry={selected}
        blocked={changes.length > 0} onSaved={() => setSelectedId('')} />
        {!changes.length && <SavedEntryDetails key={`details:${selected.id}`} ctx={ctx} entry={selected} onSaved={() => setSelectedId('')} />}
        <ClassAssignmentEditor key={`class:${selected.id}`} ctx={ctx} entry={selected} onSaved={() => setSelectedId('')} />
        <AdjustmentEditor key={selected.id} ctx={ctx} entry={selected} onSaved={() => setSelectedId('')} /></> :
        <EntryEditor key={selected.id} ctx={ctx} entry={selected} onSaved={() => setSelectedId('')} />}
    </Card>}
  </div>;
}
