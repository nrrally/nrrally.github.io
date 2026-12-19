import { useState, type FormEvent } from 'react';
import type { AppContext, Event } from './types';
import FormRecovery from './FormRecovery';
import { Button, Card, Field, StaleFormNotice, fieldText, newId, useRecordGuard } from './ui';

type Evidence = NonNullable<Event['entryEvidence']>;
type Row = NonNullable<Evidence['list']>['entries'][number];

export default function EntryEvidence({ ctx, event }: { ctx: AppContext; event: Event }) {
  const record = event.entryEvidence;
  const guard = useRecordGuard(record);
  if (!record || !event.sourceId) return null;
  return <Card title="Official entry evidence">
    {guard.stale && <StaleFormNotice label="entry evidence" reload={guard.reload} />}
    <EvidenceForm key={`${guard.base}:${guard.formKey}`} ctx={ctx} record={record}
      eventId={event.id} sourceId={event.sourceId} locked={guard.stale}
      onSaved={snapshot => guard.accept(snapshot.state.events.find(item => item.id === event.id)?.entryEvidence)} />
  </Card>;
}

function EvidenceForm({ ctx, record, eventId, sourceId, locked, onSaved }: {
  ctx: AppContext; record: Evidence; eventId: string; sourceId: string; locked: boolean;
  onSaved: Parameters<AppContext['propose']>[1];
}) {
  const { mode, list, rounds } = record;
  const nr = mode === 'nr';
  const [rows, setRows] = useState(() => (list?.entries || []).map((value, i) => ({ key: `saved-${i}`, value })));
  const people = ctx.snapshot.state.people.filter(person => person.sourceId && !person.mergedInto);
  const sourceFields = nr ? [['file', 'Source title'], ['date', 'Source date'], ['url', 'Public source URL'], ['locator', 'Coverage and exclusions']] :
    [['title', 'Source title'], ['date', 'Source date'], ['url', 'Public source URL (optional)']];
  const send = (entryEvidence: Evidence['list']) =>
    void ctx.propose({ type: 'calendar.update', eventId, patch: { entryEvidence } }, onSaved);
  const scope = (form: FormData, name: string) => rounds.filter(round => form.getAll(name).includes(round.id)).map(round => round.id);
  const classText = (value: string) => value.replace(/\s+/g, '').toUpperCase();
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const entries = rows.map(({ key }): Row => {
      const read = (field: string) => fieldText(form, `${key}:${field}`).trim();
      const common = { car: read('car'), vehicle: read('vehicle') };
      return nr ? { ...common, driver: read('driver'), codriver: read('codriver'),
        class: classText(read('class')), status: read('status'), statusEvidence: read('statusEvidence'),
        participationEvidence: read('participationEvidence'), locator: read('locator'), roundIds: scope(form, `${key}:rounds`) } :
        { ...common, driverId: read('driverId'), codriverId: read('codriverId'), enteredClass: classText(read('enteredClass')) };
    });
    const source = Object.fromEntries(sourceFields.map(([name]) => [name, fieldText(form, name).trim()]));
    send({ eventId: sourceId, complete: form.has('complete'), source, entries,
      ...(nr ? { roundIds: scope(form, 'coverage') } : {}) });
  }
  const checks = (name: string, selected: string[] = []) => rounds.map(round =>
    <label key={round.id} className="check"><input type="checkbox" name={name} value={round.id}
      defaultChecked={selected.includes(round.id)} /> {round.label}</label>);
  return <details>
    <summary>{list ? `Edit entry evidence (${list.entries.length} crews)` : 'Record official entries'}</summary>
    <p className="muted">Public sporting evidence only, not a start or a points decision.
      {nr ? ' Select only rounds the source explicitly covers; leave them unchecked for event-only evidence.' : ' RS evidence is independent of NR entries.'}
      {' '}Add new competitors in People &amp; vehicles first.</p>
    <FormRecovery ctx={ctx} formKey={`entry-evidence:${eventId}`} base={JSON.stringify(record)}
      label="official entry inputs" className="stack" locked={locked} onSubmit={submit}
      watch={rows.map(row => row.key).join(':')}>
      <div className="form-grid">{sourceFields.map(([name, label]) => <Field label={label} key={name}>{id =>
        <input id={id} name={name} defaultValue={list?.source[name]} type={name === 'date' ? 'date' : name === 'url' ? 'url' : 'text'}
          required={name !== 'url' || nr} />}</Field>)}
      <label className="check"><input type="checkbox" name="complete" defaultChecked={list?.complete} /> Complete as of source date</label></div>
      {rounds.length > 0 && <fieldset><legend>Source round coverage</legend>{checks('coverage', list?.roundIds)}</fieldset>}
      {rows.map(({ key, value }, i) => {
        const text = (name: string, label: string, required = false) => <Field label={label}>{id =>
          <input id={id} name={`${key}:${name}`} defaultValue={value[name]} required={required} />}</Field>;
        const seat = (name: string, label: string, required = false) => <Field label={label}>{id =>
          <select id={id} name={`${key}:${name}`} defaultValue={value[name] || ''} required={required}>
            <option value="">Not supplied</option>{people.map(person =>
              <option key={person.id} value={person.sourceId}>{person.name}</option>)}
          </select>}</Field>;
        return <fieldset key={key}><legend>Crew {i + 1}</legend>
          <div className="form-grid">
            {text('car', 'Car number', nr)}
            {nr ? text('driver', 'Driver as printed', true) : seat('driverId', 'Driver', true)}
            {nr ? text('codriver', 'Co-driver as printed') : seat('codriverId', 'Co-driver')}
            {text(nr ? 'class' : 'enteredClass', 'Entered class (not scoring)', nr)}
            {text('vehicle', 'Vehicle')}
            {nr && <><Field label="Entry status">{id => <select id={id} name={`${key}:status`} defaultValue={value.status || 'entered'}>
              <option value="entered">Entered (start unknown)</option><option value="DNS">Official DNS</option>
              <option value="withdrawn">Official withdrawal</option>
            </select>}</Field>
            {text('statusEvidence', 'Official status evidence (required for DNS or withdrawal)')}
            {text('participationEvidence', 'NR participation and day evidence', true)}
            {text('locator', 'Entry row locator', true)}</>}
          </div>
          {nr && rounds.length > 0 && <fieldset><legend>Crew round coverage</legend>
            {checks(`${key}:rounds`, Array.isArray(value.roundIds) ? value.roundIds : [])}</fieldset>}
          <Button type="button" disabled={locked || ctx.busy} onClick={() => setRows(current => current.filter(row => row.key !== key))}>Remove crew {i + 1}</Button>
        </fieldset>;
      })}
      <div className="button-row">
        <Button type="button" disabled={locked || ctx.busy || rows.length >= (nr ? 10000 : 1000)}
          onClick={() => setRows(current => [...current, { key: newId('row'), value: {} }])}>Add crew</Button>
        <Button disabled={locked || ctx.busy}>Review entry evidence</Button>
        {list && <Button type="button" disabled={locked || ctx.busy} onClick={() => {
          if (window.confirm('Review removing this rally’s official entry evidence? The website is unchanged until publication.')) send(null);
        }}>Review removing entry list</Button>}
      </div>
    </FormRecovery>
  </details>;
}
