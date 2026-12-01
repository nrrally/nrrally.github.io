import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import * as api from './api';
import type { AppContext, Event } from './types';
import { Button, Card, Empty, Field, Notice, StaleFormNotice, fieldText, newId, show, useRecordGuard } from './ui';
import FormRecovery from './FormRecovery';
import SyntheticJournalBackup from './SyntheticJournalBackup';
import SyntheticDraftBackup, { type FictionalDraftAccess } from './SyntheticDraftBackup';

type Inspection = Awaited<ReturnType<typeof api.inspectBackup>>;
const MAX_BACKUP_BYTES = 15 * 1024 * 1024;

export function RallyDocuments({ ctx, event, readOnly = false }: { ctx: AppContext; event: Event; readOnly?: boolean }) {
  const record = (value: Event) => ({ id: value.id, documents: value.documents || [] });
  const guard = useRecordGuard(record(event));
  function add(eventForm: FormEvent<HTMLFormElement>) {
    eventForm.preventDefault();
    if (guard.stale || readOnly) return;
    const form = new FormData(eventForm.currentTarget);
    void ctx.propose({ type: 'event.update', eventId: event.id, patch: {
      documents: [...(event.documents || []), {
        title: fieldText(form, 'title'), url: fieldText(form, 'url'),
        date: fieldText(form, 'date'), kind: fieldText(form, 'kind')
      }]
    } }, snapshot => {
      const saved = snapshot.state.events.find(item => item.id === event.id);
      if (saved) guard.accept(record(saved));
    });
  }
  function remove(index: number) {
    if (guard.stale || readOnly) return;
    void ctx.propose({ type: 'event.update', eventId: event.id, patch: {
      documents: (event.documents || []).filter((_, position) => position !== index)
    } }, snapshot => {
      const saved = snapshot.state.events.find(item => item.id === event.id);
      if (saved) guard.accept(record(saved));
    });
  }
  return <div>
    <h3>Rally documents · {event.name}</h3>
    {readOnly && <Notice>This rally has a linked RS round, so its documents are view-only here.
      Edit them from the linked NR master.</Notice>}
    {guard.stale && <StaleFormNotice label="rally documents" reload={guard.reload} />}
    {event.documents?.length ? <ul className="plain-list">{event.documents.map((document, index) =>
      <li key={`${document.title}-${index}`}><strong>{document.title}</strong> · {show(document.kind)} · {show(document.date)}
        <div className="break-all muted">{show(document.url)}</div>
        {!readOnly && <Button disabled={ctx.busy || guard.stale} onClick={() => remove(index)}>Review rally document removal</Button>}
      </li>)}</ul> : <Empty>No local documents for this rally.</Empty>}
    {!readOnly && <details><summary>Add a document for {event.name}</summary>
      <FormRecovery ctx={ctx} formKey={`event:${event.id}:document:create`} base={guard.base}
        label="new rally document" locked={guard.stale} className="form-grid" onSubmit={add}
        key={`${event.id}:${guard.formKey}`}>
        <Field label="Title">{id => <input id={id} name="title" required />}</Field>
        <Field label="HTTPS URL">{id => <input id={id} name="url" type="url" />}</Field>
        <Field label="Date label">{id => <input id={id} name="date" />}</Field>
        <Field label="Kind">{id => <input id={id} name="kind" />}</Field>
        <div className="wide"><Button disabled={ctx.busy || guard.stale}>Review rally document</Button></div>
      </FormRecovery></details>}
  </div>;
}

export default function Recovery({ ctx, draftAccess }: { ctx: AppContext; draftAccess?: FictionalDraftAccess }) {
  const [backup, setBackup] = useState<unknown>(null);
  const [inspection, setInspection] = useState<Inspection | null>(null);
  const [migration, setMigration] = useState<Awaited<ReturnType<typeof api.readMigration>>['report']>(null);
  const [migrationError, setMigrationError] = useState('');
  const state = ctx.snapshot.state;
  const contentGuard = useRecordGuard(state.site);
  const selectedEvent = state.events.find(event => event.id === ctx.programme?.eventId);
  useEffect(() => {
    let active = true;
    api.readMigration().then(result => { if (active) setMigration(result.report); })
      .catch(error => { if (active) setMigrationError(error instanceof Error ? error.message : 'Migration report unavailable.'); });
    return () => { active = false; };
  }, []);

  function content(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void ctx.propose({ type: 'site.update', patch: {
      notice: fieldText(form, 'notice'), guideEdition: fieldText(form, 'guideEdition'),
      analytics: fieldText(form, 'analytics')
    } }, snapshot => contentGuard.accept(snapshot.state.site));
  }
  function addDocument(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (contentGuard.stale) return;
    void ctx.propose({ type: 'site.update', patch: { documents: [...state.site.documents, {
      title: fieldText(form, 'title'), url: fieldText(form, 'url'),
      date: fieldText(form, 'date'), kind: fieldText(form, 'kind')
    }] } }, snapshot => contentGuard.accept(snapshot.state.site));
  }
  async function download() {
    try {
      const data = await api.exportBackup();
      const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
      if (blob.size > MAX_BACKUP_BYTES) {
        throw new Error('This backup exceeds the 15 MiB restore limit and was not downloaded. Preserve the private draft directory; large-backup recovery is not supported.');
      }
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `nrrally-local-backup-revision-${ctx.snapshot.revision}.json`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      ctx.notify('Local backup prepared. Store it privately and independently of this prototype.', 'success');
    } catch (error) { ctx.notify(error instanceof Error ? error.message : 'Backup could not be created.', 'error'); }
  }
  async function inspect(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    setBackup(null);
    setInspection(null);
    if (!file) return;
    if (file.size > MAX_BACKUP_BYTES) {
      ctx.notify('This prototype accepts local backup files up to 15 MiB.', 'error');
      return;
    }
    try {
      const value: unknown = JSON.parse(await file.text());
      const report = await api.inspectBackup(value);
      setBackup(value);
      setInspection(report);
    } catch (error) {
      ctx.notify(error instanceof Error ? error.message : 'The backup is invalid.', 'error');
    }
  }
  async function recoverTiming(index: number) {
    try {
      const result = await api.importBackupBuffer(backup, index, newId('recovered'));
      const programme = state.programmes.find(item => item.id === result.programmeId);
      ctx.notify(`A separate timing buffer was copied for ${programme?.name || result.programmeId}. Open its timing sheet and compare before rebasing.`, 'success');
    } catch (error) {
      ctx.notify(error instanceof Error ? error.message : 'Timing-buffer recovery could not be confirmed; inspect saved buffers before retrying.', 'error');
    }
  }
  async function recoverForm(index: number) {
    try {
      await api.importBackupForm(backup, index, newId('recovered'));
      ctx.notify('A separate form copy was imported. Open that editor and compare its saved values manually.', 'success');
    } catch (error) {
      ctx.notify(error instanceof Error ? error.message : 'Form recovery could not be confirmed; inspect saved copies before retrying.', 'error');
    }
  }
  return <div className="stack">
    <div className="intro"><p className="eyebrow">KEEP CONTROL</p><h1>Content & recovery</h1>
      <p>{ctx.snapshot.durability === 'synthetic-indexeddb-not-guaranteed'
        ? 'Draft fictional notices and documents locally and inspect the history.'
        : 'Draft notices and documents locally, inspect the history, and keep an independent backup.'}</p></div>
    <SyntheticJournalBackup />
    <SyntheticDraftBackup access={draftAccess} />
    {migrationError && <Notice kind="warning">Migration report could not be read: {migrationError}</Notice>}
    {migration && <Card title="Private draft migration">
      <p>At migration, revision {migration.revision}: {migration.added.length} historical evidence fields
        attached and {migration.conflicts.length} items held. This is a local copy, not a publication.</p>
      {(migration.pending.operations || migration.pending.timingBuffers || migration.pending.formBuffers) > 0 &&
        <Notice kind="warning">At migration, unfinished work was retained and evidence was deferred:
          {' '}{migration.pending.operations} pending operations, {migration.pending.timingBuffers} timing buffers,
          {' '}{migration.pending.formBuffers} form buffers. Review the existing recovery controls.</Notice>}
      {migration.conflicts.length > 0 && <details><summary>Evidence held for review ({migration.conflicts.length})</summary>
        <ul className="plain-list">{migration.conflicts.map((item, index) => <li key={index}>
          <strong>{[item.collection, item.id, item.field].filter(Boolean).join(' · ') || 'Draft'}</strong>
          {' · '}{item.reason}</li>)}</ul></details>}
      <p className="muted">This report records the migration, not subsequent edits. It does not resolve held items automatically.</p>
    </Card>}
    <Card title="Local site content">
      <Notice>These fields do not change public pages, the guide, privacy settings or analytics. This prototype does not contain production analytics IDs.</Notice>
      {contentGuard.stale && <StaleFormNotice label="site content" reload={contentGuard.reload} />}
      <FormRecovery ctx={ctx} formKey="site:content" base={contentGuard.base} label="site content"
        locked={contentGuard.stale} className="form-grid" onSubmit={content} key={contentGuard.formKey}>
        <Field className="wide" label="Noticeboard / active rally notice">{id =>
          <textarea id={id} name="notice" defaultValue={state.site.notice} rows={3} />}</Field>
        <Field label="Reference guide edition" hint="Leave unknown editions blank; a year change does not update technical rules.">
          {id => <input id={id} name="guideEdition" defaultValue={state.site.guideEdition} />}</Field>
        <Field label="Local analytics intent">{id => <select id={id} name="analytics" defaultValue={state.site.analytics}>
          <option value="unchanged">Unchanged</option><option value="enabled">Enabled in local draft</option>
          <option value="disabled">Disabled in local draft</option></select>}</Field>
        <div className="wide"><Button disabled={ctx.busy || contentGuard.stale}>Review local content</Button></div>
      </FormRecovery>
    </Card>
    <Card title="Documents and links">
      <p className="muted">URLs are displayed as text; the isolated prototype never fetches them.</p>
      {state.site.documents.length ? <ul className="plain-list">{state.site.documents.map((document, index) =>
        <li key={`${document.title}-${index}`}><strong>{document.title}</strong> · {show(document.kind)} · {show(document.date)}
          <div className="break-all muted">{show(document.url)}</div>
          <Button disabled={ctx.busy || contentGuard.stale} onClick={() => void ctx.propose({
            type: 'site.update', patch: { documents: state.site.documents.filter((_, position) => position !== index) }
          }, snapshot => contentGuard.accept(snapshot.state.site))}>Review removal</Button></li>)}</ul> : <Empty>No site documents in this local draft.</Empty>}
      <details><summary>Add a site document</summary><FormRecovery ctx={ctx} formKey="site:document:create"
        base={contentGuard.base} label="new site document" locked={contentGuard.stale} className="form-grid" onSubmit={addDocument}>
        <Field label="Title">{id => <input id={id} name="title" required />}</Field>
        <Field label="HTTPS URL">{id => <input id={id} name="url" type="url" />}</Field>
        <Field label="Date label">{id => <input id={id} name="date" />}</Field>
        <Field label="Kind">{id => <input id={id} name="kind" />}</Field>
        <div className="wide"><Button disabled={ctx.busy || contentGuard.stale}>Review document</Button></div>
      </FormRecovery></details>
      {selectedEvent && <RallyDocuments key={selectedEvent.id} ctx={ctx} event={selectedEvent}
        readOnly={state.programmes.some(item => item.eventId === selectedEvent.id && Boolean(item.linkedTiming))} />}
    </Card>
    {(ctx.season?.sourceEvidence || selectedEvent?.sourceEvidence || ctx.programme?.sourceEvidence) && <Card title="Archived source evidence">
      <Notice>This is read-only evidence from the imported snapshot, not current live data.
        Historical links, source confirmations and extra starts shown here are not automatically active.
        URLs are text and are not fetched.</Notice>
      {state.source.revision !== undefined && <p className="muted">Source revision {state.source.revision}
        {state.source.readTime && ` · captured ${state.source.readTime}`}</p>}
      {ctx.season?.sourceEvidence?.archivedCalendar != null && <details><summary>Season calendar source · {ctx.season.name}</summary>
        <pre className="source-evidence">{JSON.stringify(ctx.season.sourceEvidence.archivedCalendar, null, 2)}</pre></details>}
      {selectedEvent?.sourceEvidence && <details><summary>Rally source · {selectedEvent.name}</summary>
        <pre className="source-evidence">{JSON.stringify(selectedEvent.sourceEvidence, null, 2)}</pre></details>}
      {ctx.programme?.sourceEvidence && <details><summary>Round source · {ctx.programme.name}</summary>
        <pre className="source-evidence">{JSON.stringify(ctx.programme.sourceEvidence, null, 2)}</pre></details>}
      {ctx.programme && state.entries.some(entry => entry.programmeId === ctx.programme?.id &&
        entry.sourceEvidence.archivedEntry != null) && <details><summary>Imported result rows · {ctx.programme.name}</summary>
        <p className="muted">Original source rows are read-only and do not change when the local draft is edited.</p>
        {state.entries.filter(entry => entry.programmeId === ctx.programme?.id && entry.sourceEvidence.archivedEntry != null)
          .map(entry => <details key={entry.id}><summary>Current car {entry.car} · {entry.driverLabel}</summary>
            <pre className="source-evidence">{JSON.stringify(entry.sourceEvidence.archivedEntry, null, 2)}</pre>
          </details>)}</details>}
    </Card>}
    <Card title="History">
      {state.history.length ? <ul className="history-list">{[...state.history].reverse().map(item =>
        <li key={item.id}><div><strong>{item.description}</strong><small>{item.at} · {item.actor}</small></div>
          <Button disabled={ctx.busy || Boolean(ctx.programme?.linkedTiming)} onClick={() => void ctx.propose({
            type: 'history.undo', historyId: item.id,
            ...(ctx.programme && !ctx.programme.linkedTiming ? { masterProgrammeId: ctx.programme.id } : {})
          })}>
            Review undo</Button></li>)}</ul> : <Empty>No local changes yet. The offline source is unchanged.</Empty>}
      <p className="muted">Undo refuses to overwrite a later edit to the same record; a reversed correction does not silently reconfirm finality.</p>
      {ctx.programme?.linkedTiming && <p className="muted">Select the NR master before reviewing an undo affecting its linked RS round.</p>}
    </Card>
    {ctx.snapshot.durability === 'synthetic-indexeddb-not-guaranteed' ? <Card title="Backup and restore">
      <Notice kind="warning">Backup and restore are unavailable in this fictional browser rehearsal. The normal workflow is unsupported; browser storage may be cleared or evicted. Do not use real data.</Notice>
    </Card> : <Card title="Backup and restore">
      <p>Export a private, checksummed backup of the committed local draft and saved unfinished timing and form buffers.
        Pending saves and inputs not yet saved to a local buffer are not included.</p>
      <Button variant="primary" type="button" disabled={ctx.busy} onClick={() => void download()}>Download local backup</Button>
      <details><summary>Inspect a local backup before replacing the draft</summary>
        <Field label="Backup file">{id => <input id={id} type="file" accept=".json,application/json" onChange={event => void inspect(event)} />}</Field>
        {inspection && <div className="stack">
          <p>Backup revision {inspection.sourceRevision}: {inspection.seasons} seasons, {inspection.events} rallies,
            {' '}{inspection.programmes} programmes, {inspection.entries} entries, {inspection.people} people and {inspection.history} history items.</p>
          <p>{inspection.timingBuffers.length} saved unfinished timing {inspection.timingBuffers.length === 1 ? 'buffer' : 'buffers'} in this backup.</p>
          <p>{inspection.formBuffers.length} saved unfinished form {inspection.formBuffers.length === 1 ? 'copy' : 'copies'} in this backup.</p>
          {!inspection.receiptLineageAvailable && <Notice kind="warning">This older backup has no operation receipts.
            Restore is blocked until uncertain operations can be reconciled; its saved buffers can still be inspected and copied.</Notice>}
          <Notice kind="warning">Restore replaces the committed draft only and retains a pre-restore backup.
            It never overwrites existing timing buffers; copy backed-up buffers separately after restoring a compatible draft.</Notice>
          <div><Button variant="danger" disabled={ctx.busy || !inspection.receiptLineageAvailable} onClick={() => void ctx.restore(backup)}>Review restore</Button></div>
          {inspection.timingBuffers.map((buffer, index) => <div className="buffer-row" key={`${buffer.programmeId}-${index}`}>
            <span>{buffer.programmeId} · {buffer.cells} cells · base revision {buffer.baseRevision} · {buffer.updatedAt}</span>
            <Button type="button" disabled={ctx.busy} onClick={() => void recoverTiming(index)}>Copy as separate timing buffer</Button>
          </div>)}
          {inspection.formBuffers.map((buffer, index) => <div className="buffer-row" key={`${buffer.formKey}-${index}`}>
            <span>{buffer.formKey} · {buffer.fields} fields · base revision {buffer.baseRevision} · {buffer.updatedAt}</span>
            <Button type="button" disabled={ctx.busy} onClick={() => void recoverForm(index)}>Copy as separate form buffer</Button>
          </div>)}
        </div>}
      </details>
    </Card>}
  </div>;
}
