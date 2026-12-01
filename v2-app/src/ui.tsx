import { useId, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import type { Entry, Programme } from './types';

export function orderProgrammeEntries(programme: Programme, entries: Entry[]): Entry[] {
  const byId = new Map(entries.map(entry => [entry.id, entry]));
  const selected = (programme.startList || []).map(id => byId.get(id)).filter((entry): entry is Entry => Boolean(entry));
  const selectedIds = new Set(selected.map(entry => entry.id));
  return [...selected, ...entries.filter(entry => !selectedIds.has(entry.id))];
}

export function useRecordGuard<T>(record: T) {
  const current = JSON.stringify(record);
  const [base, setBase] = useState(current);
  const [formKey, setFormKey] = useState(0);
  return {
    stale: base !== current,
    base,
    formKey,
    accept: (saved: T) => setBase(JSON.stringify(saved)),
    reload: () => { setBase(current); setFormKey(value => value + 1); }
  };
}

export function StaleFormNotice({ label, reload }: { label: string; reload: () => void }) {
  return <Notice kind="warning">This {label} changed while the editor was open. Your unfinished inputs are still shown.
    Copy anything you need, compare the current record, then <Button type="button" onClick={reload}>Reload this editor</Button>.
  </Notice>;
}

export function newId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

export function fieldText(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === 'string' ? value.trim() : '';
}

export function commaList(value: string): string[] {
  return value.split(/[,\n]/).map(item => item.trim()).filter(Boolean);
}

export function Card({ title, children, actions, className = '' }: {
  title: string; children: ReactNode; actions?: ReactNode; className?: string
}) {
  return <section className={`card ${className}`}>
    <div className="card-heading"><h2>{title}</h2>{actions && <div className="card-actions">{actions}</div>}</div>
    {children}
  </section>;
}

export function Field({ label, hint, children, className = '' }: {
  label: string; hint?: string; children: (id: string) => ReactNode; className?: string
}) {
  const id = useId();
  return <div className={`field ${className}`}>
    <label htmlFor={id}>{label}</label>
    {children(id)}
    {hint && <small>{hint}</small>}
  </div>;
}

export function Button({ children, variant = 'secondary', className = '', ...props }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'danger' | 'quiet' }) {
  return <button className={`button button-${variant} ${className}`} {...props}>{children}</button>;
}

export function Notice({ children, kind = 'info' }: { children: ReactNode; kind?: 'info' | 'success' | 'error' | 'warning' }) {
  return <div className={`notice notice-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>{children}</div>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}

export const show = (value: string | number | null | undefined): string => value === null || value === undefined || value === '' ? '—' : String(value);
