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

test('a later working season without RS entry lists still loads its classifications', async () => {
  const f = fixture();
  const documents = F.copy(f.docs);
  const future = F.copy(f.season);
  future.year = 2027;
  delete future.rallyesport.entryLists;
  delete future.rallyesport.eligibilityPolicy;
  delete future.rallyesport.starterMinimumReview;
  delete future.rallyesport.membershipReview;
  const result = future.rallyesport.results[0];
  result.entries = result.entries.filter(entry => entry.car === '1');
  result.source = { manualEntry: true };
  delete result.timingCalculation;
  delete result.classOrderReview;
  delete result.finalityReview;
  delete result.currentFinalityReview;
  documents['data/site.json'].seasons.push({ year: 2027, label: 'Synthetic 2027' });
  documents['data/seasons/2027/season.json'] = future;
  documents['data/seasons/2027/rounds/R1.json'] = F.copy(documents['data/seasons/2026/rounds/R1.json']);
  const before = F.copy(documents);
  const adapter = createAdminTransport({
    read: () => ({ documents: F.copy(documents), revision: 1, actor: 'admin@example.invalid' }),
    stage: () => { throw new Error('Opening a workspace must not stage changes.'); }
  });
  const state = await adapter.request('/api/state');
  assert.ok(state.state.programmes.some(item =>
    item.seasonId === 'season:rs:2027' && item.sourceEvidence?.sourceId === 'synthetic-timing'));
  assert.deepEqual(documents, before);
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
