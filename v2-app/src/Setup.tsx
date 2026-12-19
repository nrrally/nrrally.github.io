import { useEffect, useState, type FormEvent } from 'react';
import type { AppContext, EntryStatus, Event, Programme, Run } from './types';
import { Button, Card, Empty, Field, Notice, StaleFormNotice, commaList, fieldText, newId, orderProgrammeEntries, show, useRecordGuard } from './ui';
import FormRecovery from './FormRecovery';
import EntryEvidence from './EntryEvidence';
import { competitionLabel } from './competition';

function SeasonEditor({ ctx }: { ctx: AppContext }) {
  const season = ctx.season;
  const guard = useRecordGuard(season);
  if (!season) return <Empty>Create a season to start.</Empty>;
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const enabled = form.get('enableStandings') === 'on';
    const startStatuses = form.getAll('starts').filter((value): value is EntryStatus =>
      typeof value === 'string') as EntryStatus[];
    if (enabled && !startStatuses.length) {
      ctx.notify('Choose at least one status that counts as a start.', 'error');
      return;
    };
    const minStartsText = fieldText(form, 'minStarts');
    const minStarts = Number(minStartsText);
    if (enabled && (!minStartsText || !Number.isInteger(minStarts) || minStarts < 0)) {
      ctx.notify('Enter minimum starts explicitly as a non-negative whole number; use 0 if there is no minimum.', 'error');
      return;
    }
    void ctx.propose({ type: 'season.update', seasonId: season.id, patch: {
      name: fieldText(form, 'name'), league: fieldText(form, 'league'), year: fieldText(form, 'year'),
      classes: commaList(fieldText(form, 'classes')),
      standingsPolicy: enabled ? {
        minStarts, tiePolicy: fieldText(form, 'tiePolicy'), aggregation: 'sum-all',
        classAggregation: fieldText(form, 'classAggregation'), startStatuses
      } : null
    } }, snapshot => guard.accept(snapshot.state.seasons.find(item => item.id === season.id) || null));
  }
  const rules = season.standingsPolicy;
  return <>{guard.stale && <StaleFormNotice label="season" reload={guard.reload} />}
  <FormRecovery ctx={ctx} formKey={`season:${season.id}:edit`} base={guard.base} label="season inputs"
    locked={guard.stale} className="form-grid" onSubmit={submit} key={`${season.id}:${guard.formKey}`}>
    <Field label="Season name">{id => <input id={id} name="name" defaultValue={season.name} required />}</Field>
    <Field label="League">{id => <input id={id} name="league" defaultValue={season.league} required />}</Field>
    <Field label="Year" hint="Leave blank until known.">{id => <input id={id} name="year" defaultValue={season.year} inputMode="numeric" maxLength={4} />}</Field>
    <Field label="Classes" hint="Comma-separated labels; these do not create scoring rules.">{id =>
      <input id={id} name="classes" defaultValue={season.classes.join(', ')} />}</Field>
    <fieldset className="wide inset"><legend>Season standings policy</legend>
      <label className="check"><input type="checkbox" name="enableStandings" defaultChecked={Boolean(rules)} />
        I have reviewed a sum-of-all-rounds policy for this season.</label>
      <div className="form-grid">
        <Field label="Minimum starts" hint="Leave unknown until reviewed; enter 0 only when there is no minimum.">{id =>
          <input id={id} name="minStarts" type="number" min="0" step="1" defaultValue={rules?.minStarts ?? ''} />}</Field>
        <Field label="Tied totals">{id => <select id={id} name="tiePolicy" defaultValue={rules?.tiePolicy || 'unresolved'}>
          <option value="unresolved">Hold ties for a decision</option><option value="shared">Share rank</option></select>}</Field>
        <Field label="Class totals">{id => <select id={id} name="classAggregation" defaultValue={rules?.classAggregation || 'unknown'}>
          <option value="unknown">Unknown / not reviewed</option><option value="per-event-class">Sum each event under its scoring class</option></select>}</Field>
      </div>
      <p className="muted">Choose which explicit statuses count as starts:</p>
      <div className="check-row">{(['classified', 'DNF', 'DNS', 'DSQ', 'withdrawn', 'TEST'] as EntryStatus[]).map(status =>
        <label className="check" key={status}><input type="checkbox" name="starts" value={status}
          defaultChecked={rules?.startStatuses.includes(status) || false} />{status}</label>)}</div>
      <p className="muted">Best-N, dropped rounds, class reassignment, extra starts and countback are not yet supported; leave this policy unconfirmed if required.</p>
    </fieldset>
    <div className="wide"><Button variant="primary" disabled={ctx.busy || guard.stale}>Review season changes</Button></div>
  </FormRecovery></>;
}

export function EventEditor({ ctx, event }: { ctx: AppContext; event: Event }) {
  const guard = useRecordGuard(event);
  const preparation = Boolean(ctx.integrated && event.privatePreparation);
  function submit(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault();
    const form = new FormData(formEvent.currentTarget);
    void ctx.propose({ type: 'event.update', eventId: event.id, patch: {
      name: fieldText(form, 'name'), date: fieldText(form, 'date'), venue: fieldText(form, 'venue'),
      ...(preparation ? {} : { status: fieldText(form, 'status'), notes: fieldText(form, 'notes') })
    } }, snapshot => guard.accept(snapshot.state.events.find(item => item.id === event.id) || event));
  }
  return <>{guard.stale && <StaleFormNotice label="rally" reload={guard.reload} />}
  <FormRecovery ctx={ctx} formKey={`event:${event.id}:edit`} base={guard.base} label="rally inputs"
    locked={guard.stale} className="form-grid" onSubmit={submit} key={`${event.id}:${guard.formKey}`}>
    <Field label="Rally name">{id => <input id={id} name="name" defaultValue={event.name} required />}</Field>
    <Field label="Date" hint="A source date label is not silently converted.">{id => <input id={id} name="date" type="date" defaultValue={event.date || ''} />}</Field>
    <Field label="Venue">{id => <input id={id} name="venue" defaultValue={event.venue || ''} />}</Field>
    {!preparation && <Field label="Event status">{id => <select id={id} name="status" defaultValue={event.status || 'draft'}>
      <option value="draft">Draft</option><option value="scheduled">Scheduled</option>
      <option value="cancelled">Cancelled</option><option value="complete">Complete</option></select>}</Field>}
    {!preparation && <Field className="wide" label="Notes">{id => <textarea id={id} name="notes" defaultValue={event.notes || ''} rows={2} />}</Field>}
    {typeof event.sourceEvidence?.dates === 'string' && <p className="wide muted">Archived source dates: {event.sourceEvidence.dates}</p>}
    {event.sourceArchives?.length ? <p className="wide muted">{event.sourceArchives.length} original entry-list source(s) are retained below; ambiguous names are not automatically merged.</p> :
      event.sourceRosters?.length ? <p className="wide muted">{event.sourceRosters.length} archived source roster(s) are retained for review; ambiguous names are not automatically merged.</p> : null}
    <div className="wide"><Button disabled={ctx.busy || guard.stale}>Review rally details</Button></div>
  </FormRecovery></>;
}

const calendarLinks = [
  ['results', 'Official results link'], ['entryList', 'Entry list link'],
  ['srs', 'Supplementary regulations link'], ['noticeboard', 'Noticeboard (Sportity) link'],
  ['spectatorGuide', 'Spectator guide link']
] as const;

function WorkingCalendarEditor({ ctx, event }: { ctx: AppContext; event: Event }) {
  const guard = useRecordGuard(event);
  const nr = event.seasonId.startsWith('season:nr:');
  const dates = typeof event.sourceEvidence?.dates === 'string' ? event.sourceEvidence.dates : '';
  const links = event.sourceEvidence?.links;
  const existingLink = (key: string) => {
    const value = typeof links === 'object' && links !== null && key in links ?
      (links as Record<string, unknown>)[key] : '';
    return typeof value === 'string' ? value : '';
  };
  const settings = event.sourceEvidence?.workingRsSettings;
  const rsSource = typeof settings === 'object' && settings !== null ? settings as Record<string, unknown> : {};
  function submit(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault();
    const form = new FormData(formEvent.currentTarget);
    const raw = (key: string) => {
      const value = form.get(key);
      return typeof value === 'string' ? value : '';
    };
    void ctx.propose({ type: 'calendar.update', eventId: event.id, patch: {
      name: raw('name'), dates: raw('dates'), venue: raw('venue'),
      ...(nr ? { links: Object.fromEntries(calendarLinks.map(([key]) => [key, raw(key)])) } : {})
    } }, snapshot => guard.accept(snapshot.state.events.find(item => item.id === event.id) || event));
  }
  return <>{guard.stale && <StaleFormNotice label="rally" reload={guard.reload} />}
    <FormRecovery ctx={ctx} formKey={`calendar:${event.id}:edit`} base={guard.base} label="rally calendar inputs"
      locked={guard.stale} className="form-grid" onSubmit={submit} key={`${event.id}:${guard.formKey}`}>
      <Field label="Rally name">{id => <input id={id} name="name" defaultValue={event.name} maxLength={200} required />}</Field>
      <Field label="Dates as published" hint="Keep the date wording as supplied; no date is inferred.">{id =>
        <input id={id} name="dates" defaultValue={dates} maxLength={200} />}</Field>
      <Field label="Venue" hint={event.seasonId.startsWith('season:rs:') ? 'Leave blank to use a matching linked NR venue, when available.' : undefined}>
        {id => <input id={id} name="venue" defaultValue={event.venue || ''} maxLength={200} />}</Field>
      {nr && <details className="wide">
        <summary>Rally links</summary>
        <div className="form-grid">{calendarLinks.map(([key, label]) => <Field key={key} label={label}>
          {id => <input id={id} name={key} type="url" defaultValue={existingLink(key)} maxLength={2000} />}
        </Field>)}</div>
      </details>}
      <div className="wide"><Button disabled={ctx.busy || guard.stale}>Review rally details</Button></div>
    </FormRecovery>
    {!nr && <details><summary>RS round and championship details</summary>
      <p>These are RS decisions, independent of NR round numbers. Changing championship status can change standings.</p>
      <form className="form-grid" onSubmit={formEvent => {
        formEvent.preventDefault();
        const form = new FormData(formEvent.currentTarget);
        const round = String(form.get('roundNumber') || '').trim();
        const nrEvent = String(form.get('nrEventId') || '');
        const counts = String(form.get('countsForChampionship') || '');
        void ctx.propose({ type: 'calendar.update', eventId: event.id, patch: { rsSettings: {
          roundNumber: round ? Number(round) : null, nrEventId: nrEvent || null,
          countsForChampionship: counts === '' ? null : counts === 'true',
          championshipEvidence: String(form.get('championshipEvidence') || '')
        } } }, snapshot => guard.accept(snapshot.state.events.find(item => item.id === event.id) || event));
      }}>
        <Field label="RS round number">{id => <input id={id} name="roundNumber" type="number" min="1" step="1"
          defaultValue={typeof rsSource.roundNumber === 'number' ? rsSource.roundNumber : ''} />}</Field>
        <Field label="Associated NR event">{id => <select id={id} name="nrEventId"
          defaultValue={typeof rsSource.nrEventId === 'string' ? rsSource.nrEventId : ''}>
          <option value="">No associated NR event</option>
          {ctx.snapshot.state.events.filter(item => item.seasonId === `season:nr:${ctx.season?.year}` && item.sourceId)
            .map(item => <option key={item.id} value={item.sourceId}>{item.name}</option>)}
        </select>}</Field>
        <Field label="RS championship status">{id => <select id={id} name="countsForChampionship"
          defaultValue={typeof rsSource.countsForChampionship === 'boolean' ? String(rsSource.countsForChampionship) : ''}>
          <option value="">Unconfirmed</option><option value="true">Championship round</option>
          <option value="false">Non-scoring event</option></select>}</Field>
        <Field label="Championship evidence">{id => <input id={id} name="championshipEvidence" maxLength={1000}
          defaultValue={typeof rsSource.championshipEvidence === 'string' ? rsSource.championshipEvidence : ''} />}</Field>
        <Button disabled={ctx.busy || guard.stale}>Review RS round details</Button>
      </form>
    </details>}</>;
}

function StartCalendarWorksheet({ ctx, event }: { ctx: AppContext; event: Event }) {
  const targets = event.worksheetTargets || [];
  const available = targets.filter(target => !target.programmeId);
  if (!targets.length) return null;
  return <Card title="Enter results for this rally">
    {targets.map(({ id, label, programmeId }) => programmeId && <Button key={id} type="button" disabled={ctx.busy}
      onClick={() => ctx.openProgramme(programmeId, 'timing')}>Resume worksheet: {label}</Button>)}
    {available.length > 0 && <form className="form-grid" onSubmit={submit => {
      submit.preventDefault();
      const data = new FormData(submit.currentTarget), id = newId('programme');
      void ctx.propose({ type: 'worksheet.start', id, eventId: event.id,
        targetId: fieldText(data, 'targetId'), stageCount: Number(fieldText(data, 'stageCount')) },
      () => ctx.openProgramme(id, 'timing'));
    }}>
      <Field label="Round or event">{id => <select id={id} name="targetId" required
        defaultValue={available.length === 1 ? available[0].id : ''}>
        <option value="" disabled>Choose a round or event</option>
        {available.map(target => <option key={target.id} value={target.id}>{target.label}</option>)}
      </select>}</Field>
      <Field label="Number of stages" hint="Creates SS1 to SSN. For custom stage labels, add a programme first.">
        {id => <input id={id} name="stageCount" type="number" min="1" max="100" step="1" required />}
      </Field>
      <p className="wide muted">Starts a private worksheet against this existing calendar target. It does not publish or infer any times, crews or points.</p>
      <div className="wide"><Button disabled={ctx.busy}>Review starting worksheet</Button></div>
    </form>}
  </Card>;
}

function SourceArchives({ ctx, event }: { ctx: AppContext; event: Event }) {
  const text = (value: unknown) => typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  const person = (row: Record<string, unknown>, role: 'driver' | 'codriver') => {
    const label = text(row[role]);
    if (label) return label;
    const sourceId = text(row[`${role}Id`]);
    return ctx.snapshot.state.people.find(item => item.sourceId === sourceId)?.name || sourceId;
  };
  return <Card title={`Original entry-list sources · ${event.name}`}>
    <p className="muted">These are retained source records, not editable results. Associations and entry corrections are reviewed separately.</p>
    {(event.sourceArchives || []).map(archive => {
      const rows = Array.isArray(archive.record.entries) ? archive.record.entries.filter(
        (row): row is Record<string, unknown> => typeof row === 'object' && row !== null && !Array.isArray(row)
      ) : [];
      return <details key={archive.id}>
        <summary>{competitionLabel(archive.league)} original source · {rows.length} {rows.length === 1 ? 'entry' : 'entries'}</summary>
        <p>Source: {show(text(archive.record.source))} · {archive.record.complete === true ? 'Marked complete' : 'Not marked complete'}</p>
        <div className="table-scroll"><table><thead><tr><th>Car</th><th>Driver</th><th>Co-driver</th><th>Class</th><th>Vehicle</th></tr></thead>
          <tbody>{rows.map((row, index) => <tr key={index}><td>{show(text(row.car))}</td>
            <td>{show(person(row, 'driver'))}</td><td>{show(person(row, 'codriver'))}</td>
            <td>{show(text(row.enteredClass || row.className || row.class))}</td><td>{show(text(row.vehicle))}</td></tr>)}</tbody></table></div>
        <details><summary>Exact retained source record</summary>
          <pre className="review-operation">{JSON.stringify(archive.record, null, 2)}</pre>
        </details>
      </details>;
    })}
  </Card>;
}

export function RosterReviews({ ctx, event }: { ctx: AppContext; event: Event }) {
  const record = (value: Event) => ({ id: value.id, rosters: value.sourceRosters || [],
    associations: value.rosterAssociations || [] });
  const guard = useRecordGuard(record(event));
  const programmes = ctx.snapshot.state.programmes.filter(item => item.eventId === event.id);
  const programmeIds = new Set(programmes.map(item => item.id));
  const entries = ctx.snapshot.state.entries.filter(item => programmeIds.has(item.programmeId));
  function sourcePerson(row: Record<string, unknown>, role: 'driver' | 'codriver') {
    const printed = row[role];
    if (typeof printed === 'string' && printed) return printed;
    const originalId = row[`${role}Id`];
    if (typeof originalId !== 'string' || !originalId) return 'Not supplied';
    return ctx.snapshot.state.people.find(person => person.sourceId === originalId)?.name || `Unresolved source ID ${originalId}`;
  }
  function save(formEvent: FormEvent<HTMLFormElement>, rosterId: string, rowIndex: number, remove: boolean) {
    formEvent.preventDefault();
    if (guard.stale) return;
    const form = new FormData(formEvent.currentTarget);
    const command = remove ? { type: 'roster.clearAssociation', eventId: event.id, rosterId, rowIndex,
      reason: fieldText(form, 'reason') } :
      { type: 'roster.associate', eventId: event.id, rosterId, rowIndex, entryId: fieldText(form, 'entryId'),
        reason: fieldText(form, 'reason'), confirmAlreadyAssociated: form.get('confirmAlreadyAssociated') === 'on' };
    void ctx.propose(command, snapshot => {
      const saved = snapshot.state.events.find(item => item.id === event.id);
      if (saved) guard.accept(record(saved));
    });
  }
  const rosters = (event.sourceRosters || []).filter(roster => roster.requiresReview && roster.id);
  const unprepared = (event.sourceRosters || []).map((roster, index) => ({ roster, index }))
    .filter(({ roster }) => !roster.id && !roster.requiresReview);
  const unmatched = rosters.flatMap(roster => roster.entries.map((row, rowIndex) => ({ roster, row, rowIndex }))
    .filter(({ rowIndex }) => !event.rosterAssociations?.some(item =>
      item.rosterId === roster.id && item.rowIndex === rowIndex)));
  const batchRows = unmatched.slice(0, 1000);
  return <Card title={`Source roster review · ${event.name}`}>
    <Notice kind="warning">These source rows were not matched automatically. Associating evidence does not change an entrant,
      timing or identity. Compare the source before choosing an entry; correct the entry separately if necessary.</Notice>
    {guard.stale && <Notice kind="warning">This roster or rally changed while the editor was open.
      Unfinished association fields may not be retained; compare the current rows, then
      {' '}<Button type="button" onClick={guard.reload}>Reload this editor</Button>.
    </Notice>}
    {unprepared.map(({ roster, index }) => <div className="inset" key={`unprepared-${index}`}>
      <p>Retained roster with {roster.entries.length} source rows has not been prepared for association.
        Preparing it does not change entrants or infer any matches.</p>
      <Button type="button" disabled={ctx.busy || guard.stale} onClick={() =>
        void ctx.propose({ type: 'roster.prepareReview', eventId: event.id, rosterIndex: index,
          rosterId: newId('roster') }, snapshot => {
          const saved = snapshot.state.events.find(item => item.id === event.id);
          if (saved) guard.accept(record(saved));
        })}>Review preparation of source rows</Button>
    </div>)}
    {!entries.length && <Empty>Add or select entries in a programme for this rally before associating source rows.</Empty>}
    {entries.length > 0 && unmatched.length > 0 && <details>
      <summary>Review several source associations together</summary>
      <p>Choose only the rows you have compared. Nothing is matched automatically; blank rows are left unchanged.</p>
      {unmatched.length > batchRows.length && <p>Showing the first 1,000 unmatched rows; later rows remain available after review.</p>}
      <FormRecovery ctx={ctx} formKey={`roster:${event.id}:batch`} base={guard.base}
        label="batch roster association" locked={guard.stale} className="stack" key={`batch:${guard.formKey}`}
        onSubmit={formEvent => {
          formEvent.preventDefault();
          if (guard.stale) return;
          const form = new FormData(formEvent.currentTarget);
          const links = batchRows.flatMap(({ roster, rowIndex }) => {
            const entryId = fieldText(form, `mapping:${roster.id}:${rowIndex}`);
            return entryId ? [{ rosterId: roster.id, rowIndex, entryId }] : [];
          });
          void ctx.propose({ type: 'roster.associateBatch', eventId: event.id, links,
            reason: fieldText(form, 'reason'), confirmAlreadyAssociated: form.get('confirmAlreadyAssociated') === 'on' },
          snapshot => {
            const saved = snapshot.state.events.find(item => item.id === event.id);
            if (saved) guard.accept(record(saved));
          });
        }}>
        {batchRows.map(({ roster, row, rowIndex }) => {
          const car = typeof row.car === 'string' || typeof row.car === 'number' ? String(row.car) : '';
          const classValue = row.enteredClass || row.className || row.class;
          const sourceClass = typeof classValue === 'string' || typeof classValue === 'number' ? String(classValue) : '';
          return <Field key={`${roster.id}:${rowIndex}`}
            label={`Source car ${show(car)} · ${sourcePerson(row, 'driver')} / ${sourcePerson(row, 'codriver')} · class ${show(sourceClass)}`}>
            {id => <select id={id} name={`mapping:${roster.id}:${rowIndex}`} defaultValue="">
              <option value="">Leave unmatched</option>
              {entries.map(entry => <option key={entry.id} value={entry.id}>
                {programmes.find(item => item.id === entry.programmeId)?.name} · car {show(entry.car)}
                {' · '}{entry.driverLabel || ctx.snapshot.state.people.find(person => person.id === entry.driverId)?.name}
                {' · class '}{show(entry.className)}</option>)}
            </select>}
          </Field>;
        })}
        <Field label="Optional note for this review">{id => <input id={id} name="reason" />}</Field>
        <label className="check"><input type="checkbox" name="confirmAlreadyAssociated" />
          I reviewed any additional associations to an entry that already has roster evidence.</label>
        <Button disabled={ctx.busy || guard.stale}>Review selected associations</Button>
      </FormRecovery>
    </details>}
    {rosters.flatMap(roster => roster.entries.map((row, rowIndex) => {
      const rosterId = roster.id || '';
      const association = event.rosterAssociations?.find(item => item.rosterId === rosterId && item.rowIndex === rowIndex);
      const linked = entries.find(entry => entry.id === association?.entryId);
      const car = typeof row.car === 'string' || typeof row.car === 'number' ? String(row.car) : '';
      const classValue = row.enteredClass || row.className || row.class;
      const sourceClass = typeof classValue === 'string' || typeof classValue === 'number' ? String(classValue) : '';
      return <div className="inset stack" key={`${rosterId}:${rowIndex}`}>
        <strong>Source car {show(car)} · {sourcePerson(row, 'driver')} / {sourcePerson(row, 'codriver')}</strong>
        <p>Source class {show(sourceClass)}</p>
        {association ? <>
          <p>Associated with {linked ? `${show(linked.car)} · ${linked.driverLabel}` : 'an unavailable entry'}.
            {' '}Reason: {association.reason}</p>
          <FormRecovery ctx={ctx} formKey={`roster:${event.id}:${rosterId}:${rowIndex}:remove`} base={guard.base}
            label="roster removal" locked={guard.stale} className="inline-form" onSubmit={formEvent => save(formEvent, rosterId, rowIndex, true)}
            key={`remove:${guard.formKey}`}>
            <Field label="Reason to remove association">{id => <input id={id} name="reason" required />}</Field>
            <Button disabled={ctx.busy || guard.stale}>Review association removal</Button>
          </FormRecovery>
        </> : <FormRecovery ctx={ctx} formKey={`roster:${event.id}:${rosterId}:${rowIndex}:link`} base={guard.base}
          label="roster association" locked={guard.stale} className="form-grid" onSubmit={formEvent => save(formEvent, rosterId, rowIndex, false)}
          key={`link:${guard.formKey}`}>
          <Field label="Matching rally entry">{id => <select id={id} name="entryId" defaultValue="" required>
            <option value="" disabled>Choose after comparing</option>
            {entries.map(entry => <option key={entry.id} value={entry.id}>
              {programmes.find(item => item.id === entry.programmeId)?.name} · car {show(entry.car)}
              {' · '}{entry.driverLabel || ctx.snapshot.state.people.find(person => person.id === entry.driverId)?.name}
              {' · class '}{show(entry.className)}</option>)}</select>}</Field>
          <Field label="Evidence for association">{id => <input id={id} name="reason" required />}</Field>
          <label className="check wide"><input type="checkbox" name="confirmAlreadyAssociated" />
            I reviewed this additional association if the entry already has roster evidence.</label>
          <div className="wide"><Button disabled={ctx.busy || guard.stale || !entries.length}>Review roster association</Button></div>
        </FormRecovery>}
      </div>;
    }))}
  </Card>;
}

function RunEditor({ ctx, programme, run, index }: {
  ctx: AppContext; programme: Programme; run: Run; index: number
}) {
  const guard = useRecordGuard(run);
  const preparation = Boolean(ctx.integrated && programme.privatePreparation);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void ctx.propose({ type: 'run.update', programmeId: programme.id, runId: run.id, patch: {
      label: fieldText(form, 'label'), included: form.get('included') === 'on',
      ...(preparation ? {} : { status: fieldText(form, 'status') })
    } }, snapshot => guard.accept(snapshot.state.programmes.find(item => item.id === programme.id)
      ?.runs.find(item => item.id === run.id) || run));
  }
  function move(delta: number) {
    const order = programme.runs.map(item => item.id);
    const active = programme.runs.filter(item => !item.retired);
    const next = index + delta;
    if (next < 0 || next >= active.length) return;
    const left = order.indexOf(run.id), right = order.indexOf(active[next].id);
    [order[left], order[right]] = [order[right], order[left]];
    void ctx.propose({ type: 'run.reorder', programmeId: programme.id, runIds: order });
  }
  return <>{guard.stale && <StaleFormNotice label="stage" reload={guard.reload} />}
  <FormRecovery ctx={ctx} formKey={`run:${programme.id}:${run.id}:edit`} base={guard.base} label={`${run.label} inputs`}
    locked={guard.stale} className="run-row" onSubmit={submit} key={guard.formKey}>
    <label><span className="sr-only">Stage label</span><input name="label" aria-label={`Stage ${index + 1} label`} defaultValue={run.label} required /></label>
    {!preparation && <label><span className="sr-only">Stage status</span><select name="status" aria-label={`${run.label} status`} defaultValue={run.status}>
      <option value="planned">Planned</option><option value="run">Run</option>
      <option value="cancelled">Cancelled</option><option value="neutralized">Neutralized</option></select></label>}
    {preparation && <span>Planned</span>}
    <label className="check"><input type="checkbox" name="included" defaultChecked={run.included} /> Counts</label>
    <Button disabled={ctx.busy || guard.stale}>Review</Button>
    <Button type="button" disabled={ctx.busy || guard.stale || index === 0} aria-label={`Move ${run.label} earlier`} onClick={() => move(-1)}>↑</Button>
    <Button type="button" disabled={ctx.busy || guard.stale || index === programme.runs.filter(item => !item.retired).length - 1} aria-label={`Move ${run.label} later`} onClick={() => move(1)}>↓</Button>
    <Button type="button" disabled={ctx.busy || guard.stale} onClick={() =>
      void ctx.propose({ type: 'run.retire', programmeId: programme.id, runId: run.id })}>
      Retire {run.label}</Button>
  </FormRecovery></>;
}

export function ProgrammeSettings({ ctx, programme }: { ctx: AppContext; programme: Programme }) {
  const preparation = Boolean(ctx.integrated && programme.privatePreparation);
  const rally = ctx.snapshot.state.events.find(item => item.id === programme.eventId);
  const displayDate = programme.date ?? rally?.date ?? '';
  const displayVenue = programme.venue ?? rally?.venue ?? '';
  const settings = (value: Programme) => ({
    id: value.id, name: value.name, policyId: value.policyId,
    date: value.date, venue: value.venue,
    inheritedDate: value.date === undefined ? rally?.date : undefined,
    inheritedVenue: value.venue === undefined ? rally?.venue : undefined,
    multiplier: value.multiplier, countsForChampionship: value.countsForChampionship,
    copiedSettingsNeedReview: value.copiedSettingsNeedReview
  });
  const guard = useRecordGuard(settings(programme));
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget), counts = fieldText(form, 'counts');
    void ctx.propose({ type: 'programme.configure', programmeId: programme.id,
      ...(!preparation && programme.copiedSettingsNeedReview !== undefined ? { reviewCopiedSettings: true } : {}), patch: {
      name: fieldText(form, 'name'),
      ...(fieldText(form, 'roundDate') !== displayDate ? { date: fieldText(form, 'roundDate') } : {}),
      ...(fieldText(form, 'roundVenue') !== displayVenue ? { venue: fieldText(form, 'roundVenue') } : {}),
      ...(preparation ? {} : { policyId: fieldText(form, 'policy') || null,
        multiplier: fieldText(form, 'multiplier') || null,
        countsForChampionship: counts === 'unknown' ? null : counts === 'yes' })
    } }, snapshot => guard.accept(settings(snapshot.state.programmes.find(item => item.id === programme.id) || programme)));
  }
  return <>{guard.stale && <StaleFormNotice label="programme" reload={guard.reload} />}
  <FormRecovery ctx={ctx} formKey={`programme:${programme.id}:edit`} base={guard.base} label="programme inputs"
    locked={guard.stale} className="form-grid" onSubmit={submit} key={`${programme.id}:${guard.formKey}`}>
    <Field label="Programme name">{id => <input id={id} name="name" defaultValue={programme.name} required />}</Field>
    <Field label="Round date" hint={programme.date === undefined ? 'Showing rally date until a round-specific value is set.' : 'Specific to this round; YYYY-MM-DD or blank.'}>
      {id => <input id={id} name="roundDate" defaultValue={displayDate} placeholder="YYYY-MM-DD" />}</Field>
    <Field label="Round location" hint={programme.venue === undefined ? 'Showing rally location until a round-specific value is set.' : 'Specific to this round.'}>
      {id => <input id={id} name="roundVenue" defaultValue={displayVenue} />}</Field>
    {!preparation && <Field label="Championship round?">{id => <select id={id} name="counts" defaultValue={
      programme.countsForChampionship === null ? 'unknown' : programme.countsForChampionship ? 'yes' : 'no'}>
      <option value="unknown">Unknown / undecided</option><option value="yes">Yes</option><option value="no">No</option></select>}</Field>}
    {!preparation && <Field label="Points profile">{id => <select id={id} name="policy" defaultValue={programme.policyId || ''}>
      <option value="">Not configured</option>
      {ctx.snapshot.state.policies.filter(policy => policy.seasonId === programme.seasonId)
        .map(policy => <option key={policy.id} value={policy.id}>{policy.name}</option>)}</select>}</Field>}
    {!preparation && <Field label="Points multiplier" hint="Blank means unknown, not one.">{id => <input id={id} name="multiplier" defaultValue={programme.multiplier || ''} placeholder="e.g. 1 or 2" />}</Field>}
    {(programme.copiedSettingsNeedReview || preparation) && <div className="wide"><Notice kind="warning">This private preparation does not establish championship settings or results.</Notice></div>}
    <div className="wide"><Button variant="primary" disabled={ctx.busy || guard.stale}>Review programme settings</Button></div>
  </FormRecovery></>;
}

function Prestage({ ctx, targetEvent }: { ctx: AppContext; targetEvent: Event }) {
  const [sourceId, setSourceId] = useState(ctx.programme?.id || '');
  const [reviewedTargetId, setReviewedTargetId] = useState(targetEvent.id);
  const targetChanged = reviewedTargetId !== targetEvent.id;
  const available = ctx.snapshot.state.programmes;
  const source = available.find(item => item.id === sourceId) || ctx.programme || available[0];
  const entryListOnly = source?.sourceEvidence?.sourceStatus === 'entry list only';
  const sourceEntries = source ? orderProgrammeEntries(source,
    ctx.snapshot.state.entries.filter(item => item.programmeId === source.id)) : [];
  const [runs, setRuns] = useState<Set<string>>(new Set());
  const [entries, setEntries] = useState<Set<string>>(new Set());
  const selectedCars = new Set<string>(), repeatedCars = new Set<string>();
  for (const entry of sourceEntries.filter(item => entries.has(item.id))) {
    const car = entry.car.toLocaleLowerCase();
    if (car && selectedCars.has(car)) repeatedCars.add(entry.car);
    if (car) selectedCars.add(car);
  }
  useEffect(() => {
    setRuns(new Set(source?.runs.filter(item => !item.retired).map(item => item.id) || []));
    setEntries(new Set(sourceEntries.map(item => item.id)));
  }, [source?.id]);
  function toggle(setter: (next: Set<string>) => void, current: Set<string>, id: string) {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    setter(next);
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!source || targetChanged) return;
    const form = new FormData(event.currentTarget), id = newId('programme');
    void ctx.propose({
      type: 'programme.prestage', id, eventId: targetEvent.id, sourceProgrammeId: source.id,
      name: fieldText(form, 'name'),
      allowDuplicateCar: form.get('allowDuplicateCar') === 'on',
      runs: source.runs.filter(run => !run.retired && runs.has(run.id)).map(run => ({ sourceRunId: run.id, id: newId('run') })),
      entries: sourceEntries.filter(entry => entries.has(entry.id)).map(entry => ({ sourceEntryId: entry.id, id: newId('entry') }))
    }, () => ctx.openProgramme(id, 'timing'));
  }
  if (!available.length) return <Empty>Create a programme and its entrants first.</Empty>;
  return <FormRecovery ctx={ctx} formKey={`prestage:${targetEvent.id}:${source?.id || 'none'}`}
    base={JSON.stringify({ source, targetEvent, sourceEntries })} label="pre-stage selections" locked={targetChanged}
    onSubmit={submit} className="stack"
    onRestore={fields => {
      setRuns(new Set(fields.filter(field => field.name.startsWith('run:') && field.checked).map(field => field.name.slice(4))));
      setEntries(new Set(fields.filter(field => field.name.startsWith('entry:') && field.checked).map(field => field.name.slice(6))));
    }}>
    <p>Copy selected entrants and stage labels into a new blank programme for <strong>{targetEvent.name}</strong>
      {' '}in <strong>{ctx.season?.name}</strong>. Original times and results remain unchanged; championship settings must be reviewed.</p>
    <p className="muted">Selected entrants become active draft entries on the target start list, not confirmed target starters.
      Selected stages start as planned and counting. Review target membership, statuses and stages separately.</p>
    {targetChanged && <Notice kind="warning">The target rally changed. Your unfinished selections are still shown.
      {' '}<Button type="button" onClick={() => setReviewedTargetId(targetEvent.id)}>Use this rally</Button>
    </Notice>}
    <div className="form-grid">
      <Field label="Copy from programme">{id => <select id={id} value={source?.id || ''} onChange={event => setSourceId(event.target.value)}>
        {available.map(item => <option key={item.id} value={item.id}>{item.name}
          {' · '}{ctx.snapshot.state.events.find(value => value.id === item.eventId)?.name}
          {' · '}{ctx.snapshot.state.seasons.find(value => value.id === item.seasonId)?.name}</option>)}</select>}</Field>
      <Field label="New programme name">{id => <input id={id} name="name" placeholder="e.g. Rally day" required />}</Field>
    </div>
    <div className="two-column compact">
      <fieldset className="inset"><legend>Stage runs ({runs.size}/{source?.runs.filter(run => !run.retired).length || 0})</legend>
        <div className="selection-list">{source?.runs.filter(run => !run.retired).map(run => <label className="check" key={run.id}>
          <input type="checkbox" name={`run:${run.id}`} aria-label={run.label} aria-describedby={`source-run-${run.id}`}
            checked={runs.has(run.id)} onChange={() => toggle(setRuns, runs, run.id)} />{run.label}
          <small id={`source-run-${run.id}`}>source: {run.status}, {run.included ? 'counts' : 'does not count'}</small></label>)}</div>
      </fieldset>
      <fieldset className="inset"><legend>Entrants ({entries.size}/{sourceEntries.length})</legend>
        <div className="selection-list">{sourceEntries.map(entry => <label className="check" key={entry.id}>
          <input type="checkbox" name={`entry:${entry.id}`} checked={entries.has(entry.id)} onChange={() => toggle(setEntries, entries, entry.id)} />
          {show(entry.car)} · {entry.driverLabel}{entry.codriverLabel ? ` / ${entry.codriverLabel}` : ''}
          <small>{entryListOnly ? 'Working entry list; participation unconfirmed' :
            source?.privatePreparation ? 'Private draft only' : `source: ${entry.status}`},
            {' '}{source?.startList === undefined ? 'start list unknown' :
            source.startList.includes(entry.id) ? 'on draft list' : 'not on draft list'}</small></label>)}</div>
      </fieldset>
    </div>
    {repeatedCars.size > 0 && <label className="check"><input type="checkbox" name="allowDuplicateCar" />
      I reviewed repeated car numbers as separate target entries: {[...repeatedCars].join(', ')}</label>}
    {!source?.runs.some(run => !run.retired) && <Notice kind="warning">{entryListOnly ?
      'This entry list has no stage runs. Add stages to the private programme after copying; none will be invented.' :
      'The source has no active stage runs. Add the stages before using this copy workflow.'}</Notice>}
    <Button variant="primary" disabled={ctx.busy || targetChanged || !entries.size || !runs.size && !entryListOnly}>Review pre-stage</Button>
  </FormRecovery>;
}

function PolicyEditor({ ctx }: { ctx: AppContext }) {
  const season = ctx.season;
  if (!season) return null;
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const scale = (name: string) => {
      const values = commaList(fieldText(form, name));
      return values.length ? values : null;
    };
    const overrides: Array<[string, string[]]> = [];
    const seen = new Set<string>();
    for (const line of fieldText(form, 'classScales').split(/\r?\n/).filter(value => value.trim())) {
      const separator = line.indexOf(':');
      const name = separator < 0 ? '' : line.slice(0, separator).trim();
      const key = name.replace(/\s+/g, '').toUpperCase();
      const points = separator < 0 ? [] : commaList(line.slice(separator + 1));
      if (!key || !points.length || seen.has(key)) {
        ctx.notify('Use one distinct class and points list per line, for example RS2: 15, 12, 10.', 'error');
        return;
      }
      seen.add(key);
      overrides.push([name, points]);
    }
    const classScales = Object.fromEntries(overrides);
    void ctx.propose({ type: 'policy.create', policy: {
      id: newId('policy'), seasonId: season.id,
      name: `Simple points ${1 + ctx.snapshot.state.policies.filter(policy => policy.seasonId === season.id).length}`,
      kind: 'simple-v1',
      classScale: scale('classScale'), classScales, classTail: null,
      overallScale: scale('overallScale'), overallTail: null,
      classPopulation: 'all', overallPopulation: 'all', classOnly: [], tiePolicy: 'unresolved',
      rounding: { phase: 'none' }, dnfPoints: null, excludedPoints: null, evidence: ''
    } });
  };
  return <FormRecovery ctx={ctx} formKey={`policy:${season.id}:create`} base={String(ctx.snapshot.revision)}
    label="new points profile" className="form-grid" onSubmit={submit} key={season.id}>
    <Field label="Class points" hint="First place onward, comma-separated; enter 0 for no class points.">{id =>
      <input id={id} name="classScale" placeholder="e.g. 15, 12, 10" required />}</Field>
    <Field label="Overall points" hint="First place onward, comma-separated; enter 0 for no overall points.">{id =>
      <input id={id} name="overallScale" placeholder="e.g. 10, 8, 6 or 0" required />}</Field>
    <Field className="wide" label="Different points for a class"
      hint="Optional: one line per class, for example RS2: 15, 12, 10. Other classes use the class points above.">{id =>
      <textarea id={id} name="classScales" rows={2} />}</Field>
    <p className="wide muted">Points beyond an entered scale and tied finishes are held until decided.
      Membership numbers do not determine points. Creating a profile does not change published results.</p>
    <div className="wide"><Button variant="primary" disabled={ctx.busy}>Review new points profile</Button></div>
  </FormRecovery>;
}

export default function Setup({ ctx }: { ctx: AppContext }) {
  const [eventId, setEventId] = useState('');
  useEffect(() => {
    if (ctx.programme) setEventId(ctx.programme.eventId);
  }, [ctx.programme?.id]);
  const season = ctx.season;
  const events = ctx.snapshot.state.events.filter(item => item.seasonId === season?.id);
  const event = events.find(item => item.id === eventId) || events.find(item => item.id === ctx.programme?.eventId) || events[0];
  const programme = ctx.programme?.eventId === event?.id ? ctx.programme : null;
  function createSeason(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault();
    const form = new FormData(formEvent.currentTarget), id = newId('season');
    void ctx.propose({ type: 'season.create', id, name: fieldText(form, 'name'),
      league: fieldText(form, 'league'), year: fieldText(form, 'year'),
      classSourceSeasonId: fieldText(form, 'classSourceSeasonId') }, () => ctx.openSeason(id));
  }
  function createEvent(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault();
    if (!season) return;
    const form = new FormData(formEvent.currentTarget), id = newId('event');
    void ctx.propose({ type: 'event.create', id, seasonId: season.id, name: fieldText(form, 'name'),
      date: fieldText(form, 'date'), venue: fieldText(form, 'venue') }, () => setEventId(id));
  }
  function createProgramme(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault();
    if (!event) return;
    const form = new FormData(formEvent.currentTarget), id = newId('programme');
    void ctx.propose({ type: 'programme.create', id, eventId: event.id, name: fieldText(form, 'name'),
      stageCount: Number(fieldText(form, 'stageCount')),
      roundDetails: { date: fieldText(form, 'date'), venue: fieldText(form, 'venue') } },
      () => ctx.openProgramme(id, 'timing'));
  }
  function addRun(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault();
    if (!programme) return;
    const form = new FormData(formEvent.currentTarget);
    void ctx.propose({ type: 'run.add', id: newId('run'), programmeId: programme.id,
      label: fieldText(form, 'label'), included: form.get('included') === 'on' });
  }
  return <div className="stack">
    <div className="intro"><p className="eyebrow">PREPARE BEFORE RALLY DAY</p><h1>Season & rallies</h1>
      <p>Keep dates, runs, entrants and points profiles independent. Future rules can remain unknown while you prepare.</p></div>
    <Card title="Season">
      {ctx.integrated ? <><Notice>Existing working calendars and private season plans are available here. A private plan does not create an official season or define its rules.</Notice>
      {season?.privatePreparation && !season.workingSeasonExists && <details>
        <summary>Create an empty working season for {season.year}</summary>
        <p>Copy basic NR settings as placeholders only. The calendar, results, RS rules and events remain empty.
          Results can be published, but championship points remain unavailable until configured.</p>
        <FormRecovery ctx={ctx} formKey={`season:${season.id}:materialize`} base={String(ctx.snapshot.revision)}
          label="working season setup" className="form-grid" onSubmit={event => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            void ctx.propose({ type: 'season.materialize', seasonId: season.id,
              from: Number(fieldText(form, 'from')), makeCurrent: form.get('current') === 'on',
              confirmPlaceholders: form.get('confirm') === 'on' });
          }}>
          <Field label="Copy placeholder settings from">{id => <select id={id} name="from" required defaultValue="">
            <option value="" disabled>Choose an existing season</option>
            {[...new Set(ctx.snapshot.state.seasons.filter(item => !item.privatePreparation && item.year)
              .map(item => item.year))].sort().reverse().map(year => <option key={year} value={year}>{year}</option>)}
          </select>}</Field>
          <label className="check"><input type="checkbox" name="current" /> Make this the public default season after publishing</label>
          <label className="check wide"><input type="checkbox" name="confirm" required />
            I understand these copied settings are placeholders, not approved rules.</label>
          <div className="wide"><Button disabled={ctx.busy}>Review empty working season</Button></div>
        </FormRecovery>
      </details>}
      <details><summary>Plan another season</summary>
        <FormRecovery ctx={ctx} formKey="season:create" base={String(ctx.snapshot.revision)} label="new private season"
          className="form-grid" onSubmit={createSeason}>
          <Field label="Season name">{id => <input id={id} name="name" required />}</Field>
          <Field label="Competition">{id => <select id={id} name="league" required>
            <option value="National Rally">Northern Regions Rally</option><option value="RallyeSport">RallyeSport</option></select>}</Field>
          <Field label="Year">{id => <input id={id} name="year" inputMode="numeric" pattern="[0-9]{4}" required />}</Field>
          <div className="wide"><Button disabled={ctx.busy}>Review private season</Button></div>
        </FormRecovery></details></> :
      <><SeasonEditor key={season?.id || 'none'} ctx={ctx} />
      <details><summary>Create another season</summary>
        <FormRecovery ctx={ctx} formKey="season:create" base={String(ctx.snapshot.revision)} label="new season"
          className="form-grid" onSubmit={createSeason}>
          <Field label="Season name">{id => <input id={id} name="name" required />}</Field>
          <Field label="League">{id => <input id={id} name="league" required />}</Field>
          <Field label="Year">{id => <input id={id} name="year" inputMode="numeric" maxLength={4} />}</Field>
          <Field label="Optional class labels to copy" hint="Labels are a starting point, not verified rules. No events, results or scoring policies are copied.">
            {id => <select id={id} name="classSourceSeasonId" defaultValue="">
              <option value="">Start with no class labels</option>
              {ctx.snapshot.state.seasons.map(item => <option key={item.id} value={item.id}>
                {competitionLabel(item.league)} · {item.year || 'year unknown'} · {item.name}</option>)}
            </select>}</Field>
          <div className="wide"><Button disabled={ctx.busy}>Review new season</Button></div>
        </FormRecovery></details></>}
    </Card>
    {season && <>
      <Card title="Rally schedule">
        <div className="form-grid">
          <Field label="Rally to edit">{id => <select id={id} value={event?.id || ''} onChange={e => {
            const target = e.target.value;
            setEventId(target);
            const matching = ctx.snapshot.state.programmes.find(item => item.eventId === target);
            if (matching) ctx.openProgramme(matching.id, 'setup');
          }}>
            <option value="" disabled>No rallies yet</option>
            {events.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select>}</Field>
        </div>
        {event && (!ctx.integrated || event.privatePreparation ? <EventEditor key={event.id} ctx={ctx} event={event} /> :
          <WorkingCalendarEditor key={event.id} ctx={ctx} event={event} />)}
        {ctx.integrated && event?.entryEvidence?.mode === 'nr' && <details key={`round:${event.id}`}><summary>Add a round to this rally</summary>
          <FormRecovery ctx={ctx} formKey={`round:${event.id}:create`} base={String(ctx.snapshot.revision)}
            label="new round" className="form-grid" onSubmit={submit => {
              submit.preventDefault();
              const data = new FormData(submit.currentTarget);
              void ctx.propose({ type: 'calendar.update', eventId: event.id,
                patch: { addRound: { day: fieldText(data, 'day'), date: fieldText(data, 'date') } } });
            }}>
            <Field label="Day label (optional)">{id => <input id={id} name="day" maxLength={200} />}</Field>
            <Field label="Calendar round date (optional)">{id => <input id={id} type="date" name="date" />}</Field>
            <p className="wide muted">Adds a calendar round only. Stage times, results and entry coverage stay unchanged.</p>
            <div className="wide"><Button disabled={ctx.busy}>Review new round</Button></div>
          </FormRecovery>
        </details>}
        <details><summary>Add a rally</summary><FormRecovery ctx={ctx} formKey={`event:${season.id}:create`}
          base={String(ctx.snapshot.revision)} label="new rally" className="form-grid" onSubmit={createEvent} key={season.id}>
          <Field label="Rally name">{id => <input id={id} name="name" required />}</Field>
          <Field label="Date">{id => <input id={id} name="date" type="date" />}</Field>
          <Field label="Venue">{id => <input id={id} name="venue" />}</Field>
          <div className="wide"><Button disabled={ctx.busy}>Review new rally</Button></div>
        </FormRecovery></details>
        {event && <details><summary>Add a programme to {event.name}</summary><FormRecovery ctx={ctx}
          formKey={`programme:${event.id}:create`} base={String(ctx.snapshot.revision)} label="new programme"
          className="inline-form" onSubmit={createProgramme} key={event.id}>
          <Field label="Programme name">{id => <input id={id} name="name" required />}</Field>
          <Field label="Round date" hint="Rally date is a starting point; enter YYYY-MM-DD or leave blank.">{id =>
            <input id={id} name="date" defaultValue={event.date || ''} placeholder="YYYY-MM-DD" />}</Field>
          <Field label="Round location" hint="Rally location is a starting point.">{id =>
            <input id={id} name="venue" defaultValue={event.venue || ''} />}</Field>
          <Field label="Number of stages" hint="Creates SS1 through SSN. Rename or cancel stages later without moving their times.">
            {id => <input id={id} name="stageCount" type="number" min="1" max="100" step="1" required />}</Field>
          <p className="muted">Round date and location do not change the rally or other rounds.
            Scoring policy and eligibility remain separate reviewed decisions.</p>
          <Button disabled={ctx.busy}>Review new programme</Button>
        </FormRecovery></details>}
      </Card>
      {ctx.integrated && event && !event.privatePreparation && <StartCalendarWorksheet key={event.id} ctx={ctx} event={event} />}
      {ctx.integrated && event?.entryEvidence && <EntryEvidence key={event.id} ctx={ctx} event={event} />}
      {!ctx.integrated && event?.sourceArchives?.length ? <SourceArchives ctx={ctx} event={event} /> : null}
      {!ctx.integrated && event?.sourceRosters?.length ? <RosterReviews ctx={ctx} event={event} /> : null}
      {event && <Card title={ctx.integrated ? 'Copy stages and crews into private preparation' : 'Pre-stage a complete timing sheet'}>
        <Prestage ctx={ctx} targetEvent={event} /></Card>}
      {programme && (!ctx.integrated || programme.privatePreparation) && <>
        <Card title={`Programme · ${programme.name}`}><ProgrammeSettings key={programme.id} ctx={ctx} programme={programme} /></Card>
        <Card title="Stage runs">
          <p>{ctx.integrated ? 'Reorder or rename planned stages. These private drafts contain no times or official cancellation decisions.' :
            'Reorder or rename runs without moving their times. Retiring a run hides it from timing without deleting its observations; restore the same run to recover them. Stage-scoped adjustments need review. Included neutralized runs hold totals.'}</p>
          {programme.runs.filter(run => !run.retired).map((run, index) =>
            <RunEditor key={run.id} ctx={ctx} programme={programme} run={run} index={index} />)}
          {!programme.runs.some(run => !run.retired) && <Empty>No active stage runs.</Empty>}
          {programme.runs.some(run => run.retired) && <details><summary>Retired stage runs</summary>
            {programme.runs.filter(run => run.retired).map(run => <div className="button-row" key={run.id}>
              <span>{run.label} · original stage ID {run.id} · {run.included ? 'previously counted' : 'previously excluded'}</span>
              <Button type="button" disabled={ctx.busy} onClick={() =>
                void ctx.propose({ type: 'run.restore', programmeId: programme.id, runId: run.id })}>Restore {run.label}</Button>
            </div>)}</details>}
          <FormRecovery ctx={ctx} formKey={`run:${programme.id}:create`} base={String(ctx.snapshot.revision)}
            label="new stage" className="inline-form" onSubmit={addRun} key={programme.id}>
            <Field label="New stage label">{id => <input id={id} name="label" placeholder="e.g. SS1" required />}</Field>
            <label className="check"><input type="checkbox" name="included" defaultChecked /> Included in total</label>
            <Button disabled={ctx.busy}>Review new stage</Button>
          </FormRecovery>
        </Card>
      </>}
      <Card title="Points profiles">
        {ctx.integrated ? <Notice kind="warning">Simple profiles are private drafts until applied to the working season and published.</Notice> :
          <p>Use a single points calculation across leagues. An explicitly configured zero overall component is different from an unknown rule.</p>}
        <ul className="plain-list">{ctx.snapshot.state.policies.filter(policy => policy.seasonId === season.id)
          .map(policy => <li key={policy.id}><strong>{policy.name}</strong>{policy.privatePreparation ? ' · private draft' : ''} · class {policy.classScale?.join(', ') || 'unknown'} · overall {policy.overallScale?.join(', ') || 'unknown'}
            {ctx.integrated && !season.privatePreparation && /^season:(nr|rs):\d{4}$/.test(season.id) && policy.privatePreparation &&
              policy.kind === 'simple-v1' && <Button type="button" disabled={ctx.busy}
                onClick={() => void ctx.propose({ type: 'simpleScoring.apply', seasonId: season.id, policyId: policy.id })}>
                Review points and class changes</Button>}</li>)}</ul>
        <details><summary>Create a reviewed profile version</summary><PolicyEditor ctx={ctx} /></details>
      </Card>
    </>}
  </div>;
}
