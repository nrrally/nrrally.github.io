import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import * as api from './api';
import type { AppContext, Command, Entry, Operation, Person, Preview, Result, SaveIntent, Snapshot, Standing } from './types';
import { Button, Card, Empty, Field, Notice, StaleFormNotice, fieldText, newId, show, useRecordGuard } from './ui';
import FormRecovery from './FormRecovery';
import Setup from './Setup';
import People, { VehicleDirectory } from './People';
import Timing, { SavedEntryDetails } from './Timing';
import Results from './Results';
import Recovery from './Recovery';
import LinkedRounds from './LinkedRounds';
import Publication from './Publication';
import PdfExports from './PdfExports';
import AdminGuide from './AdminGuide';
import type { PublicationActions } from '../server/browser-admin.cjs';
import { competition, competitionLabel } from './competition';
import type { FictionalDraftAccess } from './SyntheticDraftBackup';

const pages = [
  ['overview', 'Overview'], ['setup', 'Season & rallies'], ['people', 'People & vehicles'],
  ['timing', 'Entries & timing'], ['results', 'Results & standings'], ['recovery', 'Content & recovery']
] as const;

interface Pending {
  operation: Operation;
  preview: Preview | null;
  backup?: unknown;
  onSaved?: (snapshot: Snapshot) => void | Promise<void>;
  pinned: boolean;
  recovered?: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function reviewText(value: unknown): string {
  if (value === undefined) return 'Not set';
  if (value === null) return 'Unknown / blank';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'string') {
    if (value.startsWith('data:image/')) return `[Local image, ${value.length} encoded characters]`;
    return value || 'Blank';
  }
  if (typeof value === 'number') return String(value);
  const serialized = JSON.stringify(value, (key, item: unknown) =>
    typeof item === 'string' && (item.startsWith('data:image/') || key === 'b64') ?
      `[Local image, ${item.length} encoded characters]` : item, 2);
  return serialized === undefined ? String(value) : serialized;
}

function fieldLabel(value: string): string {
  const spaced = value.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/\bId$/, 'ID');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function resultText(row: Result | null): string {
  if (!row) return 'Not present';
  return `Total ${show(row.total)} · overall ${show(row.overallRank)} · class ${show(row.classRank)} · ` +
    `driver ${show(row.points.driver.total)} · co-driver ${show(row.points.codriver.total)}`;
}

function BiographyEditor({ ctx, person }: { ctx: AppContext; person: Person }) {
  const guard = useRecordGuard(person);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void ctx.propose({ type: 'person.update', personId: person.id,
      patch: { bio: fieldText(new FormData(event.currentTarget), 'bio') } },
    snapshot => guard.accept(snapshot.state.people.find(item => item.id === person.id) || person));
  }
  return <section>
    <h3>Biography · {person.name}</h3>
    <p className="muted">Only publish information the competitor is happy to share.</p>
    {guard.stale && <StaleFormNotice label="profile" reload={guard.reload} />}
    <FormRecovery key={`${person.id}:${guard.formKey}`} ctx={ctx} formKey={`person:${person.id}:biography`}
      base={guard.base} label="biography" locked={guard.stale} onSubmit={submit}>
      <Field label="Biography">{id => <textarea id={id} name="bio" defaultValue={person.bio || ''}
        maxLength={700} rows={4} />}</Field>
      <Button disabled={ctx.busy || guard.stale}>Review biography</Button>
    </FormRecovery>
  </section>;
}

function CompetitorPhotoEditor({ ctx, person, openBackups }: {
  ctx: AppContext; person: Person; openBackups: () => void;
}) {
  const [photo, setPhoto] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const sequence = useRef(0);
  const guard = useRecordGuard(person);
  const existing = typeof person.archivedProfile?.photo === 'string' ? person.archivedProfile.photo : '';
  function selectPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0], selection = ++sequence.current;
    setPhoto(null);
    if (!file) { setLoading(false); return; }
    if (file.size > 20 * 1024 * 1024 || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setLoading(false);
      ctx.notify('Choose a PNG, JPEG or WebP no larger than 20 MiB.', 'error');
      event.target.value = '';
      return;
    }
    setLoading(true);
    const url = URL.createObjectURL(file), image = new Image();
    image.onload = () => {
      try {
        if (selection !== sequence.current) return;
        const scale = Math.min(1, 640 / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const context = canvas.getContext('2d');
        if (!context) throw new Error('The image could not be converted.');
        context.fillStyle = '#fff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const jpeg = canvas.toDataURL('image/jpeg', 0.86);
        if (!jpeg.startsWith('data:image/jpeg;base64,') || (jpeg.length - 23) * 0.75 > 256 * 1024)
          throw new Error('The converted photo exceeds 256 KiB. Choose a smaller image.');
        setPhoto(jpeg.slice('data:image/jpeg;base64,'.length));
      } catch (error) {
        ctx.notify(error instanceof Error ? error.message : 'The image could not be converted.', 'error');
      } finally {
        URL.revokeObjectURL(url);
        if (selection === sequence.current) setLoading(false);
      }
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      if (selection === sequence.current) {
        setLoading(false);
        ctx.notify('The image could not be read.', 'error');
      }
    };
    image.src = url;
  }
  function review(b64: string | null) {
    void ctx.propose({ type: 'person.photo', personId: person.id, b64 }, snapshot => {
      setPhoto(null);
      guard.accept(snapshot.state.people.find(item => item.id === person.id) || person);
    });
  }
  return <section>
    <h3>Photo · {person.name}</h3>
    <p className="muted">Use a photo you have permission to publish. It is resized to 640 pixels and converted to JPEG.
      Before staging a replacement or removal, download a protected backup.
      History cannot restore earlier image bytes, and a backup downloaded after staging contains the staged changes.</p>
    <Button type="button" disabled={ctx.busy} onClick={openBackups}>Open backups</Button>
    {guard.stale && <StaleFormNotice label="profile photo" reload={guard.reload} />}
    <Field label="Choose a photo">{id => <input id={id} type="file" accept="image/png,image/jpeg,image/webp"
      disabled={ctx.busy || guard.stale} onChange={selectPhoto} />}</Field>
    {photo && <img className="person-photo" src={`data:image/jpeg;base64,${photo}`} alt="Selected photo" />}
    <div className="button-row">
      <Button type="button" disabled={!photo || loading || ctx.busy || guard.stale}
        onClick={() => review(photo)}>Review photo</Button>
      {existing && <Button type="button" disabled={loading || ctx.busy || guard.stale}
        onClick={() => review(null)}>Review photo removal</Button>}
    </div>
  </section>;
}

function NewCompetitor({ ctx }: { ctx: AppContext }) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget, values = new FormData(form);
    void ctx.propose({ type: 'person.create', name: fieldText(values, 'name'),
      bio: fieldText(values, 'bio') }, () => form.reset());
  }
  return <details><summary>Add a competitor</summary>
    <p className="muted">Search the directory first. Names already present in classifications need identity review in the existing admin.</p>
    <FormRecovery ctx={ctx} formKey="person:create-integrated" base={String(ctx.snapshot.revision)}
      label="new competitor" className="form-grid" onSubmit={submit}>
      <Field label="Competitor name">{id => <input id={id} name="name" maxLength={200} required />}</Field>
      <Field className="wide" label="Biography">{id => <textarea id={id} name="bio" maxLength={700} rows={3} />}</Field>
      <div className="wide"><Button disabled={ctx.busy}>Review new competitor</Button></div>
    </FormRecovery>
  </details>;
}

function CompetitorNumbersEditor({ ctx, person }: { ctx: AppContext; person: Person }) {
  const guard = useRecordGuard(person);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const rsNumbers = fieldText(form, 'rsNumbers').split('\n').map(value => value.trim()).filter(Boolean);
    void ctx.propose({ type: 'person.numbers', personId: person.id,
      msaNumber: fieldText(form, 'msaNumber'), rsNumbers },
    snapshot => guard.accept(snapshot.state.people.find(item => item.id === person.id) || person));
  }
  return <section>
    <h3>Private numbers · {person.name}</h3>
    <p className="muted">Admin-only information. Numbers do not determine scoring. Leading zeroes are preserved.</p>
    {person.privateNumbersIssue && <Notice kind="warning">{person.privateNumbersIssue} Review it in the existing admin.</Notice>}
    {guard.stale && <StaleFormNotice label="private numbers" reload={guard.reload} />}
    {!person.privateNumbersIssue &&
    <FormRecovery key={`${person.id}:${guard.formKey}`} ctx={ctx} formKey={`person:${person.id}:numbers`}
      base={guard.base} label="private competitor numbers" locked={guard.stale} onSubmit={submit}>
      <Field label="MSA number">{id => <input id={id} name="msaNumber" inputMode="numeric"
        autoComplete="off" maxLength={32} defaultValue={person.privateNumbers?.msaNumber || ''} />}</Field>
      <Field label="RS numbers" hint="One number per line.">{id => <textarea id={id} name="rsNumbers"
        autoComplete="off" rows={3} defaultValue={(person.privateNumbers?.rsNumbers || []).join('\n')} />}</Field>
      <Button disabled={ctx.busy || guard.stale}>Review private numbers</Button>
    </FormRecovery>}
  </section>;
}

function CompetitorIdentityEditor({ ctx, person }: { ctx: AppContext; person: Person }) {
  const guard = useRecordGuard(person);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const aliases = fieldText(form, 'aliases').split('\n').map(value => value.trim()).filter(Boolean);
    void ctx.propose({ type: 'person.identity', personId: person.id,
      name: fieldText(form, 'name'), aliases },
    snapshot => guard.accept(snapshot.state.people.find(item => item.id === person.id) || person));
  }
  return <section>
    <h3>Name and spellings · {person.name}</h3>
    <p className="muted">The previous name is kept as a spelling when needed. Changes that would rematch an existing entry or result require identity review in the existing admin.</p>
    {guard.stale && <StaleFormNotice label="competitor" reload={guard.reload} />}
    <FormRecovery key={`${person.id}:${guard.formKey}`} ctx={ctx} formKey={`person:${person.id}:identity`}
      base={guard.base} label="competitor name and spellings" locked={guard.stale} onSubmit={submit}>
      <Field label="Competitor name">{id => <input id={id} name="name" maxLength={200} required defaultValue={person.name} />}</Field>
      <Field label="Alternate spellings" hint="One spelling per line.">{id => <textarea id={id} name="aliases"
        rows={3} defaultValue={person.aliases.join('\n')} />}</Field>
      <Button disabled={ctx.busy || guard.stale}>Review name and spellings</Button>
    </FormRecovery>
  </section>;
}

function ActiveRallyEditor({ ctx }: { ctx: AppContext }) {
  const notice = ctx.snapshot.state.source.activeRally || {
    enabled: false, name: '', url: 'https://nrcsa.co.za/', activationId: ''
  };
  const guard = useRecordGuard(notice);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void ctx.propose({ type: 'activeRally.update', enabled: form.get('enabled') === 'on',
      name: fieldText(form, 'name'), url: fieldText(form, 'url') },
    snapshot => guard.accept(snapshot.state.source.activeRally || notice));
  }
  return <Card title="Rally in progress">
    <p>Show a public notice for the active rally. It changes only after Review &amp; publish.</p>
    {guard.stale && <StaleFormNotice label="active-rally notice" reload={guard.reload} />}
    <FormRecovery key={guard.formKey} ctx={ctx} formKey="site:active-rally" base={guard.base}
      label="active-rally notice" locked={guard.stale} className="form-grid" onSubmit={submit}>
      <label className="check wide"><input type="checkbox" name="enabled" defaultChecked={notice.enabled} />
        Enable the active-rally notice</label>
      <Field label="Rally name">{id => <input id={id} name="name" maxLength={120} defaultValue={notice.name} />}</Field>
      <Field label="Official NRC destination" hint="HTTPS on nrcsa.co.za or www.nrcsa.co.za.">{id =>
        <input id={id} name="url" type="url" required defaultValue={notice.url} />}</Field>
      <div className="wide"><Button disabled={ctx.busy || guard.stale}>Review active-rally notice</Button></div>
    </FormRecovery>
  </Card>;
}

function SiteBasicsEditor({ ctx }: { ctx: AppContext }) {
  const basics = ctx.snapshot.state.source.siteBasics || {
    siteName: '', tagline: '', intro: '', email: '', contactNote: ''
  };
  const guard = useRecordGuard(basics);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const patch = Object.fromEntries(['siteName', 'tagline', 'intro', 'email', 'contactNote']
      .map(field => [field, fieldText(form, field)]));
    void ctx.propose({ type: 'site.updateBasics', patch },
      snapshot => guard.accept(snapshot.state.source.siteBasics || basics));
  }
  return <Card title="Site text and contact">
    <p>These details are public after Review &amp; publish.</p>
    {guard.stale && <StaleFormNotice label="site text" reload={guard.reload} />}
    <FormRecovery key={guard.formKey} ctx={ctx} formKey="site:basics" base={guard.base}
      label="site text" locked={guard.stale} className="form-grid" onSubmit={submit}>
      <Field label="Site name">{id => <input id={id} name="siteName" maxLength={200} required defaultValue={basics.siteName} />}</Field>
      <Field label="Tagline">{id => <input id={id} name="tagline" maxLength={200} defaultValue={basics.tagline} />}</Field>
      <Field className="wide" label="Info page introduction">{id =>
        <textarea id={id} name="intro" rows={4} maxLength={4000} defaultValue={basics.intro} />}</Field>
      <Field label="Public contact email">{id => <input id={id} name="email" type="email"
        maxLength={200} defaultValue={basics.email} />}</Field>
      <Field className="wide" label="Contact note">{id => <textarea id={id} name="contactNote" rows={2}
        maxLength={1000} defaultValue={basics.contactNote} />}</Field>
      <div className="wide"><Button disabled={ctx.busy || guard.stale}>Review site text</Button></div>
    </FormRecovery>
  </Card>;
}

type SiteLinkKind = 'social' | 'document';

function SiteLinkForm({ ctx, kind, index, rows, done }: {
  ctx: AppContext; kind: SiteLinkKind; index: number | null;
  rows: Record<string, unknown>[]; done: () => void;
}) {
  const guard = useRecordGuard(rows);
  const record = index === null ? {} : rows[index];
  const value = (field: string) => {
    const saved = record?.[field];
    return typeof saved === 'string' ? saved : '';
  };
  const networks = ['facebook', 'instagram', 'whatsapp', 'youtube', 'tiktok', 'x', 'website'];
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const fields = kind === 'social' ? ['network', 'label', 'url'] : ['title', 'url', 'note'];
    const patch = Object.fromEntries(fields.map(field => [field, fieldText(form, field)]));
    void ctx.propose({ type: 'site.updateLink', kind, index, patch }, done);
  }
  return <section>
    <h3>{index === null ? 'Add' : 'Edit'} {kind === 'social' ? 'social link' : 'useful link'}</h3>
    {guard.stale && <StaleFormNotice label="site links" reload={guard.reload} />}
    <FormRecovery key={guard.formKey} ctx={ctx} formKey={`site:${kind}:${index ?? 'new'}`}
      base={guard.base} label="site link" locked={guard.stale} className="form-grid" onSubmit={submit}>
      {kind === 'social' ? <>
        <Field label="Network">{id => <select id={id} name="network" defaultValue={value('network') || 'website'}>
          {value('network') && !networks.includes(value('network')) &&
            <option value={value('network')}>{value('network')}</option>}
          {networks.map(network => <option key={network} value={network}>{network}</option>)}
        </select>}</Field>
        <Field label="Label">{id => <input id={id} name="label" maxLength={200} defaultValue={value('label')} />}</Field>
      </> : <>
        <Field label="Title">{id => <input id={id} name="title" maxLength={200} required defaultValue={value('title')} />}</Field>
        <Field label="Note">{id => <input id={id} name="note" maxLength={1000} defaultValue={value('note')} />}</Field>
      </>}
      <Field label="Address" hint="HTTP or HTTPS; leave blank for a link without an address.">{id =>
        <input id={id} name="url" maxLength={2048} defaultValue={value('url')} />}</Field>
      <div className="wide button-row">
        <Button disabled={ctx.busy || guard.stale}>Review link</Button>
        {index !== null && <Button type="button" disabled={ctx.busy || guard.stale}
          onClick={() => void ctx.propose({ type: 'site.updateLink', kind, index, patch: null }, done)}>Review removal</Button>}
      </div>
    </FormRecovery>
  </section>;
}

function SiteLinksEditor({ ctx }: { ctx: AppContext }) {
  const [selected, setSelected] = useState<{ kind: SiteLinkKind; index: number | null } | null>(null);
  const links = ctx.snapshot.state.source.siteLinks;
  if (!links || !Array.isArray(links.social) || !Array.isArray(links.document) ||
      [...links.social, ...links.document].some(row => !isRecord(row)) ||
      links.social.some(row => ['network', 'label', 'url'].some(field => row[field] != null && typeof row[field] !== 'string')) ||
      links.document.some(row => ['title', 'note', 'url'].some(field => row[field] != null && typeof row[field] !== 'string')))
    return <Card title="Site links"><Notice kind="warning">Site links need repair in the existing admin before editing here.</Notice></Card>;
  return <Card title="Social and useful links">
    <p>Changes become public after Review &amp; publish. Other site settings are preserved.</p>
    {(['social', 'document'] as const).map(kind => <section key={kind}>
      <h3>{kind === 'social' ? 'Social links' : 'Useful links'}</h3>
      {links[kind].map((row, index) => <div className="review-row" key={index}>
        <span>{show(typeof row[kind === 'social' ? 'label' : 'title'] === 'string' ?
          String(row[kind === 'social' ? 'label' : 'title']) : '')}</span>
        <Button type="button" disabled={ctx.busy} onClick={() => setSelected({ kind, index })}>
          Edit {kind === 'social' ? 'social link' : 'useful link'} {index + 1}
        </Button>
      </div>)}
      <Button type="button" disabled={ctx.busy} onClick={() => setSelected({ kind, index: null })}>
        Add {kind === 'social' ? 'social link' : 'useful link'}
      </Button>
    </section>)}
    {selected && <SiteLinkForm key={`${selected.kind}:${selected.index ?? 'new'}`} ctx={ctx}
      kind={selected.kind} index={selected.index} rows={links[selected.kind]} done={() => setSelected(null)} />}
  </Card>;
}

function changedStandings(before: Standing[] | undefined, after: Standing[]) {
  const previous = new Map((before || []).map(row => [row.personId, row]));
  const current = new Map(after.map(row => [row.personId, row]));
  return [...new Set([...previous.keys(), ...current.keys()])].map(id =>
    ({ before: previous.get(id), after: current.get(id) })).filter(({ before: old, after: row }) =>
      JSON.stringify(old) !== JSON.stringify(row));
}

function Review({ pending, snapshot, busy, onCancel, onCommit, integrated }: {
  pending: Pending; snapshot: Snapshot; busy: boolean; onCancel: () => void; onCommit: () => void; integrated?: boolean
}) {
  const impact = pending.preview?.impact;
  const command = pending.operation.command;
  const sourceId = command.type === 'person.merge' && typeof command.sourcePersonId === 'string' ? command.sourcePersonId : '';
  const targetId = command.type === 'person.merge' && typeof command.targetPersonId === 'string' ? command.targetPersonId : '';
  const source = snapshot.state.people.find(person => person.id === sourceId);
  const target = snapshot.state.people.find(person => person.id === targetId);
  const bioPerson = integrated && command.type === 'person.update' && typeof command.personId === 'string'
    ? snapshot.state.people.find(person => person.id === command.personId) : undefined;
  const identityPerson = integrated && command.type === 'person.identity' && typeof command.personId === 'string'
    ? snapshot.state.people.find(person => person.id === command.personId) : undefined;
  const bioPatch = bioPerson && isRecord(command.patch) && typeof command.patch.bio === 'string' ? command.patch.bio : undefined;
  const worksheet = command.type === 'worksheet.convert' && typeof command.programmeId === 'string' ?
    snapshot.state.source.preparationWorksheets?.find(item => item.programmeId === command.programmeId) : undefined;
  const identityFields: Array<{ key: keyof Entry; label: string }> = [
    { key: 'driverId', label: 'Driver identity' }, { key: 'codriverId', label: 'Co-driver identity' },
    { key: 'driverCreditId', label: 'Driver points credit' }, { key: 'codriverCreditId', label: 'Co-driver points credit' }
  ];
  const identityChanges = sourceId ? snapshot.state.entries.filter(entry =>
    identityFields.some(field => entry[field.key] === sourceId)) : [];
  const identityTargets = targetId ? snapshot.state.entries.filter(entry =>
    identityFields.some(field => entry[field.key] === targetId)) : [];
  const isRosterChange = ['roster.associate', 'roster.clearAssociation'].includes(command.type);
  const rosterEvent = isRosterChange && typeof command.eventId === 'string' ?
    snapshot.state.events.find(value => value.id === command.eventId) : undefined;
  const roster = rosterEvent?.sourceRosters?.find(value => value.id === command.rosterId);
  const rosterRow = roster && typeof command.rowIndex === 'number' ? roster.entries[command.rowIndex] : undefined;
  const rosterAssociation = rosterEvent?.rosterAssociations?.find(value =>
    value.rosterId === command.rosterId && value.rowIndex === command.rowIndex);
  const rosterEntryId = typeof command.entryId === 'string' ? command.entryId : rosterAssociation?.entryId;
  const rosterEntry = snapshot.state.entries.find(value => value.id === rosterEntryId);
  const rosterProgramme = snapshot.state.programmes.find(value => value.id === rosterEntry?.programmeId);
  const startProgramme = command.type === 'historicalStart.review' && typeof command.programmeId === 'string' ?
    snapshot.state.programmes.find(value => value.id === command.programmeId) : undefined;
  const startMetadata = startProgramme?.sourceEvidence?.archivedMetadata;
  const startSources = isRecord(startMetadata) && Array.isArray(startMetadata.extraStarts) ? startMetadata.extraStarts : [];
  const startSource = typeof command.sourceIndex === 'number' && isRecord(startSources[command.sourceIndex]) ?
    startSources[command.sourceIndex] : undefined;
  const batchRosterEvent = command.type === 'roster.associateBatch' && typeof command.eventId === 'string' ?
    snapshot.state.events.find(value => value.id === command.eventId) : undefined;
  const batchLinks = Array.isArray(command.links) ? command.links.filter(isRecord) : [];
  const sourceValue = (field: string) => {
    const value = rosterRow?.[field];
    return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  };
  const sourcePerson = (role: 'driver' | 'codriver') => sourceValue(role) ||
    snapshot.state.people.find(person => person.sourceId === sourceValue(`${role}Id`))?.name ||
    sourceValue(`${role}Id`) || 'Not supplied';
  const targetRecord = command.type === 'season.update' ? snapshot.state.seasons.find(value => value.id === command.seasonId) :
    ['event.update', 'calendar.update'].includes(command.type) ? snapshot.state.events.find(value => value.id === command.eventId) :
    command.type === 'programme.configure' ? snapshot.state.programmes.find(value => value.id === command.programmeId) :
    command.type === 'run.update' ? snapshot.state.programmes.find(value => value.id === command.programmeId)
      ?.runs.find(value => value.id === command.runId) :
    command.type === 'person.update' ? snapshot.state.people.find(value => value.id === command.personId) :
    command.type === 'vehicle.update' ? snapshot.state.vehicles.find(value => value.id === command.vehicleId) :
    command.type === 'entry.update' ? snapshot.state.entries.find(value => value.id === command.entryId) :
    command.type === 'site.update' ? snapshot.state.site :
    command.type === 'site.updateBasics' ? snapshot.state.source.siteBasics :
    command.type === 'site.updateLink' && (command.kind === 'social' || command.kind === 'document') &&
      typeof command.index === 'number' ? snapshot.state.source.siteLinks?.[command.kind]?.[command.index] : undefined;
  const previous = new Map(Object.entries(targetRecord || {}));
  if (command.type === 'calendar.update' && targetRecord && 'sourceEvidence' in targetRecord) {
    const evidence = targetRecord.sourceEvidence;
    previous.set('dates', isRecord(evidence) && typeof evidence.dates === 'string' ? evidence.dates : '');
  }
  const patch = isRecord(command.patch) ? Object.entries(command.patch).filter(([field, value]) =>
    JSON.stringify(previous.get(field)) !== JSON.stringify(value)) : [];
  const entryPatch = command.type === 'entry.update' && isRecord(command.patch) ? command.patch : null;
  const entryBefore = command.type === 'entry.update' ?
    snapshot.state.entries.find(value => value.id === command.entryId) : undefined;
  const addedCodriverNeedsCreditReview = entryBefore && entryPatch &&
    !entryBefore.codriverId && !entryBefore.codriverLabel &&
    Boolean(entryPatch.codriverId || entryPatch.codriverLabel) &&
    (entryPatch.codriverCreditMode || entryBefore.codriverCreditMode) === 'none';
  const timingChanges = command.type === 'times.set' && Array.isArray(command.changes) ?
    command.changes.filter(isRecord) : [];
  const timingProgramme = snapshot.state.programmes.find(value => value.id === command.programmeId);
  const profile = command.type === 'policy.create' && isRecord(command.policy) ? Object.entries(command.policy) : [];
  const backup = isRecord(pending.backup) ? pending.backup : null;
  const directFields: Record<string, string[]> = {
    'season.create': ['name', 'league', 'year', 'classSourceSeasonId'],
    'season.materialize': ['seasonId', 'from', 'makeCurrent', 'confirmPlaceholders'],
    'event.create': ['seasonId', 'name', 'date', 'venue'],
    'programme.create': ['eventId', 'name'],
    'programme.prestage': ['eventId', 'sourceProgrammeId', 'name'],
    'run.add': ['programmeId', 'label', 'included'],
    'person.create': ['name', 'aliases', 'bio', 'links'],
    'person.numbers': ['personId', 'msaNumber', 'rsNumbers'],
    'person.identity': ['personId', 'name', 'aliases'],
    'person.photo': ['personId'],
    'finality.confirm': ['programmeId', 'note'],
    'activeRally.update': ['enabled', 'name', 'url'],
    'site.updateLink': ['kind'],
    'vehicle.create': ['name', 'notes'],
    'penalty.add': ['entryId', 'scope', 'runId', 'value', 'reason'],
    'source.resolveDiscrepancy': ['entryId', 'field', 'reason'],
    'programme.confirmFinal': ['programmeId', 'note'],
    'roster.prepareReview': ['eventId', 'rosterIndex'],
    'historicalStart.review': ['programmeId']
  };
  const inputs = (directFields[command.type] || []).filter(field => field in command)
    .map(field => [field, command[field]] as const);
  const valueText = (field: string, value: unknown): string => {
    if (typeof value !== 'string' || !value) return reviewText(value);
    if (field === 'seasonId') return snapshot.state.seasons.find(item => item.id === value)?.name || value;
    if (field === 'league') return competitionLabel(value);
    if (field === 'classSourceSeasonId') {
      const source = snapshot.state.seasons.find(item => item.id === value);
      return source ? `${competitionLabel(source.league)} · ${source.year || 'year unknown'} · ${source.name}: ${source.classes.join(', ') || 'no class labels'}` : value;
    }
    if (field === 'eventId') return snapshot.state.events.find(item => item.id === value)?.name || value;
    if (field === 'programmeId' || field === 'sourceProgrammeId') {
      return snapshot.state.programmes.find(item => item.id === value)?.name || value;
    }
    if (field === 'policyId') return snapshot.state.policies.find(item => item.id === value)?.name || value;
    if (field === 'entryId') {
      const entry = snapshot.state.entries.find(item => item.id === value);
      return entry ? `Car ${show(entry.car)} · ${show(entry.driverLabel)}` : value;
    }
    if (field === 'personId' || field === 'driverId' || field === 'codriverId' || field === 'driverCreditId' || field === 'codriverCreditId') {
      return snapshot.state.people.find(item => item.id === value)?.name || value;
    }
    if (field === 'vehicleId') return snapshot.state.vehicles.find(item => item.id === value)?.name || value;
    if (field === 'runId') {
      const entry = snapshot.state.entries.find(item => item.id === command.entryId);
      const programmeId = typeof command.programmeId === 'string' ? command.programmeId : entry?.programmeId;
      return snapshot.state.programmes.find(item => item.id === programmeId)?.runs.find(run => run.id === value)?.label || value;
    }
    return reviewText(value);
  };
  const newEntries = command.type === 'entries.add' && Array.isArray(command.entries) ?
    command.entries.filter(isRecord) : [];
  const stagedEntries = command.type === 'programme.prestage' && Array.isArray(command.entries) ?
    command.entries.filter(isRecord).map(item => snapshot.state.entries.find(entry => entry.id === item.sourceEntryId)) : [];
  const stagedProgramme = snapshot.state.programmes.find(item => item.id === command.sourceProgrammeId);
  const stagedRuns = command.type === 'programme.prestage' && Array.isArray(command.runs) ?
    command.runs.filter(isRecord).map(item => stagedProgramme?.runs.find(run => run.id === item.sourceRunId)) : [];
  const startList = command.type === 'startList.set' && Array.isArray(command.entryIds) ?
    command.entryIds.map(id => snapshot.state.entries.find(entry => entry.id === id)) : [];
  const statusEntries = command.type === 'entries.setStatus' && Array.isArray(command.entryIds) ?
    command.entryIds.map(id => snapshot.state.entries.find(entry => entry.id === id)) : [];
  const finalityDifferences = ['programme.confirmFinal', 'finality.confirm'].includes(command.type) && typeof command.programmeId === 'string' ?
    (snapshot.derived.programmes[command.programmeId]?.results || []).flatMap(row => {
      const entry = snapshot.state.entries.find(item => item.id === row.entryId);
      if (!entry || entry.status !== 'classified') return [];
      return Object.entries(row.sourceComparison).filter(([field, value]) => value === 'differs' && !row.sourceResolutions[field])
        .map(([field]) => ({ entry, field, source: entry.sourceEvidence[field],
          calculated: field === 'total' ? row.total : field === 'overallPosition' ? row.overallRank : row.classRank }));
    }) : [];
  const stageLifecycle = ['run.retire', 'run.restore'].includes(command.type) ?
    snapshot.state.programmes.find(value => value.id === command.programmeId)?.runs.find(run => run.id === command.runId) : undefined;
  const stageEntries = stageLifecycle ? snapshot.state.entries.filter(entry => entry.programmeId === command.programmeId) : [];
  return <div className="dialog-backdrop">
    <section className="dialog" role="dialog" aria-modal="true" aria-labelledby="review-title">
      <div className="card-heading"><div><p className="eyebrow">{integrated ? 'WORKING-COPY REVIEW' : 'LOCAL REVIEW'}</p>
        <h2 id="review-title">{pending.preview?.description || 'Replace this local draft from backup'}</h2></div></div>
      <p>Revision {pending.operation.expectedRevision}. {integrated ?
        'This stages changes in the working copy. Nothing is published until Review & publish.' :
        'This changes the private local prototype only; it cannot publish.'}</p>
      {integrated && typeof command.reason === 'string' && <p><strong>History reason:</strong> {reviewText(command.reason)}</p>}
      {pending.preview?.classificationReview && <>
        <p>These corrections preserve stage times, penalty decisions and class drafts. Review finality again before publishing a previously final result.</p>
        <div className="table-scroll"><table><thead><tr><th>Classification</th><th>Before</th><th>After</th></tr></thead>
          <tbody>{pending.preview.classificationReview.map((row, i) =>
            <tr key={i}><th scope="row">{row.result}</th><td>{row.before}</td><td>{row.after}</td></tr>)}</tbody>
        </table></div>
      </>}
      {pending.backup !== undefined && <Notice kind="warning">
        The current local draft will be replaced. A pre-restore copy is retained locally. Existing unfinished timing buffers are not overwritten;
        backed-up buffers must be copied separately after restore.
        {' '}Source backup revision: {show(typeof backup?.revision === 'number' ? backup.revision : null)}.
      </Notice>}
      {pending.preview && !pending.preview.changed && <Notice>No data would change.</Notice>}
      {pending.preview?.scoringTransition && (() => {
        const transition = pending.preview.scoringTransition;
        const entries = (snapshot: typeof transition.after | null) => new Map(
          (snapshot?.rounds || []).flatMap(round => round.entries.map(entry =>
            [JSON.stringify([round.id, entry.car]), { round: round.id, entry }] as const)));
        const beforeEntries = entries(transition.before), afterEntries = entries(transition.after);
        const changes = [...new Set([...beforeEntries.keys(), ...afterEntries.keys()])].map(key => ({
          key, before: beforeEntries.get(key), after: afterEntries.get(key)
        })).filter(item => !item.before || !item.after ||
          item.before.entry.className !== item.after.entry.className ||
          String(item.before.entry.points) !== String(item.after.entry.points));
        return <details open><summary>Scoring change against the current working season</summary>
          <p>These are working-copy calculations. Publishing separately changes public standings; unresolved awards are held.</p>
          {transition.policy ? <p><strong>Proposed points:</strong> overall {transition.policy.overallScale.join(', ')}; class {transition.policy.classScale.join(', ')}.
            {Object.entries(transition.policy.classScales).map(([name, scale]) =>
              ` ${name}: ${scale.join(', ')}.`)}</p> : <p>{transition.pointsUnconfigured ?
                'Points remain unconfigured and unavailable.' : 'The existing points policy is unchanged.'}</p>}
          {transition.after.status && transition.after.status !== 'ready' &&
            <Notice kind="warning">{transition.after.reason || 'Some scoring remains unresolved.'}</Notice>}
          {!transition.before && <Notice>No previously supported points calculation is available for comparison.</Notice>}
          {changes.length > 0 && <div className="table-scroll review-list"><table>
            <thead><tr><th>Round / car</th><th>Class before → after</th><th>Points before → after</th></tr></thead>
            <tbody>{changes.map(item => <tr key={item.key}>
              <td>{item.after?.round || item.before?.round} · {item.after?.entry.car || item.before?.entry.car}</td>
              <td>{show(item.before?.entry.className)} → {show(item.after?.entry.className)}</td>
              <td>{show(item.before?.entry.points)} → {show(item.after?.entry.points)}</td>
            </tr>)}</tbody></table></div>}
          {(['drivers', 'codrivers'] as const).map(role => {
            const previous = new Map((transition.before?.[role] || []).map(row => [row.id, row]));
            const next = new Map(transition.after[role].map(row => [row.id, row]));
            const rows = [...new Set([...previous.keys(), ...next.keys()])].map(id =>
              ({ id, before: previous.get(id), after: next.get(id) })).filter(row =>
              !row.before || !row.after || String(row.before.total) !== String(row.after.total) ||
              row.before.rank !== row.after.rank);
            return rows.length > 0 && <div key={role}><h3>{role === 'drivers' ? 'Driver standings' : 'Co-driver standings'}</h3>
              <div className="table-scroll review-list"><table><thead><tr><th>Competitor</th><th>Points before → after</th><th>Rank before → after</th></tr></thead>
                <tbody>{rows.map(row => <tr key={row.id}><td>{row.after?.name || row.before?.name}</td>
                  <td>{show(row.before?.total)} → {show(row.after?.total)}</td>
                  <td>{show(row.before?.rank)} → {show(row.after?.rank)}</td></tr>)}</tbody></table></div></div>;
          })}
        </details>;
      })()}
      {command.type === 'programme.configure' && command.reviewCopiedSettings === true &&
        snapshot.state.programmes.find(value => value.id === command.programmeId)?.copiedSettingsNeedReview &&
        isRecord(command.patch) && <details open><summary>Championship settings being reviewed</summary>
          <p>Unknown values remain unknown; reviewing them does not establish a rule.</p>
          <div className="table-scroll"><table><tbody>{['countsForChampionship', 'policyId', 'multiplier'].map(field =>
            <tr key={field}><th scope="row">{fieldLabel(field)}</th>
              <td>{valueText(field, isRecord(command.patch) ? command.patch[field] : null)}</td></tr>)}</tbody></table></div>
        </details>}
      {finalityDifferences.length > 0 && <details open><summary>{finalityDifferences.length} source differences to review</summary>
        <p>Saving this confirmation acknowledges these differences together. The original source values remain unchanged.</p>
        <div className="table-scroll review-list"><table><thead><tr><th>Entrant</th><th>Field</th><th>Source</th><th>Calculated</th></tr></thead>
          <tbody>{finalityDifferences.map(({ entry, field, source, calculated }) => <tr key={`${entry.id}:${field}`}>
            <td>Car {show(entry.car)} · {show(entry.driverLabel)}</td><td>{fieldLabel(field)}</td>
            <td>{reviewText(source)}</td><td>{reviewText(calculated)}</td>
          </tr>)}</tbody></table></div>
      </details>}
      {command.type === 'finality.confirm' && <Notice>
        This marks the current classification final when published. Printed source wording is retained;
        confirmation does not establish that external technical checks occurred. Sporting edits invalidate it.
      </Notice>}
      {command.type === 'activeRally.update' && <Notice>
        A changed or reactivated notice is shown again to visitors after publication. Admin access stays available.
      </Notice>}
      {command.type === 'activeRally.update' && <details open><summary>Current active-rally notice</summary>
        <p>{snapshot.state.source.activeRally?.enabled ? 'Enabled' : 'Disabled'} ·
          {' '}{snapshot.state.source.activeRally?.name || 'No name'} ·
          {' '}{snapshot.state.source.activeRally?.url || 'No destination'}</p>
      </details>}
      {command.type === 'site.updateLink' && command.patch === null && <details open>
        <summary>Remove this site link</summary><pre className="review-operation">{reviewText(targetRecord)}</pre>
      </details>}
      {addedCodriverNeedsCreditReview && <Notice kind="warning">A co-driver was added where none was present.
        Championship credit will be marked not reviewed rather than assuming no credit. Review the co-driver participation before scoring.</Notice>}
      {inputs.length > 0 && <details open><summary>Requested details</summary>
        <div className="table-scroll"><table><tbody>{inputs.map(([field, value]) => <tr key={field}>
          <th scope="row">{fieldLabel(field)}</th><td className="break-all">{valueText(field, value)}</td>
        </tr>)}</tbody></table></div>
      </details>}
      {patch.length > 0 && <details open><summary>Requested field changes</summary>
        <div className="table-scroll"><table><thead><tr><th>Field</th><th>Before</th><th>After</th></tr></thead>
          <tbody>{patch.map(([field, value]) => <tr key={field}><th scope="row">{fieldLabel(field)}</th>
            <td className="break-all">{valueText(field, previous.get(field))}</td>
            <td className="break-all">{valueText(field, value)}</td></tr>)}</tbody></table></div>
      </details>}
      {(newEntries.length > 0 || stagedEntries.length > 0) && <details open>
        <summary>{newEntries.length || stagedEntries.length} selected entrants</summary>
        {command.type === 'programme.prestage' && command.allowDuplicateCar === true &&
          <Notice kind="warning">Repeated car numbers were explicitly acknowledged as separate target entries.</Notice>}
        <div className="table-scroll review-list"><table><thead><tr><th>Car</th><th>Driver</th><th>Co-driver</th><th>Class</th></tr></thead>
          <tbody>{newEntries.length ? newEntries.map((entry, index) => <tr key={index}>
            <td>{reviewText(entry.car)}</td><td>{reviewText(entry.driverLabel)}</td>
            <td>{reviewText(entry.codriverLabel)}</td><td>{reviewText(entry.className)}</td>
          </tr>) : stagedEntries.map((entry, index) => <tr key={entry?.id || index}>
            <td>{show(entry?.car)}</td><td>{show(entry?.driverLabel)}</td>
            <td>{show(entry?.codriverLabel)}</td><td>{show(entry?.className)}</td>
          </tr>)}</tbody></table></div>
      </details>}
      {stagedRuns.length > 0 && <details open><summary>{stagedRuns.length} selected stage runs</summary>
        <p>{stagedRuns.map(run => show(run?.label)).join(' · ')}</p>
        <p>These are new stage runs with blank timings; existing results are not copied.</p>
      </details>}
      {command.type === 'startList.set' && <details open><summary>Draft start-list order · {startList.length} entrants</summary>
        <p>This sequence is not an official start list and does not change participation statuses or timing.</p>
        <ol>{startList.map((entry, index) => <li key={entry?.id || index}>
          Car {show(entry?.car)} · {show(entry?.driverLabel)} · {show(entry?.status)}</li>)}</ol>
      </details>}
      {statusEntries.length > 0 && <details open><summary>{statusEntries.length} selected participation statuses</summary>
        <div className="table-scroll review-list"><table><thead><tr><th>Entrant</th><th>Before</th><th>After</th></tr></thead>
          <tbody>{statusEntries.map((entry, index) => <tr key={entry?.id || index}>
            <td>Car {show(entry?.car)} · {show(entry?.driverLabel)}</td>
            <td>{show(entry?.status)}</td><td>{reviewText(command.status)}</td>
          </tr>)}</tbody></table></div>
      </details>}
      {stageLifecycle && <details open><summary>{stageLifecycle.label} · stage ID {stageLifecycle.id}</summary>
        <p>{stageEntries.filter(entry => entry.cells[stageLifecycle.id]).length} recorded timing cells and
          {' '}{stageEntries.reduce((count, entry) => count + entry.penalties.filter(penalty => penalty.runId === stageLifecycle.id).length, 0)}
          {' '}stage adjustments stay attached to this exact run.</p>
        <p>{command.type === 'run.retire' ? 'The stage is hidden from timing and excluded from totals; any active stage adjustment requires a decision.' :
          `The stage returns to timing with its original ${stageLifecycle.included ? 'counting' : 'excluded'} setting and observations.`}</p>
      </details>}
      {timingChanges.length > 0 && <details open={timingChanges.length < 20}>
        <summary>{timingChanges.length} requested timing {timingChanges.length === 1 ? 'change' : 'changes'}</summary>
        <div className="table-scroll"><table><thead><tr><th>Entry</th><th>Stage</th><th>Before</th><th>After</th></tr></thead>
          <tbody>{timingChanges.map((change, index) => {
            const entry = snapshot.state.entries.find(value => value.id === change.entryId);
            const run = timingProgramme?.runs.find(value => value.id === change.runId);
            const old = entry && typeof change.runId === 'string' ? (entry.cells[change.runId]?.value ?? null) : null;
            return <tr key={`${String(change.entryId)}:${String(change.runId)}:${index}`}>
              <td>{show(entry?.car)} · {show(entry?.driverLabel)}</td><td>{show(run?.label)}</td>
              <td>{reviewText(old)}</td><td>{reviewText(change.value)}</td>
            </tr>;
          })}</tbody></table></div>
        {typeof command.reason === 'string' && command.reason && <p>Reason: {command.reason}</p>}
      </details>}
      {profile.length > 0 && <details open><summary>New immutable points profile</summary>
        <div className="table-scroll"><table><thead><tr><th>Field</th><th>Value</th></tr></thead>
          <tbody>{profile.map(([field, value]) => <tr key={field}><th scope="row">{fieldLabel(field)}</th>
            <td className="break-all">{reviewText(value)}</td></tr>)}</tbody></table></div>
      </details>}
      {bioPerson && bioPatch !== undefined && <details open><summary>Biography · {bioPerson.name}</summary>
        <p><strong>Before:</strong> {reviewText(bioPerson.bio || '')}</p>
        <p><strong>After:</strong> {reviewText(bioPatch)}</p>
        <p>This biography becomes public only after Review &amp; publish.</p>
      </details>}
      {identityPerson && <details open><summary>Current name and spellings</summary>
        <p><strong>Name:</strong> {identityPerson.name}</p>
        <p><strong>Alternate spellings:</strong> {identityPerson.aliases.join(', ') || 'None'}</p>
        <p>The existing name is retained as a spelling when necessary. Source names and existing identity matches are unchanged.</p>
      </details>}
      {worksheet && <details open><summary>Classification from saved worksheet · {worksheet.title}</summary>
        <p>{worksheet.mode.toUpperCase()} · {worksheet.year} · {worksheet.targetId} · {worksheet.status}</p>
        <p>Stages: {worksheet.stages.map(stage => stage.label).join(', ')}</p>
        <div className="table-scroll"><table><thead><tr><th>Car</th><th>Crew</th><th>Class</th><th>Status</th>
          <th>Position</th><th>Class position</th><th>Stage times</th><th>Stage positions</th><th>Penalty</th><th>Total</th></tr></thead>
          <tbody>{worksheet.entries.map((row, index) => <tr key={index}><td>{show(row.car)}</td>
            <td>{show(row.driver)} / {show(row.codriver)}</td><td>{show(row.class)}</td><td>{row.status}</td>
            <td>{show(row.pos)}</td><td>{show(row.classPos)}</td><td>{row.times.map(show).join(' · ')}</td>
            <td>{row.stagePos.map(show).join(' · ')}</td><td>{show(row.penalty)}</td><td>{show(row.total)}</td></tr>)}</tbody>
        </table></div>
        <p>Use Review &amp; publish to make the classification public. Source links and documents are optional.</p>
      </details>}
      {typeof command.dataUrl === 'string' && command.dataUrl.startsWith('data:image/') &&
        <details><summary>Selected local photo</summary><img className="person-photo" src={command.dataUrl} alt="Selected local photo" /></details>}
      {command.type === 'person.photo' && <details open><summary>Photo change</summary>
        {typeof command.b64 === 'string' ? <img className="person-photo"
          src={`data:image/jpeg;base64,${command.b64}`} alt="Photo to publish" /> : <p>Remove the current photo.</p>}
        <p>Photo bytes are not retained in History. A protected backup of the original must be downloaded
          before staging this change; a backup downloaded afterwards contains the staged changes.</p>
      </details>}
      <details><summary>Exact local operation</summary>
        <pre className="review-operation">{reviewText(command)}</pre>
      </details>
      {source && target && <details open>
        <summary>Identity links: {source.name} → {target.name} · {identityChanges.length} affected {identityChanges.length === 1 ? 'entry' : 'entries'}</summary>
        <p>Original source names stay unchanged. Review every identity and championship credit before merging.</p>
        {command.confirmConflicts === true && <Notice kind="warning">Same-programme role/class credit conflicts were acknowledged.
          Standings with duplicate role credits remain held; acknowledgement does not decide the award.</Notice>}
        <div className="review-list">{identityChanges.map(entry => {
          const programme = snapshot.state.programmes.find(value => value.id === entry.programmeId);
          const season = snapshot.state.seasons.find(value => value.id === programme?.seasonId);
          return <div className="review-row" key={entry.id}>
            <strong>{show(season?.name)} · {show(programme?.name)} · car {show(entry.car)} · {show(entry.driverLabel)}</strong>
            <div>{identityFields.filter(field => entry[field.key] === sourceId)
              .map(field => {
                const crewCredit = field.key === 'driverId' && entry.driverCreditMode === 'crew' ||
                  field.key === 'codriverId' && entry.codriverCreditMode === 'crew';
                return `${field.label}${crewCredit ? ' and crew credit' : ''}: ${source.name} → ${target.name}`;
              }).join('; ')}</div>
            <div>Entered class {show(entry.className)} · driver scoring class {show(entry.driverScoringClass || entry.className)}
              {' · '}co-driver scoring class {show(entry.codriverScoringClass || entry.className)}</div>
          </div>;
        })}</div>
        {identityTargets.length > 0 && <details><summary>Existing links to {target.name} · {identityTargets.length} entries</summary>
          <div className="review-list">{identityTargets.map(entry => {
            const programme = snapshot.state.programmes.find(value => value.id === entry.programmeId);
            return <div className="review-row" key={entry.id}>
              {show(programme?.name)} · car {show(entry.car)} · class {show(entry.className)} · driver scoring class
              {' '}{show(entry.driverScoringClass || entry.className)} · co-driver scoring class {show(entry.codriverScoringClass || entry.className)}
            </div>;
          })}</div>
        </details>}
      </details>}
      {rosterEvent && rosterRow && rosterEntry && <details open>
        <summary>Source roster evidence · {rosterEvent.name}</summary>
        <p>Source car {show(sourceValue('car'))} · {sourcePerson('driver')} / {sourcePerson('codriver')}</p>
        <p>Selected entry: {show(rosterProgramme?.name)} · car {show(rosterEntry.car)} · {show(rosterEntry.driverLabel)}
          {' · class '}{show(rosterEntry.className)}</p>
        <p>Reason: {typeof command.reason === 'string' ? command.reason : '—'}</p>
        <p>The source record, entry identity and timings are not changed by this association.</p>
      </details>}
      {startProgramme && startSource && <details open>
        <summary>Archived start and role credits</summary>
        <p>Source car {reviewText(startSource.car)} · class {reviewText(startSource.class)} ·
          {' '}{reviewText(startSource.driver)} / {reviewText(startSource.codriver)}</p>
        {(['driver', 'codriver'] as const).map(role => {
          const decision = isRecord(command[role]) ? command[role] : {};
          const person = typeof decision.personId === 'string' ?
            snapshot.state.people.find(value => value.id === decision.personId) : undefined;
          const label = decision.mode === 'credit' ? person?.name || 'Person unavailable' :
            decision.mode === 'none' ? 'No championship credit' : 'Not reviewed';
          return <p key={role}>{role === 'driver' ? 'Driver' : 'Co-driver'}: {label}</p>;
        })}
        <p>The archived source and classification are unchanged. A credited start is recorded as DNF with zero points;
          season eligibility still follows the reviewed season policy.</p>
      </details>}
      {batchRosterEvent && <details open>
        <summary>Reviewed source associations · {batchRosterEvent.name}</summary>
        {batchLinks.map((link, index) => {
          const source = batchRosterEvent.sourceRosters?.find(value => value.id === link.rosterId);
          const row = source && typeof link.rowIndex === 'number' ? source.entries[link.rowIndex] : undefined;
          const entry = snapshot.state.entries.find(value => value.id === link.entryId);
          if (!row || !entry) return <p key={index}>Unavailable source or entry; refresh the draft.</p>;
          const sourceField = (field: string) => {
            const value = row[field];
            return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
          };
          const person = (role: 'driver' | 'codriver') => sourceField(role) ||
            snapshot.state.people.find(value => value.sourceId === sourceField(`${role}Id`))?.name ||
            sourceField(`${role}Id`) || 'Not supplied';
          const programme = snapshot.state.programmes.find(value => value.id === entry.programmeId);
          return <p key={`${link.rosterId}:${link.rowIndex}`}>Source car {show(sourceField('car'))} ·
            {' '}{person('driver')} / {person('codriver')} · class
            {' '}{show(sourceField('enteredClass') || sourceField('className') || sourceField('class'))}
            {' '}→ {show(programme?.name)} · car {show(entry.car)}
            {' · '}{show(entry.driverLabel)} · class {show(entry.className)}</p>;
        })}
        <p>These associations do not change source records, entrant identities or timings.</p>
      </details>}
      {impact?.programmes.map(programme => {
        const label = snapshot.state.programmes.find(value => value.id === programme.programmeId)?.name || 'New programme';
        return <details key={programme.programmeId} open={programme.changes.length < 8}>
          <summary>{label}: {programme.changes.length} affected {programme.changes.length === 1 ? 'entry' : 'entries'}
            {programme.finalityBefore !== programme.finalityAfter && ` · finality ${show(programme.finalityBefore)} → ${programme.finalityAfter}`}
          </summary>
          <div className="review-list">
            {programme.changes.map(change => {
              const entry = snapshot.state.entries.find(value => value.id === change.entryId);
              return <div key={change.entryId} className="review-row">
                <strong>{entry ? `${show(entry.car)} · ${entry.driverLabel}` : 'New entry'}</strong>
                <div><span className="muted">Before: </span>{resultText(change.before)}</div>
                <div><span className="muted">After: </span>{resultText(change.after)}</div>
              </div>;
            })}
          </div>
        </details>;
      })}
      {impact?.standings.map(change => <details key={change.seasonId}>
        <summary>Season standings also change</summary>
        {(['driver', 'codriver'] as const).map(role => {
          const beforeClasses = change.before?.classStandings[role] || {};
          const afterClasses = change.after.classStandings[role];
          const groups = [
            { label: 'Overall', rows: changedStandings(change.before?.[role], change.after[role]) },
            ...[...new Set([...Object.keys(beforeClasses), ...Object.keys(afterClasses)])].sort().map(className => ({
              label: `Class ${className}`, rows: changedStandings(beforeClasses[className], afterClasses[className] || [])
            }))
          ].filter(group => group.rows.length);
          return groups.length ? <div key={role} className="review-list">
            <h3>{role === 'driver' ? 'Drivers' : 'Co-drivers'}</h3>
            {groups.map(group => <section key={group.label}>
              <h4>{group.label}</h4>
              {group.rows.map(({ before, after }) => <div key={after?.personId || before?.personId} className="review-row">
                <strong>{after?.name || before?.name}</strong>
                {before && after && before.name !== after.name && <div>Name: {before.name} → {after.name}</div>}
                <div>{show(before?.provisionalTotal)} → {show(after?.provisionalTotal)} points;
                  provisional rank {show(before?.provisionalRank)} → {show(after?.provisionalRank)};
                  confirmed rank {show(before?.rank)} → {show(after?.rank)}</div>
                <div>Starts {show(before?.starts)} → {show(after?.starts)};
                  eligibility {show(before?.eligibility)} → {show(after?.eligibility)};
                  pending {before ? String(before.pending) : '—'} → {after ? String(after.pending) : '—'}</div>
                <div>Classes {before?.classes.join(', ') || '—'} → {after?.classes.join(', ') || '—'}</div>
                <details><summary>Round contributions</summary>
                  <p>Before: {before?.rounds.map(round => `${snapshot.state.programmes.find(value => value.id === round.programmeId)?.name || 'Programme'} ${show(round.points)}${round.reason ? ` (${round.reason})` : ''}`).join('; ') || '—'}</p>
                  <p>After: {after?.rounds.map(round => `${snapshot.state.programmes.find(value => value.id === round.programmeId)?.name || 'Programme'} ${show(round.points)}${round.reason ? ` (${round.reason})` : ''}`).join('; ') || '—'}</p>
                </details>
              </div>)}
            </section>)}
          </div> : null;
        })}
      </details>)}
      {pending.pinned && <Notice kind="warning">The previous save has not been confirmed. Only retry this exact operation.</Notice>}
      <div className="button-row end">
        {(!pending.pinned || pending.recovered) && <Button onClick={onCancel} disabled={busy}>Back to editing</Button>}
        <Button variant="primary" onClick={onCommit} disabled={busy}>
          {integrated ? 'Stage reviewed changes' :
            pending.pinned ? 'Retry exact local save' : pending.backup !== undefined ? 'Replace local draft' : 'Save local draft'}
        </Button>
      </div>
    </section>
  </div>;
}

function Overview({ ctx, navigate }: { ctx: AppContext; navigate: (page: string) => void }) {
  const { snapshot, season, programme, entries } = ctx;
  const entryListOnly = programme?.sourceEvidence?.sourceStatus === 'entry list only';
  const source = snapshot.state.source;
  const pendingIdentity = snapshot.state.entries.reduce((count, entry) =>
    count + Number(entry.driverCreditMode === 'unknown' && Boolean(entry.driverLabel)) +
    Number(entry.codriverCreditMode === 'unknown' && Boolean(entry.codriverLabel)), 0);
  return <div className="stack">
    <div className="intro"><p className="eyebrow">{ctx.integrated ? 'YOUR ADMIN WORKSPACE' : 'YOUR LOCAL WORKSPACE'}</p>
      <h1>A calmer rally day starts here.</h1>
      <p>{ctx.integrated ? 'Prepare rallies and crews privately, or review corrections to existing classifications.' :
        'Prepare the rally once, then enter stage times into a ready-made grid. Results, positions and points are calculated from the inputs.'}</p>
    </div>
    <Notice kind="warning">{ctx.integrated ?
      'Changes remain in the working copy until you publish them through Review & publish.' :
      <><strong>Offline prototype only.</strong> No connection to the live site, no publishing, and no AI importer.
      This is a working draft, not an official results system.</>}</Notice>
    <div className="stats">
      <div><strong>{snapshot.state.seasons.length}</strong><span>Seasons</span></div>
      <div><strong>{snapshot.state.events.length}</strong><span>Rallies</span></div>
      <div><strong>{snapshot.state.programmes.length}</strong><span>Programmes</span></div>
      <div><strong>{snapshot.state.people.length}</strong><span>People</span></div>
    </div>
    <div className="two-column">
      <Card title={programme?.privatePreparation ? 'Private preparation' : entryListOnly ? 'Working entry list' : 'Ready for timing'} actions={<Button variant="primary" onClick={() => navigate('timing')}>{entryListOnly ? 'View entries' : 'Open timing'}</Button>}>
        {programme ? <>
          <p><strong>{programme.name}</strong>{season ? ` · ${season.name}` : ''}</p>
          <p>{entries.length} entrants · {programme.runs.length} stage runs</p>
          <p className="muted">{entryListOnly ? 'These are entered crews, not starts or a classification.' : programme.privatePreparation ?
            'This draft has no times or classification; use the existing reviewed results workflow when you are ready to enter them.' :
            'Stage totals, positions and points are never typed into this grid.'}</p>
        </> : <Empty>Create a rally programme, then add entrants and stage runs.</Empty>}
      </Card>
      <Card title="Your next checks" actions={<Button onClick={() => navigate('setup')}>Review setup</Button>}>
        <ul className="plain-list">
          <li>{pendingIdentity} role identities need a person/credit decision.</li>
          <li>{snapshot.state.programmes.filter(item => item.countsForChampionship === null || !item.policyId).length} programmes have unreviewed championship settings.</li>
          <li>Unknown championship rules do not prevent event timing.</li>
        </ul>
      </Card>
    </div>
    <Card title="Local data and recovery">
      <p>{source.description}</p>
      {source.revision !== undefined && <p>{ctx.integrated ? 'Working-copy source' : 'Offline source'} revision {source.revision},
        read {show(source.readTime)}.</p>}
      <p className="muted">Local revision {snapshot.revision}. {ctx.integrated ?
        'Unpublished edits remain in this admin tab. Use its normal backup, publish and History workflows.' :
        snapshot.durability === 'synthetic-indexeddb-not-guaranteed'
        ? 'Fictional data is stored in this browser and may be cleared or evicted. Backup and restore are unavailable.'
        : snapshot.durability === 'process-restart-only-no-fsync'
          ? 'Drafts survive normal process restarts; power-loss durability is not guaranteed.'
          : 'File sync is attempted; a separate backup is still required.'}</p>
      <Button onClick={() => navigate('recovery')}>History and backups</Button>
    </Card>
  </div>;
}

function EntryListOnly({ ctx }: { ctx: AppContext }) {
  const programme = ctx.programme;
  return <Card title={`Working entry list · ${ctx.programme?.name || ''}`}>
    <Notice kind="warning">This is an entry list, not a start list or classification. No stage times,
      results or points are inferred. Edit the evidence or start a results worksheet from the rally schedule.</Notice>
    {programme && <Button onClick={() => ctx.openProgramme(programme.id, 'setup')}>Open rally setup</Button>}
    <div className="table-scroll"><table><thead><tr><th>Car</th><th>Driver</th><th>Co-driver</th>
      <th>Class</th><th>Vehicle</th></tr></thead><tbody>
      {ctx.entries.map(entry => <tr key={entry.id}><td>{show(entry.car)}</td><td>{show(entry.driverLabel)}</td>
        <td>{show(entry.codriverLabel)}</td><td>{show(entry.className)}</td><td>{show(entry.vehicleLabel)}</td></tr>)}
    </tbody></table></div>
  </Card>;
}

function linkedView(ctx: AppContext): AppContext {
  const programme = ctx.programme, link = programme?.linkedTiming;
  if (!programme || !link) return ctx;
  const master = ctx.snapshot.state.programmes.find(item => item.id === link.masterProgrammeId);
  if (!master) return ctx;
  const runs = programme.runs.map(run => {
    const mapped = link.runs.find(item => item.targetRunId === run.id);
    const source = master.runs.find(item => item.id === mapped?.masterRunId);
    return source ? { ...run, included: source.included, status: source.status, retired: source.retired } : run;
  }).sort((a, b) => master.runs.findIndex(run => run.id === link.runs.find(item => item.targetRunId === a.id)?.masterRunId) -
    master.runs.findIndex(run => run.id === link.runs.find(item => item.targetRunId === b.id)?.masterRunId));
  const entries = ctx.entries.map(entry => {
    const mapped = link.entries.find(item => item.targetEntryId === entry.id);
    const source = ctx.snapshot.state.entries.find(item => item.id === mapped?.masterEntryId);
    const cells: Entry['cells'] = {};
    for (const mapping of link.runs) {
      const cell = source?.cells[mapping.masterRunId];
      if (cell && !(programme.manualTimingLinked && entry.status === 'DNS')) cells[mapping.targetRunId] = cell;
    }
    return { ...entry, cells };
  });
  return { ...ctx, programme: { ...programme, runs }, entries };
}

function SavedStageLabel({ ctx }: { ctx: AppContext }) {
  const programme = ctx.programme;
  if (!programme) return null;
  const active = programme.runs.filter(run => run.included && !run.retired && run.status === 'run');
  const isNr = competition(ctx.season?.league || '') === 'NR';
  return <details>
    <summary>Correct a saved stage label</summary>
    <p>Changes the label, not the times or stage order. Any affected NR references are updated in the same review.</p>
    <form className="form-grid" onSubmit={event => {
      event.preventDefault();
      const element = event.currentTarget, form = new FormData(element);
      const selected = active.find(run => run.id === String(form.get('run')));
      if (!selected) return;
      void ctx.propose({ type: 'classification.correct', programmeId: programme.id,
        reason: String(form.get('reason') || '').trim(), change: { kind: 'stage',
          id: isNr ? selected.label : selected.sourceEvidence?.originalStageId,
          label: String(form.get('label') || '').trim() } }, () => element.reset());
    }}>
      <label>Stage to rename<select name="run" required defaultValue="">
        <option value="">Choose a stage</option>{active.map(run => <option key={run.id} value={run.id}>{run.label}</option>)}</select></label>
      <label>Corrected stage label<input name="label" required maxLength={40} /></label>
      <label>Reason for stage label correction<input name="reason" required maxLength={150} /></label>
      <Button disabled={ctx.busy || !active.length}>Review stage label</Button>
    </form>
  </details>;
}

function LinkedReadOnly({ ctx, corrections }: { ctx: AppContext; corrections?: 'stage' | 'crew' }) {
  const [selectedId, setSelectedId] = useState('');
  const programme = ctx.programme, link = programme?.linkedTiming;
  if (!programme || !link) return null;
  const master = ctx.snapshot.state.programmes.find(item => item.id === link.masterProgrammeId);
  const rally = ctx.snapshot.state.events.find(item => item.id === programme.eventId);
  return <div className="stack">
    <Card title={`Linked RS round · ${programme.name}`}>
      <Notice kind="warning">This RS round is view-only here for stage timing. Its times and shared crew identities
        come from the NR master. RS car numbers, vehicles and stage labels can be corrected separately.</Notice>
      <p>Round date: {show(programme.date ?? rally?.date)}{programme.date === undefined ? ' (rally default)' : ''}
        {' · '}Round location: {show(programme.venue ?? rally?.venue)}{programme.venue === undefined ? ' (rally default)' : ''}</p>
      <Button onClick={() => ctx.openProgramme(link.masterProgrammeId, 'setup')}>Open NR master · {master?.name || 'programme'}</Button>
      <div className="table-scroll"><table><thead><tr><th>Entrant</th><th>Status</th><th>Class</th>
        {programme.runs.map(run => <th key={run.id}>{run.label}{!run.included ? ' · excluded' : ''}</th>)}</tr></thead>
        <tbody>{ctx.entries.map(entry => <tr key={entry.id}><td>{corrections === 'crew' ?
          <Button type="button" variant="quiet" onClick={() => setSelectedId(entry.id)}>{show(entry.car)} · {entry.driverLabel}</Button> :
          <>{show(entry.car)} · {entry.driverLabel}</>}</td>
          <td>{entry.status}</td><td>{show(entry.className)}</td>
          {programme.runs.map(run => <td key={run.id}>{show(entry.cells[run.id]?.value)}</td>)}</tr>)}</tbody>
      </table></div>
      {corrections === 'stage' && <SavedStageLabel ctx={ctx} />}
      {corrections === 'crew' && ctx.entries.filter(entry => entry.id === selectedId).map(entry =>
        <SavedEntryDetails key={entry.id} ctx={ctx} entry={entry} onSaved={() => setSelectedId('')} />)}
    </Card>
  </div>;
}

function WorkingSetup({ ctx }: { ctx: AppContext }) {
  const [runId, setRunId] = useState('');
  const [reason, setReason] = useState('');
  const programme = ctx.programme;
  if (!programme) return <Notice>Select an existing classification.</Notice>;
  const active = programme.runs.filter(run => run.included && !run.retired && run.status === 'run');
  const isNr = competition(ctx.season?.league || '') === 'NR';
  const independentRs = competition(ctx.season?.league || '') === 'RS' && !programme.linkedTiming;
  return <div className="stack">
    <h1>Season & rallies</h1>
    <Card title={programme.name}>
      <p>Existing stage programme: {programme.runs.map(run =>
        `${run.label} (${run.status}, ${run.included ? 'included' : 'excluded'})`).join(' · ')}</p>
      <Notice>The workspace does not assume 2027 rules. Check season scoring settings before publishing points.</Notice>
      {(isNr || independentRs) && <details>
        <summary>Add a crew to this {isNr ? 'NR' : 'RS'} classification</summary>
        <p>Choose the competitors and enter the class, status and stage times. Existing observations are retained;
          {isNr ? ' linked RS rounds do not automatically include this crew.' :
            ' for imported raw timing, use the existing time precision.'}</p>
        <form className="form-grid" onSubmit={event => {
          event.preventDefault();
          const element = event.currentTarget, form = new FormData(element);
          const text = (key: string) => String(form.get(key) || '').trim();
          void ctx.propose({ type: isNr ? 'nr.entry.add' : 'rs.entry.add', programmeId: programme.id, car: text('car'),
            driverId: text('driver'), codriverId: text('codriver'), className: text('class'),
            vehicle: text('vehicle'), status: text('status'),
            times: active.map(run => ({ runId: run.id, time: text(`time:${run.id}`) || null })),
            reason: text('reason') }, () => element.reset());
        }}>
          <label>Car number<input name="car" required pattern="[0-9]{1,8}" /></label>
          <label>Driver<select aria-label="Driver" name="driver" required defaultValue=""><option value="">Select a competitor</option>
            {ctx.snapshot.state.people.filter(person => person.sourceId && !person.mergedInto).map(person =>
              <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>
          <label>Co-driver<select aria-label="Co-driver" name="codriver" defaultValue=""><option value="">No co-driver</option>
            {ctx.snapshot.state.people.filter(person => person.sourceId && !person.mergedInto).map(person =>
              <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>
          <label>Class<input name="class" required maxLength={160} /></label>
          <label>Vehicle<input name="vehicle" maxLength={160} /></label>
          <label>Status<select aria-label="Status" name="status" required defaultValue=""><option value="">Select a status</option>
            <option value="classified">Classified</option><option value="DNF">DNF</option>
            <option value="DNS">DNS</option></select></label>
          {active.map(run => <label key={run.id}>{run.label} time<input name={`time:${run.id}`}
            aria-label={`New crew time for ${run.label}`} placeholder="M:SS" /></label>)}
          <label>Reason for new crew<input name="reason" required maxLength={150} /></label>
          <Button disabled={ctx.busy || !active.length}>Review new {isNr ? 'NR' : 'RS'} crew</Button>
        </form>
      </details>}
      {competition(ctx.season?.league || '') === 'NR' && <details>
        <summary>Add an NR stage to this classification</summary>
        <p>Enter the stage time for each classified crew. A blank is allowed only for a non-classified crew.
          Existing source observations are retained; linked RS rounds do not automatically include the new stage.</p>
        <form className="form-grid" onSubmit={event => {
          event.preventDefault();
          const element = event.currentTarget, form = new FormData(element);
          const text = (key: string) => String(form.get(key) || '').trim();
          void ctx.propose({ type: 'nr.run.add', programmeId: programme.id, label: text('label'),
            values: ctx.entries.map(entry => ({ entryId: entry.id, time: text(`time:${entry.id}`) || null })),
            reason: text('reason') }, () => element.reset());
        }}>
          <label>New stage label<input name="label" required maxLength={40} /></label>
          <label>Reason for new stage<input name="reason" required maxLength={150} /></label>
          {ctx.entries.map(entry => <label key={entry.id}>Car {show(entry.car)} · {entry.driverLabel} ({entry.status})
            <input name={`time:${entry.id}`} aria-label={`New stage time for car ${show(entry.car)}`}
              placeholder="M:SS" required={entry.status === 'classified'} /></label>)}
          <Button disabled={ctx.busy || !ctx.entries.length}>Review new NR stage</Button>
        </form>
      </details>}
      {competition(ctx.season?.league || '') === 'RS' && <details>
        <summary>Add an RS stage to this classification</summary>
        <p>Enter a time for every classified crew. Leave a non-classified crew blank when no time was recorded.
          For imported raw timing, use the same decimal precision as the existing stage times.</p>
        <form className="form-grid" onSubmit={event => {
          event.preventDefault();
          const element = event.currentTarget, form = new FormData(element);
          const text = (key: string) => String(form.get(key) || '').trim();
          void ctx.propose({ type: 'rs.run.add', programmeId: programme.id, id: newId('run'),
            label: text('label'), values: ctx.entries.map(entry =>
              ({ entryId: entry.id, time: text(`time:${entry.id}`) || null })),
            reason: text('reason') }, () => element.reset());
        }}>
          <label>New RS stage label<input name="label" required maxLength={40} /></label>
          <label>Reason for new RS stage<input name="reason" required maxLength={150} /></label>
          {ctx.entries.map(entry => <label key={entry.id}>Car {show(entry.car)} · {entry.driverLabel} ({entry.status})
            <input name={`time:${entry.id}`} aria-label={`New RS stage time for car ${show(entry.car)}`}
              placeholder="M:SS" required={entry.status === 'classified'} /></label>)}
          <Button disabled={ctx.busy || !ctx.entries.length}>Review new RS stage</Button>
        </form>
      </details>}
      {(isNr || independentRs && programme.nrSnapshot) && <form className="form-grid" onSubmit={event => {
        event.preventDefault();
        void ctx.propose({ type: 'run.update', programmeId: programme.id, runId, reason,
          patch: { included: false, status: 'cancelled' } }, () => { setRunId(''); setReason(''); });
      }}>
        <label>{isNr ? 'NR' : 'RS'} stage to cancel<select aria-label={`${isNr ? 'NR' : 'RS'} stage to cancel`} required value={runId} onChange={event => setRunId(event.target.value)}>
          <option value="">Choose an active stage</option>{active.map(run =>
            <option key={run.id} value={run.id}>{run.label}</option>)}</select></label>
        <label>Cancellation reason<input required maxLength={150} value={reason}
          onChange={event => setReason(event.target.value)} /></label>
        {!isNr && <p>Removes the stage from this classification; its previous observations remain in History.
          Saved adjustments on this stage need review first.</p>}
        <Button disabled={ctx.busy || active.length < 2}>Review stage cancellation</Button>
      </form>}
      <SavedStageLabel ctx={ctx} />
    </Card>
    <LinkedRounds ctx={ctx} />
  </div>;
}

export default function App({ draftAccess, administration }: {
  draftAccess?: FictionalDraftAccess; administration?: {
    close(): void; signOut(): Promise<void>; publication: PublicationActions;
    openImport(year: number): Promise<boolean>;
    openIdentity(year: number, id: string): Promise<boolean>;
    openSettings(year: number, area: 'site' | 'season'): Promise<boolean>;
    openResultsImport(year: number): Promise<boolean>;
  }
}) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loadError, setLoadError] = useState('');
  const [page, setPage] = useState('overview');
  const [pdfMode, setPdfMode] = useState<'nr' | 'rs'>('rs');
  const [seasonId, setSeasonId] = useState('');
  const [programmeId, setProgrammeId] = useState('');
  const [bioPersonId, setBioPersonId] = useState('');
  const [numberPersonId, setNumberPersonId] = useState('');
  const [identityPersonId, setIdentityPersonId] = useState('');
  const [photoPersonId, setPhotoPersonId] = useState('');
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [intents, setIntents] = useState<SaveIntent[]>([]);
  const [message, setMessage] = useState<{ text: string; level: 'info' | 'success' | 'error' } | null>(null);

  useEffect(() => {
    let active = true;
    api.connect().then(async value => {
      const [saved, scope] = await Promise.all([api.listIntents(), api.readScope()]);
      if (active) {
        const selectedSeason = value.state.seasons.find(item => item.id === scope.seasonId);
        const selectedProgramme = value.state.programmes.find(item =>
          item.id === scope.programmeId && item.seasonId === selectedSeason?.id);
        setSeasonId(selectedSeason?.id || '');
        setProgrammeId(selectedProgramme?.id || '');
        setIntents(saved.intents);
        setSnapshot(value);
      }
    })
      .catch(error => { if (active) setLoadError(error instanceof Error ? error.message : 'Local connection failed.'); });
    return () => { active = false; };
  }, []);

  const season = snapshot?.state.seasons.find(item => item.id === seasonId) || snapshot?.state.seasons[0] || null;
  const programmes = useMemo(() => snapshot?.state.programmes.filter(item => item.seasonId === season?.id) || [], [snapshot, season?.id]);
  const programme = programmes.find(item => item.id === programmeId) || programmes[0] || null;
  const entries = useMemo(() => snapshot?.state.entries.filter(item => item.programmeId === programme?.id) || [],
    [snapshot, programme?.id]);

  const notify: AppContext['notify'] = (text, level = 'info') => setMessage({ text, level });
  useEffect(() => {
    if (!snapshot) return;
    void api.saveScope(season?.id || '', programme?.id || '').catch(error =>
      setMessage({ text: `Could not remember the selected workspace: ${error instanceof Error ? error.message : 'local save failed'}`, level: 'error' }));
  }, [snapshot, season?.id, programme?.id]);
  async function refresh() {
    const value = await api.readState();
    setSnapshot(value);
  }
  async function refreshConflict() {
    try { await refresh(); }
    catch {
      setBlocked(true);
      notify('The changed local draft could not be read back. Preserve your edits and inspect recovery before continuing.', 'error');
    }
  }
  async function propose(command: Command, onSaved?: (snapshot: Snapshot) => void | Promise<void>) {
    if (!snapshot || busy || blocked || pending || intents.length) return;
    setBusy(true);
    setMessage(null);
    const operation: Operation = { operationId: newId('operation'), expectedRevision: snapshot.revision, command };
    try {
      const review = await api.preview(operation);
      setPending({ operation, preview: review, onSaved, pinned: false });
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not preview the local edit.', 'error');
      if (error instanceof api.LocalApiError && error.code === 'revision_conflict') await refreshConflict();
    } finally { setBusy(false); }
  }
  async function restore(backup: unknown, onSaved?: (snapshot: Snapshot) => void | Promise<void>) {
    if (!snapshot || busy || blocked || pending || intents.length) return;
    setPending({
      operation: { operationId: newId('restore'), expectedRevision: snapshot.revision,
        command: { type: 'backup.restore', confirm: 'replace-local-draft' } },
      preview: null, backup, onSaved, pinned: false
    });
  }
  async function savePending() {
    if (!pending || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      try { await api.prepareIntent(pending.operation, pending.backup); }
      catch (error) {
        if (error instanceof api.LocalApiError) {
          setPending(null);
          try { setIntents((await api.listIntents()).intents); }
          catch { setBlocked(true); }
          notify(`No save was sent. The local operation could not be prepared. ${error.message}`, 'error');
        } else {
          setPending({ ...pending, pinned: true });
          notify(`No save was sent. The local operation could not be prepared; retry this exact operation. ${
            error instanceof Error ? error.message : 'Local preparation failed.'}`, 'error');
        }
        return;
      }
      const result = await api.executeVerified(pending.operation, pending.backup);
      let updated: Snapshot;
      try { updated = await api.readState(); }
      catch {
        setBlocked(true);
        setPending(null);
        notify(`Local save ${result.revision} has a receipt, but readback failed. Stop changes and inspect the local draft.`, 'error');
        return;
      }
      setSnapshot(updated);
      setPending(null);
      notify(`${result.description}. ${administration ? 'Not published. Working-copy' : 'Local'} revision ${result.revision}.`, 'success');
      if (pending.onSaved) {
        try { await pending.onSaved(updated); }
        catch (error) {
          notify(`The local save succeeded, but follow-up cleanup needs attention: ${error instanceof Error ? error.message : 'unknown error'}`, 'error');
        }
      }
      try {
        await api.resolveIntent(pending.operation.operationId, 'acknowledge');
        setIntents((await api.listIntents()).intents);
      } catch (error) {
        setBlocked(true);
        notify(`The local save has a receipt, but pending-operation cleanup could not be verified. Reload recovery before editing. ${
          error instanceof Error ? error.message : ''}`, 'error');
      }
    } catch (error) {
      const code = error instanceof api.LocalApiError ? error.code : '';
      if (code === 'not_seen') setPending({ ...pending, pinned: true });
      else if (code === 'readback_incomplete') { setBlocked(true); setPending(null); }
      else if (code === 'revision_conflict') { setPending(null); await refreshConflict(); }
      notify(error instanceof Error ? error.message : 'Local save failed.', 'error');
    } finally { setBusy(false); }
  }
  async function resolveRecovery(intent: SaveIntent, action: 'retry' | 'acknowledge' | 'discard') {
    if (!snapshot || busy || blocked || pending) return;
    setBusy(true);
    setMessage(null);
    try {
      if (action === 'retry') {
        if (intent.receipt) throw new Error('This operation already has a receipt; acknowledge its readback instead.');
        if (intent.operation.expectedRevision !== snapshot.revision) {
          throw new Error('The local draft changed since this operation was prepared. Discard this pending intent and review the edit again.');
        }
        const review = intent.operation.command.type === 'backup.restore' ? null : await api.preview(intent.operation);
        setPending({ operation: intent.operation, backup: intent.backup, preview: review, pinned: true, recovered: true });
      } else {
        const current = await api.readState();
        if (action === 'acknowledge' && (!intent.receipt || current.revision < intent.receipt.revision)) {
          throw new Error('The saved receipt cannot yet be verified against the current local draft.');
        }
        await api.resolveIntent(intent.operation.operationId, action);
        setSnapshot(current);
        setIntents((await api.listIntents()).intents);
        notify(action === 'acknowledge' ? 'Saved operation and current draft were read back.' :
          'The uncommitted pending operation was discarded; no results were changed.', 'success');
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not resolve the pending local operation.', 'error');
      if (error instanceof api.LocalApiError && error.code === 'revision_conflict') await refreshConflict();
    } finally { setBusy(false); }
  }
  function openProgramme(id: string, targetPage = 'timing') {
    const found = snapshot?.state.programmes.find(item => item.id === id);
    if (found) setSeasonId(found.seasonId);
    setProgrammeId(id);
    setPage(targetPage);
  }
  if (loadError) return <main className="fatal"><Notice kind="error">{loadError}</Notice>
    <p>{administration ? 'Return to the existing admin and reload its current working copy.' :
      'Start the prototype with its local launcher. It cannot be opened directly as a file or connected to production.'}</p>
    {administration && <Button onClick={() => administration.close()}>Return to existing admin</Button>}</main>;
  if (!snapshot) return <main className="fatal"><p>{administration ? 'Opening the admin working copy…' : 'Opening the local draft…'}</p></main>;
  async function openAdvanced(open: () => Promise<boolean>) {
    setBusy(true);
    try {
      if (await open()) {
        await refresh();
        setPage('publication');
      }
    } catch (error) {
      notify(error && typeof error === 'object' && 'message' in error && typeof error.message === 'string'
        ? error.message : 'Could not open the advanced tool.', 'error');
    } finally { setBusy(false); }
  }
  const ctx: AppContext = { snapshot, season, programme, entries, integrated: Boolean(administration),
    busy: busy || blocked || intents.length > 0 || Boolean(pending),
    propose, refresh, notify, openProgramme, openSeason: id => { setSeasonId(id); setProgrammeId(''); }, restore };
  const visible = linkedView(ctx);
  return <div className="app-shell">
    <a className="skip-link" href="#main">Skip to content</a>
    <aside className="sidebar">
      <div className="brand"><strong>NRRally</strong><span>{administration ? 'ADMIN V2' : 'ADMIN PROTOTYPE'}</span></div>
      <div className="local-badge">{administration ? 'UNPUBLISHED WORKING COPY' : 'LOCAL DRAFT ONLY'}</div>
      <nav aria-label="Administration">
        {pages.map(([id, label]) => <button key={id} type="button" className={page === id ? 'nav-item active' : 'nav-item'}
          aria-current={page === id ? 'page' : undefined} disabled={busy} onClick={() => setPage(id)}>{label}</button>)}
        {administration && <button type="button" className={page === 'pdf-exports' ? 'nav-item active' : 'nav-item'}
          aria-current={page === 'pdf-exports' ? 'page' : undefined} disabled={busy}
          onClick={() => { setPdfMode('rs'); setPage('pdf-exports'); }}>PDF exports</button>}
        {administration && <button type="button" className={page === 'admin-guide' ? 'nav-item active' : 'nav-item'}
          aria-current={page === 'admin-guide' ? 'page' : undefined} disabled={busy || Boolean(pending)}
          onClick={() => setPage('admin-guide')}>Admin guide</button>}
      </nav>
      {administration ? <div className="stack">
        <Button disabled={busy || Boolean(pending)} onClick={() => setPage('publication')}>Review & publish</Button>
        <Button disabled={busy} onClick={() => {
          void administration.signOut().catch(error =>
            notify(error instanceof Error ? error.message : 'Could not sign out.', 'error'));
        }}>Sign out</Button>
        <p className="side-note">Publishing records the signed-in administrator and changes in History.</p>
      </div> : <p className="side-note">No live connection.<br />No publishing.</p>}
    </aside>
    <div className="workspace">
      <header className="topbar">
        <div><strong>Administration workspace</strong><span className="muted"> · {administration ? 'working-copy' : 'local'} revision {snapshot.revision}</span>{' '}
          <Button type="button" disabled={busy || blocked || Boolean(pending)} onClick={() => {
            void refresh().then(() => notify(`${administration ? 'Working copy' : 'Local draft'} refreshed. Unfinished edits remain open for review.`, 'info'))
              .catch(error => notify(error instanceof Error ? error.message : 'Could not refresh the local draft.', 'error'));
          }}>{administration ? 'Refresh working copy' : 'Refresh local draft'}</Button></div>
        {page !== 'pdf-exports' && <div className="selectors">
          <label>Season <select aria-label="Season" value={season?.id || ''} onChange={event => {
            setSeasonId(event.target.value); setProgrammeId('');
          }}><option value="" disabled>Select a season</option>
            {snapshot.state.seasons.map(item => <option key={item.id} value={item.id}>{competitionLabel(item.league)} {item.year || ''} · {item.name}{item.workingCatalogueOnly ? ' (working calendar)' : item.privatePreparation ? ' (private plan)' : ''}</option>)}</select></label>
          <label>Programme <select aria-label="Programme" value={programme?.id || ''} onChange={event => setProgrammeId(event.target.value)}>
            <option value="" disabled>Select a programme</option>
            {programmes.map(item => <option key={item.id} value={item.id}>{item.name}{item.sourceEvidence?.sourceStatus === 'entry list only' ? ' (entry list only)' : ''}</option>)}</select></label>
        </div>}
      </header>
      <main id="main" className="content">
        {page !== 'pdf-exports' && season?.workingCatalogueOnly && <Notice>This season currently shows its working calendar. Use Season &amp; rallies to prepare
          a results worksheet. The calendar alone does not establish a classification or points.</Notice>}
        {page !== 'pdf-exports' && administration && season && Number(season.year) > 2026 && !season.workingCatalogueOnly &&
          !season.privatePreparation && <Notice kind="warning">Points are available only when a supported profile is configured.
            Timing changes use the existing review and publish workflow; unsupported rules remain held.</Notice>}
        {message && <div className="message"><Notice kind={message.level}>{message.text}</Notice>
          <Button variant="quiet" aria-label="Dismiss message" onClick={() => setMessage(null)}>Dismiss</Button></div>}
        {blocked && <Notice kind="error">Editing is stopped because a save could not be verified.
          {snapshot.durability === 'synthetic-indexeddb-not-guaranteed'
            ? ' Preserve unfinished inputs and reload the fictional recovery screen before continuing.'
            : ' Preserve the local files and inspect recovery before continuing.'}</Notice>}
        {intents.length > 0 && <Card title="Resolve pending local saves">
          <Notice kind="warning">Editing is paused until each interrupted local operation is checked. A receipt and current-draft readback determine whether it was saved.</Notice>
          <div className="review-list">{intents.map(intent => <div className="review-row" key={intent.operation.operationId}>
            <strong>{intent.receipt?.description || intent.operation.command.type}</strong>
            <p>{intent.receipt ? `Saved at local revision ${intent.receipt.revision}; verify the current draft and acknowledge the receipt.` :
              `No receipt is present in the current draft. Prepared for revision ${intent.operation.expectedRevision}; current revision ${snapshot.revision}.`}</p>
            <div className="button-row">
              {intent.receipt ? <Button disabled={busy} onClick={() => void resolveRecovery(intent, 'acknowledge')}>Acknowledge checked save</Button> : <>
                <Button disabled={busy || intent.operation.expectedRevision !== snapshot.revision}
                  onClick={() => void resolveRecovery(intent, 'retry')}>Review exact operation</Button>
                <Button disabled={busy} onClick={() => void resolveRecovery(intent, 'discard')}>Discard unsaved operation</Button>
              </>}
            </div>
          </div>)}</div>
        </Card>}
        {page === 'overview' && <Overview ctx={ctx} navigate={setPage} />}
        {page === 'admin-guide' && administration && <AdminGuide onNavigate={destination => {
          if (destination === 'pdf-exports') setPdfMode('rs');
          setPage(destination);
        }} />}
        {page === 'publication' && administration &&
          <Publication actions={administration.publication} disabled={ctx.busy} onBusy={setBusy} refresh={refresh}
            openPdfExports={() => {
              setPdfMode(competition(season?.league || '') === 'NR' ? 'nr' : 'rs');
              setPage('pdf-exports');
            }} />}
        {page === 'pdf-exports' && administration &&
          <PdfExports initialYear={season?.year ? Number(season.year) : undefined} initialMode={pdfMode}
            actions={administration.publication} disabled={busy} onBusy={setBusy} />}
        {page === 'setup' && (administration ? <><Setup ctx={ctx} />
          {programme?.linkedTiming ? <LinkedReadOnly key={programme.id} ctx={visible} corrections="stage" /> :
            programme?.sourceEvidence?.sourceStatus === 'entry list only' ? <EntryListOnly ctx={ctx} /> :
            programme && !programme.privatePreparation ? <WorkingSetup key={programme.id} ctx={ctx} /> : null}
            {season && !season.privatePreparation && <details>
              <summary>Advanced season settings</summary>
              <Button type="button" disabled={ctx.busy} onClick={() =>
                void openAdvanced(() => administration.openSettings(Number(season.year), 'season'))}>Open advanced season settings</Button>
              {season.id.startsWith('season:nr:') && <Button type="button" disabled={ctx.busy} onClick={() =>
                void openAdvanced(() => administration.openResultsImport(Number(season.year)))}>Import NR classification</Button>}
            </details>}</> :
          programme?.linkedTiming ? <LinkedReadOnly ctx={visible} /> : <><Setup ctx={ctx} /><LinkedRounds ctx={ctx} /></>)}
        {page === 'people' && (administration ? <><Card title="People & vehicles">
          <Notice>New competitors, names, spellings, biographies, photos and private numbers can be reviewed here.</Notice>
          <NewCompetitor ctx={ctx} />
          <div className="table-scroll"><table><thead><tr><th>Name</th><th>Aliases</th><th>Profile</th></tr></thead><tbody>
            {snapshot.state.people.map(person => <tr key={person.id}><td>{person.name}</td>
              <td>{person.aliases.join(', ')}</td><td>{person.sourceId &&
                <div className="button-row"><Button type="button" disabled={ctx.busy}
                  aria-label={`Edit ${person.name} biography`} onClick={() => setBioPersonId(person.id)}>Biography</Button>
                <Button type="button" disabled={ctx.busy} aria-label={`Edit ${person.name} name and spellings`}
                  onClick={() => setIdentityPersonId(person.id)}>Name &amp; spellings</Button>
                <Button type="button" disabled={ctx.busy} aria-label={`Edit ${person.name} private numbers`}
                  onClick={() => setNumberPersonId(person.id)}>Private numbers</Button>
                <Button type="button" disabled={ctx.busy} aria-label={`Edit ${person.name} photo`}
                  onClick={() => setPhotoPersonId(person.id)}>Photo</Button>
                <Button type="button" disabled={ctx.busy} aria-label={`Advanced identity review for ${person.name}`}
                  onClick={() => void openAdvanced(() => administration.openIdentity(Number(ctx.season?.year), person.sourceId || ''))}>
                  Advanced identity review</Button></div>}</td></tr>)}</tbody></table></div>
          {snapshot.state.people.filter(person => person.id === bioPersonId).map(person =>
            <BiographyEditor key={person.id} ctx={ctx} person={person} />)}
          {snapshot.state.people.filter(person => person.id === numberPersonId).map(person =>
            <CompetitorNumbersEditor key={person.id} ctx={ctx} person={person} />)}
          {snapshot.state.people.filter(person => person.id === identityPersonId).map(person =>
            <CompetitorIdentityEditor key={person.id} ctx={ctx} person={person} />)}
          {snapshot.state.people.filter(person => person.id === photoPersonId).map(person =>
            <CompetitorPhotoEditor key={person.id} ctx={ctx} person={person} openBackups={() => setPage('publication')} />)}
        </Card><VehicleDirectory ctx={ctx} /></> : <People ctx={ctx} />)}
        {page === 'timing' && (administration && programme?.sourceEvidence?.sourceStatus === 'entry list only' ? <EntryListOnly ctx={ctx} /> :
          programme?.linkedTiming ? <LinkedReadOnly key={programme.id} ctx={visible} corrections={administration ? 'crew' : undefined} /> :
          <Timing key={programme?.id || 'none'} ctx={ctx} />)}
        {page === 'results' && (administration && programme?.sourceEvidence?.sourceStatus === 'entry list only' ? <EntryListOnly ctx={ctx} /> :
          administration && programme?.privatePreparation ?
          <Card title="Private preparation"><Notice>This draft is not a classification. Open Entries &amp; timing to enter and review actual results in a private worksheet, then create a working classification.</Notice></Card> :
          <Results ctx={visible} />)}
        {page === 'recovery' && (administration ? <><ActiveRallyEditor ctx={ctx} /><SiteBasicsEditor ctx={ctx} /><SiteLinksEditor ctx={ctx} /><Card title="Recovery">
          <Notice>Review &amp; publish includes working backups and History. Unfinished inputs exist only while this workspace is open; they are not durable backups.</Notice>
          <Button type="button" disabled={ctx.busy} onClick={() =>
            void openAdvanced(() => administration.openImport(Number(ctx.season?.year)))}>Open document import</Button>
          <div className="button-row">
            <Button type="button" disabled={ctx.busy} onClick={() =>
              void openAdvanced(() => administration.openSettings(Number(ctx.season?.year), 'site'))}>Open advanced site settings</Button>
            <Button type="button" disabled={ctx.busy} onClick={() => setPage('publication')}>Open review and History</Button>
          </div>
          <details><summary>Classic admin fallback</summary>
            <p className="muted">Use only if an exceptional operation is missing or the main workspace cannot complete it.</p>
            <Button type="button" disabled={ctx.busy} onClick={() => {
              try { administration.close(); }
              catch (error) {
                notify(error && typeof error === 'object' && 'message' in error && typeof error.message === 'string'
                  ? error.message : 'Could not leave the workspace.', 'error');
              }
            }}>Open classic fallback</Button>
          </details>
        </Card>
          {Boolean(snapshot.state.source.unmatchedClassAssignments?.length) &&
            <Card title="Unmatched class drafts">
              <Notice kind="warning">These private drafts no longer have an available classification.
                Removing a draft does not change results and can be undone through History.</Notice>
              {snapshot.state.source.unmatchedClassAssignments?.map(record =>
                <details key={JSON.stringify([record.year, record.mode, record.resultId, record.car])}>
                  <summary>{record.year} · {record.mode.toUpperCase()} · {record.resultId} · car {record.car} · {record.className}</summary>
                  <FormRecovery key={snapshot.revision} ctx={ctx}
                    formKey={`unmatched-class:${record.year}:${record.mode}:${record.resultId}:${record.car}`}
                    base={String(snapshot.revision)} label="unmatched class draft" className="form-grid"
                    onSubmit={event => {
                      event.preventDefault();
                      const form = new FormData(event.currentTarget);
                      void ctx.propose({ type: 'classAssignment.removeUnmatched', year: record.year,
                        mode: record.mode, resultId: record.resultId, car: record.car,
                        confirmRemove: form.get('confirm') === 'on' });
                    }}>
                    <label className="check"><input type="checkbox" name="confirm" required />
                      I reviewed this unmatched draft and want to remove it.</label>
                    <Button disabled={ctx.busy}>Review removal</Button>
                  </FormRecovery>
                </details>)}
            </Card>}
          {snapshot.state.programmes.some(item => item.staleAdjustments?.length) &&
            <Card title="Mismatched adjustment details">
              <Notice kind="warning">These retained details do not match the current classification.
                Review the existing classification before archiving; archiving does not change results.</Notice>
              {snapshot.state.programmes.flatMap(item => (item.staleAdjustments || []).filter(record =>
                typeof record.car === 'string').map(record => {
                const car = String(record.car);
                return <details key={JSON.stringify([item.id, car])}>
                  <summary>{item.name} · car {car}</summary>
                  <pre>{JSON.stringify(record, null, 2)}</pre>
                  <FormRecovery key={snapshot.revision} ctx={ctx}
                    formKey={`programme:${item.id}:adjustment-conflict:${car}`}
                    base={String(snapshot.revision)} label="adjustment reconciliation" className="form-grid"
                    onSubmit={event => {
                      event.preventDefault();
                      const form = new FormData(event.currentTarget);
                      void ctx.propose({ type: 'penalty.reconcile', programmeId: item.id, car,
                        reason: fieldText(form, 'reason'), confirmArchive: form.get('confirm') === 'on' });
                    }}>
                    <Field label={`Reason to archive details for car ${car}`}>{id =>
                      <input id={id} name="reason" required maxLength={150} />}</Field>
                    <label className="check"><input type="checkbox" name="confirm" required />
                      I compared these details with the current classification.</label>
                    <Button disabled={ctx.busy}>Review archive and use current aggregate</Button>
                  </FormRecovery>
                </details>;
              }))}
            </Card>}
          {Boolean(snapshot.state.source.unmatchedAdjustments?.length ||
            snapshot.state.source.unmatchedAdjustmentArchive?.length) && <Card title="Unmatched adjustment details">
            <Notice kind="warning">These private details no longer have an available v2 classification.
              They remain in backups and History. Check the existing admin before archiving; this does not change results.</Notice>
            {snapshot.state.source.unmatchedAdjustments?.map(record =>
              <details key={JSON.stringify([record.year, record.mode, record.resultId, record.car])}>
                <summary>{record.year} · {record.mode.toUpperCase()} · {record.resultId} · car {record.car}</summary>
                <pre>{JSON.stringify(record, null, 2)}</pre>
                <FormRecovery key={snapshot.revision} ctx={ctx}
                  formKey={`unmatched:${record.year}:${record.mode}:${record.resultId}:${record.car}`}
                  base={String(snapshot.revision)} label="unmatched adjustment reconciliation" className="form-grid"
                  onSubmit={event => {
                    event.preventDefault();
                    const form = new FormData(event.currentTarget);
                    void ctx.propose({ type: 'penalty.reconcileUnmatched', year: record.year, mode: record.mode,
                      resultId: record.resultId, car: record.car, reason: fieldText(form, 'reason'),
                      confirmArchive: form.get('confirm') === 'on' });
                  }}>
                  <Field label={`Reason to archive unmatched car ${record.car}`}>{id =>
                    <input id={id} name="reason" required maxLength={150} />}</Field>
                  <label className="check"><input type="checkbox" name="confirm" required />
                    I reviewed these retained details in the existing admin.</label>
                  <Button disabled={ctx.busy}>Review unmatched archive</Button>
                </FormRecovery>
              </details>)}
            {Boolean(snapshot.state.source.unmatchedAdjustmentArchive?.length) && <details>
              <summary>Archived unmatched details ({snapshot.state.source.unmatchedAdjustmentArchive?.length})</summary>
              <pre>{JSON.stringify(snapshot.state.source.unmatchedAdjustmentArchive, null, 2)}</pre>
            </details>}
          </Card>}</> : <Recovery ctx={ctx} draftAccess={draftAccess} />)}
      </main>
    </div>
    {pending && <Review integrated={Boolean(administration)} pending={pending} snapshot={snapshot} busy={busy}
      onCancel={() => setPending(null)} onCommit={savePending} />}
  </div>;
}
