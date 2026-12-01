import { useState, type ChangeEvent, type FormEvent } from 'react';
import type { AppContext, Person, Vehicle } from './types';
import { Button, Card, Empty, Field, Notice, StaleFormNotice, commaList, fieldText, newId, useRecordGuard } from './ui';
import FormRecovery from './FormRecovery';

function PersonEditor({ ctx, person }: { ctx: AppContext; person: Person }) {
  const [photo, setPhoto] = useState<string | null>(null);
  const guard = useRecordGuard(person);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void ctx.propose({ type: 'person.update', personId: person.id, patch: {
      name: fieldText(form, 'name'), aliases: commaList(fieldText(form, 'aliases')), bio: fieldText(form, 'bio')
    } }, snapshot => guard.accept(snapshot.state.people.find(item => item.id === person.id) || person));
  }
  function saveAdminDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const defaults = Object.fromEntries((['NR', 'RS'] as const).map(mode => [mode, {
      car: fieldText(form, `${mode}Car`), vehicleId: fieldText(form, `${mode}VehicleId`) || null,
      vehicleLabel: fieldText(form, `${mode}VehicleLabel`)
    }]));
    void ctx.propose({ type: 'person.adminDetails', personId: person.id, details: {
      msaNumber: fieldText(form, 'msaNumber'), rsNumber: fieldText(form, 'rsNumber'), defaults
    } }, snapshot => guard.accept(snapshot.state.people.find(item => item.id === person.id) || person));
  }
  function selectPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 256 * 1024 || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      ctx.notify('Choose a PNG, JPEG or WebP no larger than 256 KiB.', 'error');
      event.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        ctx.notify('The selected photo could not be read.', 'error');
        return;
      }
      setPhoto(reader.result);
    };
    reader.onerror = () => ctx.notify('The selected photo could not be read.', 'error');
    reader.readAsDataURL(file);
  }
  return <div className="stack">
    {person.mergedInto && <Notice kind="warning">This identity was merged into another record. Source names remain preserved.</Notice>}
    {guard.stale && <StaleFormNotice label="person" reload={guard.reload} />}
    <FormRecovery ctx={ctx} formKey={`person:${person.id}:edit`} base={guard.base} label="person inputs"
      locked={guard.stale} className="form-grid" onSubmit={submit} key={`${person.id}:${guard.formKey}`}>
      <Field label="Display name">{id => <input id={id} name="name" defaultValue={person.name} required />}</Field>
      <Field label="Known aliases" hint="Comma-separated. Existing source labels are not rewritten.">{id =>
        <input id={id} name="aliases" defaultValue={person.aliases.join(', ')} />}</Field>
      <Field className="wide" label="Biography">{id => <textarea id={id} name="bio" defaultValue={person.bio || ''} rows={3} />}</Field>
      <div className="wide"><Button disabled={ctx.busy || guard.stale || Boolean(person.mergedInto)}>Review person changes</Button></div>
    </FormRecovery>
    <details><summary>Private numbers and entry defaults</summary>
      <p className="muted">Local admin-only information. Blank means unavailable; membership numbers do not determine eligibility.
        Defaults apply to new entries only, never existing rounds.</p>
      <FormRecovery ctx={ctx} formKey={`person:${person.id}:admin`} base={guard.base} label="private competitor details"
        locked={guard.stale} className="form-grid" onSubmit={saveAdminDetails} key={`admin:${person.id}:${guard.formKey}`}>
        <Field label="Private MSA number">{id => <input id={id} name="msaNumber" inputMode="numeric"
          pattern="[0-9]*" maxLength={30} defaultValue={person.adminDetails?.msaNumber || ''} />}</Field>
        <Field label="Private RS number">{id => <input id={id} name="rsNumber" inputMode="numeric"
          pattern="[0-9]*" maxLength={30} defaultValue={person.adminDetails?.rsNumber || ''} />}</Field>
        {(['NR', 'RS'] as const).map(mode => <fieldset className="wide inset" key={mode}>
          <legend>{mode} new-entry defaults</legend>
          <div className="form-grid">
            <Field label={`${mode} default car number`}>{id => <input id={id} name={`${mode}Car`}
              defaultValue={person.adminDetails?.defaults?.[mode]?.car || ''} />}</Field>
            <Field label={`${mode} default vehicle identity`}>{id => <select id={id} name={`${mode}VehicleId`}
              defaultValue={person.adminDetails?.defaults?.[mode]?.vehicleId || ''}>
              <option value="">No vehicle identity selected</option>
              {ctx.snapshot.state.vehicles.map(vehicle => <option key={vehicle.id} value={vehicle.id}>{vehicle.name}</option>)}
            </select>}</Field>
            <Field label={`${mode} default vehicle label`}>{id => <input id={id} name={`${mode}VehicleLabel`}
              defaultValue={person.adminDetails?.defaults?.[mode]?.vehicleLabel || ''} />}</Field>
          </div>
        </fieldset>)}
        <div className="wide"><Button disabled={ctx.busy || guard.stale || Boolean(person.mergedInto)}>
          Review private details and defaults</Button></div>
      </FormRecovery>
    </details>
    {person.archivedProfile && <details><summary>Original imported public profile</summary>
      <p className="muted">Read-only historical evidence; source URLs are text and are not fetched.</p>
      <pre className="source-evidence">{JSON.stringify(person.archivedProfile, null, 2)}</pre>
    </details>}
    <div className="photo-panel">
      {(photo || person.photoDataUrl) && <img className="person-photo" src={photo || person.photoDataUrl || ''} alt={`Local photo for ${person.name}`} />}
      <div><label className="field"><span>Local photo (PNG, JPEG or WebP, max 256 KiB)</span>
        <input type="file" accept="image/png,image/jpeg,image/webp" onChange={selectPhoto}
          disabled={ctx.busy || guard.stale || Boolean(person.mergedInto)} /></label>
        <p className="muted">The original image and any embedded metadata remain in local drafts and backups; nothing is uploaded.</p>
        <div className="button-row">
          <Button disabled={!photo || ctx.busy || guard.stale || Boolean(person.mergedInto)} onClick={() => void ctx.propose({
            type: 'person.photo', personId: person.id, dataUrl: photo
          }, snapshot => {
            setPhoto(null);
            guard.accept(snapshot.state.people.find(item => item.id === person.id) || person);
          })}>Review photo</Button>
          {person.photoDataUrl && <Button disabled={ctx.busy || guard.stale || Boolean(person.mergedInto)} onClick={() => void ctx.propose({
            type: 'person.photo', personId: person.id, dataUrl: null
          }, snapshot => guard.accept(snapshot.state.people.find(item => item.id === person.id) || person))}>Remove local photo</Button>}
        </div>
      </div>
    </div>
  </div>;
}

function VehicleEditor({ ctx, vehicle }: { ctx: AppContext; vehicle: Vehicle }) {
  const guard = useRecordGuard(vehicle);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void ctx.propose({ type: 'vehicle.update', vehicleId: vehicle.id, patch: {
      name: fieldText(form, 'name'), notes: fieldText(form, 'notes')
    } }, snapshot => guard.accept(snapshot.state.vehicles.find(item => item.id === vehicle.id) || vehicle));
  }
  return <>{guard.stale && <StaleFormNotice label="vehicle" reload={guard.reload} />}
  <FormRecovery ctx={ctx} formKey={`vehicle:${vehicle.id}:edit`} base={guard.base} label="vehicle inputs"
    locked={guard.stale} className="form-grid" onSubmit={submit} key={`${vehicle.id}:${guard.formKey}`}>
    <Field label="Vehicle">{id => <input id={id} name="name" defaultValue={vehicle.name} required />}</Field>
    <Field label="Notes">{id => <input id={id} name="notes" defaultValue={vehicle.notes || ''} />}</Field>
    <div className="wide"><Button disabled={ctx.busy || guard.stale}>Review vehicle changes</Button></div>
  </FormRecovery></>;
}

export function VehicleDirectory({ ctx }: { ctx: AppContext }) {
  const vehicles = ctx.snapshot.state.vehicles;
  const [vehicleId, setVehicleId] = useState('');
  const vehicle = vehicles.find(item => item.id === vehicleId) || vehicles[0];
  function addVehicle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget), id = newId('vehicle');
    void ctx.propose({ type: 'vehicle.create', id, name: fieldText(form, 'name'), notes: fieldText(form, 'notes') },
      () => setVehicleId(id));
  }
  return <Card title="Vehicles">
    <p className="muted">{ctx.integrated ? 'This private list helps prepare new entries. Saving a vehicle does not change previous entry or result labels.' :
      'A vehicle is a stable record; a printed historical label is evidence, not an automatic identity match.'}</p>
    {vehicle && <>
      <Field label="Vehicle to edit">{id => <select id={id} value={vehicle.id} onChange={event => setVehicleId(event.target.value)}>
        {vehicles.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select>}</Field>
      <VehicleEditor key={vehicle.id} ctx={ctx} vehicle={vehicle} />
    </>}
    {!vehicle && <Empty>No named vehicle records yet.</Empty>}
    <details><summary>Add a vehicle</summary><FormRecovery ctx={ctx} formKey="vehicle:create"
      base={String(ctx.snapshot.revision)} label="new vehicle" className="form-grid" onSubmit={addVehicle}>
      <Field label="Vehicle name">{id => <input id={id} name="name" required maxLength={300} />}</Field>
      <Field label="Notes">{id => <input id={id} name="notes" maxLength={2000} />}</Field>
      <div className="wide"><Button disabled={ctx.busy}>Review new vehicle</Button></div>
    </FormRecovery></details>
  </Card>;
}

export default function People({ ctx }: { ctx: AppContext }) {
  const people = ctx.snapshot.state.people;
  const [query, setQuery] = useState('');
  const [personId, setPersonId] = useState('');
  const [mergeSourceId, setMergeSourceId] = useState('');
  const person = people.find(item => item.id === personId) || people[0];
  const matches = people.filter(item => `${item.name} ${item.aliases.join(' ')}`.toLowerCase().includes(query.toLowerCase()));
  function addPerson(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget), id = newId('person');
    void ctx.propose({ type: 'person.create', id, name: fieldText(form, 'name'),
      aliases: commaList(fieldText(form, 'aliases')), bio: fieldText(form, 'bio') }, () => setPersonId(id));
  }
  function merge(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!person || mergeSourceId !== person.id) return;
    const form = new FormData(event.currentTarget);
    void ctx.propose({ type: 'person.merge', sourcePersonId: person.id,
      targetPersonId: fieldText(form, 'target'), reason: fieldText(form, 'reason'),
      confirmConflicts: form.get('confirmConflicts') === 'on' });
  }
  return <div className="stack">
    <div className="intro"><p className="eyebrow">STABLE IDENTITIES</p><h1>People & vehicles</h1>
      <p>Correct one record once. Historical printed names and car labels remain as source evidence.</p></div>
    <Card title="People">
      <div className="form-grid">
        <Field label="Find a person">{id => <input id={id} value={query} onChange={event => setQuery(event.target.value)} placeholder="Name or alias" />}</Field>
        <Field label="Person to edit">{id => <select id={id} value={person?.id || ''} onChange={event => setPersonId(event.target.value)}>
          <option value="" disabled>No people yet</option>
          {person && !matches.some(item => item.id === person.id) && <option value={person.id}>{person.name}</option>}
          {matches.map(item => <option key={item.id} value={item.id}>{item.name}{item.mergedInto ? ' (merged)' : ''}</option>)}</select>}</Field>
      </div>
      {person ? <PersonEditor key={person.id} ctx={ctx} person={person} /> : <Empty>No people yet.</Empty>}
      {person && !person.mergedInto && <details onToggle={event => {
        if (event.currentTarget.open && !mergeSourceId) setMergeSourceId(person.id);
      }}><summary>Merge a reviewed duplicate identity</summary>
        <Notice kind="warning">This changes identity links and recalculates affected standings. Conflicting entries in the same programme are held for review.</Notice>
        {mergeSourceId && mergeSourceId !== person.id && <Notice kind="warning">
          The selected source person changed. Your unfinished merge inputs are still shown.
          {' '}<Button type="button" onClick={() => setMergeSourceId(person.id)}>Use this person</Button>
        </Notice>}
        <FormRecovery ctx={ctx} formKey={`person:${person.id}:merge`} base={String(ctx.snapshot.revision)}
          label="identity merge" locked={mergeSourceId !== person.id} className="form-grid" onSubmit={merge}>
          <Field label={`Merge ${person.name} into`}>{id => <select id={id} name="target" defaultValue="" required>
            <option value="" disabled>Choose the surviving identity</option>
            {people.filter(item => item.id !== person.id && !item.mergedInto)
              .map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select>}</Field>
          <Field label="Why these are the same person">{id => <input id={id} name="reason" required />}</Field>
          <label className="check wide"><input type="checkbox" name="confirmConflicts" />
            I reviewed any same-programme role and class credit conflicts; affected standings will be held.</label>
          <div className="wide"><Button disabled={ctx.busy || mergeSourceId !== person.id}>Review identity merge</Button></div>
        </FormRecovery></details>}
      <details><summary>Add a person</summary>
        <FormRecovery ctx={ctx} formKey="person:create" base={String(ctx.snapshot.revision)}
          label="new person" className="form-grid" onSubmit={addPerson}>
          <Field label="Name">{id => <input id={id} name="name" required />}</Field>
          <Field label="Aliases">{id => <input id={id} name="aliases" />}</Field>
          <Field className="wide" label="Biography">{id => <textarea id={id} name="bio" rows={2} />}</Field>
          <div className="wide"><Button disabled={ctx.busy}>Review new person</Button></div>
        </FormRecovery></details>
    </Card>
    <VehicleDirectory ctx={ctx} />
    <Notice>Private numbers can be recorded locally; the sanitized 2026 archive contains none. Production membership import,
      licences, role permissions and user accounts are not implemented here. Keep drafts and backups private.</Notice>
  </div>;
}
