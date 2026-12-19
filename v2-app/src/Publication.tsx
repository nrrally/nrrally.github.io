import { useState } from 'react';
import type { PublicationActions, PublicationHistoryEntry, PublicationReview } from '../server/browser-admin.cjs';
import { Button, Card, Field, Notice } from './ui';

function failureMessage(error: unknown, fallback: string) {
  return error && typeof error === 'object' && 'message' in error && typeof error.message === 'string'
    ? error.message : fallback;
}

export default function Publication({ actions, disabled, onBusy, refresh, scope }: {
  actions: PublicationActions; disabled: boolean; onBusy(busy: boolean): void; refresh(): Promise<void>;
  scope?: { year: number; mode: 'nr' | 'rs' };
}) {
  const [state, setState] = useState<{ review?: PublicationReview; error?: string }>(() => {
    try { return { review: actions.review() }; }
    catch (error) { return { error: failureMessage(error, 'Could not load the review.') }; }
  });
  const [message, setMessage] = useState(state.review?.message || '');
  const [notice, setNotice] = useState('');
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [history, setHistory] = useState<PublicationHistoryEntry[] | null>(null);
  const [backup, setBackup] = useState<File | null>(null);
  const { review, error } = state;
  async function run(operation: () => Promise<void>, update: boolean) {
    onBusy(true);
    setNotice('');
    let failure = '';
    try { await operation(); }
    catch (error) { failure = failureMessage(error, 'The operation failed.'); }
    if (update) {
      try {
        const next = actions.review();
        setState({ review: next, error: failure });
        setMessage(next.message);
        try { await refresh(); }
        catch (error) {
          setState({ review: next, error: [failure, failureMessage(error, 'Could not refresh the workspace.')].filter(Boolean).join(' ') });
        }
      } catch (error) {
        setState({ error: [failure, failureMessage(error, 'Could not refresh the review.')]
          .filter(Boolean).join(' ') });
      }
    } else if (failure) setState({ review, error: failure });
    onBusy(false);
  }
  return <section className="stack">
    <h1>Review &amp; publish</h1>
    {notice && <Notice kind="success">{notice}</Notice>}
    {error && <Notice kind="error">{error}</Notice>}
    {review?.outcomeUncertain && <Notice kind="error">Saving is paused. Download your working backup and verify the previous save in History before retrying.</Notice>}
    {review && !review.changes.length && <Notice>There are no staged changes. Review an edit in the workspace first.</Notice>}
    {review && review.changes.length > 0 && <>
      <p>{review.privateOnly ? 'These changes are private. Saving records them in History without updating the public site.' :
        'Publishing saves all staged changes, updates the public copy and records the change in History.'} Unreviewed inputs are not included. Signed in as {review.actor}.</p>
      <Card title={`${review.changes.length} staged ${review.changes.length === 1 ? 'change' : 'changes'}`}>
        {review.changes.map((item, index) => <details key={index}>
          <summary>{item.kind === 'add' ? 'New' : item.kind === 'delete' ? 'Removed' : 'Changed'}: {item.label}</summary>
          {item.binary ? <p>{item.kind === 'delete' ? 'Photo removed.' : 'Photo uploaded.'}</p> :
            <pre className="source-evidence">{item.diff.map(line => `${line.t} ${line.s}`).join('\n')}
              {item.diff.length === 500 ? '\n…' : ''}</pre>}
        </details>)}
      </Card>
      {review.people.length > 0 && <Notice kind="warning">Publishing also adds competitor profiles: {review.people.map(
        ({ name, similar }) => similar ? `${name} (looks like ${similar}; check whether this is the same person)` : name
      ).join('; ')}.</Notice>}
      {review.unresolvedEntries.length > 0 && <Notice kind="warning">These entry-list names need identity review and will not be auto-added: {review.unresolvedEntries.join(', ')}.</Notice>}
      {review.errors.length > 0 && <Notice kind="error"><strong>Fix before publishing</strong>
        <ul>{review.errors.map((item, index) => <li key={index}>{item}</li>)}</ul></Notice>}
      {review.warnings.length > 0 && <details><summary>Checks to review ({review.warnings.length})</summary>
        <ul>{review.warnings.map((item, index) => <li key={index}>{item}</li>)}</ul>
      </details>}
      {review.hasPrivateNumbers && <Notice kind="warning">Working backups and History can include private MSA/RS numbers. Do not share them publicly.</Notice>}
      <form className="stack" onSubmit={event => {
        event.preventDefault();
        if (disabled || review.outcomeUncertain || review.errors.length || !message.trim()) return;
        void run(async () => {
          const result = await actions.save(review.revision, message);
          setHistory(null);
          setNotice(result.privateOnly ? 'Private changes saved to History. The public site is unchanged.' :
            `Published ${result.files} ${result.files === 1 ? 'change' : 'changes'}.`);
        }, true);
      }}>
        <label className="field">History description
          <input required maxLength={200} value={message} readOnly={review.messageLocked} onChange={event => setMessage(event.target.value)} />
        </label>
        <div className="button-row">
          <Button variant="primary" disabled={disabled || review.outcomeUncertain || review.errors.length > 0 || !message.trim()}>
            {review.privateOnly ? 'Save private changes' : 'Publish to the website'}
          </Button>
          <Button type="button" disabled={disabled || review.outcomeUncertain} onClick={() => setConfirmDiscard(true)}>Discard staged changes</Button>
        </div>
      </form>
      {confirmDiscard && <Notice kind="warning">Discard all staged changes and load the saved working copy?
        <div className="button-row">
          <Button type="button" disabled={disabled || review.outcomeUncertain} onClick={() => {
            setConfirmDiscard(false);
            void run(async () => { await actions.discard(review.revision); setNotice('Staged changes discarded.'); }, true);
          }}>Yes, discard changes</Button>
          <Button type="button" onClick={() => setConfirmDiscard(false)}>Keep changes</Button>
        </div>
      </Notice>}
    </>}
    <div className="button-row">
      <Button type="button" disabled={disabled} onClick={() => void run(actions.download, false)}>Download a working backup</Button>
      <Button type="button" disabled={disabled} onClick={() => void run(async () => setHistory(await actions.history()), false)}>Load History</Button>
    </div>
    {scope && <PdfExport key={`${scope.mode}:${scope.year}`} {...scope} actions={actions} disabled={disabled}
      run={operation => void run(operation, false)} notify={setNotice} />}
    <details>
      <summary>Restore a protected working backup</summary>
      <p className="muted">This stages a full replacement for review. Keep a fresh protected backup before starting.
        No data changes on the website until you publish.</p>
      <form className="stack" onSubmit={event => {
        event.preventDefault();
        if (!review || !backup || disabled || review.outcomeUncertain || review.changes.length) return;
        const form = event.currentTarget;
        void run(async () => {
          if (await actions.restore(review.revision, backup)) {
            form.reset(); setBackup(null);
            setNotice('Backup staged. Inspect the changes before publishing.');
          }

        }, true);
      }}>
        <label className="field">Working backup file
          <input type="file" accept=".json,application/json" required
            onChange={event => setBackup(event.currentTarget.files?.[0] || null)} />
        </label>
        <div><Button disabled={disabled || !backup || !review || review.outcomeUncertain || review.changes.length > 0}>Review backup restore</Button></div>
      </form>
    </details>
    {history && <Card title="Publication History">
      <p>Undo stages a change for review; it does not publish. Only changes that still match their saved version can be undone here. History does not store photo files.</p>
      {!history.length && <p>No publications recorded.</p>}
      {history.map(item => <details key={item.id}>
        <summary>{item.message} · {item.at}</summary>
        <p>{item.by} · {item.labels.join(', ')}</p>
        {item.undoable && review && !review.changes.length && !review.outcomeUncertain &&
          <Button type="button" disabled={disabled} onClick={() => void run(async () => {
            if (await actions.undo(review.revision, item.id)) setNotice('Undo staged. Review the changes before saving.');
          }, true)}>Review undo</Button>}
      </details>)}
    </Card>}
  </section>;
}

function PdfExport({ year, mode, actions, disabled, run, notify }: {
  year: number; mode: 'nr' | 'rs'; actions: PublicationActions; disabled: boolean;
  run(operation: () => Promise<void>): void; notify(message: string): void;
}) {
  const [choices, setChoices] = useState<Array<{ id: string; name: string }> | null>(null);
  const [id, setId] = useState('');
  return <details>
    <summary>Published classification PDF</summary>
    <p className="muted">{mode.toUpperCase()} {year}. Unpublished edits are never included.
      {year === 2026 && ' Authorized exports may include private competitor numbers; keep the file protected.'}</p>
    <div className="button-row">
      <Button type="button" disabled={disabled} onClick={() => run(async () => {
        const options = await actions.pdfChoices(year, mode);
        setChoices(options); setId(options[0]?.id || '');
      })}>Load published classifications</Button>
      {choices?.length ? <>
        <Field label="Published event or round">{fieldId =>
          <select id={fieldId} value={id} disabled={disabled} onChange={event => setId(event.currentTarget.value)}>
            {choices.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
          </select>}
        </Field>
        <Button type="button" disabled={disabled || !id} onClick={() =>
          run(async () => notify(await actions.downloadPdf(year, mode, id)))}>Export Classification PDF</Button>
      </> : choices && <p>No published classifications for this season and competition.</p>}
    </div>
  </details>;
}
