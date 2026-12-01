import { useState } from 'react';
import { Button, Card, Field, Notice } from './ui';

export type FictionalDraftAccess = {
  name: string;
  store?: { readPublicationState(): Promise<unknown> };
};
type DraftBackup = {
  sealDraft(snapshot: unknown, passphrase: string, source: string): Promise<Uint8Array>;
  openDraft(bytes: Uint8Array, passphrase: string, source: string): Promise<unknown>;
  restoreDraft(bytes: Uint8Array, passphrase: string, source: string, destination: string):
    Promise<{ revision: number; locked: boolean }>;
};
declare global {
  interface Window { NRRSyntheticBrowserBackup?: DraftBackup; }
}
const maxBytes = 17 * 1024 * 1024;

export default function SyntheticDraftBackup({ access }: { access?: FictionalDraftAccess }) {
  const [passphrase, setPassphrase] = useState('');
  const [destination, setDestination] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const backup = window.NRRSyntheticBrowserBackup;
  if (!access || !backup || window.location.protocol !== 'http:' ||
      !['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname)) return null;

  async function download() {
    if (!access?.store || !backup || busy) return;
    setBusy(true); setMessage('');
    try {
      const store = access.store;
      const snapshot = await store.readPublicationState();
      const bytes = await backup.sealDraft(snapshot, passphrase, access.name);
      if (JSON.stringify(await backup.openDraft(bytes, passphrase, access.name)) !== JSON.stringify(snapshot) ||
          JSON.stringify(await store.readPublicationState()) !== JSON.stringify(snapshot))
        throw new Error('The fictional draft changed during export; inspect and export again.');
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/json' }));
      const anchor = document.createElement('a');
      anchor.href = url; anchor.download = `fictional-draft-${access.name}.json`;
      document.body.appendChild(anchor); anchor.click(); anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage('Fictional encrypted draft file prepared. Reselect it to compare with the current draft.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Fictional draft export failed.'); }
    finally { setBusy(false); }
  }
  async function inspect(restore: boolean) {
    if (!access || !backup || !file || busy) return;
    setBusy(true); setMessage('');
    try {
      if (!file.size || file.size > maxBytes) throw new Error('The fictional draft file is empty or too large.');
      const bytes = new Uint8Array(await file.arrayBuffer());
      const saved = await backup.openDraft(bytes, passphrase, access.name);
      if (restore) {
        const result = await backup.restoreDraft(bytes, passphrase, access.name, destination);
        setMessage(`Separate fictional draft restored at revision ${result.revision}. ` +
          (result.locked ? 'Its publication outcome is held unknown; do not retry.' :
            'Publication is held pending provider and journal reconciliation.'));
      } else {
        if (!access.store) throw new Error('Open the source fictional draft to compare it.');
        if (JSON.stringify(saved) !== JSON.stringify(await access.store.readPublicationState()))
          throw new Error('The fictional file differs from the current draft.');
        setMessage('Fictional file matches the current draft. Independent file and passphrase custody are not verified.');
      }
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Fictional draft inspection failed.'); }
    finally { setBusy(false); }
  }
  return <Card title="Fictional browser draft backup rehearsal">
    <Notice kind="warning">Fictional data only. This copies saved draft state, buffers, receipts, intents and
      local publication lock, not unsaved input, journal records, provider data, a complete photo library or accounts.
      A file can be stale; compare provider and journal state before any publication.
      Independent file and passphrase custody are not verified.</Notice>
    <p>Source fictional draft: {access.name || 'enter its original name above'}. Restore creates a separate name and never replaces an existing draft.
      All restored drafts are held from publication; any restored publication lock is held as outcome unknown.
      A verified single-operation check can release its lock, but cannot clear the separate restored-draft hold.</p>
    <div className="form-grid">
      <Field label="Fictional draft backup passphrase">{id => <input id={id} type="password" value={passphrase}
        autoComplete="off" spellCheck={false} disabled={busy}
        onChange={event => { setPassphrase(event.target.value); setMessage(''); }} />}</Field>
      {access.store && <Button type="button" disabled={busy} onClick={() => void download()}>Download fictional draft file</Button>}
      <Field label="Reselect fictional draft file">{id => <input id={id} type="file" accept="application/json" disabled={busy}
        onChange={event => { setFile(event.target.files?.[0] || null); setMessage(''); }} />}</Field>
      {access.store && <Button type="button" disabled={busy || !file} onClick={() => void inspect(false)}>Check fictional draft file</Button>}
      <Field label="New fictional draft name">{id => <input id={id} value={destination}
        autoComplete="off" disabled={busy}
        onChange={event => { setDestination(event.target.value); setMessage(''); }} />}</Field>
      <Button type="button" disabled={busy || !file} onClick={() => void inspect(true)}>Restore separate fictional draft</Button>
    </div>
    {message && <Notice>{message}</Notice>}
  </Card>;
}
