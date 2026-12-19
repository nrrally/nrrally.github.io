'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const E = require('../../assets/engine.js');
const AI = require('../../assets/ai-import.js');
const F = require('../../tools/tests/ai-fixtures.js');
const { createAdminTransport } = require('../server/browser-admin.cjs');
const { createTimingBaseline, importWorkingTiming, reviewLegacyTiming } =
  require('../server/legacy-timing-bridge.cjs');

function fixture() {
  const f = F.rawRallyeSportTiming();
  f.input.stages = [{ id: 'ss1', label: 'SS1' }, { id: 'ss2', label: 'SS2' }];
  f.input.rows.forEach((row, i) => {
    row.times = [`1:${String(i).padStart(2, '0')}.00`, `2:${String(i).padStart(2, '0')}.00`];
    row.penalty = '0:00.00';
    row.finalTime = `3:${String(i * 2).padStart(2, '0')}.00`;
  });
  f.data.results = [];
  const imported = E.ingestRallyeSportTiming(f.season, f.people, f.input);
  assert.deepEqual(imported.issues, []);
  f.data.results.push(imported.result);
  f.data.events.find(event => event.id === f.input.eventId).nrEventId = 'test-event';
  f.season.rounds[0].results = true;
  f.season.msa.confirmedRounds = ['R1'];
  f.docs['data/seasons/2026/rounds/R1.json'] = {
    id: 'R1', title: 'Synthetic classification', status: 'Final Official Classification',
    stages: ['SS1', 'SS2'], source: { file: 'synthetic.pdf' }, notes: [],
    entries: f.input.rows.map((row, i) => ({
      car: row.car, driver: row.driver, codriver: row.codriver, class: 'OPEN',
      vehicle: 'Synthetic car', status: 'classified', times: row.times.slice(),
      stagePos: [i + 1, i + 1], stages: 2, pen: null, total: row.finalTime, pos: i + 1
    }))
  };
  assert.deepEqual(AI.validateDocuments(f.docs).filter(issue => issue.level === 'error'), []);
  return f;
}

test('a working season opens without optional RS entry lists', async () => {
  const f = fixture();
  delete f.data.entryLists;
  const documents = F.copy(f.docs);
  const before = F.copy(documents);
  const adapter = createAdminTransport({
    read: () => ({ documents: F.copy(documents), revision: 1, actor: 'admin@example.invalid' }),
    stage: () => { throw new Error('Opening a workspace must not stage changes.'); }
  });
  const state = await adapter.request('/api/state');
  assert.ok(state.state.programmes.some(item => item.sourceEvidence?.sourceId === 'R1'));
  assert.ok(state.state.programmes.some(item => item.sourceEvidence?.sourceId === 'synthetic-timing'));
  assert.deepEqual(documents, before);
});

test('a later working season supports manual RS timing and penalty without archived policy', async () => {
  const f = fixture();
  let documents = F.copy(f.docs);
  const future = F.copy(f.season);
  future.year = 2027;
  delete future.rallyesport.entryLists;
  delete future.rallyesport.eligibilityPolicy;
  delete future.rallyesport.starterMinimumReview;
  delete future.rallyesport.membershipReview;
  const result = future.rallyesport.results[0];
  result.entries = result.entries.filter(entry => entry.car === '1');
  result.source = { manualEntry: true };
  delete result.nrRoundId;
  delete result.timingCalculation;
  delete result.classOrderReview;
  delete result.finalityReview;
  delete result.currentFinalityReview;
  documents['data/site.json'].seasons.push({ year: 2027, label: 'Synthetic 2027' });
  documents['data/seasons/2027/season.json'] = future;
  documents['data/seasons/2027/rounds/R1.json'] = F.copy(documents['data/seasons/2026/rounds/R1.json']);
  const before = F.copy(documents);
  let revision = 1;
  const adapter = createAdminTransport({
    read: () => ({ documents: F.copy(documents), revision, actor: 'admin@example.invalid' }),
    stage: input => { documents = input.documents; return ++revision; }
  });
  const state = await adapter.request('/api/state');
  const programme = state.state.programmes.find(item =>
    item.seasonId === 'season:rs:2027' && item.sourceEvidence?.sourceId === 'synthetic-timing');
  assert.ok(programme);
  assert.equal(programme.sourceEvidence.hasRawTimingSource, false);
  assert.deepEqual(documents, before);
  async function save(command, id) {
    const operation = { operationId: id, expectedRevision: revision, command };
    const preview = await adapter.request('/api/preview', operation);
    await adapter.request('/api/intents', { operation });
    await adapter.request('/api/commit', operation);
    return preview;
  }
  const entry = state.state.entries.find(item => item.programmeId === programme.id);
  await save({ type: 'times.set', programmeId: programme.id,
    changes: [{ entryId: entry.id, runId: programme.runs[1].id, value: '2:31.00' }],
    reason: 'Correct fictional stage' }, 'future-rs-time');
  await save({ type: 'penalty.add', id: 'future-penalty', entryId: entry.id, value: '0:05.01',
    scope: 'event', runId: null, reason: 'Fictional RS-only decision' }, 'future-rs-penalty');
  const changed = documents['data/seasons/2027/season.json'].rallyesport.results[0];
  assert.equal(changed.entries[0].total, '3:36.01');
  assert.equal(changed.entries[0].penalty, '0:05.01');
  assert.equal(changed.source.manualEntry, true);
  assert.equal(changed.timingCalculation, undefined);
  await save({ type: 'times.set', programmeId: programme.id,
    changes: [{ entryId: entry.id, runId: programme.runs[1].id, value: '2:32.00' }],
    reason: 'Correct fictional stage after penalty' }, 'future-rs-time-after-penalty');
  const afterTime = await adapter.request('/api/state');
  assert.equal(afterTime.state.programmes.find(item => item.id === programme.id).staleAdjustments?.length || 0, 0,
    'A reviewed timing correction must not orphan the saved penalty decision.');
  await save({ type: 'finality.confirm', programmeId: programme.id, confirmFinal: true,
    note: 'Fictional official review' }, 'future-rs-finality');
  assert.equal(documents['data/seasons/2027/season.json'].rallyesport.results[0].currentFinalityReview.confirmedFinal, true);
  await save({ type: 'penalty.setActive', entryId: entry.id, penaltyId: 'future-penalty',
    active: false, reason: 'Official fictional adjustment withdrawn' }, 'future-rs-withdraw');
  const withdrawn = documents['data/seasons/2027/season.json'].rallyesport.results[0];
  assert.equal(withdrawn.currentFinalityReview, undefined);
  assert.equal(withdrawn.entries[0].total, '3:32');
  assert.deepEqual(documents['data/seasons/2027/rounds/R1.json'], before['data/seasons/2027/rounds/R1.json']);
  assert.deepEqual(documents['data/seasons/2026/season.json'], before['data/seasons/2026/season.json']);
  await save({ type: 'penalty.setActive', entryId: entry.id, penaltyId: 'future-penalty',
    active: true, reason: 'Restore event adjustment' }, 'future-rs-restore-penalty');
  const beforeStagePenalty = F.copy(documents);
  await save({ type: 'penalty.add', id: 'stage-penalty', entryId: entry.id, value: '0:02',
    scope: 'stage', runId: programme.runs[1].id, reason: 'Fictional stage decision' }, 'future-rs-stage-penalty');
  const cancel = { type: 'run.update', programmeId: programme.id, runId: programme.runs[1].id,
    patch: { included: false, status: 'cancelled' }, reason: 'Stage cancelled' };
  await assert.rejects(() => adapter.request('/api/preview', {
    operationId: 'rs-cancel-with-penalty', expectedRevision: revision, command: cancel
  }), /adjustment evidence refers to this stage/i);
  documents = beforeStagePenalty;
  revision++;
  await save(cancel, 'future-rs-cancel-stage');
  const cancelled = documents['data/seasons/2027/season.json'].rallyesport.results[0];
  assert.deepEqual(cancelled.stages.map(stage => stage.id), ['ss1']);
  assert.equal(cancelled.entries[0].total, '1:05.01');
  assert.equal(cancelled.entries[0].penalty, '0:05.01');
  assert.equal((await adapter.request('/api/state')).state.programmes.find(item => item.id === programme.id).staleAdjustments?.length || 0, 0);
  assert.deepEqual(documents['data/seasons/2027/rounds/R1.json'], before['data/seasons/2027/rounds/R1.json']);
});

test('a reviewed NR copy fills only blank manual RS times and remains independent after corrections', async () => {
  const f = fixture();
  let documents = F.copy(f.docs), revision = 1;
  const future = F.copy(f.season);
  future.year = 2027;
  delete future.rallyesport.entryLists;
  delete future.rallyesport.eligibilityPolicy;
  delete future.rallyesport.starterMinimumReview;
  delete future.rallyesport.membershipReview;
  const result = future.rallyesport.results[0];
  result.entries = result.entries.filter(entry => entry.car === '1');
  result.source = { manualEntry: true };
  delete result.nrRoundId;
  delete result.timingCalculation;
  delete result.classOrderReview;
  delete result.finalityReview;
  delete result.currentFinalityReview;
  result.entries[0].times = ['1:05.00', null];
  result.entries[0].total = '3:05.00';
  const nr = F.copy(documents['data/seasons/2026/rounds/R1.json']);
  documents['data/site.json'].seasons.push({ year: 2027, label: 'Synthetic 2027' });
  documents['data/seasons/2027/season.json'] = future;
  documents['data/seasons/2027/rounds/R1.json'] = nr;
  assert.deepEqual(AI.validateDocuments(documents).filter(issue => issue.level === 'error'), []);
  const adapter = createAdminTransport({
    read: () => ({ documents: F.copy(documents), revision, actor: 'admin@example.invalid' }),
    stage: input => { documents = input.documents; return ++revision; }
  });
  async function save(command, id) {
    const operation = { operationId: id, expectedRevision: revision, command };
    const preview = await adapter.request('/api/preview', operation);
    await adapter.request('/api/intents', { operation });
    await adapter.request('/api/commit', operation);
    return preview;
  }
  const state = await adapter.request('/api/state');
  const master = state.state.programmes.find(item => item.seasonId === 'season:nr:2027');
  const target = state.state.programmes.find(item => item.seasonId === 'season:rs:2027');
  const nrEntry = state.state.entries.find(item => item.programmeId === master.id && item.car === '1');
  const rsEntry = state.state.entries.find(item => item.programmeId === target.id && item.car === '1');
  const mapping = { type: 'rs.snapshot.update', masterProgrammeId: master.id, targetProgrammeId: target.id,
    confirmIndependent: true, copyBlanks: true, reason: 'Reviewed one-time reuse',
    runs: target.runs.map((run, i) => ({ targetRunId: run.id, masterRunId: master.runs[i].id })) };
  const preview = await save(mapping, 'new-snapshot');
  assert.match(preview.description, /1 times copied, 1 conflicts kept/);
  const before = F.copy(documents['data/seasons/2027/season.json'].rallyesport.results[0]);
  assert.equal(before.nrRoundId, 'R1');
  assert.deepEqual(before.entries[0].times, ['1:05.00', '2:00.00']);
  assert.equal(before.entries[0].timeEvidence[1].kind, 'reviewed-nr-copy');
  assert.equal(before.entries[0].total, '3:05.00');
  assert.deepEqual(documents['data/seasons/2027/rounds/R1.json'], nr);
  await save({ type: 'times.set', programmeId: master.id, reason: 'Correct NR observation',
    changes: [{ entryId: nrEntry.id, runId: master.runs[1].id, value: '2:31.00' }] }, 'snapshot-nr-correction');
  assert.deepEqual(documents['data/seasons/2027/season.json'].rallyesport.results[0], before);
  await assert.rejects(() => adapter.request('/api/preview', {
    operationId: 'snapshot-nr-cancel', expectedRevision: revision,
    command: { type: 'run.update', programmeId: master.id, runId: master.runs[1].id,
      patch: { included: false, status: 'cancelled' }, reason: 'Cancel stage' }
  }), /independent RS snapshot maps this stage/i);
  await save({ type: 'times.set', programmeId: target.id, reason: 'Correct independent RS observation',
    changes: [{ entryId: rsEntry.id, runId: target.runs[1].id, value: '2:15.00' }] }, 'snapshot-rs-correction');
  const corrected = documents['data/seasons/2027/season.json'].rallyesport.results[0];
  assert.equal(corrected.entries[0].times[1], '2:15.00');
  assert.equal(corrected.entries[0].timeEvidence[1], null);
  assert.equal(corrected.nrRoundId, 'R1');
  assert.equal(documents['data/seasons/2027/rounds/R1.json'].entries.find(item => item.car === '1').times[1], '2:31.00');
  const correctedSnapshot = F.copy(corrected);
  const next = await adapter.request('/api/state');
  await save({ type: 'nr.run.add', programmeId: master.id, label: 'SS3', reason: 'Add NR stage',
    values: next.state.entries.filter(item => item.programmeId === master.id)
      .map(item => ({ entryId: item.id, time: '1:00.0' })) }, 'snapshot-nr-add-stage');
  assert.deepEqual(documents['data/seasons/2027/season.json'].rallyesport.results[0], correctedSnapshot);
  await save({ type: 'rs.run.add', programmeId: target.id, id: 'ss3-rs', label: 'RS extra',
    reason: 'Add independent RS stage', values: [{ entryId: rsEntry.id, time: '1:10.00' }] }, 'snapshot-rs-add-stage');
  const extended = documents['data/seasons/2027/season.json'].rallyesport.results[0];
  assert.deepEqual(extended.entries[0].times, ['1:05.00', '2:15.00', '1:10.00']);
  assert.deepEqual(extended.entries[0].timeEvidence, [null, null, null]);
  assert.deepEqual(documents['data/seasons/2027/rounds/R1.json'].stages, ['SS1', 'SS2', 'SS3']);
  await save({ ...mapping, runs: [], copyBlanks: false, reason: 'Remove snapshot mapping' }, 'snapshot-clear');
  const unassociated = documents['data/seasons/2027/season.json'].rallyesport.results[0];
  assert.equal(unassociated.nrRoundId, undefined);
  assert.ok(unassociated.stages.every(stage => !stage.nrStage));
  assert.deepEqual(unassociated.entries, extended.entries);
  const refreshed = await adapter.request('/api/state');
  const rsRound = refreshed.state.programmes.find(item => item.id === target.id);
  await save({ ...mapping, copyBlanks: false, reason: 'Map the shared second stage',
    runs: [{ targetRunId: rsRound.runs[1].id, masterRunId: master.runs[1].id }] }, 'snapshot-one-stage');
  await save({ type: 'run.update', programmeId: target.id, runId: rsRound.runs[1].id,
    patch: { included: false, status: 'cancelled' }, reason: 'RS cancels its shared stage' }, 'snapshot-cancel-rs-stage');
  const cancelled = documents['data/seasons/2027/season.json'].rallyesport.results[0];
  assert.deepEqual(cancelled.stages.map(stage => stage.label), ['SS1', 'RS extra']);
  assert.deepEqual(documents['data/seasons/2027/rounds/R1.json'].stages, ['SS1', 'SS2', 'SS3']);
});

test('RS event settings are explicit, preserve other event evidence and reject mismatched NR links', async () => {
  const f = fixture();
  const future = F.copy(f.season);
  future.year = 2027;
  for (const key of ['eligibilityPolicy', 'starterMinimumReview', 'membershipReview']) delete future.rallyesport[key];
  future.rallyesport.results[0].entries = future.rallyesport.results[0].entries.filter(entry => entry.car === '1');
  delete future.rallyesport.results[0].timingCalculation;
  delete future.rallyesport.results[0].classOrderReview;
  delete future.rallyesport.results[0].finalityReview;
  const documents = F.copy(f.docs);
  documents['data/site.json'].seasons.push({ year: 2027, label: 'Synthetic 2027' });
  documents['data/seasons/2027/season.json'] = future;
  documents['data/seasons/2027/rounds/R1.json'] = F.copy(f.docs['data/seasons/2026/rounds/R1.json']);
  const event = future.rallyesport.events[0];
  event.championshipEvidence = 'Preserve independent evidence';
  const adapter = createAdminTransport({
    read: () => ({ documents: F.copy(documents), revision: 1, actor: 'admin@example.invalid' }),
    stage: () => 2
  });
  const state = await adapter.request('/api/state');
  const source = state.state.events.find(item => item.seasonId === 'season:rs:2027');
  assert.equal(source.sourceEvidence.workingRsSettings.championshipEvidence, 'Preserve independent evidence');
  const nrId = future.events[0].id;
  const settings = { roundNumber: 7, nrEventId: nrId, countsForChampionship: true,
    championshipEvidence: 'Reviewed fictional bulletin' };
  const change = AI.updateWorkingCalendarEvent(documents, 'season:rs:2027', event.id, { rsSettings: settings });
  assert.deepEqual(Object.fromEntries(Object.keys(settings).map(key =>
    [key, change.documents['data/seasons/2027/season.json'].rallyesport.events[0][key]])), settings);
  assert.deepEqual(documents['data/seasons/2027/season.json'].rallyesport.events[0], event);
  assert.throws(() => AI.updateWorkingCalendarEvent(documents, 'season:rs:2027', event.id,
    { rsSettings: { ...settings, nrEventId: 'missing-event' } }), /association/);
});

test('independent manual classification corrections preserve timing and refuse stale evidence', () => {
  const f = fixture();
  const docs = F.copy(f.docs), future = F.copy(f.season);
  future.year = 2027;
  for (const key of ['eligibilityPolicy', 'starterMinimumReview', 'membershipReview']) delete future.rallyesport[key];
  const result = future.rallyesport.results[0];
  result.entries = result.entries.filter(entry => entry.car === '1');
  result.source = { manualEntry: true };
  for (const key of ['timingCalculation', 'nrRoundId', 'finalityReview', 'currentFinalityReview', 'classOrderReview']) delete result[key];
  docs['data/site.json'].seasons.push({ year: 2027, label: 'Synthetic 2027' });
  docs['data/seasons/2027/season.json'] = future;
  docs['data/seasons/2027/rounds/R1.json'] = F.copy(f.docs['data/seasons/2026/rounds/R1.json']);
  const person = docs['data/people.json'].people[0];
  const base = { year: 2027, mode: 'rs', resultId: result.id, reason: 'Correct fictional entry' };
  const changed = AI.updateWorkingClassification(docs, { ...base, change: { kind: 'entry', car: '1',
    newCar: '42', driverId: person.id, codriverId: '', vehicle: 'Fictional car' } });
  const row = changed.documents['data/seasons/2027/season.json'].rallyesport.results[0].entries[0];
  assert.equal(row.car, '42');
  assert.deepEqual(row.times, result.entries[0].times);
  assert.equal(row.total, result.entries[0].total);
  assert.equal(row.identityReview.driverId, person.id);
  assert.throws(() => AI.updateWorkingClassification(changed.documents, { ...base, change: { kind: 'entry', car: '42',
    newCar: '42', driverId: person.id, codriverId: '', vehicle: 'Fictional car' } }), /No classification changes/);
  const renamed = AI.updateWorkingClassification(changed.documents, { ...base,
    change: { kind: 'stage', id: result.stages[0].id, label: 'Special stage A' } });
  assert.equal(renamed.documents['data/seasons/2027/season.json'].rallyesport.results[0].stages[0].label, 'Special stage A');
  assert.deepEqual(renamed.documents['data/seasons/2027/season.json'].rallyesport.results[0].entries[0].times, row.times);
  const before = F.copy(docs);
  assert.throws(() => AI.updateWorkingClassification(docs, { ...base, change: { kind: 'entry', car: '1',
    newCar: '42', driverId: 'missing-profile', codriverId: '', vehicle: '' } }), /existing competitor profiles/);
  assert.deepEqual(docs, before, 'Rejected corrections must leave the working copy untouched.');
  const classDraft = F.copy(docs);
  classDraft[AI.preparationPath] = { version: 1, events: [], programmes: [], entries: [],
    classAssignments: [{ year: 2027, mode: 'rs', resultId: result.id, car: '1' }] };
  assert.throws(() => AI.updateWorkingClassification(classDraft, { ...base, change: { kind: 'entry', car: '1',
    newCar: '42', driverId: person.id, codriverId: '', vehicle: '' } }), /class draft no longer matches/);
});

test('source-backed RS car and stage corrections are held while safe crew corrections retain observations', () => {
  const f = fixture();
  const result = f.data.results[0], row = result.entries[0];
  const documents = f.docs, path = 'data/seasons/2026/season.json';
  const retained = F.copy(result);
  const base = { year: 2026, mode: 'rs', resultId: result.id, reason: 'Correct fictional source labels' };
  assert.throws(() => AI.updateWorkingClassification(documents, { ...base, change: { kind: 'stage',
    id: result.stages[0].id, label: 'Stage A' } }), /stage-label correction is on hold/);
  assert.throws(() => AI.updateWorkingClassification(documents, { ...base, change: { kind: 'entry', car: row.car,
    newCar: '42', driverId: row.identityReview.driverId, codriverId: row.identityReview.codriverId || '',
    vehicle: 'Vehicle B' } }), /car-number correction is on hold/);
  const corrected = AI.updateWorkingClassification(documents, { ...base, change: { kind: 'entry', car: row.car,
    newCar: row.car, driverId: row.identityReview.driverId, codriverId: row.identityReview.codriverId || '',
    vehicle: 'Vehicle B' } }).documents[path].rallyesport.results[0];
  assert.equal(corrected.entries[0].car, row.car);
  assert.equal(corrected.entries[0].vehicle, 'Vehicle B');
  assert.equal(corrected.stages[0].label, retained.stages[0].label);
  assert.equal(corrected.stages[0].id, retained.stages[0].id);
  assert.deepEqual(corrected.timingCalculation.sourceStages, retained.stages);
  assert.equal(corrected.timingCalculation.sourceEntries[0].car, row.car);
  assert.deepEqual(corrected.timingCalculation.sourceEntries[0].times, row.times);
  assert.deepEqual(corrected.timingCalculation.finalTimes, retained.timingCalculation.finalTimes);
  const followup = E.correctRallyeSportTiming(corrected, [{ car: row.car, times: ['1:00.01', '2:00.00'] }]);
  assert.deepEqual(followup.issues, []);
  assert.equal(followup.result.entries[0].total, '3:00.01');
  assert.deepEqual(followup.result.timingCalculation, corrected.timingCalculation);
  assert.equal(E.rallyeSportOldReaderConflict(corrected), '');
  const unsafeCar = F.copy(corrected);
  unsafeCar.entries[0].car = '42';
  assert.equal(E.rallyeSportOldReaderConflict(unsafeCar), 'car number');
  const unsafeStage = F.copy(corrected);
  unsafeStage.timingKeys = { version: 1, cars: [], stages: [[unsafeStage.stages[0].id, 'Stage A']] };
  assert.equal(E.rallyeSportOldReaderConflict(unsafeStage), 'stage label');
  const addedCrew = F.copy(corrected);
  addedCrew.entries.push({ car: '91' });
  addedCrew.timingCalculation.addedEntries = [{ car: '91', nrCar: '91' }];
  addedCrew.timingCalculation.linked = { entries: addedCrew.timingCalculation.sourceEntries
    .map(entry => ({ nrCar: entry.car })).concat([{ nrCar: '91' }]) };
  assert.equal(E.rallyeSportOldReaderConflict(addedCrew), '');
  addedCrew.timingCalculation.linked.entries.at(-1).nrCar = '92';
  assert.equal(E.rallyeSportOldReaderConflict(addedCrew), 'car number');
});

test('NR corrections invalidate finality but preserve timings and refuse duplicate stage labels', () => {
  const f = fixture(), docs = F.copy(f.docs);
  docs['data/seasons/2026/season.json'].rallyesport.results = [];
  const before = F.copy(docs['data/seasons/2026/rounds/R1.json']);
  const base = { year: 2026, mode: 'nr', resultId: 'R1', reason: 'Correct fictional stage' };
  assert.throws(() => AI.updateWorkingClassification(docs, { ...base,
    change: { kind: 'stage', id: 'SS1', label: 'SS2' } }), /distinct corrected label/);
  const corrected = AI.updateWorkingClassification(docs, { ...base,
    change: { kind: 'stage', id: 'SS1', label: 'Special A' } });
  const round = corrected.documents['data/seasons/2026/rounds/R1.json'];
  assert.equal(round.stages[0], 'Special A');
  assert.equal(round.status, 'Provisional classification');
  assert.deepEqual(round.entries, before.entries);
  assert.deepEqual(round.source, before.source);
  assert.ok(!corrected.documents['data/seasons/2026/season.json'].msa.confirmedRounds.includes('R1'));
  assert.deepEqual(docs['data/seasons/2026/rounds/R1.json'], before);
});

test('NR renaming rebinds a saved stage penalty without rewriting a copied RS observation', () => {
  const f = fixture();
  const year = 2027, path = `data/seasons/${year}/season.json`, nrPath = `data/seasons/${year}/rounds/R1.json`;
  const docs = F.copy(f.docs), future = F.copy(f.season);
  future.year = year;
  for (const key of ['eligibilityPolicy', 'starterMinimumReview', 'membershipReview']) delete future.rallyesport[key];
  const snapshot = future.rallyesport.results[0];
  snapshot.source = { manualEntry: true };
  snapshot.nrRoundId = 'R1';
  snapshot.entries = snapshot.entries.slice(0, 1);
  for (const key of ['timingCalculation', 'finalityReview', 'currentFinalityReview', 'classOrderReview']) delete snapshot[key];
  snapshot.stages[0].nrStage = 'SS1';
  snapshot.entries[0].timeEvidence = [
    { kind: 'reviewed-nr-copy', nrRoundId: 'R1', nrCar: '1', nrStage: 'SS1', value: snapshot.entries[0].times[0] }, null
  ];
  docs['data/site.json'].seasons.push({ year, label: 'Synthetic 2027' });
  docs[path] = future;
  const original = F.copy(f.docs['data/seasons/2026/rounds/R1.json']), edited = F.copy(original);
  edited.entries[0].pen = '0:01';
  const penalized = E.correctNrTiming(original, edited);
  assert.deepEqual(penalized.issues, []);
  docs[nrPath] = penalized.result;
  const decisions = [
    { id: 'keep', value: '0:01', scope: 'stage', stageKey: 'SS1', reason: 'Official decision', active: true },
    { id: 'retired', value: '0:02', scope: 'stage', stageKey: 'SS1', reason: 'Previous decision', active: false }
  ];
  const anchor = AI.classificationAdjustmentAnchor(penalized.result, 'nr', penalized.result.entries[0]);
  docs[AI.preparationPath] = { version: 1, events: [], programmes: [], entries: [],
    adjustments: [{ year, mode: 'nr', resultId: 'R1', ...anchor, adjustments: decisions }] };
  const spec = { year, mode: 'nr', resultId: 'R1', reason: 'Correct fictional stage',
    change: { kind: 'stage', id: 'SS1', label: 'Bend' } };
  const changed = AI.updateWorkingClassification(docs, spec).documents;
  const decision = changed[AI.preparationPath].adjustments[0];
  assert.equal(decision.sourceFingerprint, anchor.sourceFingerprint);
  assert.deepEqual(decision.adjustments, decisions.map(item => ({ ...item, stageKey: 'Bend' })));
  assert.deepEqual(changed[nrPath].timingSource, penalized.result.timingSource);
  const copy = changed[path].rallyesport.results[0];
  assert.equal(copy.stages[0].nrStage, 'Bend');
  assert.deepEqual(copy.entries[0].timeEvidence[0], { ...snapshot.entries[0].timeEvidence[0], mappedNrStage: 'Bend' });
  assert.deepEqual(copy.entries[0].times, snapshot.entries[0].times);
  const state = importWorkingTiming(createTimingBaseline(changed, 1, year), changed);
  const master = state.programmes.find(item => item.seasonId === 'season:nr:2027');
  const entry = state.entries.find(item => item.programmeId === master.id && item.car === '1');
  assert.equal(entry.penalties.length, 2);
  assert.ok(entry.penalties.every(item => item.runId === master.runs[0].id));
  assert.equal(master.runs[0].label, 'Bend');
  const stale = F.copy(docs);
  stale[AI.preparationPath].adjustments[0].sourceFingerprint = 'a'.repeat(64);
  assert.throws(() => AI.updateWorkingClassification(stale, spec), /saved adjustment no longer matches/);
});

test('a reviewed 2027 manual link follows NR timing but retains independent source, penalty and status', async () => {
  const f = fixture();
  let documents = F.copy(f.docs), revision = 1;
  const future = F.copy(f.season);
  future.year = 2027;
  for (const key of ['eligibilityPolicy', 'starterMinimumReview', 'membershipReview']) delete future.rallyesport[key];
  const original = future.rallyesport.results[0];
  original.entries = original.entries.filter(entry => entry.car === '1');
  original.source = { manualEntry: true };
  for (const key of ['timingCalculation', 'finalityReview', 'currentFinalityReview', 'classOrderReview']) delete original[key];
  original.entries[0].times[1] = '2:05.00';
  original.entries[0].total = '3:05.00';
  const yearPath = 'data/seasons/2027/season.json';
  const nrPath = 'data/seasons/2027/rounds/R1.json';
  documents['data/site.json'].seasons.push({ year: 2027, label: 'Synthetic 2027' });
  documents[yearPath] = future;
  documents[nrPath] = F.copy(f.docs['data/seasons/2026/rounds/R1.json']);
  const adapter = createAdminTransport({
    read: () => ({ documents: F.copy(documents), revision, actor: 'admin@example.invalid' }),
    stage: input => { documents = input.documents; return ++revision; }
  });
  async function save(command, id) {
    const operation = { operationId: id, expectedRevision: revision, command };
    await adapter.request('/api/preview', operation);
    await adapter.request('/api/intents', { operation });
    await adapter.request('/api/commit', operation);
  }
  const state = await adapter.request('/api/state');
  const master = state.state.programmes.find(item => item.seasonId === 'season:nr:2027');
  const target = state.state.programmes.find(item => item.seasonId === 'season:rs:2027');
  const nrEntry = state.state.entries.find(item => item.programmeId === master.id && item.car === '1');
  const rsEntry = state.state.entries.find(item => item.programmeId === target.id && item.car === '1');
  const mapping = { type: 'programme.linkTiming', masterProgrammeId: master.id, targetProgrammeId: target.id,
    confirmIndependentDataRetained: true, confirmNRMasterAndRSTarget: true, reason: 'Reviewed manual timing link',
    runs: target.runs.map((run, i) => ({ targetRunId: run.id, masterRunId: master.runs[i].id })),
    entries: [{ targetEntryId: rsEntry.id, masterEntryId: nrEntry.id }] };
  await save(mapping, 'manual-link');
  const rs = () => documents[yearPath].rallyesport.results[0];
  assert.equal(rs().timingCalculation, undefined);
  assert.equal(rs().manualTimingLink.sourceEntries[0].total, '3:05.00');
  assert.equal(rs().entries[0].total, '3:00');
  assert.equal(AI.projectPublic(documents[yearPath], f.people).rallyesport.results[0].manualTimingLink, undefined);
  await assert.rejects(() => adapter.request('/api/preview', {
    operationId: 'refuse-direct-edit', expectedRevision: revision,
    command: { type: 'times.set', programmeId: target.id, reason: 'Incorrect edit route',
      changes: [{ entryId: rsEntry.id, runId: target.runs[1].id, value: '2:20.00' }] }
  }), /linked|master/i);
  const penalty = { type: 'penalty.add', id: 'linked-rs-penalty', entryId: rsEntry.id, scope: 'event', runId: null,
    masterProgrammeId: master.id, value: '0:05.01', reason: 'Reviewed RS-only adjustment' };
  await save(penalty, 'manual-link-penalty');
  assert.equal(documents[nrPath].entries[0].pen, null);
  await save({ type: 'finality.confirm', programmeId: target.id,
    confirmFinal: true, note: 'Fictional finality' }, 'manual-link-finality');
  assert.equal(rs().currentFinalityReview.confirmedFinal, true);
  await save({ type: 'times.set', programmeId: master.id, reason: 'Review corrected NR observation',
    changes: [{ entryId: nrEntry.id, runId: master.runs[1].id, value: '2:31.0' }] }, 'manual-link-nr-correction');
  assert.equal(rs().entries[0].total, '3:36.01');
  assert.equal(rs().entries[0].class, original.entries[0].class);
  assert.equal(rs().manualTimingLink.sourceEntries[0].times[1], '2:05.00');
  assert.equal(rs().currentFinalityReview, undefined);
  assert.equal((await adapter.request('/api/state')).state.programmes.find(item => item.id === target.id).staleAdjustments?.length || 0, 0);
  const stale = F.copy(documents);
  stale[yearPath].rallyesport.results[0].entries[0].times[1] = '2:30.0';
  assert.ok(AI.validateDocuments(stale).some(issue => /linked manual timing or classification is stale/.test(issue.msg)));
  stale[yearPath].rallyesport.results[0].manualTimingLink.sourceEntries[0] = null;
  assert.ok(AI.validateDocuments(stale).some(issue => /retain the original manual rows/i.test(issue.msg)));
  await save({ type: 'entries.setStatus', programmeId: target.id, masterProgrammeId: master.id,
    entryIds: [rsEntry.id], status: 'DNS', reason: 'Reviewed RS-only status' }, 'manual-link-rs-dns');
  assert.deepEqual(rs().entries[0].times, [null, null]);
  assert.equal(documents[nrPath].entries[0].status, 'classified');
  await save({ type: 'entries.setStatus', programmeId: target.id, masterProgrammeId: master.id,
    entryIds: [rsEntry.id], status: 'classified', reason: 'Correct RS-only status' }, 'manual-link-rs-classified');
  const detach = { type: 'programme.detachTiming', masterProgrammeId: master.id, targetProgrammeId: target.id,
    confirmKeepEffective: true, reason: 'Keep RS times independently' };
  const beforeStageDecision = F.copy(documents);
  await save({ type: 'penalty.add', id: 'linked-stage-penalty', entryId: rsEntry.id, scope: 'stage',
    runId: target.runs[1].id, masterProgrammeId: master.id, value: '0:02', reason: 'Review stage adjustment' },
  'linked-stage-adjustment');
  await save({ type: 'penalty.setActive', entryId: rsEntry.id, penaltyId: 'linked-stage-penalty',
    masterProgrammeId: master.id, active: false, reason: 'Withdraw stage adjustment' }, 'linked-stage-withdraw');
  await save({ type: 'run.update', programmeId: master.id, runId: master.runs[1].id,
    patch: { included: false, status: 'cancelled' }, reason: 'Review NR cancellation' }, 'manual-link-withdrawn-stage-cancel');
  await assert.rejects(() => adapter.request('/api/preview', {
    operationId: 'cancelled-stage-evidence-unlink', expectedRevision: revision, command: detach
  }), /adjustment evidence refers to a cancelled stage/i);
  documents = beforeStageDecision;
  revision++;
  await save({ type: 'run.update', programmeId: master.id, runId: master.runs[1].id,
    patch: { included: false, status: 'cancelled' }, reason: 'Review NR cancellation' }, 'manual-link-nr-cancel');
  assert.equal(rs().entries[0].total, '1:05.01');
  assert.deepEqual(rs().stages.map(stage => stage.id), ['ss1']);
  assert.equal(rs().manualTimingLink.sourceStages.length, 2);
  await save(detach, 'manual-unlink-after-cancellation');
  assert.equal(rs().manualTimingLink, undefined);
  assert.equal(rs().nrRoundId, undefined);
  assert.equal(rs().entries[0].total, '1:05.01');
  assert.deepEqual(rs().entries[0].times, ['1:00.00']);
  assert.equal((await adapter.request('/api/state')).state.programmes.find(item => item.id === target.id).staleAdjustments?.length || 0, 0);
});

test('manual detach, stage addition and relink retain original sources and event/stage adjustments', async () => {
  const f = fixture(), path = 'data/seasons/2027/season.json';
  let documents = F.copy(f.docs), revision = 1;
  const future = F.copy(f.season);
  future.year = 2027;
  for (const key of ['eligibilityPolicy', 'starterMinimumReview', 'membershipReview']) delete future.rallyesport[key];
  const raw = future.rallyesport.results[0];
  raw.entries = raw.entries.slice(0, 1);
  raw.source = { manualEntry: true };
  for (const key of ['timingCalculation', 'finalityReview', 'currentFinalityReview', 'classOrderReview']) delete raw[key];
  raw.entries[0].times[1] = '2:05.00'; raw.entries[0].total = '3:05.00';
  documents['data/site.json'].seasons.push({ year: 2027, label: 'Synthetic 2027' });
  documents[path] = future;
  documents['data/seasons/2027/rounds/R1.json'] = F.copy(f.docs['data/seasons/2026/rounds/R1.json']);
  const adapter = createAdminTransport({
    read: () => ({ documents: F.copy(documents), revision, actor: 'admin@example.invalid' }),
    stage: input => { documents = input.documents; return ++revision; }
  });
  const state = async () => (await adapter.request('/api/state')).state;
  async function save(command, id) {
    const operation = { operationId: id, expectedRevision: revision, command };
    await adapter.request('/api/preview', operation);
    await adapter.request('/api/intents', { operation });
    await adapter.request('/api/commit', operation);
  }
  const start = await state();
  const master = start.programmes.find(item => item.seasonId === 'season:nr:2027');
  const target = start.programmes.find(item => item.seasonId === 'season:rs:2027');
  const nrEntry = start.entries.find(item => item.programmeId === master.id && item.car === '1');
  const rsEntry = start.entries.find(item => item.programmeId === target.id && item.car === '1');
  const mapping = current => ({
    type: 'programme.linkTiming', masterProgrammeId: master.id, targetProgrammeId: target.id,
    confirmIndependentDataRetained: true, confirmNRMasterAndRSTarget: true, reason: 'Reviewed fictional link',
    runs: current.programmes.find(item => item.id === target.id).runs.map(run => ({
      targetRunId: run.id, masterRunId: current.programmes.find(item => item.id === master.id).runs
        .find(source => source.label === run.label).id
    })), entries: [{ targetEntryId: rsEntry.id, masterEntryId: nrEntry.id }]
  });
  await save(mapping(start), 'first-link');
  await save({ type: 'penalty.add', id: 'event-penalty', entryId: rsEntry.id, scope: 'event', runId: null,
    masterProgrammeId: master.id, value: '0:05.01', reason: 'Fictional event penalty' }, 'event-penalty');
  await save({ type: 'penalty.add', id: 'stage-penalty', entryId: rsEntry.id, scope: 'stage', runId: target.runs[0].id,
    masterProgrammeId: master.id, value: '0:02', reason: 'Fictional stage penalty' }, 'stage-penalty');
  const linked = F.copy(documents[path].rallyesport.results[0]);
  await save({ type: 'programme.detachTiming', masterProgrammeId: master.id, targetProgrammeId: target.id,
    confirmKeepEffective: true, reason: 'Retain effective values independently' }, 'detach-source');
  const retained = F.copy(documents[AI.preparationPath].manualSourceArchive[0]);
  assert.deepEqual(JSON.parse(retained.snapshot), linked);
  assert.equal(JSON.parse(retained.snapshot).manualTimingLink.sourceEntries[0].times[1], '2:05.00');
  const detached = await state();
  await save({ type: 'nr.run.add', programmeId: master.id, label: 'SS3',
    values: detached.entries.filter(item => item.programmeId === master.id)
      .map((entry, i) => ({ entryId: entry.id, time: `4:${String(i).padStart(2, '0')}` })),
    reason: 'Add fictional NR stage' }, 'nr-stage');
  await save({ type: 'rs.run.add', programmeId: target.id, id: 'ss3', label: 'SS3',
    values: [{ entryId: rsEntry.id, time: '4:00' }], reason: 'Add fictional RS stage' }, 'rs-stage');
  await save(mapping(await state()), 'relink-source');
  const reopened = await state(), result = documents[path].rallyesport.results[0];
  assert.equal(result.entries[0].total, '7:07.01');
  assert.equal(result.entries[0].penalty, '0:07.01');
  assert.equal(reopened.programmes.find(item => item.id === target.id).staleAdjustments?.length || 0, 0);
  assert.equal(reopened.entries.find(item => item.id === rsEntry.id).penalties.length, 2);
  assert.deepEqual(documents[AI.preparationPath].manualSourceArchive[0], retained);
  assert.equal(result.manualTimingLink.sourceEntries[0].times[1], '2:00.00',
    'A relink baseline is distinct from the archived first manual observations.');
  const invalid = F.copy(documents);
  invalid[AI.preparationPath].manualSourceArchive[0].snapshot = '{}';
  assert.ok(AI.validateDocuments(invalid).some(issue => /retained manual source/.test(issue.msg)));
});

test('starting an RS worksheet from the rally calendar preserves the linked NR classification', async () => {
  const f = fixture();
  f.data.results = [];
  let documents = F.copy(f.docs), revision = 1;
  const before = F.copy(documents);
  const adapter = createAdminTransport({
    read: () => ({ documents: F.copy(documents), revision, actor: 'admin@example.invalid' }),
    stage: input => { documents = input.documents; return ++revision; }
  });
  const initial = await adapter.request('/api/state');
  const event = initial.state.events.find(item => item.seasonId === 'season:rs:2026' && item.sourceId === f.input.eventId);
  assert.ok(event.worksheetTargets.some(target => target.id === f.input.eventId && !target.programmeId));
  const operation = { operationId: 'rs-worksheet-start', expectedRevision: revision, command: {
    type: 'worksheet.start', id: 'programme-rs-worksheet', eventId: event.id, targetId: f.input.eventId, stageCount: 2
  } };
  await assert.rejects(() => adapter.request('/api/preview', {
    ...operation, command: { ...operation.command, targetId: 'R1' }
  }), /does not belong to this rally/);
  await adapter.request('/api/preview', operation);
  assert.deepEqual(documents, before);
  await adapter.request('/api/intents', { operation });
  await adapter.request('/api/commit', operation);
  const prepared = documents['data/v2-preparation.json'];
  assert.equal(prepared.worksheets[0].mode, 'rs');
  assert.equal(prepared.worksheets[0].targetId, f.input.eventId);
  assert.deepEqual(prepared.worksheets[0].stages.map(stage => stage.label), ['SS1', 'SS2']);
  assert.deepEqual(prepared.worksheets[0].entries, []);
  const { 'data/v2-preparation.json': _, ...unchanged } = documents;
  assert.deepEqual(unchanged, before);
  await assert.rejects(() => adapter.request('/api/preview', {
    ...operation, expectedRevision: revision, operationId: 'rs-worksheet-duplicate',
    command: { ...operation.command, id: 'programme-rs-duplicate' }
  }), /already has a worksheet/);
});

test('reviewing an RS entry list does not change linked timing or NR participation', () => {
  const f = fixture();
  const key = 'data/seasons/2026/season.json';
  const spec = { eventId: f.input.eventId, complete: false,
    source: { title: 'Fictional entries', date: '2026-09-01', url: '' },
    entries: [{ car: '77', driverId: f.people.people[0].id, codriverId: f.people.people[1].id,
      enteredClass: 'OPEN', vehicle: '' }] };
  const updated = AI.updateWorkingCalendarEvent(f.docs, 'season:rs:2026', spec.eventId, { entryEvidence: spec });
  assert.deepEqual(updated.changedPaths, [key]);
  const { entryLists, ...rs } = updated.documents[key].rallyesport;
  assert.deepEqual(entryLists, [spec]);
  const expected = F.copy(f.season.rallyesport);
  delete expected.entryLists;
  assert.deepEqual(rs, expected);
  assert.deepEqual(updated.documents[key].entryLists, f.season.entryLists);
  assert.throws(() => AI.updateWorkingCalendarEvent(f.docs, 'season:rs:2026', spec.eventId, {
    entryEvidence: { ...spec, entries: [{ ...spec.entries[0], codriverId: spec.entries[0].driverId }] }
  }), /cannot occupy two seats/);
});

test('a later NR-only season supports timing and class changes without creating RS data', async () => {
  const f = fixture();
  let documents = F.copy(f.docs);
  const future = F.copy(f.season);
  future.year = 2027;
  delete future.rallyesport;
  future._aiImport = { version: 1, approved: false, signature: 'outdated', rules: {}, sources: [] };
  documents['data/site.json'].seasons.push({ year: 2027, label: 'Synthetic 2027' });
  documents['data/seasons/2027/season.json'] = future;
  documents['data/seasons/2027/rounds/R1.json'] = F.copy(documents['data/seasons/2026/rounds/R1.json']);
  const original = F.copy(documents);
  let revision = 1;
  const adapter = createAdminTransport({
    read: () => ({ documents: F.copy(documents), revision, actor: 'admin@example.invalid' }),
    stage: input => { documents = input.documents; return ++revision; }
  });
  async function save(command, id) {
    const operation = { operationId: id, expectedRevision: revision, command };
    const preview = await adapter.request('/api/preview', operation);
    await adapter.request('/api/intents', { operation });
    await adapter.request('/api/commit', operation);
    return preview;
  }

  const initial = await adapter.request('/api/state');
  const programme = initial.state.programmes.find(item =>
    item.seasonId === 'season:nr:2027' && item.sourceEvidence?.sourceId === 'R1');
  assert.ok(programme, 'The existing NR classification is available in v2.');
  assert.ok(!initial.state.seasons.some(item => item.id === 'season:rs:2027'));
  assert.deepEqual(documents, original);
  const entry = initial.state.entries.find(item => item.programmeId === programme.id && item.car === '1');
  await save({ type: 'times.set', programmeId: programme.id, reason: 'Correct synthetic time',
    changes: [{ entryId: entry.id, runId: programme.runs[1].id, value: '2:31.00' }] }, 'timing');
  assert.equal(documents['data/seasons/2027/rounds/R1.json'].entries.find(item => item.car === '1').total, '3:31.0');
  assert.equal(documents['data/seasons/2027/rounds/R1.json'].timingSource.entries.find(item => item.car === '1').total, '3:00.00');
  const updated = await adapter.request('/api/state');
  const updatedEntry = updated.state.entries.find(item => item.programmeId === programme.id && item.car === '1');
  await save({ type: 'classAssignment.set', entryId: updatedEntry.id, className: 'CLUB-B' }, 'class');
  await save({ type: 'policy.create', policy: {
    id: 'simple-nr-future', seasonId: 'season:nr:2027', name: 'Synthetic points', kind: 'simple-v1',
    classScale: ['8', '6'], classScales: { 'CLUB-B': ['13', '9'] }, classTail: null,
    overallScale: ['0'], overallTail: null, classPopulation: 'all', overallPopulation: 'all',
    classOnly: [], tiePolicy: 'unresolved', rounding: { phase: 'none' },
    dnfPoints: null, excludedPoints: null, evidence: ''
  } }, 'policy');
  const preview = await save({ type: 'simpleScoring.apply',
    seasonId: 'season:nr:2027', policyId: 'simple-nr-future' }, 'apply');
  const row = preview.scoringTransition.after.rounds.find(item => item.id === 'R1')
    .entries.find(item => item.car === '1');
  assert.equal(row.className, 'CLUB-B');
  assert.equal(row.points, '13');

  const scored = await adapter.request('/api/state');
  const scoredProgramme = scored.state.programmes.find(item => item.id === programme.id);
  const scoredEntries = scored.state.entries.filter(item => item.programmeId === programme.id);
  await save({ type: 'nr.run.add', programmeId: programme.id, label: 'SS3', reason: 'Add synthetic stage',
    values: scoredEntries.map(item => ({ entryId: item.id, time: '1:00.0' })) }, 'stage');
  const withStage = await adapter.request('/api/state');
  const stageProgramme = withStage.state.programmes.find(item => item.id === scoredProgramme.id);
  const newDriver = withStage.state.people.find(item => item.sourceId === 'alex-test');
  await save({ type: 'nr.entry.add', programmeId: programme.id, car: '247', driverId: newDriver.id, codriverId: '',
    className: 'OPEN', vehicle: 'Synthetic car', status: 'classified', reason: 'Add synthetic crew',
    times: stageProgramme.runs.map(run => ({ runId: run.id, time: '1:00.0' })) }, 'crew');
  const changed = documents['data/seasons/2027/rounds/R1.json'];
  assert.deepEqual(changed.stages, ['SS1', 'SS2', 'SS3']);
  assert.deepEqual(changed.entries.find(item => item.car === '247').times, ['1:00.0', '1:00.0', '1:00.0']);
  assert.equal(documents['data/seasons/2027/season.json'].rallyesport, undefined);
  assert.deepEqual(documents['data/seasons/2027/season.json']._aiImport, original['data/seasons/2027/season.json']._aiImport);
  assert.deepEqual(documents['data/seasons/2026/season.json'], original['data/seasons/2026/season.json']);
});

for (const mode of ['nr', 'rs']) {
  test(`${mode.toUpperCase()} class assignment and configured points are staged together`, async () => {
    const f = fixture();
    let documents = F.copy(f.docs);
    let revision = 1;
    const adapter = createAdminTransport({
      read: () => ({ documents: structuredClone(documents), revision, actor: 'admin@example.invalid' }),
      stage: input => { documents = input.documents; return ++revision; }
    });
    async function save(command, id) {
      const operation = { operationId: id, expectedRevision: revision, command };
      const preview = await adapter.request('/api/preview', operation);
      await adapter.request('/api/intents', { operation });
      await adapter.request('/api/commit', operation);
      return preview;
    }

    const original = structuredClone(documents);
    const initial = await adapter.request('/api/state');
    const programme = initial.state.programmes.find(item =>
      item.seasonId === `season:${mode}:2026` &&
      item.sourceEvidence?.sourceId === (mode === 'nr' ? 'R1' : 'synthetic-timing'));
    const entry = initial.state.entries.find(item => item.programmeId === programme.id && item.car === '1');
    await save({ type: 'classAssignment.set', entryId: entry.id, className: 'CLUB-B' }, 'class');
    await save({ type: 'policy.create', policy: {
      id: `simple-${mode}`, seasonId: `season:${mode}:2026`, name: 'Synthetic points', kind: 'simple-v1',
      classScale: ['8', '6'], classScales: { 'CLUB-B': ['13', '9'] }, classTail: null,
      overallScale: [mode === 'nr' ? '0' : '5'], overallTail: null,
      classPopulation: 'all', overallPopulation: 'all', classOnly: [], tiePolicy: 'unresolved',
      rounding: { phase: 'none' }, dnfPoints: null, excludedPoints: null, evidence: ''
    } }, 'policy');
    assert.deepEqual(documents['data/seasons/2026/season.json'], original['data/seasons/2026/season.json']);
    assert.deepEqual(documents['data/seasons/2026/rounds/R1.json'], original['data/seasons/2026/rounds/R1.json']);

    const preview = await save({ type: 'simpleScoring.apply',
      seasonId: `season:${mode}:2026`, policyId: `simple-${mode}` }, 'apply');
    const expectedPoints = mode === 'nr' ? '13' : '18';
    const row = preview.scoringTransition.after.rounds.find(item =>
      item.id === (mode === 'nr' ? 'R1' : 'synthetic-timing')).entries.find(item => item.car === '1');
    assert.equal(row.className, 'CLUB-B');
    assert.equal(row.points, expectedPoints);

    const season = documents['data/seasons/2026/season.json'];
    const changed = mode === 'nr' ? documents['data/seasons/2026/rounds/R1.json'] :
      season.rallyesport.results.find(item => item.id === 'synthetic-timing');
    assert.equal(changed.entries.find(item => item.car === '1').scoredClass, 'CLUB-B');
    if (mode === 'nr') {
      assert.deepEqual(season.rallyesport, original['data/seasons/2026/season.json'].rallyesport);
    } else {
      assert.deepEqual(documents['data/seasons/2026/rounds/R1.json'], original['data/seasons/2026/rounds/R1.json']);
      const projected = AI.projectPublic(season, documents['data/people.json']);
      const model = E.buildSeason({ season: projected, rounds: {}, people: documents['data/people.json'],
        publicProjection: true });
      assert.equal(model.rallyesport.scoring.results.find(item => item.resultId === 'synthetic-timing')
        .entries.find(item => item.car === '1').driverPoints, expectedPoints);
    }
  });
}

test('a timing correction recalculates the result without rewriting source observations', () => {
  const f = fixture();
  const archive = createTimingBaseline(f.docs, 1);
  const state = importWorkingTiming(archive, f.docs);
  const programme = state.programmes.find(item => item.sourceEvidence?.sourceId === 'synthetic-timing');
  const entry = state.entries.find(item => item.programmeId === programme.id && item.car === '1');
  const before = f.data.results[0].entries.map(row => ({
    car: row.car, status: row.status, class: row.class, times: row.times, penalty: row.penalty
  }));
  const command = { type: 'times.set', programmeId: programme.id, reason: 'Correct synthetic time',
    changes: [{ entryId: entry.id, runId: programme.runs[1].id, value: '2:31.00' }] };
  const reviewed = reviewLegacyTiming({ archive, documents: f.docs, revision: 1,
    operations: [{ id: 'correction', command, reason: command.reason,
      actor: 'Synthetic operator', at: '2026-01-02T00:00:00Z' }] });
  const result = reviewed.documents['data/seasons/2026/season.json'].rallyesport.results[0];
  assert.deepEqual(result.timingCalculation.sourceEntries, before);
  assert.equal(result.entries.find(item => item.car === '1').total, '3:31.00');
  assert.equal(f.data.results[0].entries.find(item => item.car === '1').total, '3:00.00');
});

test('a saved RS source classification links to NR timing without sharing RS penalties or decisions', async () => {
  const f = fixture();
  let documents = F.copy(f.docs), revision = 1;
  const original = F.copy(documents);
  const adapter = createAdminTransport({
    read: () => ({ documents: F.copy(documents), revision, actor: 'admin@example.invalid' }),
    stage: input => { documents = input.documents; return ++revision; }
  });
  async function save(command, id) {
    const operation = { operationId: id, expectedRevision: revision, command };
    const preview = await adapter.request('/api/preview', operation);
    await adapter.request('/api/intents', { operation });
    await adapter.request('/api/commit', operation);
    return preview;
  }
  let state = await adapter.request('/api/state');
  const master = state.state.programmes.find(item => item.seasonId === 'season:nr:2026');
  const target = state.state.programmes.find(item => item.seasonId === 'season:rs:2026');
  assert.equal(target.sourceEvidence.hasRawTimingSource, true);
  const masterEntries = state.state.entries.filter(item => item.programmeId === master.id);
  const rsEntries = state.state.entries.filter(item => item.programmeId === target.id);
  const mapping = { type: 'programme.linkTiming', masterProgrammeId: master.id, targetProgrammeId: target.id,
    runs: target.runs.map((run, i) => ({ targetRunId: run.id, masterRunId: master.runs[i].id })),
    entries: rsEntries.map(entry => ({ targetEntryId: entry.id,
      masterEntryId: masterEntries.find(item => item.car === entry.car)?.id || '' })),
    confirmIndependentDataRetained: true, confirmNRMasterAndRSTarget: true, reason: 'Reviewed synthetic link' };
  await save(mapping, 'rs-link');
  state = await adapter.request('/api/state');
  assert.equal(state.state.programmes.find(item => item.id === target.id).linkedTiming.masterProgrammeId, master.id);
  assert.deepEqual(documents['data/seasons/2026/rounds/R1.json'], original['data/seasons/2026/rounds/R1.json']);
  const linked = documents['data/seasons/2026/season.json'].rallyesport.results[0];
  assert.ok(linked.timingCalculation.linked);
  assert.equal(linked.timingCalculation.sourceEntries.find(item => item.car === '1').times[0], '1:00.00');
  const crew = state.state.entries.find(item => item.programmeId === target.id && item.car === '1');
  await save({ type: 'penalty.add', id: 'rs-penalty', entryId: crew.id, value: '0:00.01',
    scope: 'event', runId: null, reason: 'Synthetic RS-only decision', masterProgrammeId: master.id }, 'rs-penalty');
  assert.deepEqual(documents['data/seasons/2026/rounds/R1.json'], original['data/seasons/2026/rounds/R1.json']);
  assert.ok(documents['data/seasons/2026/season.json'].rallyesport.results[0].entries
    .find(item => item.car === '1').penalty);
  await save({ type: 'penalty.add', id: 'rs-stage-penalty', entryId: crew.id, value: '0:00.01',
    scope: 'stage', runId: target.runs[1].id, reason: 'Fictional stage-only adjustment',
    masterProgrammeId: master.id }, 'rs-stage-penalty');
  await assert.rejects(() => adapter.request('/api/preview', {
    operationId: 'cancel-with-stage-penalty', expectedRevision: revision,
    command: { type: 'run.update', programmeId: master.id, runId: master.runs[1].id,
      patch: { included: false, status: 'cancelled' }, reason: 'Fictional cancelled stage' }
  }), /explicit applicability decision/);
  await save({ type: 'times.set', programmeId: master.id, reason: 'Fictional NR source correction',
    changes: [{ entryId: masterEntries[0].id, runId: master.runs[1].id, value: '2:31.00' }] },
  'nr-master-correction');
  const corrected = documents['data/seasons/2026/season.json'].rallyesport.results[0];
  assert.equal(corrected.entries.find(item => item.car === '1').times[1], '2:31.00');
  assert.equal(corrected.timingCalculation.sourceEntries.find(item => item.car === '1').times[1], '2:00.00');
  assert.equal(documents['data/seasons/2026/rounds/R1.json'].entries.find(item => item.car === '1').total, '3:31.0');
  const stageReview = await save({ type: 'classification.correct', programmeId: master.id, reason: 'Correct mapped stage label',
    change: { kind: 'stage', id: 'SS2', label: 'Hill' } }, 'linked-label');
  assert.ok(stageReview.classificationReview.some(row =>
    row.result.startsWith('RS ') && row.before === 'SS2 · NR SS2' && row.after === 'SS2 · NR Hill'));
  const identity = corrected.entries[0].identityReview;
  await assert.rejects(() => save({ type: 'classification.correct', programmeId: target.id, reason: 'Correct raw-source RS car',
    change: { kind: 'entry', car: '1', newCar: '42', driverId: identity.driverId,
      codriverId: identity.codriverId || '', vehicle: 'Vehicle B' } }, 'linked-car'), /car-number correction is on hold/);
  await save({ type: 'classification.correct', programmeId: target.id, reason: 'Correct vehicle',
    change: { kind: 'entry', car: '1', newCar: '1', driverId: identity.driverId,
      codriverId: identity.codriverId || '', vehicle: 'Vehicle B' } }, 'linked-vehicle');
  const renamed = documents['data/seasons/2026/season.json'].rallyesport.results[0];
  assert.deepEqual(renamed.timingCalculation.sourceEntries, corrected.timingCalculation.sourceEntries);
  assert.deepEqual(renamed.entries[0].times, corrected.entries[0].times);
  assert.deepEqual(renamed.timingCalculation.linked.entries[0], { nrCar: '1', rsCar: '1' });
  assert.equal(renamed.stages[1].nrStage, 'Hill');
  assert.equal(renamed.stages[1].label, 'SS2');
  const latest = (await adapter.request('/api/state')).state;
  assert.equal(latest.entries.find(item => item.programmeId === target.id && item.car === '1').penalties.length, 2);
});
