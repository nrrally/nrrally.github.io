import { useState, type FormEvent } from 'react';
import type { AppContext, LocalState, Person } from './types';
import { Button, Card, Field, Notice, newId, show } from './ui';
import FormRecovery from './FormRecovery';
import { competition } from './competition';

function suggest(state: LocalState, programmeId: string, driver: Person) {
  const target = state.programmes.find(item => item.id === programmeId);
  const season = state.seasons.find(item => item.id === target?.seasonId);
  const mode = competition(season?.league || '');
  const defaults = mode ? driver.adminDetails?.defaults?.[mode] : undefined;
  const candidates = mode ? state.entries.filter(entry => {
    const programme = state.programmes.find(item => item.id === entry.programmeId);
    return entry.driverId === driver.id && entry.programmeId !== programmeId &&
      ['classified', 'DNF', 'DSQ', 'TEST'].includes(entry.status) &&
      competition(state.seasons.find(item => item.id === programme?.seasonId)?.league || '') === mode;
  }) : [];
  const dated = candidates.map(entry => {
    const programme = state.programmes.find(item => item.id === entry.programmeId);
    const date = programme?.date ?? state.events.find(item => item.id === programme?.eventId)?.date ?? '';
    const parsed = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00Z`) : null;
    return { entry, date: parsed && Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date ? date : '' };
  });
  const lastDate = dated.every(item => item.date) ? dated.map(item => item.date).sort().at(-1) : null;
  const last = lastDate ? dated.filter(item => item.date === lastDate).map(item => item.entry) : candidates;
  const unique = (field: 'car' | 'vehicleId' | 'vehicleLabel' | 'className') => {
    const values = new Set(last.map(entry => entry[field] || ''));
    return values.size === 1 ? [...values][0] : '';
  };
  const car = defaults?.car || unique('car');
  const configuredVehicle = Boolean(defaults?.vehicleId || defaults?.vehicleLabel);
  const vehicleId = configuredVehicle ? defaults?.vehicleId || '' : unique('vehicleId');
  const vehicleLabel = (configuredVehicle ? defaults?.vehicleLabel : unique('vehicleLabel')) || (vehicleId ?
    state.vehicles.find(vehicle => vehicle.id === vehicleId)?.name || '' : unique('vehicleLabel'));
  const previousClass = unique('className');
  return { car, vehicleId, vehicleLabel, className: season?.classes.includes(previousClass) ? previousClass : '',
    ambiguous: last.length > 1 && (['car', 'vehicleId', 'vehicleLabel', 'className'] as const).some(field =>
      new Set(last.map(entry => entry[field] || '')).size > 1) };
}

export default function CompetitorEntry({ ctx }: { ctx: AppContext }) {
  const programme = ctx.programme;
  const [driverQuery, setDriverQuery] = useState(''), [codriverQuery, setCodriverQuery] = useState('');
  const [driverId, setDriverId] = useState(''), [codriverId, setCodriverId] = useState('');
  const [car, setCar] = useState(''), [vehicleId, setVehicleId] = useState(''), [vehicleLabel, setVehicleLabel] = useState('');
  const [className, setClassName] = useState(''), [openedRevision, setOpenedRevision] = useState(ctx.snapshot.revision);
  const [formVersion, setFormVersion] = useState(0);
  const state = ctx.snapshot.state;
  const people = state.people.filter(person => !person.mergedInto);
  const driver = people.find(person => person.id === driverId), codriver = people.find(person => person.id === codriverId);
  if (!programme || programme.linkedTiming) return null;
  const programmeId = programme.id;
  const stale = openedRevision !== ctx.snapshot.revision;
  function chooseDriver(value: string) {
    setDriverId(value);
    const person = people.find(item => item.id === value);
    const values = person ? suggest(state, programmeId, person) : null;
    setCar(values?.car || ''); setVehicleId(values?.vehicleId || '');
    setVehicleLabel(values?.vehicleLabel || ''); setClassName(values?.className || '');
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!driver || stale) return;
    void ctx.propose({ type: 'entries.add', programmeId, entries: [{
      id: newId('entry'), driverId: driver.id, driverLabel: driver.name,
      codriverId: codriver?.id || null, codriverLabel: codriver?.name || '', car, className,
      vehicleId: vehicleId || null, vehicleLabel
    }] }, snapshot => {
      setOpenedRevision(snapshot.revision); setDriverId(''); setCodriverId('');
      setCar(''); setVehicleId(''); setVehicleLabel(''); setClassName('');
      setDriverQuery(''); setCodriverQuery(''); setFormVersion(value => value + 1);
    });
  }
  const options = (query: string, selected: string) => people.filter(person => person.id === selected ||
    `${person.name} ${person.aliases.join(' ')}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  return <Card title="Add competitors by name">
    <p>Select the crew; available car and vehicle details are filled from this competition's defaults or unambiguous previous entries.
      Overrides affect this round only. {ctx.integrated ? 'This remains private preparation without timing or results.' :
        `Your ${programme.runs.filter(run => !run.retired).length} stage columns are ready.`}</p>
    {stale && <Notice kind="warning">The draft changed. Preserve unfinished values, then
      {' '}<Button type="button" onClick={() => setOpenedRevision(ctx.snapshot.revision)}>Use the current revision</Button>.
      Recheck the selected competitors and prefills before saving.</Notice>}
    <FormRecovery ctx={ctx} formKey={`entries:${programme.id}:search`} base={String(openedRevision)}
      label="searched crew" className="form-grid" onSubmit={submit} locked={stale} key={formVersion}
      onRestore={fields => {
        const value = (name: string) => fields.find(field => field.name === name)?.value || '';
        setDriverQuery(value('driverQuery')); setCodriverQuery(value('codriverQuery'));
        setDriverId(value('driverId')); setCodriverId(value('codriverId'));
        setCar(value('car')); setVehicleId(value('vehicleId')); setVehicleLabel(value('vehicleLabel')); setClassName(value('className'));
      }}>
      <Field label="Search driver">{id => <input id={id} name="driverQuery" value={driverQuery}
        onChange={event => setDriverQuery(event.target.value)} placeholder="Name or alias" />}</Field>
      <Field label="Select driver">{id => <select id={id} name="driverId" value={driverId} required
        onChange={event => chooseDriver(event.target.value)}>
        <option value="">Choose a known driver</option>
        {options(driverQuery, driverId).map(person => <option key={person.id} value={person.id}>
          {person.name} · {person.id}</option>)}</select>}</Field>
      <Field label="Search co-driver">{id => <input id={id} name="codriverQuery" value={codriverQuery}
        onChange={event => setCodriverQuery(event.target.value)} placeholder="Name or alias" />}</Field>
      <Field label="Select co-driver">{id => <select id={id} name="codriverId" value={codriverId}
        onChange={event => setCodriverId(event.target.value)}>
        <option value="">No co-driver selected</option>
        {options(codriverQuery, codriverId).map(person => <option key={person.id} value={person.id}>
          {person.name} · {person.id}</option>)}</select>}</Field>
      {!ctx.integrated && [driver, codriver].filter((person): person is Person => Boolean(person)).map(person =>
        <p className="wide muted" key={person.id}>{person.name} · Private MSA: {show(person.adminDetails?.msaNumber)}
          {' · '}Private RS: {show(person.adminDetails?.rsNumber)}. Read from competitor info; not copied to results.</p>)}
      {driver && suggest(state, programme.id, driver).ambiguous && <Notice kind="warning">
        Previous entries are ambiguous; conflicting fields were left blank. Choose the round details explicitly.</Notice>}
      <Field label="Round car number">{id => <input id={id} name="car" value={car}
        onChange={event => setCar(event.target.value)} />}</Field>
      <Field label="Round vehicle">{id => <input id={id} name="vehicleLabel" value={vehicleLabel}
        onChange={event => { setVehicleLabel(event.target.value); setVehicleId(''); }} />}</Field>
      <Field label="Round vehicle identity">{id => <select id={id} name="vehicleId" value={vehicleId}
        onChange={event => { setVehicleId(event.target.value);
          setVehicleLabel(state.vehicles.find(vehicle => vehicle.id === event.target.value)?.name || ''); }}>
        <option value="">Not selected</option>
        {state.vehicles.map(vehicle => <option key={vehicle.id} value={vehicle.id}>{vehicle.name}</option>)}
      </select>}</Field>
      <Field label="Round entered class" hint="A previous class is a starting point, not current eligibility.">{id =>
        <input id={id} name="className" value={className} onChange={event => setClassName(event.target.value)} />}</Field>
      <p className="wide muted">{ctx.integrated ? 'A draft crew does not establish eligibility or a start.' :
        'Class and eligibility remain reviewable in entry details. Unknown values hold awards, not time entry.'}
        {' '}Missing competitor details are never guessed.</p>
      <div className="wide"><Button disabled={ctx.busy || stale || !driver}>Review adding this crew</Button></div>
    </FormRecovery>
  </Card>;
}
