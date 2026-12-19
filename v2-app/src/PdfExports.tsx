import { useEffect, useState } from 'react';
import type { PublicationActions, PublishedPdfChoice } from '../server/browser-admin.cjs';
import { Button, Card, Field, Notice } from './ui';

type Mode = 'nr' | 'rs';
type ExportActions = Pick<PublicationActions, 'pdfSeasons' | 'pdfChoices' | 'downloadPdf'>;

function failureMessage(error: unknown, fallback: string) {
  return error && typeof error === 'object' && 'message' in error && typeof error.message === 'string'
    ? error.message : fallback;
}

export default function PdfExports({ initialYear, initialMode, actions, disabled, onBusy }: {
  initialYear?: number; initialMode: Mode;
  actions: ExportActions; disabled: boolean; onBusy(busy: boolean): void;
}) {
  const [seasons] = useState(() => {
    try { return { years: actions.pdfSeasons() }; }
    catch (error) { return { error: failureMessage(error, 'Could not load export seasons.') }; }
  });
  const [selectedYear, setYear] = useState(initialYear);
  const [mode, setMode] = useState(initialMode);
  const years = seasons.years || [];
  const year = selectedYear !== undefined && years.includes(selectedYear) ? selectedYear : years[0];
  return <section className="stack">
    <h1>PDF exports</h1>
    <p>Export a published classification. Unpublished working edits are never included.</p>
    {seasons.error ? <Notice kind="error">{seasons.error}</Notice> :
      year === undefined ? <Notice>No site seasons are available to export.</Notice> :
      <Card title="Published classification">
        <div className="form-grid">
          <Field label="Export season">{id => <select id={id} value={year} disabled={disabled}
            onChange={event => setYear(Number(event.currentTarget.value))}>
            {years.map(value => <option key={value} value={value}>{value}</option>)}
          </select>}</Field>
          <Field label="Competition">{id => <select id={id} value={mode} disabled={disabled}
            onChange={event => setMode(event.currentTarget.value === 'nr' ? 'nr' : 'rs')}>
            <option value="rs">RallyeSport</option><option value="nr">Northern Regions</option>
          </select>}</Field>
        </div>
        <ClassificationExport key={`${year}:${mode}`} year={year} mode={mode}
          actions={actions} disabled={disabled} onBusy={onBusy} />
        {year === 2026 && <Notice kind="warning">
          Authorized 2026 exports include saved private competitor numbers where identities are verified. Keep those PDFs protected.
        </Notice>}
      </Card>}
  </section>;
}

function ClassificationExport({ year, mode, actions, disabled, onBusy }: {
  year: number; mode: Mode; actions: ExportActions; disabled: boolean; onBusy(busy: boolean): void;
}) {
  const [catalog, setCatalog] = useState<{ choices: PublishedPdfChoice[] } | { error: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [id, setId] = useState('');
  const [outcome, setOutcome] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  useEffect(() => {
    let active = true;
    actions.pdfChoices(year, mode).then(choices => {
      if (active) {
        setCatalog({ choices });
        setId(choices[0]?.id || '');
      }
    }, error => {
      if (active) setCatalog({ error: failureMessage(error, 'Could not load published classifications.') });
    });
    return () => { active = false; };
  }, [actions, year, mode, attempt]);
  function reload() {
    setCatalog(null); setId(''); setOutcome(null); setAttempt(value => value + 1);
  }
  if (!catalog) return <p role="status">Loading published results...</p>;
  if ('error' in catalog) return <div className="stack">
    <Notice kind="error">{catalog.error}</Notice>
    <div><Button type="button" disabled={disabled} onClick={reload}>Retry</Button></div>
  </div>;
  const choice = catalog.choices.find(item => item.id === id);
  async function download() {
    if (disabled || !choice?.available) return;
    setOutcome(null);
    onBusy(true);
    try { setOutcome({ kind: 'success', text: await actions.downloadPdf(year, mode, choice.id) }); }
    catch (error) { setOutcome({ kind: 'error', text: failureMessage(error, 'Could not export the published classification.') }); }
    finally { onBusy(false); }
  }
  return <div className="stack">
    <Field label="Published event or round">{fieldId =>
      <select id={fieldId} value={id} disabled={disabled || !catalog.choices.length}
        onChange={event => { setId(event.currentTarget.value); setOutcome(null); }}>
        {!catalog.choices.length && <option value="">No published events or rounds</option>}
        {catalog.choices.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
      </select>
    }</Field>
    <p>Published status: <strong>{choice?.status || 'Unavailable'}</strong></p>
    {!choice?.available && <p>No published classification is available for this selection.</p>}
    <div className="button-row">
      <Button type="button" variant="primary" disabled={disabled || !choice?.available}
        onClick={() => void download()}>Export Classification PDF</Button>
      <Button type="button" disabled={disabled} onClick={reload}>Refresh published results</Button>
    </div>
    {outcome && <Notice kind={outcome.kind}>{outcome.text}</Notice>}
  </div>;
}
