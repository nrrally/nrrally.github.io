import { useEffect, useRef, useState, type FormEventHandler, type ReactNode } from 'react';
import * as api from './api';
import type { AppContext, FormBuffer, FormField } from './types';
import { Button, Empty, Notice, newId } from './ui';

type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

function controls(form: HTMLFormElement): Control[] {
  return Array.from(form.elements).filter((element): element is Control =>
    (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) &&
    Boolean(element.name) && !(element instanceof HTMLInputElement && ['file', 'password', 'hidden'].includes(element.type)));
}

function fields(form: HTMLFormElement): FormField[] {
  return controls(form).map(element => ({
    name: element.name, type: element.type, value: element.value,
    ...(element instanceof HTMLInputElement && ['checkbox', 'radio'].includes(element.type) ?
      { checked: element.checked } : {})
  }));
}

async function digest(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
}

function compatible(form: HTMLFormElement, saved: FormField[]): boolean {
  const current = controls(form);
  return current.length === saved.length && current.every((element, index) => {
    const field = saved[index];
    if (element.name !== field.name || element.type !== field.type) return false;
    if (element instanceof HTMLSelectElement && !Array.from(element.options).some(option => option.value === field.value)) return false;
    return true;
  });
}

export default function FormRecovery({ ctx, formKey, base, label, locked = false, className, onSubmit, onRestore, watch, children }: {
  ctx: AppContext; formKey: string; base: string; label: string; locked?: boolean; className?: string;
  onSubmit: FormEventHandler<HTMLFormElement>; onRestore?: (fields: FormField[]) => void; watch?: string; children: ReactNode;
}) {
  const form = useRef<HTMLFormElement>(null);
  const [clientId] = useState(() => newId('form'));
  const sequence = useRef(0);
  const queued = useRef<Promise<void>>(Promise.resolve());
  const [buffers, setBuffers] = useState<FormBuffer[]>([]);
  const [baseDigest, setBaseDigest] = useState({ base: '', digest: '' });
  const [status, setStatus] = useState('');
  const [dirty, setDirty] = useState(false);
  const previousWatch = useRef(watch);
  const currentFormKey = useRef(formKey);
  currentFormKey.current = formKey;

  async function refresh() {
    const requestedKey = formKey;
    try {
      const saved = await api.listFormBuffers();
      if (currentFormKey.current === requestedKey) {
        setBuffers(saved.buffers.filter(item => item.formKey === requestedKey));
      }
    }
    catch (error) { ctx.notify(error instanceof Error ? error.message : 'Could not read unfinished forms.', 'error'); }
  }
  useEffect(() => { setBuffers([]); void refresh(); }, [formKey]);
  useEffect(() => {
    let active = true;
    void digest(base).then(value => { if (active) setBaseDigest({ base, digest: value }); })
      .catch(error => ctx.notify(error instanceof Error ? error.message : 'Could not verify the form context.', 'error'));
    return () => { active = false; };
  }, [base]);

  function preserve() {
    if (!form.current) return;
    const savedFields = fields(form.current), revision = ctx.snapshot.revision, capturedBase = base;
    const next = ++sequence.current;
    setDirty(true);
    setStatus(ctx.integrated ? 'Preserving unfinished form in this workspace…' : 'Saving unfinished form locally…');
    queued.current = queued.current.then(async () => {
      const baseHash = await digest(capturedBase);
      const result = await api.saveFormBuffer({ clientId, formKey, baseDigest: baseHash,
        baseRevision: revision, sequence: next, fields: savedFields });
      if (!result.saved) throw new Error('A newer unfinished form already exists.');
      if (next === sequence.current) setStatus(ctx.integrated ?
        'Unfinished form is held in this workspace only; closing it loses the copy.' : 'Unfinished form saved locally.');
    }).catch(error => {
      if (next === sequence.current) setStatus('Unfinished form could not be saved.');
      ctx.notify(error instanceof Error ? error.message : 'Could not preserve the unfinished form.', 'error');
    });
  }
  useEffect(() => {
    if (watch !== previousWatch.current) {
      previousWatch.current = watch;
      preserve();
    }
  }, [watch]);

  function restore(buffer: FormBuffer) {
    const current = form.current;
    if (!current || dirty || locked || buffer.formKey !== formKey || buffer.requiresReview ||
        buffer.baseRevision !== ctx.snapshot.revision || baseDigest.base !== base ||
        buffer.baseDigest !== baseDigest.digest || !compatible(current, buffer.fields)) {
      ctx.notify('This form or its context changed. Compare the saved values manually; nothing was applied.', 'error');
      return;
    }
    controls(current).forEach((element, index) => {
      const saved = buffer.fields[index];
      if (element instanceof HTMLInputElement && ['checkbox', 'radio'].includes(element.type)) {
        element.checked = Boolean(saved.checked);
      } else element.value = saved.value;
    });
    onRestore?.(buffer.fields);
    preserve();
    ctx.notify('Unfinished inputs restored into this form. Review the normal operation before saving.', 'info');
  }

  async function discard(buffer: FormBuffer) {
    try {
      await api.discardFormBuffer(buffer);
      await refresh();
      ctx.notify('That unfinished form copy was discarded; committed data was not changed.', 'success');
    } catch (error) { ctx.notify(error instanceof Error ? error.message : 'Could not discard the unfinished form.', 'error'); }
  }

  return <>
    <form ref={form} className={className} onSubmit={onSubmit} onChangeCapture={preserve}>{children}</form>
    {status && <small className="muted" role="status">{status}</small>}
    <details><summary>Recover unfinished {label} ({buffers.length} saved)</summary>
      <p>Saved copies are separate from committed data. {ctx.integrated &&
        'Copies exist only while this v2 workspace is open and are not included in backups. '}
        A changed revision or record is shown for manual comparison, never applied automatically.</p>
      <Button type="button" onClick={() => void refresh()}>Refresh form copies</Button>
      {buffers.map(buffer => {
        const ready = !dirty && !locked && buffer.formKey === formKey && !buffer.requiresReview &&
          buffer.baseRevision === ctx.snapshot.revision && baseDigest.base === base &&
          buffer.baseDigest === baseDigest.digest && Boolean(form.current && compatible(form.current, buffer.fields));
        return <div className="buffer-row" key={`${buffer.clientId}-${buffer.formKey}`}>
          <div><span>{buffer.updatedAt} · revision {buffer.baseRevision} · {buffer.fields.length} fields</span>
            {!ready && <small>Compare manually; this copy may be stale, from a backup, or the form already has edits.</small>}
            <details><summary>Inspect saved values</summary><pre className="review-operation">{buffer.fields.map(field =>
              `${field.name}: ${field.checked === undefined ? field.value : field.checked ? 'checked' : 'unchecked'}`).join('\n')}</pre></details>
          </div>
          <Button type="button" disabled={ctx.busy || !ready} onClick={() => restore(buffer)}>Restore into form</Button>
          <Button type="button" disabled={ctx.busy} onClick={() => void discard(buffer)}>Discard form copy</Button>
        </div>;
      })}
      {!buffers.length && <Empty>No saved copies of this form.</Empty>}
    </details>
    {dirty && !status && <Notice kind="warning">This form has unfinished inputs; wait for its local buffer to be saved before closing.</Notice>}
  </>;
}
