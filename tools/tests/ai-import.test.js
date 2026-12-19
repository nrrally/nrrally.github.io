const assert = require('node:assert/strict');
const { test } = require('node:test');
const AI = require('../../assets/ai-import.js');
const E = require('../../assets/engine.js');
const P = require('../../assets/public-model.js');
const F = require('./ai-fixtures.js');
const approvals = { rules: true, evidence: true };
function plan(p, docs = F.docs(), choices = {}) { return AI.plan(p, docs, choices, approvals); }
function rejects(mutator, task = 'season') {
  const p = F.payload(task, task === 'season' ? 2027 : 2026); mutator(p);
  assert.ok(AI.assess(p).errors.length, 'Expected rejection');
}
function preparedWorksheetFixture(mode) {
  const { docs } = F.preEventEntries(), seasonId = `season:${mode}:2026`;
  docs[AI.preparationPath] = {
    version: 1,
    events: [{ id: 'event-plan', seasonId, name: 'Synthetic plan', date: '', venue: '' }],
    programmes: [{ id: 'programme-plan', seasonId, eventId: 'event-plan', name: 'Synthetic programme',
      runs: [{ id: 'run-1', label: 'SS1', included: true }, { id: 'run-2', label: 'SS2', included: true }],
      startList: [] }],
    entries: [{ id: 'entry-plan', programmeId: 'programme-plan', car: '91', driverId: null,
      driverLabel: 'Alex Test', codriverId: null, codriverLabel: '', className: mode === 'nr' ? 'OPEN' : 'RS2',
      vehicleId: null, vehicleLabel: 'Synthetic vehicle' }]
  };
  return docs;
}
test('prepared NR and RS worksheets stay private until an explicit, valid classification is reviewed', () => {
  for (const mode of ['nr', 'rs']) {
    const docs = preparedWorksheetFixture(mode), prep = docs[AI.preparationPath];
    const target = mode === 'nr' ? 'R1' : 'rs-r5', resultId = mode === 'nr' ? target : 'synthetic-result';
    const sheet = AI.preparationWorksheet(docs, 'programme-plan', 2026, mode, target, resultId);
    prep.worksheets = [sheet];
    assert.deepEqual(AI.validatePreparation(prep, docs), []);
    assert.deepEqual(AI.validateDocuments(docs).filter(issue => issue.level === 'error'), []);
    assert.equal(sheet.entries[0].status, 'unreviewed');
    assert.deepEqual(sheet.entries[0].times, ['', '']);
    assert.throws(() => AI.acceptPreparationWorksheet(docs, 2026, mode, target), /title and status/);
    sheet.title = 'Synthetic classification';
    sheet.status = 'Provisional classification';
    assert.throws(() => AI.acceptPreparationWorksheet(docs, 2026, mode, target), /explicit status/);
    Object.assign(sheet.entries[0], { status: 'classified', pos: '1', classPos: mode === 'rs' ? '1' : '',
      times: ['1:00.0', '2:00.0'], total: '3:00.0' });
    sheet.entries[0].times[0] = 'unfinished';
    assert.deepEqual(AI.validateDocuments(docs).filter(issue => issue.level === 'error'), []);
    assert.throws(() => AI.acceptPreparationWorksheet(docs, 2026, mode, target), /time/);
    sheet.entries[0].times[0] = '1:00.0';
    const before = structuredClone(docs);
    const result = AI.acceptPreparationWorksheet(docs, 2026, mode, target);
    assert.deepEqual(docs, before, 'Review must not mutate private or working documents');
    assert.deepEqual(result.entries[0].times, ['1:00.0', '2:00.0']);
    assert.equal(result.entries[0].status, 'classified');
    assert.equal(result.source.file, '');
    assert.equal(result.source.url, '');
    if (mode === 'rs') assert.equal(result.source.manualEntry, true);
    const converted = AI.materializePreparationWorksheet(docs, 'programme-plan');
    assert.deepEqual(docs, before);
    assert.deepEqual(converted.documents[AI.preparationPath], before[AI.preparationPath]);
    if (mode === 'nr') {
      assert.deepEqual(converted.documents['data/seasons/2026/rounds/R1.json'], result);
      assert.equal(converted.documents['data/seasons/2026/season.json'].rounds[0].results, true);
    } else assert.deepEqual(converted.documents['data/seasons/2026/season.json'].rallyesport.results.at(-1), result);
    assert.throws(() => AI.preparationWorksheet(docs, 'programme-plan', 2026, mode, target, resultId), /already exists/);
    const changed = F.copy(docs);
    if (mode === 'nr') changed['data/seasons/2026/season.json'].rounds[0].results = true;
    else changed['data/seasons/2026/season.json'].rallyesport.results.push({ id: 'occupied', eventId: target });
    assert.throws(() => AI.acceptPreparationWorksheet(changed, 2026, mode, target), /already|no longer/);
  }
});
test('prepared worksheet rejects contradictory or ambiguous result inputs', () => {
  const docs = preparedWorksheetFixture('nr'), prep = docs[AI.preparationPath];
  const sheet = AI.preparationWorksheet(docs, 'programme-plan', 2026, 'nr', 'R1', 'R1');
  prep.worksheets = [sheet];
  sheet.title = 'Synthetic classification'; sheet.status = 'Provisional classification';
  Object.assign(sheet.entries[0], { status: 'DNS', times: ['1:00.0', ''] });
  assert.throws(() => AI.acceptPreparationWorksheet(docs, 2026, 'nr', 'R1'), /DNS cannot have stage times/);
  Object.assign(sheet.entries[0], { status: 'DNF', times: ['', ''], pos: '1' });
  assert.throws(() => AI.acceptPreparationWorksheet(docs, 2026, 'nr', 'R1'), /DNF or DNS/);
  Object.assign(sheet.entries[0], { status: 'classified', pos: '1.5' });
  assert.throws(() => AI.acceptPreparationWorksheet(docs, 2026, 'nr', 'R1'), /positive whole number/);
  const duplicate = F.copy(sheet); duplicate.programmeId = 'programme-missing';
  prep.worksheets.push(duplicate);
  assert.ok(AI.validatePreparation(prep, docs).some(message => /duplicates|different or missing/.test(message)));
});
test('future worksheet conversions do not approve copied NR or RS rules', () => {
  for (const mode of ['nr', 'rs']) {
    const docs = preparedWorksheetFixture(mode);
    const season = F.copy(docs['data/seasons/2026/season.json']);
    season.year = 2027;
    season.rallyesport.results = [];
    delete season.rallyesport.eligibilityPolicy;
    delete season.rallyesport.starterMinimumReview;
    delete season.rallyesport.membershipReview;
    docs['data/seasons/2027/season.json'] = season;
    docs['data/site.json'].seasons.push({ year: 2027, label: 'Synthetic 2027' });
    const prep = docs[AI.preparationPath], seasonId = `season:${mode}:2027`;
    prep.events[0].seasonId = seasonId;
    prep.programmes[0].seasonId = seasonId;
    const target = mode === 'nr' ? 'R1' : 'rs-r5';
    const sheet = AI.preparationWorksheet(docs, 'programme-plan', 2027, mode, target,
      mode === 'nr' ? target : 'future-result');
    prep.worksheets = [sheet];
    sheet.title = 'Synthetic classification';
    sheet.status = 'Provisional classification';
    Object.assign(sheet.entries[0], { status: 'classified', pos: '1', classPos: mode === 'rs' ? '1' : '',
      times: ['1:00.0', '2:00.0'], total: '3:00.0' });
    const converted = AI.materializePreparationWorksheet(docs, 'programme-plan').documents;
    if (mode === 'nr') {
      assert.deepEqual(AI.validateDocuments(converted).filter(issue => issue.level === 'error'), []);
      const projected = AI.projectPublic(converted['data/seasons/2027/season.json'], converted['data/people.json']);
      assert.equal(projected.nrPointsUnconfigured, true);
      const model = E.buildSeason({ season: projected, rounds: {
        R1: AI.projectPublic(converted['data/seasons/2027/rounds/R1.json'], converted['data/people.json'])
      }, people: converted['data/people.json'], publicProjection: true });
      assert.equal(model.rounds[0].entries[0].total, 180);
      assert.equal(model.rounds[0].entries[0].points.total, null);
      assert.equal(model.standings.drivers[0].total, null);
      assert.equal(model.standings.drivers[0].rank, null);
      assert.equal(P.home(model, 'nr').scoring.available, false);
      assert.equal(P.result(model, 'nr', 'R1', 'classification', {}).pointsStatus, 'unavailable');
    } else {
      const projected = AI.projectPublic(converted['data/seasons/2027/season.json'],
        converted['data/people.json']);
      assert.equal(projected.rallyesport.results.at(-1).entries[0].total, '3:00.0');
      assert.equal(projected.rallyesport.scoring.status, 'unconfigured');
      assert.deepEqual(projected.rallyesport.scoring.results, []);
      assert.equal(projected.rallyesport.scoring.standings, null);
    }
  }
});
test('NR final replacement leaves identical points alone, rechecks changed results and refuses a downgrade', () => {
  const provisional = F.payload('results', 2026);
  provisional.rounds[0].status = 'Provisional classification';
  const stage = (payload, docs) => AI.plan(payload, docs, {}, { ...approvals, finality: true });
  const start = stage(provisional, F.docs());
  assert.deepEqual(start.errors, []);
  const season = 'data/seasons/2026/season.json', round = 'data/seasons/2026/rounds/R1.json';
  start.docs[season].msa.confirmedRounds = ['R1'];
  const final = F.copy(provisional);
  final.rounds[0].status = 'Final Official Classification';
  const same = stage(final, start.docs);
  assert.deepEqual(same.errors, []);
  assert.deepEqual(same.docs[season].msa.confirmedRounds, ['R1']);
  const build = docs => E.buildSeason({ season: docs[season], rounds: { R1: docs[round] }, people: docs['data/people.json'] });
  assert.deepEqual(build(same.docs).standings, build(start.docs).standings);
  assert.match(stage(provisional, same.docs).errors.join(), /cannot replace an already-final/);
  final.rounds[0].entries[0].pos = 2;
  const changed = stage(final, start.docs);
  assert.deepEqual(changed.errors, []);
  assert.deepEqual(changed.docs[season].msa.confirmedRounds, []);
  assert.notDeepEqual(build(changed.docs).standings, build(start.docs).standings);
});
test('strict schema, versions, unsafe keys, truncation and resource limits', () => {
  const p = F.payload(); assert.deepEqual(AI.parse(JSON.stringify(p)), p);
  assert.throws(() => AI.parse('{"format":'), /Invalid JSON/);
  assert.throws(() => AI.parse('```json\n' + JSON.stringify(p) + '\n```'), /Invalid JSON/);
  for (const edit of [q => q.version = 2, q => q.admins = [], q => q.season.events[0].id = 'constructor', q => q.rounds = {}, q => q.target.year = '2027']) {
    const bad = F.copy(p); edit(bad); assert.throws(() => AI.parse(JSON.stringify(bad)));
  }
  assert.throws(() => AI.parse(JSON.stringify(p).replace('"sources":', '"__proto__":{},"sources":')), /unsafe/);
  assert.throws(() => AI.parse(' '.repeat(AI.contract.limits.bytes + 1)), /4 MiB/);
});
test('new season is scoped, does not switch default, preserves private profiles and is idempotent', () => {
  const docs = F.docs(), snapshot = F.copy(docs), p = F.payload();
  const r = plan(p, docs); assert.deepEqual(r.errors, []);
  assert.deepEqual(docs, snapshot); assert.equal(r.docs['data/site.json'].currentSeason, 2026);
  assert.equal(r.docs['data/people.json'].people[0].bio, 'Preserve this');
  assert.equal(r.changes.length, 2); assert.equal(r.docs['data/seasons/2027/season.json']._aiImport.approved, true);
  assert.equal(plan(p, r.docs).changes.length, 0);
  const amendment = F.copy(p); amendment.task = 'amendment';
  assert.equal(plan(amendment, r.docs).changes.length, 0);
});
test('every unsupported/unknown rule, missing evidence and incomplete coverage blocks', () => {
  Object.keys(AI.policy).forEach(k => rejects(p => p.rules[k].value = 'different-policy'));
  rejects(p => p.rules.aggregation.value = null);
  rejects(p => p.rules.aggregation.assessment = 'unknown');
  rejects(p => p.sources[0].readable = false);
  rejects(p => p.sources[0].url = 'javascript:alert(1)');
  rejects(p => p.sources[0].date = '2027-02-30');
  rejects(p => p.evidence = []);
  rejects(p => p.coverage[0].complete = false);
  rejects(p => p.coverage[0].omissions.push('missing page'));
  const p = F.payload(); assert.ok(AI.plan(p, F.docs(), {}, { evidence: true }).errors.some(e => /approve every rule/.test(e)));
});
test('entry lists bulk-add name-only profiles with no starts/results/class maps', () => {
  const r = plan(F.payload('competitors', 2026));
  assert.deepEqual(r.errors, []); assert.equal(r.docs['data/people.json'].people.length, 2);
  assert.equal(r.afterModel.standings.drivers.length, 0);
  assert.equal(Object.keys(r.docs).filter(k => /rounds\//.test(k)).length, 0);
  assert.deepEqual(r.docs['data/seasons/2026/season.json'].classMap.drivers, {});
  assert.equal(plan(F.payload('competitors', 2026), r.docs).changes.length, 0);
});
test('classification scores site-calculated points, references cancelled-stage labels and repeats safely', () => {
  const p = F.payload('results', 2026), r = plan(p);
  assert.deepEqual(r.errors, []); assert.equal(r.afterModel.standings.drivers[0].total, 15);
  assert.equal(r.afterModel.standings.codrivers[0].starts, 1);
  assert.deepEqual(r.docs['data/seasons/2026/rounds/R1.json'].stages, ['SS1', 'SS3']);
  assert.equal(plan(p, r.docs).changes.length, 0);
  assert.ok(!('_aiImport' in AI.projectPublic(r.docs['data/seasons/2026/rounds/R1.json'])));
});
test('invalid status, stage lengths, time ranges, references, sources and counts cannot stage', () => {
  const edits = [
    p => p.rounds[0].entries[0].status = 'DSQ', p => p.rounds[0].entries[0].pos = 0,
    p => p.rounds[0].entries[0].times[0] = '1:60.0', p => p.rounds[0].entries[0].times[0] = '1:00.123',
    p => p.rounds[0].entries[0].total = '1:61:00.0', p => p.rounds[0].entries[0].times.pop(),
    p => p.rounds[0].entries[0].driverRef = 'missing', p => p.sources[0].kind = 'EntryList',
    p => p.coverage[0].rows = 2, p => p.rounds[0].entries[0].car = '__proto__',
    p => p.rounds[0].entries[0].credit = { driverRef: null, codriverRef: null, noCodriver: true, why: 'AI guess' }
  ];
  edits.forEach(edit => rejects(edit, 'results'));
  const p = F.payload('results', 2026); p.rounds[0].entries[0].total = '3:01.0';
  assert.ok(plan(p).errors.some(e => /stage times/.test(e)));
});
test('missing DNF times stay null and count a start, DNS never counts', () => {
  const p = F.payload('results', 2026), e = p.rounds[0].entries[0];
  e.status = 'DNF'; e.pos = null; e.total = null; e.stages = 1; e.times[1] = null; e.stagePos[1] = null;
  p.coverage[0].classified = 0; p.coverage[0].DNF = 1;
  const r = plan(p); assert.deepEqual(r.errors, []); assert.equal(r.afterModel.standings.drivers[0].starts, 1);
  assert.equal(r.afterModel.standings.drivers[0].total, 0);
  e.status = 'DNS'; e.stages = 0; e.times = [null, null]; e.stagePos = [null, null];
  p.coverage[0].DNF = 0; p.coverage[0].DNS = 1;
  const dns = plan(p); assert.deepEqual(dns.errors, []); assert.equal(dns.afterModel.standings.drivers.length, 0);
});
test('ambiguous aliases, lookalikes and wrong AI IDs require explicit resolution', () => {
  const docs = F.docs(), p = F.payload('competitors', 2026);
  p.competitors[0].name = 'Alex Tst';
  assert.equal(AI.identities(p, docs['data/people.json'])[0].choice, '');
  assert.ok(plan(p, docs).errors.length);
  assert.deepEqual(plan(p, docs, { alex: 'alex-test' }).errors, []);
  docs['data/people.json'].people.push({ id: 'other', name: 'Other Person', aliases: ['Alex Test'] });
  p.competitors[0].name = 'Alex Test';
  assert.equal(AI.identities(p, docs['data/people.json'])[0].exact.length, 2);
  assert.ok(plan(p, docs).errors.length);
});
test('slug collisions allocate stable IDs, while cross-profile aliases block', () => {
  const docs = F.docs(); docs['data/people.json'].people.push({ id: 'blake-example', name: 'Different Identity', aliases: [] });
  const r = plan(F.payload('competitors', 2026), docs); assert.deepEqual(r.errors, []);
  assert.equal(r.docs['data/people.json'].people.find(p => p.name === 'Blake Example').id, 'blake-example-2');
  const p = F.payload('competitors', 2026); p.competitors[1].aliases = ['Alex Test'];
  assert.ok(plan(p, docs, { new: 'new' }).errors.some(e => /Ambiguous/.test(e)));
});
test('amendments preserve omitted data and manual settings edits invalidate imported scoring review', () => {
  const r = plan(F.payload()), p = F.payload('amendment');
  r.docs['data/seasons/2027/season.json'].msa.confirmedRounds = ['R1'];
  p.season = { pointsScale: { overall: [12], cls: [4] } };
  p.evidence = [{ ref: 'season.pointsScale', sourceId: 'ssr', locator: 'Amended clause' }];
  const a = plan(p, r.docs); assert.deepEqual(a.errors, []);
  const s = a.docs['data/seasons/2027/season.json'];
  assert.equal(s.events.length, 1); assert.deepEqual(s.msa.confirmedRounds, []);
  s.minStarts = 3; assert.ok(AI.validateDocuments(a.docs).some(e => /changed/.test(e.msg)));
  s._aiImport.signature = AI.signature(s); assert.deepEqual(AI.validateDocuments(a.docs).filter(i => i.level === 'error'), []);
  s._aiImport.version = 2; assert.ok(AI.validateDocuments(a.docs).some(i => /Unknown AI/.test(i.msg)));
});
test('reviewed calendar edits preserve imported rules evidence without approving rule changes', () => {
  const imported = plan(F.payload('season', 2027));
  assert.deepEqual(imported.errors, []);
  const path = 'data/seasons/2027/season.json', season = imported.docs[path];
  const originalReview = structuredClone(season._aiImport), event = season.events[0];
  const change = AI.updateWorkingCalendarEvent(imported.docs, 'season:nr:2027', event.id,
    { name: event.name + ' updated', dates: event.dates || '', venue: event.venue || '' });
  const amended = change.documents[path];
  assert.equal(amended._aiImport.signature, originalReview.signature);
  assert.deepEqual(amended._aiImport.rules, originalReview.rules);
  assert.deepEqual(amended._aiImport.sources, originalReview.sources);
  assert.equal(amended._aiImport.calendarReviewedDigest, E.sha256Text(AI.signature(amended)));
  assert.equal(AI.nrRulesReviewRequired(amended), false);
  assert.deepEqual(AI.validateDocuments(change.documents).filter(issue => issue.level === 'error'), []);
  amended.minStarts++;
  assert.ok(AI.validateDocuments(change.documents).some(issue => /changed or are unapproved/.test(issue.msg)));
  assert.equal(AI.nrRulesReviewRequired(amended), true);

  const stale = structuredClone(imported.docs);
  stale[path].minStarts++;
  const staleChange = AI.updateWorkingCalendarEvent(stale, 'season:nr:2027', event.id,
    { name: event.name + ' updated', dates: event.dates || '', venue: event.venue || '' });
  assert.equal(AI.nrRulesReviewRequired(staleChange.documents[path]), true);
  assert.equal(staleChange.documents[path]._aiImport.signature, originalReview.signature);
  assert.equal(staleChange.documents[path]._aiImport.calendarReviewedDigest, undefined);

  const withPlan = structuredClone(imported.docs);
  withPlan['data/seasons/2026/season.json'].rallyesport = { events: [], results: [], entryLists: [] };
  withPlan[AI.preparationPath] = {
    version: 1,
    events: [{ id: 'event-plan', seasonId: 'season:nr:2027', name: 'Fictional rally', date: '', venue: '' }],
    programmes: [{ id: 'programme-plan', seasonId: 'season:nr:2027', eventId: 'event-plan',
      name: 'Fictional programme', runs: [{ id: 'run-1', label: 'SS1', included: true }], startList: [] }],
    entries: []
  };
  const added = AI.createPreparationCalendarWorksheet(withPlan, 'programme-plan', null).documents;
  assert.equal(added[path]._aiImport.signature, originalReview.signature);
  assert.equal(added[path]._aiImport.calendarReviewedDigest, E.sha256Text(AI.signature(added[path])));
  assert.deepEqual(AI.validateDocuments(added).filter(issue => issue.level === 'error'), []);
});
test('working NR rally links preserve other links and reject unsafe edits without changing the source', () => {
  const { docs } = plan(F.payload('season', 2027));
  const path = 'data/seasons/2027/season.json', season = docs[path], event = season.events[0];
  event.links = { entryList: 'https://example.test/entries', noticeboard: 'https://example.test/old-board' };
  const before = structuredClone(docs);
  const details = { name: event.name, dates: event.dates || '', venue: event.venue || '' };
  const links = { noticeboard: 'https://example.test/new-board', results: 'https://example.test/results' };
  const change = AI.updateWorkingCalendarEvent(docs, 'season:nr:2027', event.id, { ...details, links });
  assert.deepEqual(change.documents[path].events[0].links, { entryList: event.links.entryList, ...links });
  assert.deepEqual(change.documents[path].rounds, season.rounds);
  const cleared = AI.updateWorkingCalendarEvent(change.documents, 'season:nr:2027', event.id,
    { ...details, links: { noticeboard: '' } });
  assert.deepEqual(cleared.documents[path].events[0].links, { entryList: event.links.entryList, results: links.results });
  assert.throws(() => AI.updateWorkingCalendarEvent(docs, 'season:nr:2027', event.id,
    { ...details, links: { noticeboard: 'javascript:alert(1)' } }), /HTTPS/);
  assert.deepEqual(docs, before);
});
test('future NR results hold points until configured without changing legacy seasons', () => {
  const legacy = plan(F.payload('results', 2026));
  assert.deepEqual(legacy.errors, []);
  const legacySeason = legacy.docs['data/seasons/2026/season.json'];
  assert.equal(AI.nrRulesReviewRequired(legacySeason), false);
  assert.doesNotThrow(() => AI.projectPublic(legacySeason, legacy.docs['data/people.json']));
  assert.equal(E.buildSeason({ season: legacySeason,
    rounds: { R1: legacy.docs['data/seasons/2026/rounds/R1.json'] },
    people: legacy.docs['data/people.json'] }).standings.drivers[0].total, 15);

  const future = F.copy(legacy.docs), path = 'data/seasons/2027/season.json';
  future['data/site.json'].seasons.push({ year: 2027, label: '2027' });
  future[path] = F.copy(legacySeason);
  future[path].year = 2027;
  future[path].rounds[0].results = false;
  assert.equal(AI.nrRulesReviewRequired(future[path]), true);
  assert.deepEqual(AI.validateDocuments(future).filter(i => i.level === 'error'), []);
  assert.doesNotThrow(() => AI.projectPublic(future[path], future['data/people.json']));
  const preview = plan(F.payload('results', 2027), future);
  assert.deepEqual(preview.errors, []);
  assert.equal(preview.afterModel.nrPointsUnconfigured, true);
  assert.equal(preview.afterModel.rounds[0].entries[0].points.total, null);
  future[path].rounds[0].results = true;
  future['data/seasons/2027/rounds/R1.json'] = F.copy(legacy.docs['data/seasons/2026/rounds/R1.json']);
  assert.deepEqual(AI.validateDocuments(future).filter(i => i.level === 'error'), []);
  assert.equal(AI.projectPublic(future[path], future['data/people.json']).nrPointsUnconfigured, true);
  for (const forged of [true, false]) {
    const invalid = F.copy(future);
    invalid[path].nrPointsUnconfigured = forged;
    assert.ok(AI.validateDocuments(invalid).some(i => i.level === 'error' && /NR points availability is derived/.test(i.msg)));
  }
  const statuses = F.copy(future['data/seasons/2027/rounds/R1.json']);
  statuses.entries.push({ ...statuses.entries[0], car: '91', driver: 'Fictional DNF', codriver: '',
    status: 'DNF', pos: null, total: null });
  statuses.entries.push({ ...statuses.entries[0], car: '92', driver: 'Fictional DNS', codriver: '',
    status: 'DNS', pos: null, total: null, times: [null, null], stagePos: [null, null] });
  const held = E.buildSeason({ season: AI.projectPublic(future[path], future['data/people.json']),
    rounds: { R1: statuses }, people: future['data/people.json'], publicProjection: true });
  assert.ok(held.rounds[0].entries.every(entry => entry.points.total === null));
  future[path]._aiImport = { version: 1, approved: true, signature: AI.signature(future[path]) };
  assert.equal(AI.nrRulesReviewRequired(future[path]), true);
  delete future[path]._aiImport;
  delete future['data/seasons/2027/rounds/R1.json']._aiImport;
  future[path].documents = [];
  future['data/seasons/2027/rounds/R1.json'].source = { file: '', url: '' };
  future[path]._nrRulesReview = AI.confirmSupportedNrRules(future[path]);
  assert.equal(AI.nrRulesReviewRequired(future[path]), false);
  assert.deepEqual(AI.validateDocuments(future).filter(i => i.level === 'error'), []);
  assert.equal('_nrRulesReview' in AI.projectPublic(future[path], future['data/people.json']), false);
  future[path].events[0].name = 'Updated fictional event';
  future[path].rounds[0].day = 'Updated fictional day';
  future['data/seasons/2027/rounds/R1.json'].entries[0].times[0] = '1:01.0';
  future['data/seasons/2027/rounds/R1.json'].entries[0].total = '3:01.0';
  assert.equal(AI.nrRulesReviewRequired(future[path]), false);
  assert.deepEqual(AI.validateDocuments(future).filter(i => i.level === 'error'), []);
  future[path].pointsScale.overall[0]++;
  assert.equal(AI.nrRulesReviewRequired(future[path]), true);
  assert.deepEqual(AI.validateDocuments(future).filter(i => i.level === 'error'), []);
  assert.equal(AI.projectPublic(future[path], future['data/people.json']).nrPointsUnconfigured, true);
  future[path]._nrRulesReview = AI.confirmSupportedNrRules(future[path]);
  future[path]._nrRulesReview.profile = 'unknown-policy';
  assert.equal(AI.nrRulesReviewRequired(future[path]), true);

  const reviewedSeason = plan(F.payload('season', 2027));
  assert.deepEqual(reviewedSeason.errors, []);
  const reviewedResults = plan(F.payload('results', 2027), reviewedSeason.docs);
  assert.deepEqual(reviewedResults.errors, []);
  const season = reviewedResults.docs[path];
  assert.equal(AI.nrRulesReviewRequired(season), false);
  assert.deepEqual(AI.validateDocuments(reviewedResults.docs).filter(i => i.level === 'error'), []);
  assert.doesNotThrow(() => AI.projectPublic(season, reviewedResults.docs['data/people.json']));
  season._aiImport.rules.ranking.assessment = 'unknown';
  assert.equal(AI.nrRulesReviewRequired(season), true);
  assert.equal(AI.projectPublic(season, reviewedResults.docs['data/people.json']).nrPointsUnconfigured, true);
  const issues = AI.validateDocuments(reviewedResults.docs);
  assert.ok(issues.some(i => i.level === 'warn' && /Unsupported, uncited or unresolved/.test(i.msg)));
  assert.ok(!issues.some(i => i.level === 'error'));
  season.simpleScoring = { kind: 'simple-v1', classScale: ['8'], overallScale: ['0'], classScales: {} };
  assert.equal(AI.nrRulesReviewRequired(season), false);
  assert.ok(!AI.validateDocuments(reviewedResults.docs).some(i => i.level === 'error'));
  assert.equal(season._aiImport.rules.ranking.assessment, 'unknown');
  const legacyReview = F.copy(reviewedResults.docs);
  const legacyPath = 'data/seasons/2026/season.json';
  legacyReview[legacyPath]._aiImport = F.copy(season._aiImport);
  assert.ok(AI.validateDocuments(legacyReview).some(i => i.path === legacyPath && i.level === 'error'));
  legacyReview[legacyPath].simpleScoring = F.copy(season.simpleScoring);
  assert.ok(!AI.validateDocuments(legacyReview).some(i => i.path === legacyPath && i.level === 'error'));
});
test('same car with different crew does not inherit old credit/skip-sum overrides', () => {
  const p = F.payload('results', 2026), r = plan(p), old = r.docs['data/seasons/2026/rounds/R1.json'].entries[0];
  old.skipSumCheck = true; old.credit = { driver: 'Alex Test', why: 'Old official exception' };
  old.notes = ['old crew note'];
  const same = plan(p, r.docs); assert.equal(same.docs['data/seasons/2026/rounds/R1.json'].entries[0].skipSumCheck, true);
  p.competitors[0].name = 'Charlie Synthetic'; p.competitors[1].name = 'Delta Fixture';
  const changed = plan(p, r.docs); assert.deepEqual(changed.errors, []);
  assert.equal(changed.docs['data/seasons/2026/rounds/R1.json'].entries[0].skipSumCheck, undefined);
  assert.equal(changed.docs['data/seasons/2026/rounds/R1.json'].entries[0].credit, undefined);
});
test('class-only ranking and countback after position 30 use documented policy', () => {
  const s = F.season(2026); s.pointsScale = { overall: [10], cls: [] }; s.minStarts = 0;
  const raw = {
    id: 'R1', stages: ['SS1'], entries: [
      { car: '1', driver: 'Zed Winner', codriver: '', class: 'TEST', status: 'classified', pos: 1, times: ['1:00.0'], total: '1:00.0' },
      { car: '2', driver: 'Zed Thirtyone', codriver: '', class: 'OPEN', status: 'classified', pos: 31, times: ['2:00.0'], total: '2:00.0' },
      { car: '3', driver: 'Alpha Thirtytwo', codriver: '', class: 'OPEN', status: 'classified', pos: 32, times: ['3:00.0'], total: '3:00.0' }
    ]
  };
  let m = E.buildSeason({ season: s, rounds: { R1: raw }, people: { people: [] } });
  assert.equal(m.rounds[0].entries[0].points.overall, 0); assert.equal(m.rounds[0].entries[1].points.overall, 10);
  s.pointsScale.overall = [];
  m = E.buildSeason({ season: s, rounds: { R1: raw }, people: { people: [] } });
  assert.ok(m.standings.drivers.findIndex(r => r.name === 'Zed Thirtyone') < m.standings.drivers.findIndex(r => r.name === 'Alpha Thirtytwo'));
});
test('large complete entry batch stages without per-person forms and prompt excludes private fields', () => {
  const docs = F.docs(), p = F.payload('competitors', 2026);
  p.competitors = []; p.evidence = [];
  for (let i = 0; i < 1500; i++) {
    const name = 'Synthetic Person ' + i, id = 'synthetic-' + i;
    docs['data/people.json'].people.push({ id, name, aliases: [], bio: 'PRIVATE', photo: '', links: {} });
    p.competitors.push({ ref: 'ref-' + i, name, existingId: null, aliases: [] });
    p.evidence.push({ ref: 'competitors.ref-' + i, sourceId: 'entries', locator: 'Row ' + i });
  }
  p.coverage[0].rows = 750;
  assert.ok(AI.bytes(JSON.stringify(p)) < AI.contract.limits.bytes);
  const start = performance.now(), r = plan(p, docs);
  assert.deepEqual(r.errors, []); assert.equal(r.changes.length, 0);
  assert.ok(performance.now() - start < 10000, '1500 exact identities should process within 10 seconds');
  const prompt = AI.prompt({ target: p.target, baseToken: p.baseToken, existingNames: [] }, 'setup');
  assert.ok(!prompt.includes('PRIVATE')); assert.ok(prompt.includes('No prompt')); assert.ok(prompt.includes('additionalProperties'));
});

function secondCrew(p) {
  const r = p.rounds[0], e = F.copy(r.entries[0]);
  e.car = '2'; e.pos = 2; e.driverRef = 'other-driver'; e.codriverRef = 'other-co';
  e.credit = null;
  e.times = ['2:00.0', '2:00.0']; e.total = '4:00.0'; e.stagePos = [2, 2];
  p.competitors.push({ ref: 'other-driver', name: 'Charlie Synthetic', existingId: null, aliases: [] },
    { ref: 'other-co', name: 'Delta Fixture', existingId: null, aliases: [] });
  ['other-driver', 'other-co'].forEach(ref => p.evidence.push({ ref: 'competitors.' + ref, sourceId: 'results', locator: 'Car 2' }));
  p.evidence.push({ ref: 'rounds.R1.entries.2', sourceId: 'results', locator: 'Car 2' });
  r.entries.push(e); p.coverage[0].rows++; p.coverage[0].classified++; p.coverage[0].classification.totalRows++;
  return e;
}
function override(p, car, credit) {
  if (!p.sources.some(s => s.id === 'standings')) p.sources.push(F.source('standings', 'Standings'));
  p.evidence.push({ ref: 'rounds.R1.entries.' + car + '.override', sourceId: 'standings', locator: 'Official credit exception for car ' + car });
  p.rounds[0].entries.find(e => e.car === car).credit = credit;
}
function extra(p, car, driverRef, codriverRef) {
  if (!p.sources.some(s => s.id === 'standings')) p.sources.push(F.source('standings', 'Standings'));
  p.rounds[0].extraStarts.push({ car, driverRef, codriverRef, class: 'OPEN', note: 'Official zero-point start',
    sourceId: 'standings', locator: 'Official starts table' });
}
test('resolved identities cannot occupy both printed crew roles, including two references selected as one person', () => {
  const p = F.payload('results', 2026), docs = F.docs(), snapshot = F.copy(docs);
  p.rounds[0].entries[0].codriverRef = 'alex';
  let r = plan(p, docs); assert.ok(r.errors.some(e => /duplicate resolved printed crew/.test(e))); assert.deepEqual(r.changes, []);
  p.rounds[0].entries[0].codriverRef = 'new';
  r = plan(p, docs, { new: 'alex-test' }); assert.ok(r.errors.some(e => /duplicate resolved printed crew/.test(e)));
  assert.deepEqual(docs, snapshot);
});
test('duplicate resolved crews or members in separate cars block before standings can overwrite', () => {
  const p = F.payload('results', 2026), e = secondCrew(p);
  assert.deepEqual(plan(p).errors, []);
  e.driverRef = 'alex'; e.codriverRef = 'new';
  const r = plan(p);
  assert.ok(r.errors.some(e => /duplicate resolved scored credit/.test(e))); assert.deepEqual(r.changes, []);
  e.driverRef = 'other-driver'; // Even one duplicated co-driver would overwrite a standings record.
  assert.ok(plan(p).errors.some(e => /duplicate resolved scored credit/.test(e)));
});
test('evidence-backed credit collisions block, while swaps and distinct credited crews remain valid', () => {
  const p = F.payload('results', 2026);
  override(p, '1', { driverRef: 'new', codriverRef: null, noCodriver: false, why: 'Official driver correction' });
  assert.ok(plan(p).errors.some(e => /duplicate resolved scored credit/.test(e)));
  p.rounds[0].entries[0].credit.codriverRef = 'alex';
  assert.deepEqual(plan(p).errors, []); // A documented driver/co-driver swap is valid.
  const other = secondCrew(p);
  assert.deepEqual(plan(p).errors, []);
  override(p, '2', { driverRef: 'alex', codriverRef: null, noCodriver: false, why: 'Conflicting official correction' });
  assert.ok(plan(p).errors.some(e => /duplicate resolved scored credit/.test(e)));
  other.credit.driverRef = 'other-driver'; other.credit.noCodriver = true;
  const valid = plan(p); assert.deepEqual(valid.errors, []); assert.equal(valid.afterModel.standings.codrivers.length, 1);
  p.rounds[0].entries[0].credit = { driverRef: 'new', codriverRef: null, noCodriver: true, why: 'Only driver credited' };
  assert.deepEqual(plan(p).errors, []); // Suppressed co-driver credit must not create a false collision.
});
test('new and retained extra starts cannot conflict with printed identities or credited results', () => {
  const p = F.payload('results', 2026); secondCrew(p);
  const existing = plan(p); assert.deepEqual(existing.errors, []);
  p.rounds[0].entries.pop(); p.coverage[0].rows--; p.coverage[0].classified--; p.coverage[0].classification.totalRows--;
  extra(p, '3', 'other-driver', 'other-co');
  assert.deepEqual(plan(p).errors, []); // Independent crew with an evidenced extra start.
  p.rounds[0].extraStarts[0].driverRef = 'alex';
  assert.ok(plan(p).errors.some(e => /duplicate resolved/.test(e)));
  p.rounds[0].extraStarts[0].driverRef = 'other-driver';
  p.rounds[0].extraStarts[0].codriverRef = 'other-driver';
  assert.ok(plan(p).errors.some(e => /duplicate resolved/.test(e)));
  p.rounds[0].extraStarts = [];
  existing.docs['data/seasons/2026/rounds/R1.json'].extraStarts = [
    { car: '3', driver: 'Alex Test', codriver: '', class: 'OPEN', note: 'Retained start' }
  ];
  assert.ok(plan(p, existing.docs).errors.some(e => /duplicate resolved/.test(e)));
  // Extra-start identity appears only through a credit override, not a printed crew.
  const credited = F.payload('results', 2026); secondCrew(credited);
  credited.rounds[0].entries.pop(); credited.coverage[0].rows--; credited.coverage[0].classified--; credited.coverage[0].classification.totalRows--;
  override(credited, '1', { driverRef: 'other-driver', codriverRef: null, noCodriver: false, why: 'Official credited driver' });
  extra(credited, '3', 'other-driver', 'other-co');
  assert.ok(plan(credited).errors.some(e => /duplicate resolved scored credit/.test(e)));
});
test('preserved legacy overrides and post-staging edits cannot introduce duplicate AI round credits', () => {
  const p = F.payload('results', 2026); secondCrew(p);
  const r = plan(p); assert.deepEqual(r.errors, []);
  r.docs['data/seasons/2026/rounds/R1.json'].entries[1].credit = { driver: 'Alex Test', why: 'Old conflicting credit' };
  assert.ok(plan(p, r.docs).errors.some(e => /duplicate resolved scored credit/.test(e)));
  assert.ok(AI.validateDocuments(r.docs).some(i => /duplicate resolved scored credit/.test(i.msg)));
  const legacy = F.copy(r.docs); delete legacy['data/seasons/2026/rounds/R1.json']._aiImport;
  assert.ok(!AI.validateDocuments(legacy).some(i => /duplicate resolved/.test(i.msg)), 'Do not change legacy manual workflow validation');
});
test('alias-based results preserve supplied printed spellings and resolve one stable profile', () => {
  const p = F.payload('results', 2026);
  p.competitors[0].name = 'A Test';
  const r = plan(p); assert.deepEqual(r.errors, []);
  assert.equal(r.docs['data/seasons/2026/rounds/R1.json'].entries[0].driver, 'A Test');
  assert.equal(r.afterModel.standings.drivers[0].id, 'alex-test');
  assert.equal(r.afterModel.standings.drivers[0].name, 'Alex Test');
  assert.equal(r.docs['data/people.json'].people.find(p => p.id === 'alex-test').name, 'Alex Test');
  assert.equal(plan(p, r.docs).changes.length, 0);
  // A verified non-canonical spelling becomes an alias, but is not rewritten on the raw row.
  p.competitors[0].name = 'Alex Tst';
  const matched = plan(p, F.docs(), { alex: 'alex-test' }); assert.deepEqual(matched.errors, []);
  assert.equal(matched.docs['data/seasons/2026/rounds/R1.json'].entries[0].driver, 'Alex Tst');
  assert.ok(matched.docs['data/people.json'].people[0].aliases.includes('Alex Tst'));
  assert.equal(matched.afterModel.standings.drivers[0].id, 'alex-test');
});
test('provisional and unclear finality warn and require independent acknowledgment without changing printed status', () => {
  for (const status of ['Provisional classification', 'Classification', 'Not final classification', 'Preliminary Final Classification']) {
    const p = F.payload('results', 2026); p.rounds[0].status = status;
    const a = AI.assess(p); assert.deepEqual(a.errors, []); assert.ok(a.warns.some(w => /finality/.test(w)));
    const blocked = plan(p); assert.ok(blocked.errors.some(e => /Acknowledge/.test(e))); assert.deepEqual(blocked.changes, []);
    const accepted = AI.plan(p, F.docs(), {}, { evidence: true, finality: true });
    assert.deepEqual(accepted.errors, []);
    const raw = accepted.docs['data/seasons/2026/rounds/R1.json'];
    assert.equal(raw.status, status); assert.equal(raw._aiImport.finalityAcknowledged, true);
    assert.equal(accepted.afterModel.rounds[0].provisional, /provisional/i.test(status));
    const publicRound = AI.projectPublic(raw);
    assert.equal(publicRound.finalityUnclear, !/provisional/i.test(status));
    const publicModel = E.buildSeason({ season: accepted.docs['data/seasons/2026/season.json'],
      rounds: { R1: publicRound }, people: accepted.docs['data/people.json'] });
    assert.equal(publicModel.rounds[0].finalityUnclear, !/provisional/i.test(status));
  }
  assert.ok(!AI.needsFinalityReview('Final Official Classification'));
  assert.ok(!AI.needsFinalityReview('Final classification'));
});
test('partial or duplicate classification batches/pages never replace an existing round', () => {
  const complete = F.payload('results', 2026); secondCrew(complete);
  const existing = plan(complete); assert.deepEqual(existing.errors, []);
  const snapshot = F.copy(existing.docs), partial = F.payload('results', 2026);
  partial.coverage[0].locator = 'Page 2 of 2';
  // Reproduced old contract: matching page-local counts and "complete" are insufficient.
  delete partial.coverage[0].classification;
  assert.ok(plan(partial, existing.docs).errors.some(e => /whole-classification/.test(e)));
  partial.coverage[0].classification = { batchIndex: 2, totalBatches: 2, pages: [2], totalPages: 2, totalRows: 2 };
  let blocked = plan(partial, existing.docs);
  assert.ok(blocked.errors.some(e => /Combine all batches/.test(e))); assert.deepEqual(blocked.changes, []);
  partial.coverage[0].classification.batchIndex = 1; partial.coverage[0].classification.totalBatches = 1;
  assert.ok(plan(partial, existing.docs).errors.some(e => /missing or duplicate/i.test(e)));
  partial.coverage[0].classification.pages = [2, 2];
  assert.ok(plan(partial, existing.docs).errors.some(e => /missing or duplicate/i.test(e)));
  partial.coverage.push(F.copy(partial.coverage[0])); // Duplicate batch reports must not count as assembly.
  assert.ok(plan(partial, existing.docs).errors.some(e => /counts must match/.test(e)));
  assert.deepEqual(existing.docs, snapshot);
});
test('combined whole-classification coverage reconciles rows and pages and reimports without data loss', () => {
  const p = F.payload('results', 2026); secondCrew(p);
  p.coverage[0].locator = 'All pages 1-2, entire classification';
  p.coverage[0].classification.pages = [1, 2]; p.coverage[0].classification.totalPages = 2;
  const assembled = plan(p); assert.deepEqual(assembled.errors, []);
  assert.equal(assembled.docs['data/seasons/2026/rounds/R1.json'].entries.length, 2);
  const repeated = plan(p, assembled.docs); assert.deepEqual(repeated.errors, []); assert.equal(repeated.changes.length, 0);
  p.coverage[0].classification.totalRows = 3;
  assert.ok(plan(p, assembled.docs).errors.some(e => /totalRows/.test(e)));
  p.coverage[0].classification.totalRows = 2; p.coverage[0].sourceId = 'different-source';
  assert.ok(plan(p, assembled.docs).errors.length);
});
