import { useState, type FormEvent } from 'react';
import type { AppContext, Command, Programme } from './types';
import { Button, Card, Field, Notice, fieldText, newId, show } from './ui';
import { AdjustmentEditor, ClassAssignmentEditor, EntryEditor, SimplePointsPreview, StartList, StatusEditor } from './Timing';
import { EventEditor, ProgrammeSettings, RosterReviews } from './Setup';
import { RallyDocuments } from './Recovery';
import { competition, competitionLabel } from './competition';

function SnapshotForm({ ctx, master, target }: { ctx: AppContext; master: Programme; target: Programme }) {
  const active = master.runs.filter(run => run.included && !run.retired && run.status === 'run');
  return <form className="stack" onSubmit={event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void ctx.propose({ type: 'rs.snapshot.update', masterProgrammeId: master.id, targetProgrammeId: target.id,
      runs: target.runs.flatMap(run => {
        const masterRunId = fieldText(form, run.id);
        return masterRunId ? [{ targetRunId: run.id, masterRunId }] : [];
      }),
      copyBlanks: form.has('copyBlanks'), confirmIndependent: form.has('confirmIndependent'),
      reason: fieldText(form, 'reason').trim()
    });
  }}>
    <p>Map only shared stages. Removing or changing a mapping keeps the RS time, but removes its old copy attribution.
      New copies fill blanks for matching cars and crew only. Existing times, totals, positions and penalties stay as entered.
      Later NR corrections will not update this snapshot.</p>
    <div className="form-grid">{target.runs.map(run => <Field key={run.id} label={`Snapshot source for RS ${run.label}`}>
      {id => <select id={id} name={run.id} defaultValue={active.find(source =>
        source.label === target.nrSnapshot?.stages[run.id])?.id || ''}>
        <option value="">Not mapped</option>{active.map(source => <option key={source.id} value={source.id}>{source.label}</option>)}
      </select>}</Field>)}</div>
    <label className="check"><input type="checkbox" name="copyBlanks" /> Copy matching NR values into blank RS times now.</label>
    <label className="check"><input type="checkbox" name="confirmIndependent" required /> I reviewed the mapping and want RS timing to stay independent.</label>
    <Field label="Reason for snapshot change">{id => <input id={id} name="reason" required maxLength={150} />}</Field>
    <Button disabled={ctx.busy}>Review independent snapshot</Button>
  </form>;
}

function LinkForm({ ctx, master, target }: { ctx: AppContext; master: Programme; target: Programme }) {
  const [runs, setRuns] = useState<Record<string, string>>({});
  const [entries, setEntries] = useState<Record<string, string>>({});
  const [confirmed, setConfirmed] = useState(false);
  const [reason, setReason] = useState('');
  const masterEntries = ctx.snapshot.state.entries.filter(entry => entry.programmeId === master.id);
  const targetEntries = ctx.snapshot.state.entries.filter(entry => entry.programmeId === target.id);
  const conflicts = targetEntries.flatMap(entry => target.runs.flatMap(run => {
    const source = masterEntries.find(item => item.id === entries[entry.id]);
    const targetValue = entry.cells[run.id]?.value || '';
    const masterValue = source?.cells[runs[run.id]]?.value || '';
    return targetValue && targetValue !== masterValue ? [{
      entry: entry.id, car: entry.car, stage: run.label, targetValue, masterValue
    }] : [];
  }));
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void ctx.propose({ type: 'programme.linkTiming', masterProgrammeId: master.id, targetProgrammeId: target.id,
      runs: target.runs.map(run => ({ targetRunId: run.id, masterRunId: runs[run.id] || '' })),
      entries: targetEntries.map(entry => ({ targetEntryId: entry.id, masterEntryId: entries[entry.id] || '' })),
      confirmIndependentDataRetained: confirmed, confirmNRMasterAndRSTarget: confirmed,
      ...(ctx.integrated ? { reason } : {}) });
  }
  return <form className="stack" onSubmit={submit}>
    <p>Map every RS stage and crew explicitly to its NR master. Driver and co-driver identities must match.
      Different classes, eligibility, statuses and adjustments remain separate.</p>
    <div className="form-grid">{target.runs.map(run => <Field key={run.id} label={`RS ${run.label} uses NR stage`}>
      {id => <select id={id} required value={runs[run.id] || ''}
        onChange={event => { setRuns({ ...runs, [run.id]: event.target.value }); setConfirmed(false); }}>
        <option value="">Select a stage</option>{master.runs.map(source => <option key={source.id} value={source.id}>
          {source.label}{source.retired ? ' (retired)' : ''}</option>)}
      </select>}</Field>)}</div>
    <div className="form-grid">{targetEntries.map(entry => <Field key={entry.id}
      label={`RS car ${show(entry.car)} ${entry.driverLabel} uses NR crew`}>
      {id => <select id={id} required value={entries[entry.id] || ''}
        onChange={event => { setEntries({ ...entries, [entry.id]: event.target.value }); setConfirmed(false); }}>
        <option value="">Select a crew</option>{masterEntries.map(source => <option key={source.id} value={source.id}>
          {show(source.car)} · {source.driverLabel} / {source.codriverLabel || '—'}</option>)}
      </select>}</Field>)}</div>
    <details open><summary>{conflicts.length} retained RS timing differences</summary>
      <p>The NR value becomes effective while linked. Original RS observations are retained, not overwritten.
        {ctx.integrated ? 'A reviewed unlink can retain the displayed effective values as independent timing.' :
          'Unlinking restores those independent RS observations, not the latest NR values.'}</p>
      {target.runs.map(run => {
        const source = master.runs.find(item => item.id === runs[run.id]);
        return <p key={run.id}>{run.label}: RS {run.status}, {run.included ? 'counts' : 'excluded'}
          {' → '}NR {source ? `${source.label}: ${source.status}, ${source.included ? 'counts' : 'excluded'}` : 'not selected'}</p>;
      })}
      {conflicts.map(item => <p key={`${item.entry}:${item.stage}`}>Car {show(item.car)} · {item.stage}:
        RS {item.targetValue} → NR {show(item.masterValue)}</p>)}
    </details>
    <label className="check"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />
      I reviewed the NR master, RS target, mappings and timing differences.</label>
    {ctx.integrated && <Field label="Reason for linking">{id => <input id={id} required maxLength={150}
      value={reason} onChange={event => setReason(event.target.value)} />}</Field>}
    <Button disabled={ctx.busy || !confirmed || !target.runs.length || !targetEntries.length}>Review link</Button>
  </form>;
}

function LinkedEditor({ ctx, master, target }: { ctx: AppContext; master: Programme; target: Programme }) {
  const [entryId, setEntryId] = useState('');
  const [confirmUnlink, setConfirmUnlink] = useState(false);
  const [unlinkReason, setUnlinkReason] = useState('');
  const [stageReason, setStageReason] = useState('');
  const [crewReason, setCrewReason] = useState('');
  const link = target.linkedTiming;
  if (!link) return null;
  const targetEntries = ctx.snapshot.state.entries.filter(entry => entry.programmeId === target.id);
  const masterEntries = ctx.snapshot.state.entries.filter(entry => entry.programmeId === master.id);
  const availableEntries = masterEntries.filter(entry => !link.entries.some(map => map.masterEntryId === entry.id));
  const availableRuns = master.runs.filter(run => !link.runs.some(map => map.masterRunId === run.id));
  const season = ctx.snapshot.state.seasons.find(item => item.id === target.seasonId) || null;
  const event = ctx.snapshot.state.events.find(item => item.id === target.eventId);
  const otherMaster = event && ctx.snapshot.state.programmes.some(item =>
    item.eventId === event.id && item.linkedTiming && item.linkedTiming.masterProgrammeId !== master.id);
  const linkedContext: AppContext = { ...ctx, season, programme: target, entries: targetEntries,
    propose: (command: Command, onSaved) => ctx.propose({ ...command, masterProgrammeId: master.id }, onSaved) };
  const selected = targetEntries.find(entry => entry.id === entryId);
  function addEntry(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void ctx.propose({ type: 'linked.entry.add', masterProgrammeId: master.id, targetProgrammeId: target.id,
      masterEntryId: fieldText(form, 'entry'), className: fieldText(form, 'class'),
      ...(ctx.integrated ? { status: fieldText(form, 'status'), reason: crewReason.trim() } : {
        id: newId('entry'), driverEligibility: fieldText(form, 'driverEligibility'),
        codriverEligibility: fieldText(form, 'codriverEligibility') }) }, () => setCrewReason(''));
  }
  function addRun(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void ctx.propose({ type: 'linked.run.add', masterProgrammeId: master.id, targetProgrammeId: target.id,
      masterRunId: fieldText(form, 'run'), id: newId('run'),
      ...(ctx.integrated ? { reason: stageReason.trim() } : {}) }, () => setStageReason(''));
  }
  if (ctx.integrated) return <Card title={`Linked RS round · ${target.name}`}>
    <Notice>Stage-time corrections and cancellations on this NR master update its linked RS timing.
      RS scoring, classes, status and penalties remain separate.</Notice>
    <p>{link.runs.length} reviewed stage mappings · {link.entries.length} reviewed crew mappings.</p>
    {!target.manualTimingLinked && <details><summary>Add an NR entrant to this RS round</summary>
      <p>Choose the RS class and status. The NR stage times become effective; original RS observations remain
        unchanged. The new entry starts with no penalty; add any applicable adjustment separately.</p>
      <form className="form-grid" onSubmit={addEntry}>
        <Field label="NR entrant">{id => <select id={id} name="entry" required><option value="">Select an entrant</option>
          {availableEntries.map(entry => <option key={entry.id} value={entry.id}>
            {show(entry.car)} · {entry.driverLabel} / {entry.codriverLabel || '—'}</option>)}</select>}</Field>
        <Field label="RS class">{id => <input id={id} name="class" required maxLength={80} />}</Field>
        <Field label="RS status">{id => <select id={id} name="status" required defaultValue="">
          <option value="">Select a status</option><option value="classified">Classified</option>
          <option value="DNF">DNF</option><option value="DNS">DNS</option></select>}</Field>
        <Field label="Reason for crew mapping">{id => <input id={id} required maxLength={150}
          value={crewReason} onChange={event => setCrewReason(event.target.value)} />}</Field>
        <div className="wide"><Button disabled={ctx.busy || !availableEntries.length || !crewReason.trim()}>
          Review RS entrant</Button></div>
      </form>
    </details>}
    {!target.manualTimingLinked && <details><summary>Map an additional NR stage</summary>
      <p>The NR times become effective for the RS classification. Original RS observations are retained;
        review the recalculated results and confirm finality again.</p>
      <form className="form-grid" onSubmit={addRun}>
        <Field label="NR stage">{id => <select id={id} name="run" required><option value="">Select a stage</option>
          {availableRuns.filter(run => run.included && !run.retired && run.status === 'run')
            .map(run => <option key={run.id} value={run.id}>{run.label}</option>)}</select>}</Field>
        <Field label="Reason for stage mapping">{id => <input id={id} required maxLength={150}
          value={stageReason} onChange={event => setStageReason(event.target.value)} />}</Field>
        <div className="wide"><Button disabled={ctx.busy || !availableRuns.some(run =>
          run.included && !run.retired && run.status === 'run') || !stageReason.trim()}>Review stage mapping</Button></div>
      </form>
    </details>}
    {target.manualTimingLinked && <p>To change the linked stage or crew list, unlink first,
      make the independent RS changes, then review a new link.</p>}
    <details><summary>RS status, class drafts and time adjustments</summary>
      <Field label="RS entrant to adjust">{id => <select id={id} value={entryId} onChange={event => setEntryId(event.target.value)}>
        <option value="">Select an entrant</option>{targetEntries.map(entry => <option key={entry.id} value={entry.id}>
          {show(entry.car)} · {entry.driverLabel}</option>)}</select>}</Field>
      {selected && <><StatusEditor key={`status:${selected.id}`} ctx={linkedContext} entry={selected}
        onSaved={() => setEntryId('')} /><ClassAssignmentEditor key={`class:${selected.id}`}
        ctx={{ ...linkedContext, propose: ctx.propose }} entry={selected} onSaved={() => setEntryId('')} />
        <AdjustmentEditor key={selected.id} ctx={linkedContext} entry={selected} onSaved={() => setEntryId('')} /></>}
    </details>
    <SimplePointsPreview ctx={linkedContext} programme={target} />
    <details><summary>Unlink this RS round</summary>
      <p>Keep the currently displayed RS stage times as independent values. The previous link and its original
        observations are retained in the protected working source archive and backups, as well as History.
        A new link records a new reviewed baseline; it does not replace the earlier source archive.
        Previous independent corrections are not restored. Finality needs confirmation again.
        Adjustment evidence for a cancelled stage must be reviewed before unlinking.</p>
      <label className="check"><input type="checkbox" checked={confirmUnlink}
        onChange={event => setConfirmUnlink(event.target.checked)} /> I reviewed and want to keep the current RS times.</label>
      <Field label="Reason for unlinking">{id => <input id={id} maxLength={150}
        value={unlinkReason} onChange={event => setUnlinkReason(event.target.value)} />}</Field>
      <Button disabled={ctx.busy || !confirmUnlink || !unlinkReason.trim()} onClick={() => void ctx.propose({
        type: 'programme.detachTiming', masterProgrammeId: master.id, targetProgrammeId: target.id,
        confirmKeepEffective: true, reason: unlinkReason.trim()
      }, () => { setConfirmUnlink(false); setUnlinkReason(''); })}>Review unlink</Button>
    </details>
    <Button onClick={() => ctx.openProgramme(target.id, 'results')}>View linked RS results</Button>
  </Card>;
  return <Card title={`Linked RS round · ${target.name}`}>
    <Notice>Shared stage timing and cancellation are edited on this NR round. RS classes, role eligibility,
      status, adjustments and championship settings remain independent and are edited below.</Notice>
    {event && <details><summary>RS rally details</summary><EventEditor ctx={linkedContext} event={event} /></details>}
    {event && <details><summary>RS rally documents</summary>
      {otherMaster ? <Notice kind="warning">This rally contains rounds linked to different NR masters.
        Rally document edits are blocked until the cross-master review workflow is supported.</Notice> :
        <RallyDocuments ctx={linkedContext} event={event} />}
    </details>}
    {event && Boolean(event.sourceRosters?.length) && <details><summary>RS source roster review</summary>
      {otherMaster ? <Notice kind="warning">This rally contains rounds linked to different NR masters.
        Source roster edits are blocked until the cross-master review workflow is supported.</Notice> :
        <RosterReviews ctx={linkedContext} event={event} />}
    </details>}
    <details><summary>RS championship settings</summary><ProgrammeSettings ctx={linkedContext} programme={target} /></details>
    <details><summary>RS start list</summary><StartList ctx={linkedContext} programme={target} entries={targetEntries} /></details>
    <details><summary>RS competitor details and adjustments</summary>
      <Field label="RS entrant to edit">{id => <select id={id} value={entryId} onChange={event => setEntryId(event.target.value)}>
        <option value="">Select an entrant</option>{targetEntries.map(entry => <option key={entry.id} value={entry.id}>
          {show(entry.car)} · {entry.driverLabel}</option>)}</select>}</Field>
      {selected && <EntryEditor key={selected.id} ctx={linkedContext} entry={selected} onSaved={() => setEntryId('')} />}
    </details>
    <details><summary>Add an NR entrant to this RS round</summary>
      <form className="form-grid" onSubmit={addEntry}>
        <Field label="NR entrant">{id => <select id={id} name="entry" required><option value="">Select an entrant</option>
          {availableEntries.map(entry => <option key={entry.id} value={entry.id}>{show(entry.car)} · {entry.driverLabel}</option>)}</select>}</Field>
        <Field label="RS class">{id => <input id={id} name="class" />}</Field>
        {(['driver', 'codriver'] as const).map(role => <Field key={role} label={`${role === 'driver' ? 'Driver' : 'Co-driver'} RS eligibility`}>
          {id => <select id={id} name={`${role}Eligibility`} defaultValue="unknown"><option value="unknown">Not reviewed</option>
            <option value="eligible">Eligible</option><option value="ineligible">Ineligible</option></select>}</Field>)}
        <Button disabled={ctx.busy || !availableEntries.length}>Review RS entrant</Button>
      </form>
    </details>
    <details><summary>Map an additional NR stage</summary>
      <form className="inline-form" onSubmit={addRun}><Field label="NR stage">
        {id => <select id={id} name="run" required><option value="">Select a stage</option>
          {availableRuns.map(run => <option key={run.id} value={run.id}>{run.label}</option>)}</select>}</Field>
        <Button disabled={ctx.busy || !availableRuns.length}>Review stage mapping</Button>
      </form>
    </details>
    <details><summary>Confirm RS local finality</summary>
      <p>Timing and competition-specific statuses must be complete. Source differences are reviewed before saving.</p>
      <Button disabled={ctx.busy} onClick={() => void ctx.propose({ type: 'programme.confirmFinal',
        programmeId: target.id, masterProgrammeId: master.id, acknowledgeSourceDifferences: true })}>Review RS finality</Button>
    </details>
    <details><summary>Unlink this RS round</summary>
      <p>Unlinking restores the retained independent RS timing, which may be old or incomplete; current NR timing is not copied.
        Review its results and finality afterward.</p>
      <label className="check"><input type="checkbox" checked={confirmUnlink}
        onChange={event => setConfirmUnlink(event.target.checked)} /> I reviewed the retained independent RS timing.</label>
      <Button disabled={ctx.busy || !confirmUnlink} onClick={() => void ctx.propose({
        type: 'programme.unlinkTiming', masterProgrammeId: master.id, targetProgrammeId: target.id,
        confirmRestoreIndependentTiming: true
      })}>Review unlink</Button>
    </details>
  </Card>;
}

export default function LinkedRounds({ ctx }: { ctx: AppContext }) {
  const [targetId, setTargetId] = useState('');
  const [snapshotId, setSnapshotId] = useState('');
  const master = ctx.programme, season = ctx.season;
  if (!master || !season || master.linkedTiming || competition(season.league) !== 'NR') return null;
  const linked = ctx.snapshot.state.programmes.filter(item => item.linkedTiming?.masterProgrammeId === master.id);
  const candidates = ctx.snapshot.state.programmes.filter(item => !item.linkedTiming && item.id !== master.id &&
    (!ctx.integrated || item.sourceEvidence?.hasRawTimingSource === true ||
      Number(season.year) >= 2027 && item.nrSnapshot?.roundId === null) &&
    item.seasonId !== master.seasonId && season.year &&
    ctx.snapshot.state.seasons.find(other => other.id === item.seasonId)?.year === season.year &&
    competition(ctx.snapshot.state.seasons.find(other => other.id === item.seasonId)?.league || '') === 'RS');
  const target = candidates.find(item => item.id === targetId);
  const snapshots = ctx.integrated ? ctx.snapshot.state.programmes.filter(item =>
    item.seasonId === `season:rs:${season.year}` && item.nrSnapshot &&
    (!item.nrSnapshot.roundId || item.nrSnapshot.roundId === master.sourceEvidence?.sourceId)) : [];
  const snapshot = snapshots.find(item => item.id === snapshotId);
  return <div className="stack">
    {linked.map(item => <LinkedEditor key={item.id} ctx={ctx} master={master} target={item} />)}
    <Card title="Link an RS round to this NR master">
      <p>Only choose this when both rounds use the same physical stage runs. Each RS scoring policy remains independent.</p>
      {ctx.integrated && <p className="muted">The NR round becomes the editable timing master. For a manual RS
        classification from 2027 onward, review the ongoing link explicitly; one-time snapshots stay independent.
        Remove any existing snapshot association before linking.</p>}
      <Field label="RS round to link">{id => <select id={id} value={targetId} onChange={event => setTargetId(event.target.value)}>
        <option value="">Select an RS round</option>{candidates.map(item => {
          const other = ctx.snapshot.state.seasons.find(value => value.id === item.seasonId);
          const rally = ctx.snapshot.state.events.find(value => value.id === item.eventId);
          return <option key={item.id} value={item.id}>{competitionLabel(other?.league || '')} · {other?.year} · {rally?.name} · {item.name}</option>;
        })}</select>}</Field>
      {target && <LinkForm key={target.id} ctx={ctx} master={master} target={target} />}
    </Card>
    {snapshots.length > 0 && <Card title="One-time copy to a manual RS result">
      <Field label="Manual RS result">{id => <select id={id} value={snapshotId} onChange={event => setSnapshotId(event.target.value)}>
        <option value="">Select an RS result</option>{snapshots.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>}</Field>
      {snapshot && <SnapshotForm key={`${master.id}:${snapshot.id}:${ctx.snapshot.revision}`} ctx={ctx} master={master} target={snapshot} />}
    </Card>}
  </div>;
}
