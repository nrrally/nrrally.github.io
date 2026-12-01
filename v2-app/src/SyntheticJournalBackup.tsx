import { useState } from 'react';
import { Button, Card, Field, Notice } from './ui';

type Expected = { projectId: string; operation: string };
type Journal = {
  load(operation: string): Promise<unknown>;
  exportPortable(operation: string, passphrase: string): Promise<Uint8Array>;
  inspectPortable(bytes: Uint8Array, passphrase: string, expected: Expected): Promise<unknown>;
  restorePortable(bytes: Uint8Array, passphrase: string, expected: Expected):
    Promise<{ operation: string; status: string }>;
};
type Fixture = {
  kind: 'nrrally-fictional-journal-backup-ui-v1';
  projectId: string;
  journal: Journal;
  recoveryJournal?: Journal;
};
declare global {
  interface Window { NRRFictionalJournalBackupFixture?: Fixture; }
}
const maxBytes = 17 * 1024 * 1024;
function fixture(): Fixture | null {
  const value = window.NRRFictionalJournalBackupFixture;
  return window.location.protocol === 'http:' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname) &&
    value?.kind === 'nrrally-fictional-journal-backup-ui-v1' &&
    /^demo-[a-z0-9-]+$/.test(value.projectId) && value.projectId.length <= 80 ? value : null;
}

export default function SyntheticJournalBackup() {
  const [operation, setOperation] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const current = fixture();
  if (!current) return null;

  async function download() {
    if (!current || busy) return;
    setBusy(true); setMessage('');
    try {
      const bytes = await current.journal.exportPortable(operation, passphrase);
      const inspected = await current.journal.inspectPortable(bytes, passphrase, { projectId: current.projectId, operation });
      if (JSON.stringify(inspected) !== JSON.stringify(await current.journal.load(operation)))
        throw new Error('The fictional journal changed while exporting; inspect it again.');
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/json' }));
      const anchor = document.createElement('a');
      anchor.href = url; anchor.download = `fictional-journal-${operation}.json`;
      document.body.appendChild(anchor); anchor.click(); anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage('Fictional encrypted file prepared. Reselect it to check its contents.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Fictional backup export failed.'); }
    finally { setBusy(false); }
  }
  async function inspect(restore: boolean) {
    if (!current || !file || busy) return;
    setBusy(true); setMessage('');
    try {
      if (!file.size || file.size > maxBytes) throw new Error('The fictional backup file is empty or too large.');
      const bytes = new Uint8Array(await file.arrayBuffer());
      const expected = { projectId: current.projectId, operation };
      const inspected = await current.journal.inspectPortable(bytes, passphrase, expected);
      if (restore) {
        if (!current.recoveryJournal || current.recoveryJournal === current.journal)
          throw new Error('A separate fictional recovery journal is required.');
        const outcome = await current.recoveryJournal.restorePortable(bytes, passphrase, expected);
        setMessage(`Fictional record restored with status ${outcome.status}. Reconcile with the provider before any retry.`);
      } else {
        if (JSON.stringify(inspected) !== JSON.stringify(await current.journal.load(operation)))
          throw new Error('The fictional file does not match the current journal record.');
        setMessage('Fictional file matches the current journal record. This does not prove independent custody.');
      }
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Fictional backup inspection failed.'); }
    finally { setBusy(false); }
  }
  return <Card title="Fictional journal backup rehearsal">
    <Notice kind="warning">One fictional operation only, not a draft, full database or disaster backup.
      The provider and recovery journal are controlled fixtures; no independent storage or key custody is proven.</Notice>
    <div className="form-grid">
      <Field label="Fictional operation ID">{id => <input id={id} value={operation} autoComplete="off" disabled={busy}
        onChange={event => { setOperation(event.target.value); setMessage(''); }} />}</Field>
      <Field label="Fictional backup passphrase">{id => <input id={id} type="password" value={passphrase}
        autoComplete="off" spellCheck={false} disabled={busy}
        onChange={event => { setPassphrase(event.target.value); setMessage(''); }} />}</Field>
      <Button type="button" disabled={busy} onClick={() => void download()}>Download fictional journal file</Button>
      <Field label="Reselect fictional journal file">{id => <input id={id} type="file" accept="application/json" disabled={busy}
        onChange={event => { setFile(event.target.files?.[0] || null); setMessage(''); }} />}</Field>
      <Button type="button" disabled={busy || !file} onClick={() => void inspect(false)}>Check fictional journal file</Button>
      {current.recoveryJournal && <Button type="button" disabled={busy || !file}
        onClick={() => void inspect(true)}>Restore to separate fictional journal</Button>}
    </div>
    {message && <Notice>{message}</Notice>}
  </Card>;
}
