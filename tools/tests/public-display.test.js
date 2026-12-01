/* Synthetic display contracts only; no provider/network or browser dependencies. */
const assert = require('node:assert/strict');
const { test } = require('node:test');
const E = require('../../assets/engine.js');
const AI = require('../../assets/ai-import.js');
const P = require('../../assets/public-model.js');
const C = require('../../assets/public-components.js');
const F = require('./ai-fixtures.js');

function freeze(value) {
  if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
}
function fixture() {
  const f = F.revisedRallyeSport(true), raw = F.payload('results', 2026).rounds[0];
  raw.entries[0].driver = 'Synthetic driver 1';
  raw.entries[0].codriver = 'Synthetic codriver 1';
  return { f, raw };
}
function build(f, rounds = {}) {
  return E.buildSeason({ season: AI.projectPublic(f.season, f.people), rounds, people: f.people, publicProjection: true });
}
test('public classification rows retain stable profile IDs for the protected admin exporter', () => {
  const { f } = fixture(), model = build(f), result = model.rallyesport.results[0];
  const display = P.result(model, 'rs', result.id, 'classification');
  const rawEntry = result.entries[0], row = display.rows.find(item => item.car === String(rawEntry.car));
  assert.equal(row.driver.id, rawEntry.driverId);
  assert.equal(row.codriver.id, rawEntry.codriverId || null);
  assert.equal('msaNumber' in row.driver, false);
  assert.equal('rsNumbers' in row.driver, false);
  f.people.people.push({ id: 'synthetic-ambiguous-alias', name: 'Synthetic other profile', aliases: [rawEntry.driver] });
  const ambiguous = build(f);
  assert.equal(ambiguous.rallyesport.results[0].entries[0].driverAmbiguous, true);
  assert.equal(P.result(ambiguous, 'rs', result.id, 'classification').rows.find(item =>
    item.car === String(rawEntry.car)).driver.id, null, 'an ambiguous alias cannot join protected numbers');
});
test('public results disclose manually entered classifications without inventing a source', () => {
  const { f } = fixture(), result = f.data.results[0];
  result.source = { file: '', url: '', manualEntry: true };
  let display = P.result(build(f), 'rs', result.id, 'classification');
  assert.ok(display.notes.includes('Classification entered manually; no source reference supplied.'));
  assert.equal(display.sourceLinks.length, 0);
  result.source.description = 'Verbal event briefing';
  display = P.result(build(f), 'rs', result.id, 'classification');
  assert.ok(display.notes.includes('Classification entered manually.'));
  assert.ok(!display.notes.includes('Classification entered manually; no source reference supplied.'));
});
test('reviewed same-event national entries are neutral, role-scoped and display-only', () => {
  const season = F.season(2026), people = F.docs()['data/people.json'];
  people.people.push({ id: 'blake-example', name: 'Blake Example', aliases: [] });
  season.classes = ['NR0', 'NR1', 'NR2', 'NR3', 'NR4'].map(id => ({ id, classOnly: id === 'NR0' }));
  season.events[0].links = { ...season.events[0].links, noticeboard: 'https://webapp.sportity.com/event/noticeboard' };
  const template = F.payload('results', 2026).rounds[0];
  template.entries[0].driver = 'Alex Test';
  template.entries[0].codriver = 'Blake Example';
  const rounds = {};
  ['NR1', 'NR1', 'NR2', 'NR3', 'NR4', 'NR0', 'NR1'].forEach((cls, i) => {
    const id = 'R' + (i + 1), raw = F.copy(template);
    if (i) season.rounds.push({ ...season.rounds[0], id });
    raw.entries[0].class = cls;
    if (i === 6) raw.entries[0].status = 'DNS';
    rounds[id] = raw;
  });
  const model = E.buildSeason({ season, rounds, people });
  const catalogue = { year: 2026, events: [{ eventId: 'test-event', noticeboardUrl: 'https://webapp.sportity.com/event/noticeboard',
    sourceUrl: 'https://app-cdn.sportity.com/entries.pdf', sourceSha256: 'a'.repeat(64),
    entries: [{ car: '1', driverId: 'alex-test', codriverId: 'blake-example', nationalClass: 'NRC3' }] }] };
  function reviewed(input, source = catalogue) {
    const copy = F.copy(source);
    copy.events.forEach(event => { event.review = { version: 1, reviewed: true,
      digest: E.nrNationalEntryReviewDigest(input, event), evidence: 'Synthetic review' }; });
    return copy;
  }
  catalogue.events[0].review = reviewed(model).events[0].review;
  model.nrNationalEntries = catalogue;
  const before = JSON.stringify(freeze(model));
  const notices = E.nrNationalEntryDiagnostics(model, catalogue);
  assert.equal(notices.length, 8);
  assert.deepEqual(notices.map(item => item.roundId), ['R2', 'R2', 'R3', 'R3', 'R4', 'R4', 'R5', 'R5']);
  assert.deepEqual(notices.slice(0, 2).map(item => item.role), ['driver', 'codriver']);
  assert.equal(JSON.stringify(model), before, 'engine diagnostic does not mutate results or scoring');
  const quote = 'Class NR0 will score Class points only, and not the Overall Northern Regions Championship, but qualifies for trophies per event and annual Class awards.';
  function display(id) { return P.result(model, 'nr', id, 'classification'); }
  for (const id of ['R1', 'R6', 'R7']) {
    assert.doesNotMatch(C.resultClassification(display(id)), /national-context/);
  }
  for (const id of ['R2', 'R3', 'R4', 'R5']) {
    const row = display(id).rows[0], html = C.resultClassification(display(id));
    assert.equal(row.driver.nationalContext.length, 1);
    assert.equal(row.codriver.nationalContext.length, 1);
    assert.equal((html.match(/class="national-context"/g) || []).length, 2);
    assert.ok(html.includes(quote));
    assert.match(html, /automatic anomaly notice is not an adjudication or a claim of wrongdoing/);
    assert.match(html, /official results and points are unchanged/i);
  }
  for (const [role, id] of [['driver', 'alex-test'], ['codriver', 'blake-example']]) {
    const standings = P.standings(model, 'nr', role, {});
    assert.equal(standings.rows.find(row => row.id === id).nationalContext.length, 4);
    assert.ok(C.standings(standings).html.includes(quote));
    assert.equal(P.directory(model, 'nr').rows.find(row => row.id === id).nationalContext.length, 4);
  }
  assert.ok(C.directory(P.directory(model, 'nr')).html.includes(quote));
  assert.equal(JSON.stringify(model), before, 'rendering does not mutate results or scoring');
  const noRoster = { ...model, nrNationalEntries: null };
  assert.doesNotMatch(C.resultClassification(P.result(noRoster, 'nr', 'R2', 'classification')), /national-context/);
  assert.doesNotMatch(C.resultClassification(P.result({ ...model, year: 2027 }, 'nr', 'R2', 'classification')), /national-context/);
  const dnf = F.copy(template);
  dnf.entries[0].class = 'NR1'; dnf.entries[0].status = 'DNF';
  const dnfModel = E.buildSeason({ season, rounds: { R2: dnf }, people });
  dnfModel.nrNationalEntries = reviewed(dnfModel);
  assert.equal(P.result(dnfModel, 'nr', 'R2', 'classification').rows[0].driver.nationalContext.length, 1);
  const nr0Override = F.copy(template);
  nr0Override.entries[0].class = 'NR0'; nr0Override.entries[0].scoredClass = 'NR1';
  const nr0Model = E.buildSeason({ season, rounds: { R2: nr0Override }, people });
  nr0Model.nrNationalEntries = reviewed(nr0Model);
  assert.doesNotMatch(C.resultClassification(P.result(nr0Model, 'nr', 'R2', 'classification')), /national-context/);

  const changed = F.copy(template);
  changed.entries[0].class = 'NR1';
  changed.entries[0].credit = { codriver: 'Credited Example' };
  people.people.push({ id: 'credited-example', name: 'Credited Example', aliases: [] });
  const override = E.buildSeason({ season, rounds: { R2: changed }, people });
  override.nrNationalEntries = reviewed(override);
  const result = P.result(override, 'nr', 'R2', 'classification');
  assert.deepEqual(result.rows[0].codriver.nationalContext, [], 'printed person is not attributed another person’s credit');
  assert.equal(result.rows[0].driver.nationalContext.length, 1);
  changed.entries[0].credit = { noCodriver: true };
  const excluded = E.buildSeason({ season, rounds: { R2: changed }, people });
  excluded.nrNationalEntries = reviewed(excluded);
  assert.deepEqual(P.result(excluded, 'nr', 'R2', 'classification').rows[0].codriver.nationalContext, []);
  for (const edit of [
    c => { c.events[0].eventId = 'other-event'; },
    c => { c.events[0].review.reviewed = false; },
    c => { c.events[0].sourceUrl = ''; },
    c => { c.events[0].entries[0].car = '2'; },
    c => { c.events[0].entries[0].codriverId = 'someone-else'; },
    c => { c.events[0].entries[0].nationalClass = 'RS2'; },
    c => { c.events[0].entries.push({ ...c.events[0].entries[0] }); },
    c => { c.events.push(F.copy(c.events[0])); }
  ]) {
    const invalid = F.copy(catalogue); edit(invalid);
    const modelWithInvalid = { ...model, nrNationalEntries: invalid };
    assert.doesNotMatch(C.resultClassification(P.result(modelWithInvalid, 'nr', 'R2', 'classification')), /national-context/);
  }
  const multipleCars = F.copy(template);
  multipleCars.entries[0].class = 'NR1';
  multipleCars.entries.push({ ...multipleCars.entries[0], car: '2', pos: 2 });
  const multiModel = E.buildSeason({ season, rounds: { R2: multipleCars }, people });
  multiModel.nrNationalEntries = reviewed(multiModel);
  const multiRows = P.result(multiModel, 'nr', 'R2', 'classification').rows;
  assert.equal(multiRows.find(row => row.car === '1').driver.nationalContext.length, 1);
  assert.deepEqual(multiRows.find(row => row.car === '2').driver.nationalContext, []);
  const { f, raw } = fixture(), rsModel = build(f, { R1: raw });
  rsModel.nrNationalEntries = catalogue;
  assert.doesNotMatch(C.resultClassification(P.result(rsModel, 'rs', rsModel.rallyesport.results[1].id, 'classification')), /national-context/);
  assert.doesNotMatch(C.standings(P.standings(rsModel, 'rs', 'driver')).html, /national-context/);
  assert.doesNotMatch(C.directory(P.directory(rsModel, 'rs')).html, /national-context/);
});
test('national entry review is projected without private evidence and invalidates on source or classification changes', () => {
  const season = F.season(2026), people = F.docs()['data/people.json'];
  people.people.push({ id: 'blake-example', name: 'Blake Example', aliases: [] });
  season.classes.push({ id: 'NR1', desc: 'Synthetic', classOnly: false });
  season.events[0].links = { ...season.events[0].links, noticeboard: 'https://webapp.sportity.com/event/board' };
  season.rounds.push({ ...season.rounds[0], id: 'R2', results: true });
  const raw = F.payload('results', 2026).rounds[0];
  raw.id = 'R2';
  Object.assign(raw.entries[0], { driver: 'Alex Test', codriver: 'Blake Example', class: 'NR1' });
  const rounds = { R2: raw };
  const model = E.buildSeason({ season, rounds, people });
  const entry = { eventId: 'test-event', noticeboardUrl: season.events[0].links.noticeboard,
    sourceUrl: 'https://app-cdn.sportity.com/test.pdf', sourceSha256: 'a'.repeat(64),
    entries: [{ car: '1', driverId: 'alex-test', codriverId: 'blake-example', nationalClass: 'NRC3' }] };
  entry.review = { version: 1, reviewed: true, digest: E.nrNationalEntryReviewDigest(model, entry), evidence: 'private synthetic review' };
  season.nrNationalEntries = { year: 2026, events: [entry] };
  assert.deepEqual(E.validateNrNationalEntries(season, rounds, people), []);
  assert.equal(E.entryEvidenceLoss(season, { ...season, nrNationalEntries: undefined }, people, people), true);
  const projection = AI.projectPublic(season, people);
  assert.equal(projection.nrNationalEntries.events[0].review.evidence, undefined);
  const published = E.buildSeason({ season: projection, rounds, people, publicProjection: true });
  assert.equal(E.nrNationalEntryDiagnostics(published, published.nrNationalEntries).length, 2);
  const changed = F.copy(rounds);
  changed.R2.entries[0].class = 'NR2';
  const stale = E.buildSeason({ season: projection, rounds: changed, people, publicProjection: true });
  assert.deepEqual(E.nrNationalEntryDiagnostics(stale, stale.nrNationalEntries), []);
  assert.ok(E.validateNrNationalEntries(season, changed, people).some(i => /stale/.test(i.msg)));
  const moved = F.copy(season); moved.events[0].links.noticeboard = 'https://webapp.sportity.com/event/new-board';
  assert.ok(E.validateNrNationalEntries(moved, rounds, people).some(i => /stale/.test(i.msg)));
  const untrusted = F.copy(season); untrusted.nrNationalEntries.events[0].entries[0].driverId = '__proto__';
  assert.ok(E.validateNrNationalEntries(untrusted, rounds, people).some(i => /identities/.test(i.msg)));
  const ambiguousPeople = F.copy(people);
  ambiguousPeople.people.push({ id: 'alias-collision', name: 'Another Example', aliases: ['Alex Test'] });
  const ambiguousModel = E.buildSeason({ season: projection, rounds, people: ambiguousPeople, publicProjection: true });
  assert.deepEqual(E.nrNationalEntryDiagnostics(ambiguousModel, ambiguousModel.nrNationalEntries), []);
  assert.ok(E.validateNrNationalEntries(season, rounds, ambiguousPeople).some(i => /stale/.test(i.msg)));
  const signedAmbiguous = F.copy(ambiguousModel.nrNationalEntries);
  signedAmbiguous.events[0].entries[0].driverId = 'alias-collision';
  signedAmbiguous.events[0].review.digest = E.nrNationalEntryReviewDigest(ambiguousModel, signedAmbiguous.events[0]);
  assert.deepEqual(E.nrNationalEntryDiagnostics(ambiguousModel, signedAmbiguous), [], 're-review cannot resolve an ambiguous source name');
});
test('valid current-finality reviews supersede only the displayed technical caveat without changing source or scoring', () => {
  const { f, raw } = fixture(), rs = f.data.results[3];
  raw.title = 'Synthetic NR final classification'; raw.status = 'Final Official Classification 1/1';
  raw.source = { file: 'synthetic-nr.pdf', url: 'https://example.com/nr.pdf' };
  raw.notes = ['Results are final pending post event technical checks such as fuel testing.'];
  raw.notes.push('Results are final pending post-event technical checks. Car 99 timebarred.');
  raw.notes.push('Unrelated source note;');
  rs.notes.push('Source footer: 9 classified and 2 not classified; results are final pending post-event technical checks such as fuel testing.');
  rs.classOrderReview = { version: 1, reviewed: true, digest: E.rallyeSportClassOrderDigest(rs),
    evidence: 'Synthetic class-order review' };
  const priorScore = E.calculateRallyeSportScoring(f.data, f.season, f.people);
  const before = build(f, { R1: AI.projectPublic(raw) });
  assert.equal(P.result(before, 'rs', rs.id, 'classification').state, 'Pending technical checks');
  for (const [result, mode] of [[raw, 'nr'], [rs, 'rs']]) {
    result.currentFinalityReview = { version: 1, confirmedFinal: true,
      digest: E.currentFinalityDigest(result, mode), evidence: 'Synthetic explicit final confirmation' };
    assert.ok(E.currentFinalityAccepted(result, mode, true));
    const invalid = structuredClone(result); invalid.currentFinalityReview.evidence = '';
    assert.equal(E.currentFinalityAccepted(invalid, mode, true), false);
    for (const edit of [review => { review.version = 2; }, review => { review.confirmedFinal = false; },
      review => { review.unexpected = true; }, review => { delete review.evidence; }]) {
      const bad = structuredClone(result); edit(bad.currentFinalityReview);
      assert.equal(E.currentFinalityAccepted(bad, mode, true), false);
    }
    for (const mutate of [
      r => r.status += ' amended', r => r.source.file += '.amended',
      r => r.notes.push('Synthetic amended note'), r => r.entries[0].pos = 42
    ]) {
      const changed = structuredClone(result); mutate(changed);
      assert.equal(E.currentFinalityAccepted(changed, mode, true), false);
    }
  }
  assert.equal(E.rallyeSportClassOrderDigest(rs), rs.classOrderReview.digest);
  assert.deepEqual(E.calculateRallyeSportScoring(f.data, f.season, f.people), priorScore);
  const nrPublic = AI.projectPublic(raw), rsPublic = AI.projectPublic(f.season, f.people).rallyesport.results.find(r => r.id === rs.id);
  assert.equal(nrPublic.currentFinalityReview.evidence, undefined);
  assert.equal(rsPublic.currentFinalityReview.evidence, undefined);
  assert.deepEqual(nrPublic.notes, raw.notes);
  assert.deepEqual(rsPublic.notes, rs.notes);
  const model = freeze(build(f, { R1: nrPublic })), snapshot = JSON.stringify(model);
  for (const [mode, id] of [['nr', 'R1'], ['rs', rs.id]]) {
    const display = P.result(model, mode, id, 'classification');
    assert.equal(display.state, 'Final classification');
    assert.ok(display.currentFinalityConfirmed);
    assert.match(display.graph.metrics[0].help, /does not confirm that the source document is final/);
    assert.ok(display.notes.every(note => !/pending post.?event technical checks/i.test(note)));
    for (const html of [C.resultShell(display, C.resultClassification(display)).html, C.sources(P.sources(model, mode)).html,
      C.calendar(P.calendar(model, mode), 0), C.winners(P.calendar(model, mode))]) {
      assert.doesNotMatch(html, /confirmed by user|independent technical clearance|pending post.?event technical checks/i);
    }
  }
  assert.ok(P.result(model, 'rs', rs.id, 'classification').notes.includes('Source footer: 9 classified and 2 not classified'));
  assert.ok(P.result(model, 'nr', 'R1', 'classification').notes.includes('Car 99 timebarred.'));
  assert.ok(P.result(model, 'nr', 'R1', 'classification').notes.includes('Unrelated source note;'));
  const personId = model.rallyesport.results[3].entries[0].driverId;
  const person = P.profile([model], 'rs', personId);
  const reviewedApps = person.seasons[0].row.apps.filter(app => app.eventId === rs.eventId);
  assert.ok(reviewedApps.length && reviewedApps.every(app => app.currentFinalityConfirmed));
  person.seasons[0].row.apps = reviewedApps;
  const profileHtml = C.profile(person, '', person.seasons.map(season => season.charts.map(() => ''))).html;
  assert.doesNotMatch(profileHtml, /technical.check notices|confirmed by user|independent technical clearance/i);
  assert.equal(JSON.stringify(model), snapshot, 'display never rewrites source notes or review digest inputs');
  const changed = structuredClone(raw); changed.entries[0].pos = 42;
  assert.ok(E.validateRound(changed).some(issue => /current.finality review is invalid or stale/i.test(issue.msg)));
  assert.equal(AI.projectPublic(changed).currentFinalityReview, undefined);
  const stalePublic = structuredClone(nrPublic); stalePublic.entries[0].pos = 42;
  const staleDisplay = P.result(build(f, { R1: stalePublic }), 'nr', 'R1', 'classification');
  assert.equal(staleDisplay.currentFinalityConfirmed, false);
  assert.ok(staleDisplay.notes.some(note => /pending post.?event technical checks/i.test(note)));
  assert.match(staleDisplay.graph.metrics[0].help, /does not confirm that the source document is final/);
  const staleRsPublic = AI.projectPublic(f.season, f.people);
  staleRsPublic.rallyesport.results[3].source.file += '.changed';
  const staleRsModel = E.buildSeason({ season: staleRsPublic, rounds: {}, people: f.people, publicProjection: true });
  const staleRsDisplay = P.result(staleRsModel, 'rs', rs.id, 'classification');
  assert.equal(staleRsDisplay.state, 'Pending technical checks');
  assert.ok(staleRsDisplay.notes.some(note => /pending post.?event technical checks/i.test(note)));
  const changedRs = structuredClone(f.data); changedRs.results[3].source.file += '.changed';
  assert.ok(E.validateRallyeSport(changedRs, f.season, {}, f.people).some(issue => /current.finality review is invalid or stale/i.test(issue.msg)));
  assert.equal(E.projectRallyeSport(changedRs, f.season, f.people).results[3].currentFinalityReview, undefined);
});
test('directories preserve role evidence, distinct events, unique classes and unresolved source identities', () => {
  const { f, raw } = fixture();
  f.data.results[2].entries[0].class = 'RS4';
  const model = build(f, { R1: raw }), entry = model.rallyesport.results[1].entries[0];
  model.rallyesport.results[1].entries.push({ ...entry, car: '91', driver: 'Unresolved source',
    driverKnown: false, driverId: 'unresolved-source', codriver: '' });
  const before = JSON.stringify(freeze(model)), nr = P.directory(model, 'nr'), rs = P.directory(model, 'rs');
  const person = rs.rows.find(row => row.id === entry.driverId);
  assert.deepEqual(person.classes, ['RS0', 'RS2', 'RS4'], 'launch classification and both actual championship classes remain distinct');
  assert.equal(new Set(person.cars).size, person.cars.length);
  assert.equal(person.events, new Set(person.apps.map(app => app.eventId)).size);
  assert.equal(person.championshipEvents, new Set(person.apps.filter(app => app.championship).map(app => app.eventId)).size);
  assert.equal(person.starts[0], P.rsRoundsStarted(model, person.id, 'driver'));
  assert.equal(person.startsCount, person.championshipEvents,
    'distinct championship starts count once across roles and exclude the launch event');
  const unresolved = rs.rows.find(row => row.name === 'Unresolved source');
  assert.equal(unresolved.href, null);
  assert.deepEqual(unresolved.starts, [null, null]);
  assert.equal(unresolved.startsCount, null);
  assert.equal(unresolved.entered, null, 'NR entry links do not establish an RS entry register');
  assert.ok(nr.rows.every(row => row.apps.every(app => !app.href.includes('/rallyesport/'))));
  assert.equal(JSON.stringify(model), before);
});
test('Crew starts stay unavailable for a DNS-only record rather than claiming zero starts', () => {
  const { f, raw } = fixture(), entry = raw.entries[0];
  entry.status = 'DNS'; entry.pos = null; entry.total = null; entry.stages = 0;
  const model = build(f, { R1: raw }), row = P.directory(model, 'nr').rows.find(person => person.name === entry.driver);
  assert.ok(row);
  assert.equal(row.startsCount, null);
});
test('RS Crew starts follow printed DNF regardless of missing observations', () => {
  const { f } = fixture(), model = build(f), result = model.rallyesport.results[1], entry = result.entries[0];
  model.rallyesport.results.forEach(round => round.entries.forEach(candidate => {
    if (candidate.driverId === entry.driverId || candidate.codriverId === entry.driverId) candidate.status = 'DNS';
  }));
  entry.status = 'DNF'; entry.times = []; entry.stagePos = []; entry.startEvidence = '';
  const unavailable = P.directory(model, 'rs').rows.find(person => person.id === entry.driverId);
  assert.ok(unavailable);
  assert.equal(unavailable.startsCount, 1, 'source DNF establishes a start');

  entry.startEvidence = 'Official source records a start';
  const evidenced = P.directory(model, 'rs').rows.find(person => person.id === entry.driverId);
  assert.equal(evidenced.startsCount, 1, 'source evidence establishes one championship-round start');
});
test('source DNF counts consistently across Home, standings, Crews and profile without warnings or invented timing', () => {
  const { f } = fixture();
  Object.assign(f.data.results[2].entries[0], {
    status: 'DNF', pos: null, classPos: null, times: [null], stagePos: [null], total: null,
    notes: ['Vehicle: Synthetic car; no stage time printed; start not established.']
  });
  f.data.results[2].notes = ['The two no-time DNF rows have no stage evidence and are not assumed to be starters. Other source text retained.'];
  const model = freeze(build(f)), before = JSON.stringify(model);
  for (const role of ['driver', 'codriver']) {
    const id = 'synthetic-' + role + '-1';
    const home = P.home(model, 'rs'), homeRow = home[role === 'driver' ? 'drivers' : 'codrivers'].find(row => row.id === id);
    const standings = P.standings(model, 'rs', role, { class: 'RS2' }), row = standings.rows.find(row => row.id === id);
    const directory = P.directory(model, 'rs'), crew = directory.rows.find(row => row.id === id);
    const profile = P.profile([model], 'rs', id);
    for (const value of [homeRow, row]) {
      assert.equal(value.starts, 4, 'classified and DNF appearances are authoritative starts');
      assert.equal(value.startsLowerBound, false);
    }
    assert.equal(crew.startsCount, 4);
    assert.equal(crew.startsCountLowerBound, false);
    assert.equal(profile.stats.find(stat => stat[0] === 'Starts')[1], 4);
    assert.equal(profile.startsLowerBound, false);
    const result = P.result(model, 'rs', f.data.results[2].id, 'classification');
    const notedRow = result.rows.find(row => row.car === String(f.data.results[2].entries[0].car));
    for (const html of [C.home(home, '').html, C.standings(standings).html,
      C.directory(directory).html, C.resultClassification(result), C.resultNotes(result), notedRow.notes.join(' '),
      C.profile(profile, '', profile.seasons.map(season => season.charts.map(() => ''))).html]) {
      assert.doesNotMatch(html, /participation-alert|DNS or retirement|unresolved start evidence|At least 4|start not established|not assumed to be starters/);
    }
    assert.match(C.home(home, '').html, /4 rounds started/);
    assert.match(notedRow.notes.join(' '), /no stage time printed/);
    assert.match(C.resultNotes(result), /Other source text retained/);
    assert.equal(row.cells[1].points, 0, 'eligible source DNF receives zero');
    assert.deepEqual(model.rallyesport.results[2].entries[0].times, [null], 'no missing timing is filled in');
  }
  assert.equal(JSON.stringify(model), before, 'display facts never change scoring or source records');
});
test('source-status starts retain NR credited identities and non-scoring RS launch history', () => {
  const { f, raw } = fixture();
  Object.assign(raw.entries[0], { status: 'DNF', pos: null, stages: 0, times: [null], stagePos: [null], total: null });
  const model = build(f, { R1: raw }), before = JSON.stringify(model);
  const entry = model.rounds[0].entries[0], id = entry.driverId;
  const nr = P.standings(model, 'nr', 'driver', {}).rows.find(row => row.id === id);
  assert.equal(nr.starts, 1, 'NR historic credits are not reinterpreted');
  assert.match(nr.cells[0].description, /DNF \(started, 0 points\)/);
  assert.doesNotMatch(C.resultClassification(P.result(model, 'nr', 'R1', 'classification')), /participation-alert/);
  assert.equal(JSON.stringify(model), before);
  raw.entries[0].credit = { driver: raw.entries[0].codriver, noCodriver: true };
  const credited = build(f, { R1: raw }), shifted = credited.rounds[0].entries[0];
  assert.equal(credited.standings.drivers.some(row => row.id === shifted.driverId), false);
  assert.equal(credited.standings.drivers.find(row => row.id === shifted.champDriverId).starts, 1);
  assert.equal(credited.standings.codrivers.some(row => row.id === shifted.champCodriverId), false);
  const launch = model.rallyesport.results[0], launchEntry = launch.entries[0];
  Object.assign(launchEntry, { status: 'DNF', times: [], stagePos: [], startEvidence: '',
    driverId: 'launch-only-synthetic', driverKnown: true });
  const crew = P.directory(model, 'rs').rows.find(row => row.id === launchEntry.driverId);
  assert.equal(crew.apps.find(app => !app.championship).status, 'DNF');
  assert.equal(P.rsRoundsStarted(model, launchEntry.driverId), null, 'launch-only history has no championship start count');
});
test('profile source-status starts survive blocked scoring without inventing awards', () => {
  const { f } = fixture(), model = build(f), result = model.rallyesport.results[1], entry = result.entries[0];
  entry.status = 'DNF'; entry.times = []; entry.stagePos = []; entry.startEvidence = '';
  const score = model.rallyesport.scoring.results.find(score => score.resultId === result.id);
  score.status = 'blocked';
  const display = P.profile([freeze(model)], 'rs', entry.driverId);
  assert.equal(display.stats.find(stat => stat[0] === 'Starts')[1], 4);
  assert.equal(display.startsLowerBound, false);
  assert.equal(display.seasons[0].row.apps.find(app => app.car === entry.car && app.href.includes(result.id)).points, null);
  assert.equal(display.seasons[0].charts[0].row.rounds[result.id], undefined);
});
test('RS start facts deduplicate round/role evidence and never use awards or launch as a start proxy', () => {
  const { f } = fixture(), model = build(f), id = 'synthetic-driver-1';
  const rounds = model.rallyesport.results.slice(1);
  rounds.forEach(result => {
    const entry = result.entries[0];
    Object.assign(entry, { status: 'DNF', times: [], stagePos: [], startEvidence: '' });
    const score = model.rallyesport.scoring.results.find(row => row.resultId === result.id);
    if (score) score.entries.find(row => row.car === entry.car).driverPoints = result === rounds[0] ? 15 : 0;
  });
  assert.deepEqual(P.rsStartFacts(model, id, 'driver'), { count: 4, lowerBound: false },
    'all source DNFs count, independent of awards, observations or launch');
  Object.assign(rounds[0].entries[0], { times: ['00:00.0'] });
  assert.deepEqual(P.rsStartFacts(model, id, 'driver'), { count: 4, lowerBound: false });
  rounds[0].entries.push({ ...rounds[0].entries[0], car: 'second-car', times: [] });
  rounds[0].entries.push({ ...rounds[0].entries[0], car: 'second-role',
    driverId: 'synthetic-driver-2', codriverId: id, codriverKnown: true });
  assert.deepEqual(P.rsStartFacts(model, id), { count: 4, lowerBound: false },
    'multiple cars/roles in one round do not add starts');
  assert.equal(P.rsStartFacts(model, id, 'codriver').count, 1);
  const uncertain = rounds[1].entries[0];
  rounds[1].entries.push({ ...uncertain, car: 'other-role', status: 'classified',
    driverId: 'synthetic-driver-2', codriverId: id, codriverKnown: true });
  assert.deepEqual(P.rsStartFacts(model, id), { count: 4, lowerBound: false });
  assert.equal(P.rsStartFacts(model, id, 'driver').count, 4);
  Object.assign(uncertain, { stagePos: [5] });
  rounds.slice(2).forEach(result => { result.entries[0].status = 'DNS'; });
  assert.deepEqual(P.rsStartFacts(model, id, 'driver'), { count: 2, lowerBound: false },
    'DNS never adds a start, regardless of earlier observations');
  assert.equal(P.directory(model, 'rs').rows.find(row => row.id === id).startsCount, 2);
  rounds[2].entries[0].status = 'TEST';
  assert.deepEqual(P.rsStartFacts(model, id, 'driver'), { count: 2, lowerBound: false },
    'legacy TEST rows remain excluded from championship role starts');
  assert.deepEqual(P.rsStartFacts(model, id), { count: 2, lowerBound: true },
    'an unresolved legacy source appearance cannot erase known crew starts or certify an exact total');
  assert.deepEqual(P.rsStartFacts(model, '', 'driver'), { count: null, lowerBound: false });
  assert.deepEqual(P.rsStartFacts(model, 'nonexistent', 'driver'), { count: null, lowerBound: false });
  rounds[1].entries[0].status = 'unreviewed';
  rounds[1].entries.pop();
  assert.deepEqual(P.rsStartFacts(model, id, 'driver'), { count: 1, lowerBound: true },
    'genuinely unknown classification status does not manufacture an exact count');
  for (const observations of [{ times: [] }, { times: [0] }, { times: ['00:00.0'] }, { stagePos: [1] }, { startEvidence: 'Legacy evidence' }]) {
    assert.equal(E.sourceStatusStarted({ status: 'DNF', ...observations }), true);
    assert.equal(E.sourceStatusStarted({ status: 'DNS', ...observations }), false, 'source status has precedence over observations');
  }
  assert.equal(E.sourceStatusStarted({ status: 'unreviewed' }), false);
  assert.equal(E.sourceStatusStarted(null), false);
});
test('NR directories distinguish multi-day rounds, printed roles, credited roles and MSA-only starts', () => {
  const season = F.season(2026), raw = F.payload('results', 2026).rounds[0], people = F.docs()['data/people.json'];
  season.rounds.push({ ...season.rounds[0], id: 'R2', n: 2, day: 'Day 2' });
  raw.entries[0].driver = 'Alex Test';
  raw.entries[0].codriver = 'Blake Example';
  raw.entries[0].credit = { driver: raw.entries[0].codriver, codriver: raw.entries[0].driver };
  raw.extraStarts = [{ car: '99', driver: 'MSA Only', codriver: '', class: 'OPEN' }];
  const model = freeze(E.buildSeason({ season, rounds: { R1: raw, R2: raw }, people }));
  const display = P.directory(model, 'nr'), person = display.rows.find(row => row.id === model.rounds[0].entries[0].driverId);
  assert.equal(person.events, 1);
  assert.equal(person.championshipEvents, 2, 'two rounds at one event are not one championship round');
  assert.equal(person.apps[0].role, 'driver', 'the printed source role remains visible');
  assert.equal(person.apps[0].creditedRole, 'codriver');
  assert.match(person.apps[0].note, /Printed Driver; championship credit: Co-driver/);
  assert.equal(person.startsCount, 2, 'same-event Day 1 and Day 2 starts remain separate rounds');
  const msa = display.rows.find(row => row.name === 'MSA Only');
  assert.deepEqual(msa.starts, [2, 0]);
  assert.equal(msa.startsCount, 2, 'MSA-only credited starts are counted once across roles');
  assert.ok(msa.apps.every(app => !app.graphHref && app.note.includes('absent from this classification')));
  const profile = P.profile([model], 'nr', person.id);
  assert.equal(profile.stats.find(stat => stat[0] === 'Starts')[1], 2);
  assert.deepEqual(profile.seasons[0].charts.map(chart => chart.role), ['driver', 'codriver']);
  function history(id) {
    const profile = P.profile([model], 'nr', id);
    return C.profile(profile, '', profile.seasons.map(season => season.charts.map(() => ''))).html;
  }
  assert.match(history(person.id), /Printed Driver; championship credit: Co-driver/);
  assert.match(history(msa.id), /Start recorded in the MSA standings; car absent from this classification/);
  assert.doesNotMatch(history(person.id), /Championship scoring|Credited championship role/);
});
test('NR profile history explains replacement and excluded credits without a routine scoring column', () => {
  const season = F.season(2026), people = F.docs()['data/people.json'], raw = F.payload('results', 2026).rounds[0];
  const base = raw.entries[0];
  raw.entries = [
    { ...base, car: '1', driver: 'Alex Test', codriver: 'Printed Person', credit: { codriver: 'Credited Person' } },
    { ...base, car: '2', driver: 'Another Driver', codriver: 'Excluded Person', credit: { noCodriver: true } }
  ];
  const model = freeze(E.buildSeason({ season, rounds: { R1: raw }, people }));
  const before = JSON.stringify(model);
  function html(name) {
    const id = model.people.find(person => person.name === name).id;
    const profile = P.profile([model], 'nr', id);
    return C.profile(profile, '', profile.seasons.map(season => season.charts.map(() => ''))).html;
  }
  assert.match(html('Printed Person'), /Printed on the sheet; no championship credit is recorded for this role/);
  assert.match(html('Credited Person'), /Championship credit: Co-driver; not named on the classification/);
  assert.match(html('Excluded Person'), /Printed on the sheet; no championship credit is recorded for this role/);
  assert.doesNotMatch(html('Alex Test'), /Credited championship role|Championship scoring/);
  assert.equal(JSON.stringify(model), before);
});
test('profiles retain cross-season roles, credited NR starts and independent RS source history without global context', () => {
  const { f, raw } = fixture(), first = build(f, { R1: raw });
  const next = F.copy(raw);
  [next.entries[0].driver, next.entries[0].codriver] = [raw.entries[0].codriver, raw.entries[0].driver];
  const second = E.buildSeason({ season: F.season(2027), rounds: { R1: next }, people: f.people });
  const id = first.rounds[0].entries[0].driverId;
  const before = JSON.stringify(freeze([first, second])), nr = P.profile([second, first], 'nr', id);
  assert.deepEqual(new Set(nr.roles), new Set(['driver', 'codriver']));
  assert.equal(nr.seasons.length, 2);
  assert.equal(nr.stats.find(stat => stat[0] === 'Starts')[1], 2);
  assert.ok(nr.seasons.every(season => season.row.apps.every(app => app.href.startsWith('#/' + season.year + '/round/'))));
  const rs = P.profile([first], 'rs', id);
  assert.ok(rs.seasons.every(season => season.row.apps.every(app => app.href.includes('/rallyesport/'))));
  assert.ok(rs.seasons[0].charts.every(chart => chart.classOnly && !chart.model.rounds.some(round => round.id === first.rallyesport.results[0].id)));
  assert.equal(JSON.stringify([first, second]), before);
});
test('shared directories and profile history have identical equivalent-field structures and wording', () => {
  const { f, raw } = fixture(), model = build(f, { R1: raw }), id = model.rounds[0].entries[0].driverId;
  const shape = html => html.replace(/>[^<]*</g, '><').replace(/href="[^"]*"/g, 'href="LINK"')
    .replace(/data-s="[^"]*"/g, 'data-s="SEARCH"').replace(/class="cls [^"]*"/g, 'class="cls CLASS"');
  const dirs = ['nr', 'rs'].map(mode => {
    const display = P.directory(model, mode);
    display.rows = display.rows.filter(row => row.id === id);
    display.rows[0].classes = display.rows[0].classes.slice(0, 1);
    return C.directory(display).html;
  });
  assert.equal(shape(dirs[0]), shape(dirs[1]));
  const profiles = ['nr', 'rs'].map(mode => {
    const display = P.profile([model], mode, id);
    display.seasons[0].row.apps = display.seasons[0].row.apps.slice(0, 1).map(app => ({ ...app, note: '' }));
    const html = C.profile(display, '<div class="profile-head">Header</div>', [['Chart']]).html;
    const table = html.match(/<div class="table-wrap profile-history"[\s\S]*?<\/table>/)[0];
    assert.doesNotMatch(table, /Championship scoring|Credited championship role/);
    return table;
  });
  assert.equal(shape(profiles[0]), shape(profiles[1]));
});
test('Crews combine role standings and count distinct round starts once across roles', () => {
  const season = F.season(2026), people = F.docs()['data/people.json'], raw = F.payload('results', 2026).rounds[0];
  season.minStarts = 3;
  season.rounds.push({ ...season.rounds[0], id: 'R2', n: 2, day: 'Day 2' });
  const base = raw.entries[0];
  raw.entries = [
    { ...base, car: '1', driver: 'Alex Test', codriver: 'Blake Example', pos: 1 },
    { ...base, car: '2', driver: 'Blake Example', codriver: 'Alex Test', pos: 2 }
  ];
  const second = F.copy(raw);
  const model = freeze(E.buildSeason({ season, rounds: { R1: raw, R2: second }, people }));
  const display = P.directory(model, 'nr'), alex = display.rows.find(row => row.name === 'Alex Test');
  assert.deepEqual(alex.starts, [2, 2], 'role-specific evidence remains available to other views');
  assert.equal(alex.startsCount, 2, 'multiple cars and both roles in a round do not inflate the Crew count');
  assert.equal(alex.hasIneligible, true);
  const html = C.directory(display).html;
  assert.equal((html.match(/<th scope="col">Standings<\/th>/g) || []).length, 1);
  assert.match(html, /crew-standing-role-label">Driver<\/span> P\d+[^<]*<\/span><span class="crew-standing-role"><span class="crew-standing-role-label">Co-driver<\/span>/);
  assert.doesNotMatch(html, /Driver standings|Co-driver standings|Events entered \(documented\)/);
  assert.match(html, /aria-describedby="crew-eligibility-note"/);
  assert.match(html, /id="crew-eligibility-note"/);
  assert.equal((html.match(/class="eligibility-mark"/g) || []).length,
    display.rows.filter(row => row.hasIneligible).length);

  const eligibleSeason = F.copy(season);
  eligibleSeason.minStarts = 0;
  const eligible = C.directory(P.directory(E.buildSeason({ season: eligibleSeason,
    rounds: { R1: raw, R2: second }, people }), 'nr')).html;
  assert.doesNotMatch(eligible, /crew-eligibility-note|class="eligibility-mark"/,
    'eligible lists do not get per-row qualifiers or an empty footnote');
});
test('Info keeps NR documents separate from explicit RS rules and labels shared site provenance', () => {
  const { f, raw } = fixture(), model = freeze(build(f, { R1: raw }));
  const site = freeze({ info: { intro: 'Synthetic Northern Regions editorial text',
    documents: [{ title: 'Shared site reference', url: 'https://example.com/shared' }] } });
  const metadata = freeze({ ruleset: { title: 'Synthetic RS source edition', sourceUrl: 'https://example.com/rs-rules',
    issueDate: '2026-07-09' } });
  const nr = P.information(model, 'nr', site, metadata), rs = P.information(model, 'rs', site, metadata);
  assert.deepEqual(nr.documents, model.documents);
  assert.deepEqual(rs.documents.map(doc => doc.url), ['https://example.com/rs-rules']);
  assert.deepEqual(P.information(model, 'rs', site).documents, []);
  assert.ok(rs.documents.every(doc => !model.documents.some(nr => nr.url === doc.url)));
  const html = C.information(rs, 'Channels').html;
  assert.match(html, /Shared site information · Northern Regions context/);
  assert.match(html, /Synthetic Northern Regions editorial text/);
  assert.match(html, /not this competition’s regulations/);
  assert.match(html, /#\/getting-started/);
});
test('sources retain source-owned finality and notes without leaking other competition or private commentary', () => {
  const { f, raw } = fixture(), model = build(f, { R1: raw });
  assert.match(C.sources(P.sources(model, 'nr')).html, /Points are calculated here from the official classifications, not yet confirmed by MSA/);
  model.notes.push('Synthetic NR-only season note');
  model.rounds[0].confirmed = true;
  model.msa = { label: 'Synthetic MSA standings', generated: 'Synthetic edition', url: 'https://example.com/nr-only-msa' };
  model.rallyesport.results[1].source.description = 'Private upload commentary';
  const before = JSON.stringify(freeze(model)), nr = P.sources(model, 'nr'), rs = P.sources(model, 'rs');
  assert.ok(C.sources(nr).html.includes('Synthetic NR-only season note'));
  assert.match(C.sources(nr).html, /R1 points checked against Synthetic MSA standings \(Synthetic edition\)/);
  const html = C.sources(rs).html;
  assert.doesNotMatch(html, /Synthetic NR-only season note|Synthetic MSA standings|Private upload commentary|\/round\//);
  assert.ok(rs.results.every(result => result.sourceLinks.every(link => !link.url.includes('nr-only'))));
  assert.match(html, /Sources &amp; data notes/);
  assert.equal(JSON.stringify(model), before);
});
test('NR standings still disclose an explicitly provisional source after the MSA points comparison', () => {
  const { f, raw } = fixture();
  raw.status = 'Provisional classification';
  const model = build(f, { R1: raw });
  model.rounds[0].confirmed = true;
  const display = P.standings(model, 'nr', 'driver');
  assert.equal(display.scoring.provisional, true);
  assert.match(display.scoring.reason, /Includes classifications not yet final: R1/);
  assert.doesNotMatch(display.scoring.reason, /not yet confirmed by MSA/);
});
test('result adapters preserve NR printed/credited identities, class-only awards, DNF/DNS and unknown totals', () => {
  const season = F.season(2026), raw = F.payload('results', 2026).rounds[0], base = raw.entries[0];
  raw.stages = ['SS1', 'SS3'];
  raw.status = 'Provisional classification';
  raw.entries = [
    { ...base, car: '1', driver: 'Source Driver', codriver: 'Source Co', class: 'OPEN', pos: 1,
      scoredClass: 'TEST', credit: { driver: 'Credited Driver', noCodriver: true, why: 'Synthetic credited identity.' } },
    { ...base, car: '2', driver: 'Missing Total', codriver: 'Co Two', class: 'OPEN', pos: 2, total: null },
    { ...base, car: '3', driver: 'Recorded DNF', codriver: 'Co Three', status: 'DNF', pos: null },
    { ...base, car: '4', driver: 'Recorded DNS', codriver: 'Co Four', status: 'DNS', pos: null }
  ];
  const model = freeze(E.buildSeason({ season, rounds: { R1: raw }, people: { people: [] } })), before = JSON.stringify(model);
  const display = P.result(model, 'nr', 'R1', 'classification', {});
  assert.equal(display.state, 'Provisional classification');
  assert.deepEqual(display.stages, ['SS1', 'SS3']);
  display.rows.forEach(row => {
    const source = model.rounds[0].entries.find(entry => entry.car === row.car);
    assert.deepEqual([row.car, row.status, row.pos, row.classPos, row.cls, row.stages],
      [source.car, source.status, source.pos, source.classPos, source.cls, source.stagesCompleted]);
    assert.equal(row.points[0].points, source.points?.total ?? null);
    assert.equal(row.points[1].points, source.noCreditCodriver ? null : source.points?.total ?? null);
  });
  assert.deepEqual(display.rows[0].points.map(row => row.points), [5, null], 'no extra overall award for a class-only entrant or uncredited co-driver');
  assert.match(display.rows[0].credit, /Credited Driver.*no co-driver start counted/);
  assert.equal(display.rows[0].classNote, 'sheet: OPEN');
  assert.equal(display.rows[1].total, '—');
  assert.equal(display.rows[1].gap, '—');
  assert.deepEqual(display.rows.slice(2).map(row => row.points[0].points), [0, null]);
  assert.ok(!display.awards.some(row => row.car === '1' && row.role === 'codriver'));
  const html = C.resultShell(display, C.resultClassification(display)).html;
  for (const text of ['Source Driver', 'Credited Driver', 'Synthetic credited identity.', 'sheet: OPEN', 'DNF', 'DNS']) assert.ok(html.includes(text), text);
  assert.equal(JSON.stringify(model), before);
});
test('classification points collapse equal known role awards but retain unequal, missing and non-scoring distinctions', () => {
  function html(driver, codriver, driverHelp = '', codriverHelp = '') {
    return C.resultClassification({ scoringBasis: 'Synthetic scoring basis', awards: [], rows: [{
      car: '1', pos: 1, status: 'classified', driver: { name: 'Driver', href: null },
      codriver: { name: 'Co-driver', href: null }, cls: 'RS2', classNote: '', vehicle: 'Car',
      stages: 1, penalty: '—', total: '1:00.00', gap: '—', previousGap: '—', classPos: 1, credit: '',
      points: [
        { role: 'driver', points: driver, detail: 'RS2', detailHelp: driverHelp },
        { role: 'codriver', points: codriver, detail: 'RS2', detailHelp: codriverHelp }
      ]
    }] });
  }
  const equal = html(15, 15);
  assert.match(equal, /result-points-equal/);
  assert.match(equal, /Driver and co-driver each scored 15 championship points/);
  assert.equal((equal.match(/<b aria-hidden="true">15<\/b>/g) || []).length, 1);
  assert.doesNotMatch(equal, />D <b|>C <b/);

  const equalZero = html(0, 0);
  assert.equal((equalZero.match(/<b aria-hidden="true">0<\/b>/g) || []).length, 1,
    'zero is a known equal award, not missing data');
  const unequal = html(12, 10);
  assert.match(unequal, /aria-label="Driver points">D <b>12<\/b>/);
  assert.match(unequal, /aria-label="Co-driver points">C <b>10<\/b>/);
  const missing = html(0, null);
  assert.match(missing, /aria-label="Driver points">D <b>0<\/b>/);
  assert.match(missing, /aria-label="Co-driver points">C <b>—<\/b>/);
  const nonScoring = html(0, 0, 'Non-scoring role', '');
  assert.doesNotMatch(nonScoring, /result-points-equal/,
    'an RS0/non-scoring zero is not presented as an earned equal award');
  assert.match(nonScoring, /aria-label="Driver points">D <b>0<\/b>/);
  assert.match(nonScoring, /aria-label="Co-driver points">C <b>0<\/b>/);
});
test('result gaps never skip a classified row with an unavailable official total', () => {
  const { f, raw } = fixture(), base = raw.entries[0];
  raw.entries = [0, 1, 2].map(index => ({ ...base, car: String(index + 1), pos: index + 1,
    total: index === 1 ? null : index === 0 ? '1:00.0' : '1:02.0' }));
  f.data.results[1].entries = f.data.results[1].entries.slice(0, 3).map((entry, index) => ({
    ...entry, pos: index + 1, status: 'classified', total: raw.entries[index].total
  }));
  const model = freeze(build(f, { R1: raw }));
  for (const [mode, id] of [['nr', 'R1'], ['rs', f.data.results[1].id]]) {
    const display = P.result(model, mode, id, 'classification');
    assert.deepEqual(display.rows.map(row => row.previousGap), ['—', '—', '—']);
    assert.equal(display.rows[2].gap, '+0:02.0', 'known leader gap is independent of the unavailable previous gap');
  }
});
test('RS result facts retain source order, independent class-role ranks, printed hundredths and technical holds', () => {
  const { f } = fixture(), source = f.data.results[1];
  source.classMappings = { '2WD': 'RS2' };
  source.entries[0].class = '2WD';
  source.entries[0].total = '02:00.04'; source.entries[0].penalty = '00:01.02';
  const model = build(f), result = model.rallyesport.results[1];
  result.notes.push('results are final pending post-event technical checks');
  const score = model.rallyesport.scoring.results.find(row => row.resultId === result.id);
  Object.assign(score.entries[0], { driverPoints: 0, codriverPoints: 15,
    driverEligibility: { status: 'unverified', scoringClass: 'RS0', scoringPosition: null },
    codriverEligibility: { status: 'eligible', scoringClass: 'RS2', scoringPosition: 1 } });
  result.source.description = 'Do not forward private upload commentary';
  result.entries[0].identityReview = { why: 'Do not forward private identity review' };
  const before = JSON.stringify(freeze(model)), display = P.result(model, 'rs', result.id, 'classification');
  assert.equal(display.state, 'Pending technical checks');
  assert.equal(display.pointsLabel, 'Points available', 'source status and accepted awards are distinct facts');
  assert.deepEqual(display.rows.map(row => row.car), result.entries.map(row => row.car));
  assert.deepEqual([display.rows[0].pos, display.rows[0].classPos, display.rows[0].cls, display.rows[0].total, display.rows[0].penalty],
    [result.entries[0].pos, result.entries[0].classPos, 'RS2', '02:00.04', '00:01.02']);
  assert.deepEqual(display.rows[0].points.map(row => row.points), [0, 15]);
  assert.equal(display.rows[0].stages, 1, 'RS stage count reflects valid recorded times rather than a source count');
  assert.deepEqual(display.awards.filter(row => row.car === result.entries[0].car).map(row => [row.role, row.rank, row.points]),
    [['codriver', 1, 15], ['driver', null, 0]]);
  assert.doesNotMatch(JSON.stringify(display), /Do not forward|identityReview|classMappingEvidence/);
  assert.equal(JSON.stringify(model), before);
});
test('calculated class positions have an accessible conditional note on classification and profile', () => {
  const { f } = fixture(), model = build(f), result = model.rallyesport.results[1];
  const display = P.result(model, 'rs', result.id, 'classification');
  Object.assign(display.rows[0], { classPos: 2, classPosCalculated: true });
  const html = C.resultClassification(display);
  assert.match(html, /aria-describedby="result-class-position-note">2<span aria-hidden="true">\*<\/span>/);
  assert.match(html, /id="result-class-position-note">.*Calculated.*not a championship scoring rank/);
  display.rows[0].classPosCalculated = false;
  assert.doesNotMatch(C.resultClassification(display), /result-class-position-note/);

  const person = P.profile([model], 'rs', result.entries[0].driverId);
  const app = person.seasons[0].row.apps.find(app => app.eventId === result.eventId);
  Object.assign(app, { classPos: 2, classPosCalculated: true });
  const profile = C.profile(person, '', person.seasons.map(season => season.charts.map(() => ''))).html;
  assert.match(profile, /aria-describedby="profile-class-position-note-0">2<span aria-hidden="true">\*<\/span>/);
  assert.match(profile, /id="profile-class-position-note-0">.*For unresolved classifications, source finality and technical-check notices/);
});
test('reviewed source class order reaches both roles and classifications without changing scoring', () => {
  const { f, raw } = fixture();
  const results = f.data.results.slice(1, 4);
  results.forEach((result, index) => {
    result.entries[0].classPos = null;
    result.entries[1].classPos = null;
    result.entries[6].classPos = null;
    result.classMappings = { RS4: 'RS2' };
    if (index === 0) result.status = 'Provisional classification';
    if (index === 2) result.notes.push('Results are final pending post-event technical checks');
    result.classOrderReview = { version: 1, reviewed: true,
      digest: E.rallyeSportClassOrderDigest(result), evidence: 'Synthetic complete source review' };
  });
  const score = E.calculateRallyeSportScoring(f.data, f.season, f.people);
  const model = freeze(build(f, { R1: raw }));
  assert.deepEqual(E.calculateRallyeSportScoring(f.data, f.season, f.people), score);
  for (const result of model.rallyesport.results.slice(1, 4)) {
    const display = P.result(model, 'rs', result.id, 'classification');
    for (const [car, position, calculated] of [['1', 1, true], ['2', 2, true], ['3', 3, false],
      ['7', 1, true], ['8', null, false]]) {
      const row = display.rows.find(entry => entry.car === car);
      assert.equal(row.classPos, position);
      assert.equal(row.classPosCalculated, calculated);
    }
    const mapped = display.rows.find(entry => entry.car === '7');
    assert.equal(mapped.classPosClass, 'RS4');
    assert.match(C.resultClassification(display), /sheet: RS4/);
    for (const role of ['driver', 'codriver']) {
      const person = P.profile([model], 'rs', result.entries[0][role + 'Id']);
      const app = person.seasons[0].row.apps.find(entry => entry.eventId === result.eventId);
      assert.equal(app.classPos, 1);
      assert.equal(app.classPosCalculated, true);
    }
    const mappedProfile = P.profile([model], 'rs', result.entries[6].driverId);
    const mappedApp = mappedProfile.seasons[0].row.apps.find(entry => entry.eventId === result.eventId);
    assert.equal(mappedApp.classPosClass, 'RS4');
    assert.match(C.profile(mappedProfile, '', mappedProfile.seasons.map(season => season.charts.map(() => ''))).html,
      /sheet: RS4/);
  }
  assert.equal(P.result(model, 'rs', model.rallyesport.results[1].id, 'classification').state, 'Provisional classification');
  assert.equal(P.result(model, 'rs', model.rallyesport.results[3].id, 'classification').state, 'Pending technical checks');
  const nr = P.result(model, 'nr', model.rounds[0].id, 'classification');
  assert.ok(nr.rows.every(row => !row.classPosCalculated));

  f.data.results[1].entries[0].pos = 2;
  const stale = build(f);
  assert.equal(P.result(stale, 'rs', stale.rallyesport.results[1].id, 'classification').rows[0].classPos, null);
});
test('shared result shell, classification, filters and both stage tables have identical common markup', () => {
  const { f, raw } = fixture(), source = f.data.results[1];
  raw.stages = source.stages.map(stage => stage.label || stage.id);
  raw.entries[0].times = source.entries[0].times.slice();
  raw.entries[0].stagePos = source.entries[0].stagePos.slice();
  const model = build(f, { R1: raw });
  const nr = P.result(model, 'nr', 'R1', 'classification'), rs = P.result(model, 'rs', model.rallyesport.results[1].id, 'classification');
  const shape = html => html.replace(/>[^<]*</g, '><').replace(/href="[^"]*"/g, 'href="PROFILE"')
    .replace(/class="cls [^"]*"/g, 'class="cls CLASS"').replace(/data-car="[^"]*"/g, 'data-car="CAR"');
  const firstTable = html => html.slice(0, html.indexOf('</tbody>')).replace(/(<tbody><tr\b[\s\S]*?<\/tr>)[\s\S]*$/, '$1') + '</tbody></table></div>';
  const sharedClassificationShape = html => shape(firstTable(html)).replace(
    /<td class="num result-stagecount" data-label="RS \/ linked NR stages">[\s\S]*?<\/td>/,
    '<td class="num result-stagecount" data-label="Stages"></td>');
  assert.equal(sharedClassificationShape(C.resultClassification(nr)), sharedClassificationShape(C.resultClassification(rs)));
  const headers = html => html.match(/<thead>[\s\S]*?<\/thead>/)[0];
  assert.equal(headers(C.resultClassification(nr)), headers(C.resultClassification(rs)), 'exact common header wording and attributes');
  assert.equal(C.resultShell(nr, '').html.match(/<nav class="tabs"[\s\S]*?<\/nav>/)[0].replace(/href="[^"]*"/g, 'href="TAB"'),
    C.resultShell(rs, '').html.match(/<nav class="tabs"[\s\S]*?<\/nav>/)[0].replace(/href="[^"]*"/g, 'href="TAB"'));
  const controls = [nr.graph, rs.graph].map(graph => C.graphControls(graph, ['1'], graph.metrics[0], ['#123456']));
  assert.equal(controls[0].metrics, controls[1].metrics, 'all metric labels, help controls and attributes are common');
  assert.equal(shape(firstTable(C.stageTable(nr.graph))), shape(firstTable(C.stageTable(rs.graph))));
  assert.equal(shape(C.stageTable(nr.graph, ['1'], ['#123456'])), shape(C.stageTable(rs.graph, ['1'], ['#123456'])));
  assert.match(controls[0].metrics, /role="group" aria-label="Measure"/);
  assert.doesNotMatch(controls[0].metrics, /role="tablist"/);
});
test('both graph adapters retain engine-owned values and their independent sparse stage axes for every metric', () => {
  const { f, raw } = fixture(), result = f.data.results[1];
  result.stages = [{ id: 'foreign-8', label: 'RS 8' }, { id: 'foreign-11', label: 'RS 11' }];
  result.entries[0].times = [null, '1:00.03']; result.entries[0].stagePos = [null, 7];
  const model = freeze(build(f, { R1: raw })), before = JSON.stringify(model);
  const nr = P.resultGraph(model, 'nr', 'R1'), rs = P.resultGraph(model, 'rs', result.id);
  assert.deepEqual(nr.progression, model.rounds[0].progression);
  assert.deepEqual(nr.stages, model.rounds[0].stages);
  assert.deepEqual(rs.stages, ['RS 8', 'RS 11']);
  const source = model.rallyesport.results[1], adapted = { ...source, stages: source.stages.map(stage => ({ ...stage, nrStage: stage.id })) };
  for (const metric of P.resultMetrics) {
    E.buildRallyeSportGraph(adapted, source.stages.map(stage => stage.id), metric.id).forEach(series => {
      assert.deepEqual(rs.progression[series.entry.car][metric.id === 'loss' ? 'delta' : metric.id], series.values);
    });
  }
  assert.deepEqual(rs.entries[0].times, [null, 60.03]);
  assert.deepEqual(rs.entries[0].stagePos, [null, 7]);
  assert.equal(rs.timePrecision, 2);
  assert.ok(rs.progression[rs.entries[0].car].cum.every(value => value === null || typeof value === 'number'));
  assert.equal(JSON.stringify(model), before);
});
test('launch, future/undated/pending and unavailable scoring never acquire fabricated awards or winners', () => {
  const { f } = fixture(), model = build(f);
  const launch = P.result(model, 'rs', model.rallyesport.results[0].id, 'classification');
  assert.equal(launch.scope, 'Non-scoring event');
  assert.ok(launch.rows.every(row => row.points.every(role => role.points === null)));
  assert.deepEqual(launch.awards, []);
  assert.ok(launch.graph.entries.some(row => row.times.some(time => time != null)));
  const pending = P.result(model, 'nr', 'R1', 'classification');
  assert.equal(pending.published, false);
  assert.equal(pending.pointsLabel, 'Points unavailable');
  assert.equal(pending.graph, null);
  assert.deepEqual(pending.rows, []);
  const now = Date.parse('2026-01-01T00:00:00Z');
  assert.match(C.resultShell(pending, '', now).html, /Upcoming/);
  const undated = { ...pending, date: '', dateIso: '' };
  assert.equal((C.resultShell(undated, '', now).html.match(/Date to be confirmed/g) || []).length, 1);
  assert.equal(P.result(model, 'rs', 'not-a-source-result', 'graph'), null);
  const result = model.rallyesport.results[1], score = model.rallyesport.scoring.results.find(row => row.resultId === result.id);
  score.status = 'blocked'; score.entries = [];
  result.status = 'Provisional classification';
  const blocked = P.result(freeze(model), 'rs', result.id, 'classification');
  assert.equal(blocked.state, 'Provisional classification');
  assert.ok(blocked.rows.every(row => row.points.every(role => role.points === null)));
  assert.equal(blocked.pointsLabel, 'Points unavailable');
  assert.doesNotMatch(C.resultShell(blocked, C.resultClassification(blocked)).html, /Round winners|finished ahead|winner/i);
});
test('result navigation retains cars, metrics, historical routes and explicitly related source-owned links', () => {
  const { f, raw } = fixture();
  const result = f.data.results[1], event = f.data.events.find(event => event.id === result.eventId);
  event.nrEventId = f.season.events[0].id;
  f.season.events[0].links.srs = 'https://example.com/dynamic-synthetic-srs.pdf';
  result.source.url = 'https://example.com/own-rs-classification.pdf';
  const model = freeze(build(f, { R1: raw }));
  for (const [mode, id, path] of [['nr', 'R1', '/round/R1/'], ['rs', result.id, '/rallyesport/' + result.id + '/']]) {
    const display = P.result(model, mode, id, 'stages', { cars: '1,2', m: 'cgap', rs: '1' });
    display.tabs.forEach(tab => {
      assert.ok(tab.href.startsWith('#/2026' + path + tab.id + '?'));
      const query = new URLSearchParams(tab.href.split('?')[1]);
      assert.deepEqual([query.get('cars'), query.get('m'), query.get('competition'), query.has('rs')], ['1,2', 'cgap', mode, false]);
    });
    assert.ok(display.navigation.every(row => row.href.includes('/stages?competition=' + mode)));
    assert.equal(display.tabs.filter(tab => tab.selected).length, 1);
  }
  const rs = P.result(model, 'rs', result.id, 'classification');
  assert.deepEqual(rs.sourceLinks, [{ label: 'Official source classification', url: result.source.url }]);
  assert.ok(rs.eventLinks.some(link => link.url.includes('dynamic-synthetic-srs')));
  assert.deepEqual(rs.related, []);
  assert.ok(!rs.sourceLinks.some(link => link.url.includes('dynamic-synthetic-srs')));
  const changed = build(f);
  changed.rallyesport.events.find(row => row.id === event.id).nrEventId = 'unmapped';
  assert.deepEqual(P.result(changed, 'rs', result.id, 'graph').related, []);
});
test('stage tables preserve missing times with published positions, official finals, penalties and empty timing', () => {
  const { f } = fixture(), result = f.data.results[1];
  result.stages = [{ id: 'one', label: 'Final' }, { id: 'three', label: 'SS3' }];
  result.entries[0].times = [null, '0:01.03']; result.entries[0].stagePos = [4, 2];
  result.entries[0].total = '01:59.07'; result.entries[0].penalty = '00:02.03';
  const graph = P.resultGraph(freeze(build(f)), 'rs', result.id);
  const selected = C.stageTable(graph, [graph.entries[0].car], ['#123456']);
  assert.match(selected, /<b class="mono">—<\/b><small>P4/);
  assert.match(selected, /01:59.07/);
  assert.match(selected, /penalty 00:02.03/);
  assert.match(selected, /0:01.03/);
  assert.doesNotMatch(selected, /undefined|NaN/);
  assert.equal(C.stageTable({ ...graph, entries: graph.entries.map(entry => ({ ...entry, times: [null, null] })) }),
    '<div class="card empty">No stage times are available.</div>');
});
test('result components escape source/identity text and reject unsafe source destinations without mutation', () => {
  const { f, raw } = fixture(), model = freeze(build(f, { R1: raw }));
  const display = P.result(model, 'nr', 'R1', 'classification');
  display.name = '<img src=x onerror=alert(1)>';
  display.rows[0].driver.name = '<script>alert(1)</script>';
  display.notes.push('<svg onload=alert(1)>');
  display.sourceLinks = [{ label: 'Unsafe', url: 'javascript:alert(1)' }, { label: 'Safe', url: 'https://example.com/a?x=1&y=2' }];
  const html = C.resultShell(display, C.resultClassification(display)).html;
  assert.doesNotMatch(html, /<script>|<img|<svg onload|javascript:/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /https:\/\/example.com\/a\?x=1&amp;y=2/);
  assert.throws(() => P.resultGraph(model, 'unknown', 'R1'), /Unsupported result competition/);
});
test('standings preserve every NR role, award component, filtered overall order and qualification without mutating sources', () => {
  const { f, raw } = fixture();
  f.season.minStarts = 2;
  f.season.msa = { confirmedRounds: ['R1'], label: 'Synthetic MSA standings',
    url: 'https://example.com/synthetic-msa.pdf', generated: 'Synthetic issue date' };
  const model = freeze(build(f, { R1: raw })), before = JSON.stringify(model);
  for (const [role, key] of [['driver', 'drivers'], ['codriver', 'codrivers']]) {
    const all = P.standings(model, 'nr', role, {});
    assert.deepEqual(all.rows.map(row => [row.id, row.rank, row.points, row.starts, row.ineligible]),
      model.standings[key].map(row => [row.id, row.rank, row.total, row.starts, !row.eligible]));
    assert.deepEqual(all.columns.map(column => [column.id, column.note]), [['R1', '']]);
    assert.match(all.notes.find(note => note.links.length).text, /Synthetic MSA standings.*Synthetic issue date/);
    for (const cls of all.classes) {
      const selected = P.standings(model, 'nr', role, { class: cls.id, pts: 'split' });
      const rawRows = model.standings[key].filter(row => row.cls === cls.id);
      assert.deepEqual(selected.rows.map(row => [row.id, row.rank, row.overallRank, row.points]),
        rawRows.map((row, i) => [row.id, i + 1, row.rank, row.total]));
      selected.rows.forEach((row, index) => {
        assert.equal(row.classPoints, Object.values(rawRows[index].rounds).reduce((sum, item) => sum + item.c, 0));
        row.cells.forEach((cell, i) => {
          const value = rawRows[index].rounds[selected.columns[i].id];
          assert.equal(cell.points, value ? value.pts : null);
          if (value && value.status !== 'DNF') assert.equal(cell.detail, value.o + '+' + value.c);
        });
      });
      assert.ok(selected.controls.roles.every(control => control.href.includes('pts=split')));
      assert.match(C.standings(selected).html, /scope="col" class="num">Overall pos/);
    }
  }
  assert.equal(JSON.stringify(model), before);
  assert.throws(() => P.standings(model, 'nr', 'invalid'), /Unsupported standings role/);
});
test('standings show one accessible asterisk and a conditional bottom footnote for actual ineligibility', () => {
  const { f, raw } = fixture();
  f.season.minStarts = 2;
  const ineligible = P.standings(freeze(build(f, { R1: raw })), 'nr', 'driver');
  assert.ok(ineligible.rows.some(row => row.ineligible));
  assert.match(ineligible.ineligibleNote, /^\* Fewer than five recorded starts\.$/);
  const ineligibleHtml = C.standings(ineligible).html;
  assert.equal((ineligibleHtml.match(/class="eligibility-mark"/g) || []).length,
    ineligible.rows.filter(row => row.ineligible).length);
  assert.match(ineligibleHtml, /aria-describedby="standings-eligibility-note"/);
  assert.match(ineligibleHtml, /id="standings-eligibility-note"/);
  assert.doesNotMatch(ineligibleHtml, /standing-qualifier/,
    'qualification wording is not repeated in each row');

  const { f: eligibleFixture, raw: eligibleRaw } = fixture();
  eligibleFixture.season.minStarts = 0;
  const eligible = P.standings(freeze(build(eligibleFixture, { R1: eligibleRaw })), 'nr', 'driver');
  assert.ok(eligible.rows.every(row => !row.ineligible));
  assert.equal(eligible.ineligibleNote, undefined);
  assert.doesNotMatch(C.standings(eligible).html, /standings-eligibility-note|class="eligibility-mark"/);
});
test('NR countback, class-only awards, credited DNF, missing rounds and eligibility remain engine-owned', () => {
  const s = F.season(2026), first = F.payload('results', 2026).rounds[0], second = F.copy(first);
  s.minStarts = 2;
  s.rounds.push({ ...s.rounds[0], id: 'R2', date: '2026-03-01' });
  const entry = first.entries[0];
  first.entries = [
    { ...entry, car: '1', driver: 'Countback A', codriver: 'Co A', class: 'OPEN', pos: 1 },
    { ...entry, car: '2', driver: 'Countback B', codriver: 'Co B', class: 'OPEN', pos: 2 },
    { ...entry, car: '3', driver: 'Class Only', codriver: 'Co Only', class: 'TEST', pos: 3 },
    { ...entry, car: '4', driver: 'Credited DNF', codriver: 'Co DNF', class: 'OPEN', status: 'DNF', pos: null }
  ];
  second.entries = [
    { ...first.entries[0], pos: 2 }, { ...first.entries[1], pos: 1 }, { ...first.entries[2], pos: 3 }
  ];
  const model = freeze(E.buildSeason({ season: s, rounds: { R1: first, R2: second }, people: { people: [] } }));
  for (const [role, key] of [['driver', 'drivers'], ['codriver', 'codrivers']]) {
    const display = P.standings(model, 'nr', role, { pts: 'split' });
    assert.deepEqual(display.rows.map(row => [row.name, row.rank, row.points]), model.standings[key].map(row => [row.name, row.rank, row.total]));
    assert.deepEqual(display.rows.slice(0, 2).map(row => row.rank), [1, 2], 'NR does not acquire RS shared ranks');
    assert.equal(display.rows[0].points, display.rows[1].points, 'equal NR totals retain engine countback/name ordering');
    const only = display.rows.find(row => row.name.includes('Only'));
    assert.ok(only.cells.every(cell => cell.detail.startsWith('0+')), 'class-only entries never acquire an overall award');
    const dnf = display.rows.find(row => row.name.includes('DNF'));
    assert.deepEqual([dnf.starts, dnf.ineligible, dnf.cells[0].points, dnf.cells[0].status, dnf.cells[1].points],
      [1, true, 0, 'DNF', null]);
    assert.match(C.standings(display).html, /No recorded championship start/);
    assert.ok(display.columns.every(column => column.note), 'unconfirmed qualifications remain attached to their own rounds');
  }
});
test('RS standings preserve snapshot class ranks, role-specific ties, totals, zero and honest starts; launch never supplies a column', () => {
  const { f } = fixture();
  f.data.results[2].entries[0].class = 'RS4';
  f.data.results[2].entries[6].classPos = 2;
  const model = freeze(build(f)), before = JSON.stringify(model);
  const tables = model.rallyesport.scoring.provisionalStandings;
  for (const [role, overallKey, classKey] of [
    ['driver', 'overallDrivers', 'classDrivers'], ['codriver', 'overallCodrivers', 'classCodrivers']
  ]) {
    for (const cls of ['', 'RS2', 'RS4']) {
      const display = P.standings(model, 'rs', role, { class: cls, pts: 'split' });
      const rawRows = cls ? tables[classKey][cls] : tables[overallKey];
      assert.deepEqual(display.rows.map(row => [row.id, row.rank, row.points]), rawRows.map(row => [row.id, row.rank, row.points]));
      assert.equal(display.scoring.provisional, true);
      assert.deepEqual(display.columns.map(column => column.label), ['R1', 'R2', 'R3', 'R4']);
      assert.ok(!display.columns.some(column => column.id === 'rs-r1-classification'));
      display.rows.forEach(row => {
        assert.equal(row.overallRank, tables[overallKey].find(person => person.id === row.id).rank);
        const points = P.rsPersonRoundPoints(model, row.id, role, cls);
        assert.deepEqual(row.cells.map(cell => cell.points), display.columns.map(column => points[column.id]?.pts ?? null));
        if (cls) assert.ok(row.classes.every(value => value === cls));
      });
      assert.deepEqual(display.controls.roles.map(control => new URLSearchParams(control.href.split('?')[1]).get('pts')), ['split', 'split']);
    }
    const overall = P.standings(model, 'rs', role);
    assert.equal(overall.rows.find(row => row.id === 'synthetic-' + role + '-8').points, 0);
    assert.equal(overall.rows.find(row => row.id === 'synthetic-' + role + '-8').starts, 4);
    assert.deepEqual(overall.rows.find(row => row.id === 'synthetic-' + role + '-1').classes, ['RS2', 'RS4']);
    const tied = P.standings(freeze(build(fixture().f)), 'rs', role);
    assert.ok(tied.rows.some((row, index) => index && row.rank === tied.rows[index - 1].rank), 'published RS tied ranks survive');
  }
  assert.equal(JSON.stringify(model), before);
  assert.doesNotMatch(JSON.stringify(P.standings(model, 'rs', 'driver')), /identityReview|membershipReview|startEvidence|nonScoringPeople/);
});
test('RS missing/blocked snapshots, legacy RS0 and standings-only people never gain inferred points, rank or starts', () => {
  const { f } = fixture(), model = build(f);
  const snapshot = model.rallyesport.scoring.provisionalStandings;
  snapshot.overallDrivers.push({ id: 'standings-only', name: 'Snapshot only', rank: 99, points: 0, eligibilityStatus: 'eligible' });
  const person = P.standings(freeze(model), 'rs', 'driver').rows.find(row => row.id === 'standings-only');
  assert.equal(person.starts, null);
  assert.equal(person.points, 0);
  assert.ok(person.cells.every(cell => cell.points === null));
  const projected = AI.projectPublic(f.season, f.people);
  delete projected.rallyesport.scoring;
  const missing = E.buildSeason({ season: projected, rounds: {}, people: f.people, publicProjection: true });
  const unavailable = P.standings(missing, 'rs', 'driver');
  assert.equal(unavailable.scoring.available, false);
  assert.deepEqual(unavailable.rows, []);
  assert.match(C.standings(unavailable).html, /Championship totals are not available/);
  const legacy = F.revisedRallyeSport(true);
  delete legacy.data.eligibilityPolicy;
  const legacyModel = E.buildSeason({ season: legacy.season, rounds: {}, people: legacy.people });
  const legacyDisplay = P.standings(legacyModel, 'rs', 'driver', { class: 'RS0', pts: 'split' });
  assert.equal(legacyDisplay.selectedClass, 'RS0');
  assert.ok(legacyDisplay.rows.length, 'legacy non-scoring table remains reachable');
  assert.ok(legacyDisplay.rows.every(row => row.rank == null && row.ineligible && row.points === 0));
  assert.match(C.standings(legacyDisplay).html, /standings-eligibility-note/);
  assert.match(C.standings(legacyDisplay).html, /RS0 · Non-Scoring · No championship points or rank/);
  assert.doesNotMatch(C.standings(legacyDisplay).html, /membership/);
  const blocked = build(f), score = blocked.rallyesport.scoring;
  const resultId = score.results[0].resultId;
  score.results[0].status = 'blocked'; score.results[0].entries = [];
  const display = P.standings(freeze(blocked), 'rs', 'driver');
  const index = display.columns.findIndex(column => column.id === resultId);
  assert.ok(index >= 0);
  assert.ok(display.columns[index].note);
  assert.ok(display.rows.every(row => row.cells[index].points === null));
});
test('standings distinguish DNF starts, future columns and ready versus provisional season snapshots', () => {
  const { f } = fixture();
  Object.assign(f.data.results[2].entries[0], {
    status: 'DNF', pos: null, classPos: null, times: [null], stagePos: [null], total: null
  });
  const uncertain = freeze(build(f));
  for (const role of ['driver', 'codriver']) {
    const row = P.standings(uncertain, 'rs', role).rows.find(row => row.id === 'synthetic-' + role + '-1');
    assert.equal(row.starts, 4);
    assert.equal(row.startsLowerBound, false);
    assert.equal(row.cells[1].points, 0, 'official DNF has a known zero');
  }
  const future = P.standings(freeze(build(F.revisedRallyeSport(false))), 'rs', 'driver');
  assert.deepEqual(future.columns.map(column => column.label), ['R1', 'R2', 'R3'], 'a future round has no invented result column');
  assert.equal(future.scoring.provisional, true);
  const held = F.revisedRallyeSport(true);
  held.data.results[1].status = 'Finality unclear';
  held.data.results.slice(2).forEach(result => Object.assign(result.entries[6], {
    status: 'DNS', pos: null, classPos: null, times: [null], stagePos: [null], total: null
  }));
  const heldModel = freeze(build(held));
  assert.equal(P.rsRoundsStarted(heldModel, 'synthetic-driver-7', 'driver'), 1);
  const emptyClass = P.standings(heldModel, 'rs', 'driver', { class: 'RS4' });
  assert.equal(emptyClass.scoring.available, true);
  assert.deepEqual(emptyClass.rows, []);
  assert.equal(emptyClass.emptyState, 'no-points');
  assert.match(C.standings(emptyClass).html, /No points have been established for this table/);
  assert.doesNotMatch(C.standings(emptyClass).html, /No recorded championship starts/);
  const ready = F.revisedRallyeSport(true);
  for (const n of [5, 6]) {
    const event = { ...ready.data.events[1], id: 'synthetic-extra-' + n, name: 'Synthetic extra event ' + n, roundNumber: n };
    ready.data.events.push(event);
    ready.data.results.push({ ...F.copy(ready.data.results[1]), id: event.id + '-classification', eventId: event.id });
  }
  const model = freeze(build(ready));
  assert.equal(model.rallyesport.scoring.status, 'ready');
  const display = P.standings(model, 'rs', 'driver');
  assert.equal(display.scoring.provisional, false);
  assert.deepEqual(display.rows.map(row => [row.id, row.rank, row.points]),
    model.rallyesport.scoring.standings.overallDrivers.map(row => [row.id, row.rank, row.points]));
  assert.match(C.standings(display).html, /<b>Championship points\.<\/b>/);
});
test('equivalent standings contracts use identical markup, controls, accessible slots and escaped content in any competition', () => {
  const { f, raw } = fixture(), model = build(f, { R1: raw });
  const nr = P.standings(model, 'nr', 'driver', { class: 'OPEN', pts: 'split' });
  const rs = P.standings(model, 'rs', 'driver', { class: 'RS2', pts: 'split' });
  assert.deepEqual(Object.keys(nr).sort(), Object.keys(rs).sort());
  assert.deepEqual(Object.keys(nr.rows[0]).sort(), Object.keys(rs.rows[0]).sort());
  const equivalent = { ...rs, ...F.copy(nr), competition: { id: 'rs' } };
  assert.equal(C.standings(equivalent).html, C.standings(nr).html);
  equivalent.competition.id = 'synthetic-third-context';
  assert.equal(C.standingsTable(equivalent), C.standingsTable(nr));
  assert.match(C.standings(nr).html, /aria-label="Standings role"/);
  assert.match(C.standings(nr).html, /aria-label="Points display"/);
  assert.match(C.standings(nr).html, /scope="row"/);
  const unsafe = F.copy(nr);
  unsafe.rows[0].name = '<script>bad</script>';
  assert.ok(!C.standings(unsafe).html.includes('<script>'));
  assert.match(C.standings(unsafe).html, /&lt;script&gt;/);
});
test('NR and RS adapters preserve independent facts, public scope, zero/unknown and immutable source models', () => {
  const { f, raw } = fixture(), model = build(f, { R1: raw });
  freeze(model);
  const before = JSON.stringify(model), nr = P.home(model, 'nr'), rs = P.home(model, 'rs');
  assert.deepEqual(Object.keys(nr), Object.keys(rs));
  assert.deepEqual(Object.keys(nr.scoring), Object.keys(rs.scoring));
  assert.deepEqual(Object.keys(nr.drivers[0]), Object.keys(rs.drivers[0]));
  assert.equal(nr.drivers[0].points, 15, 'NR keeps overall plus class');
  assert.equal(rs.drivers[0].points, 60, 'RS keeps four class-only awards');
  assert.equal(nr.counts.rounds, 1);
  assert.equal(rs.counts.rounds, 4, 'launch is not a championship round');
  assert.equal(rs.counts.events, 5, 'launch remains an event');
  assert.equal(rs.counts.stages, 5, 'launch remains in event stage statistics');
  assert.equal(rs.scoring.provisional, true, 'four rounds never become final awards');
  assert.equal(rs.drivers.find(row => row.id === 'synthetic-driver-8').points, 0);
  assert.equal(rs.drivers.find(row => row.id === 'synthetic-driver-8').starts, 4);
  assert.equal(P.rsRoundsStarted(model, 'synthetic-driver-9', 'driver'), 4, 'official DNF establishes start');
  assert.equal(P.rsRoundsStarted(model, 'synthetic-driver-10', 'driver'), 0, 'DNS creates no start');
  assert.deepEqual(rs.drivers[0].bars.map(bar => bar.label), ['R1', 'R2', 'R3', 'R4']);
  assert.equal(JSON.stringify(model), before);
  assert.doesNotMatch(JSON.stringify(rs), /membershipReview|startEvidence|identityReview|nonScoringPeople|invited/);
  assert.throws(() => P.home(model, 'unsupported'), /Unsupported public display competition/);
});
test('actual multi-class standings remain role-specific and repeated cars/roles do not inflate round starts', () => {
  const { f } = fixture();
  f.data.results[2].entries[0].class = 'RS4';
  f.data.results[2].entries[6].classPos = 2;
  const model = build(f);
  const entry = model.rallyesport.results[1].entries[0];
  model.rallyesport.results[1].entries.push({ ...entry, car: 'extra-car' });
  model.rallyesport.results[1].entries.push({ ...entry, car: 'role-switch',
    driverId: 'synthetic-driver-2', driver: 'Synthetic driver 2',
    codriverId: 'synthetic-driver-1', codriver: 'Synthetic driver 1', codriverKnown: true });
  const home = P.rsHome(freeze(model));
  const driver = home.drivers.find(row => row.id === 'synthetic-driver-1');
  assert.deepEqual(driver.classes, ['RS2', 'RS4']);
  assert.equal(driver.starts, 4);
  assert.equal(P.rsRoundsStarted(model, driver.id, 'codriver'), 1, 'another role does not change driver starts');
  assert.equal(driver.points, 60, 'public snapshot remains authoritative, not re-scored from duplicate source rows');
  assert.equal(home.classes.find(cls => cls.id === 'RS4').rows.find(row => row.id === driver.id).points, 15);
});
test('calendar-only NR/RS use the same four stat slots and honest unavailable results', () => {
  const f = F.revisedRallyeSport(), season = F.copy(f.season);
  season.rallyesport.results = [];
  const model = E.buildSeason({ season, rounds: {}, people: f.people });
  for (const mode of ['nr', 'rs']) {
    const home = P.home(model, mode), html = C.home(home, '<div>Calendar boundary</div>').html;
    assert.equal(home.counts.rounds, 0);
    assert.equal(home.counts.drivers, null);
    assert.equal(home.counts.stages, null);
    assert.equal((html.match(/class="hero-stat"/g) || []).length, 4);
    assert.match(html, /No results yet/);
    assert.doesNotMatch(html, /Championship leaders/);
    assert.match(html, /<b>—<\/b><span>Drivers scored<\/span>/);
    assert.match(html, /<b>—<\/b><span>Recorded special stages<\/span>/);
  }
});
test('missing or incompatible published RS snapshot does not recover points from source entries', () => {
  const { f } = fixture(), projected = AI.projectPublic(f.season, f.people);
  delete projected.rallyesport.scoring;
  const model = E.buildSeason({ season: projected, rounds: {}, people: f.people, publicProjection: true });
  const home = P.rsHome(model), html = C.home(home, '').html;
  assert.equal(home.scoring.available, false);
  assert.equal(home.counts.drivers, null);
  assert.deepEqual(home.drivers, []);
  assert.match(html, /Points unavailable/);
  assert.match(html, /Driver leader unavailable/);
  assert.match(html, /Co-driver leader: unavailable/);
});
test('one Home renderer has identical markup and wording for identical display facts regardless of competition identity', () => {
  const { f, raw } = fixture(), model = build(f, { R1: raw });
  const home = P.nrHome(model);
  const other = F.copy(home);
  other.competition.id = 'synthetic-third-context';
  other.competition.name = 'Another synthetic competition';
  const first = C.home(home, '<div>Shared calendar boundary</div>');
  const second = C.home(other, '<div>Shared calendar boundary</div>');
  assert.equal(second.html.replace(other.competition.name, home.competition.name), first.html,
    'the presentation has no competition-specific composition branch');
  for (const adapted of [home, P.rsHome(model)]) {
    const html = C.home(adapted, '').html;
    for (const wording of ['Drivers</h3>', 'Co-drivers</h3>', 'Class leaders · drivers', 'Full standings →', 'Full calendar →',
      'Championship standings', 'Scoring notes', 'Table →', 'Rounds with results'])
      assert.ok(html.includes(wording), wording);
    assert.match(html, /rounds? started/);
    assert.doesNotMatch(html, /Full RS|RS tables|RS class leaders/);
  }
});
test('Home marks only explicit NR ineligibility and places one footnote after the leader cards', () => {
  const season = F.season(2026), base = F.payload('results', 2026).rounds[0].entries[0];
  season.minStarts = 2;
  season.rounds.push({ ...season.rounds[0], id: 'R2', n: 2 });
  const rows = [1, 2, 3].map(n => ({ ...base, car: String(n), driver: 'Driver ' + n, codriver: 'Co-driver ' + n,
    class: 'OPEN', status: 'classified', pos: n, total: '00:0' + n, times: ['00:0' + n], stagePos: [n] }));
  const r1 = { id: 'R1', status: 'Final classification', stages: ['SS1'], entries: rows };
  const r2 = { ...F.copy(r1), entries: rows.map((row, i) => i === 0 ?
    { ...row, status: 'DNS', pos: null, total: null, times: [null], stagePos: [null] } : { ...row }) };
  const model = E.buildSeason({ season, rounds: { R1: r1, R2: r2 }, people: { people: [] } });
  const home = P.nrHome(model), excluded = home.drivers.find(row => row.name === 'Driver 1');
  assert.equal(excluded.ineligible, true, 'the adapter uses the explicit minimum-start result');
  assert.equal(home.drivers.find(row => row.name === 'Driver 2').ineligible, false);
  assert.equal(home.ineligibleNote, '* Fewer than five recorded starts.');
  const html = C.home(home, '').html;
  assert.equal((html.match(/id="home-eligibility-note"/g) || []).length, 1);
  assert.ok(html.indexOf('id="home-eligibility-note"') > html.indexOf('class="home-classes"'),
    'one explanation follows the driver, co-driver and class leader cards');
  assert.match(html, /<a href="#\/2026\/person\/driver-1\?competition=nr" aria-describedby="home-eligibility-note">Driver 1<\/a><span class="eligibility-mark" aria-hidden="true">\*<\/span>/);
  assert.match(html, /<a href="#\/2026\/person\/driver-2\?competition=nr">Driver 2<\/a>(?!<span class="eligibility-mark")/);
  assert.doesNotMatch(html, /Eligible|Minimum starts not met<\/div>/,
    'qualification wording is not repeated in each row or presented as a positive eligibility claim');

  const eligible = P.nrHome(E.buildSeason({ season: { ...season, minStarts: 0 },
    rounds: { R1: r1, R2: r2 }, people: { people: [] } }));
  assert.equal(eligible.ineligibleNote, '');
  assert.doesNotMatch(C.home(eligible, '').html, /home-eligibility-note|class="eligibility-mark"/);

  const tieBase = model.standings.drivers[1];
  model.standings.drivers = Array.from({ length: 6 }, (_, index) => ({ ...tieBase,
    id: 'tie-driver-' + index, name: 'Tie Driver ' + (index + 1), rank: 1, total: 42, eligible: index < 5 }));
  const tied = P.nrHome(model), tiedHtml = C.home(tied, '').html;
  assert.equal(tied.ineligibleNote, '* Fewer than five recorded starts.',
    'the footnote accounts for every tied featured leader, even beyond the five-row list cap');
  assert.match(tiedHtml, /Tie Driver 6<\/a><span class="eligibility-mark" aria-hidden="true">\*<\/span>/);
});
test('Home ties and both leader roles mark only explicitly ineligible names accessibly', () => {
  const { f } = fixture(), home = P.rsHome(build(f));
  const tie = (row, name, ineligible) => ({ ...row, name, rank: 1, ineligible });
  home.drivers = [tie(home.drivers[0], 'Tied Driver A', true), tie(home.drivers[1], 'Tied Driver B', true)];
  home.codrivers = [tie(home.codrivers[0], 'Tied Co-driver', true), tie(home.codrivers[1], 'Unknown Co-driver', false)];
  home.classes = [{ ...home.classes[0], rows: home.drivers }];
  home.ineligibleNote = '* RS0 · Non-Scoring; no championship points or rank.';
  const html = C.home(home, '').html, champ = C.champCard(home);
  for (const name of ['Tied Driver A', 'Tied Driver B', 'Tied Co-driver'])
    assert.match(champ, new RegExp('<a href="[^"]+" aria-describedby="home-eligibility-note">' + name +
      '<\\/a><span class="eligibility-mark" aria-hidden="true">\\*<\\/span>'));
  assert.match(champ, /Unknown Co-driver<\/a>(?!<span class="eligibility-mark")/,
    'unknown eligibility is not implied by the mark');
  assert.equal((html.match(/id="home-eligibility-note"/g) || []).length, 1);
  assert.equal((html.match(/Tied Driver A<\/a><span class="eligibility-mark"/g) || []).length, 3,
    'a tied leader receives the same compact cue in the featured card, list, and class card');
  assert.doesNotMatch(html, /Eligible|Scoring status unavailable|Minimum starts not met<\/div>/);
});
test('RS Home leaves missing eligibility unlabelled and does not infer a positive state', () => {
  const { f } = fixture(), model = build(f), tables = model.rallyesport.scoring.status === 'ready' ?
    model.rallyesport.scoring.standings : model.rallyesport.scoring.provisionalStandings;
  const source = tables.overallDrivers.find(row => row.rank != null);
  assert.ok(source);
  delete source.eligibilityStatus;
  const home = P.rsHome(model), row = home.drivers.find(candidate => candidate.id === source.id);
  assert.ok(row);
  assert.equal(row.ineligible, false, 'missing eligibility metadata is not an ineligible finding');
  assert.equal(home.ineligibleNote, '');
  const html = C.home(home, '').html;
  assert.doesNotMatch(html, /Eligible|Scoring status unavailable|home-eligibility-note|class="eligibility-mark"/,
    'unknown eligibility gets neither repeated text nor a false positive/negative marker');
});
test('joint leaders, absent co-drivers, missing source history and true zero points have explicit shared states', () => {
  const { f } = fixture(), model = build(f), home = P.rsHome(model);
  assert.match(C.champCard(home), /Driver leaders · provisional/);
  assert.doesNotMatch(C.champCard(home), /minibars|clear of/);
  home.drivers = [{ ...home.drivers[0], starts: null, points: 0 }];
  home.codrivers = [];
  assert.match(C.champCard(home), /0 points/);
  assert.match(C.champCard(home), /Rounds started unavailable/);
  assert.match(C.champCard(home), /Lead unavailable/);
  assert.match(C.champCard(home), /Co-driver leader: unavailable/);
  home.drivers.push({ ...home.drivers[0], rank: 2, points: 15 });
  home.drivers[0].points = null;
  assert.match(C.champCard(home), /Lead unavailable/);
  assert.doesNotMatch(C.champCard(home), /clear of/);
});
test('shared components escape source text, preserve scoped profile/table links and label chart gaps accessibly', () => {
  const { f, raw } = fixture(), home = P.nrHome(build(f, { R1: raw }));
  home.competition.name = '<img src=x onerror=alert(1)>';
  home.drivers[0].name = 'A <script>bad()</script>';
  home.drivers[0].bars.push({ label: 'R2', points: null, status: 'No recorded start' });
  home.drivers[0].bars.push({ label: 'R3', points: 0, status: 'DNF' });
  const html = C.home(home, '').html;
  assert.doesNotMatch(html, /<script>|<img/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /aria-label="R2: unavailable · No recorded start"/);
  assert.match(html, /aria-label="R3: 0 pts · DNF"/);
  assert.match(html, /<span>0<\/span><em>R3<\/em>/, 'known DNF zero stays distinct from a missing contribution');
  assert.match(html, /#\/2026\/person\/synthetic-driver-1\?competition=nr/);
  assert.match(html, /#\/2026\/standings\/codrivers\?competition=nr/);
  assert.match(html, /#\/2026\/standings\?class=OPEN&amp;competition=nr/);
});
test('calendar adapters produce exactly the same event, row and winner markup for equivalent sporting facts', () => {
  const { f, raw } = fixture(), model = build(f, { R1: raw });
  model.classes = [{ id: 'RS2' }, { id: 'RS4' }];
  model.calendar[0].day = '';
  model.rounds[0].entries[0].cls = 'RS2';
  const event = model.rallyesport.events[1], result = model.rallyesport.results[1];
  model.rallyesport.events = [{ ...event, nrEventId: undefined, name: model.events[0].name,
    dates: model.calendar[0].date, venue: model.events[0].venue, surface: model.events[0].surface }];
  model.rallyesport.results = [{ ...result, source: model.rounds[0].source, stages: model.rounds[0].stages,
    entries: model.rounds[0].entries.map(row => ({ ...row, class: row.cls })) }];
  const nr = P.calendar(model, 'nr'), rs = P.calendar(model, 'rs');
  // Only identity/route facts differ; no presentation flags or league-specific classes.
  rs.events[0].badge = nr.events[0].badge;
  rs.events[0].rounds[0].href = nr.events[0].rounds[0].href;
  rs.events[0].rounds[0].classificationHref = nr.events[0].rounds[0].classificationHref;
  assert.equal(C.calendar(rs, 0), C.calendar(nr, 0));
  assert.deepEqual(C.rounds(rs, 0), C.rounds(nr, 0));
  assert.ok(C.infoEvents(rs, 0).includes(C.calendar(rs, 0)));
  assert.ok(C.home(P.rsHome(build(f)), C.calendar(rs, 0)).html.includes(C.calendar(rs, 0)));
});
test('both calendars order known dates first, retain equal-date source order, and leave undated rounds honest', () => {
  const { f } = fixture(), model = build(f);
  for (const mode of ['nr', 'rs']) {
    const source = mode === 'nr' ? model.events : model.rallyesport.events;
    const template = { ...source[0], nrEventId: undefined, startDate: undefined };
    const events = [
      { ...template, id: 'late', dates: '30–31 October 2026' },
      { ...template, id: 'unknown', dates: '' },
      { ...template, id: 'first', dates: '2026-06-06' },
      { ...template, id: 'same-date', dates: '6 June 2026' },
      { ...template, id: 'bad-date', dates: '31 February 2026' },
      { ...template, id: 'bad-month', dates: '6 Juniper 2026' },
      { ...template, id: 'bad-range', dates: '30–99 October 2026' },
      { ...template, id: 'bad-iso', dates: '2026-02-30' }
    ];
    if (mode === 'nr') model.events = events;
    else model.rallyesport.events = events;
    const display = P.calendar(freeze(F.copy(model)), mode);
    assert.deepEqual(display.events.map(row => row.id), ['first', 'same-date', 'late', 'unknown', 'bad-date', 'bad-month', 'bad-range', 'bad-iso']);
    assert.equal(display.events[3].sortDate, '');
    assert.equal(display.events[7].date, '', 'an invalid ISO date must not roll into a different month');
    assert.match(C.calendar(display, Date.parse('2026-06-06T12:00Z')), /Date to be confirmed/);
  }
});
test('explicit relationships inherit dynamic NR links and date context, never NR classifications or presumed RS days', () => {
  const { f } = fixture(), model = build(f);
  model.events[0].dates = '30–31 October 2026';
  model.events[0].links = { results: 'https://example.com/nr-results', srs: 'https://example.com/srs-first' };
  const event = model.rallyesport.events[1];
  event.nrEventId = model.events[0].id;
  event.dates = '';
  let adapted = P.calendar(model, 'rs').events.find(row => row.id === event.id);
  assert.equal(adapted.dateSource, 'Related NR event dates');
  assert.equal(adapted.date, '30–31 October 2026');
  assert.equal(adapted.rounds[0].dateIso, '', 'the NR programme does not assign an RS scoring day');
  assert.match(adapted.rounds[0].href, /rallyesport\/rs-r2-classification\/graph/);
  assert.equal(adapted.links[0].label, 'Official NR results');
  assert.deepEqual(adapted.related, []);
  model.events[0].links.srs = 'https://example.com/srs-changed';
  let html = C.calendar(P.calendar(model, 'rs'), 0);
  assert.match(html, /srs-changed/);
  assert.doesNotMatch(html, /srs-first|\/round\//);
  delete model.events[0].links.srs;
  assert.doesNotMatch(C.calendar(P.calendar(model, 'rs'), 0), /Supplementary regs/);
  event.nrEventId = 'unmatched';
  adapted = P.calendar(model, 'rs').events.find(row => row.id === event.id);
  assert.equal(adapted.date, '');
  assert.deepEqual(adapted.related, []);
  delete event.nrEventId;
  event.dates = 'July 2026';
  adapted = P.calendar(model, 'rs').events.find(row => row.id === event.id);
  assert.equal(adapted.date, 'July 2026');
  assert.equal(adapted.sortDate, '', 'a month alone does not invent a day');
});
test('linked RS vehicles use exact printed crew identities and shared NR result/entry sources across surfaces', () => {
  const { f, raw } = fixture();
  const model = build(f, { R1: raw }), result = model.rallyesport.results[1], entry = result.entries[0];
  const event = model.rallyesport.events.find(event => event.id === result.eventId);
  event.nrEventId = model.events[0].id;
  result.nrRoundId = 'R1';
  entry.vehicle = '';
  const nr = model.rounds[0].entries[0];
  Object.assign(nr, { car: String(entry.car), driverId: entry.driverId, codriverId: entry.codriverId,
    vehicle: 'Synthetic linked rally car', champDriverId: 'unrelated-credit', champCodriverId: 'other-credit' });
  function vehicles() {
    const graph = P.resultGraph(model, 'rs', result.id);
    const classification = P.result(model, 'rs', result.id, 'classification');
    const directory = P.directory(model, 'rs');
    const values = [graph.entries.find(row => row.car === String(entry.car)).vehicle,
      classification.rows.find(row => row.car === String(entry.car)).vehicle];
    for (const role of ['driver', 'codriver']) {
      const person = directory.rows.find(row => row.id === entry[role + 'Id']);
      values.push(person.apps.find(app => app.eventId === event.id && app.role === role && app.car === String(entry.car)).vehicle);
      const profile = P.profile([model], 'rs', entry[role + 'Id']);
      values.push(profile.seasons[0].row.apps.find(app => app.eventId === event.id && app.role === role && app.car === String(entry.car)).vehicle);
    }
    return values;
  }
  const before = JSON.stringify(model), scoring = JSON.stringify(model.rallyesport.scoring);
  assert.ok(vehicles().every(vehicle => vehicle === 'Synthetic linked rally car'));
  assert.match(C.resultClassification(P.result(model, 'rs', result.id, 'classification')), /Synthetic linked rally car/);
  assert.equal(JSON.stringify(model), before, 'display never edits source records or scoring');
  entry.vehicle = 'RS-owned vehicle';
  nr.vehicle = 'Conflicting NR vehicle';
  assert.ok(vehicles().every(vehicle => vehicle === 'RS-owned vehicle'));
  entry.vehicle = '   ';
  nr.vehicle = '';
  model.entryLists = [{ eventId: event.nrEventId, entries: [{
    car: String(entry.car), driverId: entry.driverId, codriverId: entry.codriverId,
    driverKnown: true, codriverKnown: true,
    roundIds: ['R1'], vehicle: 'Synthetic entry-list car'
  }] }];
  assert.ok(vehicles().every(vehicle => vehicle === 'Synthetic entry-list car'));
  const listEntry = model.entryLists[0].entries[0];
  nr.vehicle = 'Synthetic Entry-List Car';
  assert.ok(vehicles().every(vehicle => vehicle === 'Synthetic Entry-List Car'), 'case-only variations keep the NR classification text');
  nr.vehicle = 'Conflicting result car';
  assert.ok(vehicles().every(vehicle => vehicle === ''));
  nr.vehicle = '';
  model.entryLists[0].entries.push({ ...listEntry });
  assert.ok(vehicles().every(vehicle => vehicle === ''), 'duplicate matching rows are ambiguous');
  model.entryLists[0].entries.pop();
  listEntry.codriverId = 'different-person';
  assert.ok(vehicles().every(vehicle => vehicle === ''), 'number-only matches do not establish the crew');
  listEntry.codriverId = entry.codriverId;
  nr.driverKnown = false;
  assert.ok(vehicles().every(vehicle => vehicle === ''), 'unresolved NR names cannot match a known RS ID by slug collision');
  nr.driverKnown = true;
  entry.driverKnown = false;
  assert.equal(P.resultGraph(model, 'rs', result.id).entries.find(row => row.car === String(entry.car)).vehicle,
    '', 'unresolved identities are not guessed');
  entry.driverKnown = true;
  listEntry.roundIds = ['another-day'];
  assert.ok(vehicles().every(vehicle => vehicle === ''), 'explicit day restrictions are respected');
  listEntry.roundIds = ['R1'];
  event.nrEventId = 'unrelated-event';
  assert.ok(vehicles().every(vehicle => vehicle === ''), 'contradictory event and round links block inheritance');
  delete event.nrEventId;
  assert.ok(vehicles().every(vehicle => vehicle === 'Synthetic entry-list car'), 'exact round link also identifies the event');
  delete result.nrRoundId;
  assert.ok(vehicles().every(vehicle => vehicle === ''), 'no relationship means no inheritance');
  event.nrEventId = model.events[0].id;
  assert.ok(vehicles().every(vehicle => vehicle === 'Synthetic entry-list car'), 'event-only links use matching published crew data');
  model.events.push({ ...model.events[0] });
  assert.ok(vehicles().every(vehicle => vehicle === ''), 'duplicate parent events are ambiguous');
  model.events.pop();
  assert.equal(JSON.stringify(model.rallyesport.scoring), scoring);
});
test('RS classification separates its recorded-time count from an exact linked NR source count', () => {
  const { f, raw } = fixture(), model = build(f, { R1: raw });
  const result = model.rallyesport.results[1], event = model.rallyesport.events.find(row => row.id === result.eventId);
  const entry = result.entries[0], nrRound = model.rounds.find(round => round.id === 'R1');
  const nrEntry = nrRound.entries.find(row => row.car === String(entry.car));
  event.nrEventId = model.events[0].id;
  result.nrRoundId = 'R1';
  result.stages = ['SS6', 'SS7', 'SS8', 'SS9'].map(label => ({ id: label.toLowerCase(), label, nrStage: label }));
  entry.times = ['01:00.0', null, '01:02.0', null];
  nrEntry.driverId = entry.driverId;
  nrEntry.codriverId = entry.codriverId;
  nrEntry.driverKnown = true;
  nrEntry.codriverKnown = true;
  nrEntry.stagesCompleted = 8;
  const dnf = result.entries[7];
  dnf.status = 'DNF';
  dnf.times = ['01:10.0', null, null, null];
  const dns = result.entries[9];
  dns.status = 'DNS';
  dns.times = [null, null, null, null];
  const before = JSON.stringify({ result, rounds: model.rounds, scoring: model.rallyesport.scoring });
  const display = P.result(model, 'rs', result.id, 'classification');
  const row = car => display.rows.find(candidate => candidate.car === String(car));
  assert.equal(display.mode, 'rs');
  assert.equal(row(entry.car).stages, 2, 'RS count is valid observed times within the four RS stages');
  assert.equal(row(entry.car).linkedNrStages, 8, 'NR count remains the explicit source value, not its time-array count');
  assert.equal(row(dnf.car).stages, 1, 'a DNF retains its recorded-time count');
  assert.equal(row(dns.car).stages, 0, 'a DNS with no recorded times displays zero, without inferring a start');
  const html = C.resultClassification(display);
  assert.match(html, /RS: 2[\s\S]*NR: 8/);
  assert.match(html, /not proof of starts or completions/);
  assert.match(html, /NR is the broader source-printed count.*both crew profiles match one linked NR row exactly/);
  assert.equal(JSON.stringify({ result, rounds: model.rounds, scoring: model.rallyesport.scoring }), before,
    'the display adds no source or scoring mutations');

  entry.driverKnown = false;
  assert.equal(P.result(model, 'rs', result.id, 'classification').rows.find(candidate =>
    candidate.car === String(entry.car)).driver.id, null,
    'an unresolved name never exposes its synthesized slug as a verified private-number join ID');
  entry.driverKnown = true;
  entry.driverAmbiguous = true;
  assert.equal(P.result(model, 'rs', result.id, 'classification').rows.find(candidate =>
    candidate.car === String(entry.car)).linkedNrStages, null, 'ambiguous RS identities never link to an NR count');
  entry.driverAmbiguous = false;
  nrEntry.codriverAmbiguous = true;
  assert.equal(P.result(model, 'rs', result.id, 'classification').rows.find(candidate =>
    candidate.car === String(entry.car)).linkedNrStages, null, 'ambiguous NR identities never supply a count');
  nrEntry.codriverAmbiguous = false;
  nrEntry.driverId = 'different-profile';
  assert.equal(P.result(model, 'rs', result.id, 'classification').rows.find(candidate =>
    candidate.car === String(entry.car)).linkedNrStages, null, 'car number alone never links a crew count');
  nrEntry.driverId = entry.driverId;
  const savedCodriver = { codriver: entry.codriver, codriverId: entry.codriverId, codriverKnown: entry.codriverKnown };
  entry.codriver = '';
  entry.codriverId = '';
  entry.codriverKnown = false;
  assert.equal(P.result(model, 'rs', result.id, 'classification').rows.find(candidate =>
    candidate.car === String(entry.car)).linkedNrStages, null, 'both crew identities are required');
  Object.assign(entry, savedCodriver);
  nrRound.entries.push({ ...nrEntry });
  assert.equal(P.result(model, 'rs', result.id, 'classification').rows.find(candidate =>
    candidate.car === String(entry.car)).linkedNrStages, null, 'duplicate linked source rows are ambiguous');
  nrRound.entries.pop();
  delete result.nrRoundId;
  assert.equal(P.result(model, 'rs', result.id, 'classification').rows.find(candidate =>
    candidate.car === String(entry.car)).linkedNrStages, null, 'an event association alone does not choose an NR round');
  result.nrRoundId = 'R1';
  entry.times = ['01:00.0', 'not a time', null, null];
  assert.equal(P.result(model, 'rs', result.id, 'classification').rows.find(candidate =>
    candidate.car === String(entry.car)).stages, null, 'malformed time values leave the RS count unavailable');
});
test('shared RS event resources replace empty messages, preserve own link preference and deduplicate targets', () => {
  const { f } = fixture(), model = build(f), event = model.rallyesport.events[1];
  event.nrEventId = model.events[0].id;
  model.events[0].links = { results: 'https://example.com/nr-results', entryList: 'https://example.com/entries',
    srs: 'https://example.com/regs', noticeboard: 'https://example.com/board' };
  event.links = { srs: 'https://example.com/rs-regs', spectatorGuide: 'https://example.com/board' };
  const adapted = P.calendar(model, 'rs').events.find(row => row.id === event.id);
  assert.deepEqual(adapted.links.map(link => link.url), ['https://example.com/rs-regs',
    'https://example.com/board', 'https://example.com/nr-results', 'https://example.com/entries']);
  const html = C.calendar({ ...P.calendar(model, 'rs'), events: [adapted] }, 0);
  assert.doesNotMatch(html, /Event entries unavailable|No event links published|Related NR event links/);
  assert.match(html, /Official NR results/);
  event.links.results = 'https://example.com/rs-results';
  const ownResults = P.calendar(model, 'rs').events.find(row => row.id === event.id).links;
  assert.ok(ownResults.some(link => link.url === event.links.results && link.label === 'Official results'));
  assert.ok(!ownResults.some(link => link.url === model.events[0].links.results), 'RS-owned result links take precedence');
  event.nrEventId = 'absent';
  event.links = {};
  const missing = P.calendar(model, 'rs').events.find(row => row.id === event.id);
  const absentHtml = C.calendar({ ...P.calendar(model, 'rs'), events: [missing] }, 0);
  assert.match(absentHtml, /Event entries unavailable/);
  assert.match(absentHtml, /No event links published/);
});
test('RS location uses only explicit unambiguous NR event or round links, preserving own values', () => {
  const { f } = fixture(), model = build(f);
  model.raw = F.copy(f.season);
  const event = model.rallyesport.events[1], result = model.rallyesport.results[1];
  const nr = model.events[0], nrRound = model.raw.rounds[0];
  nr.venue = 'Synthetic NR venue'; nr.surface = 'Gravel';
  event.nrEventId = nr.id; result.nrRoundId = nrRound.id;
  const before = JSON.stringify(model);
  function location() {
    const calendar = P.calendar(model, 'rs').events.find(row => row.id === event.id);
    const detail = P.result(model, 'rs', result.id, 'classification');
    assert.deepEqual([calendar.venue, calendar.surface, calendar.venueSource, calendar.surfaceSource],
      [detail.venue, detail.surface, detail.venueSource, detail.surfaceSource]);
    return calendar;
  }
  let loc = location();
  assert.deepEqual([loc.venue, loc.surface, loc.venueSource, loc.surfaceSource],
    ['Synthetic NR venue', 'Gravel', 'Related NR event', 'Related NR event']);
  assert.match(C.calendar(P.calendar(model, 'rs'), 0), /Synthetic NR venue.*Related NR event/);
  assert.match(C.resultShell(P.result(model, 'rs', result.id, 'classification'), '').html, /Gravel.*Related NR event/);
  assert.equal(JSON.stringify(model), before, 'display fallback does not mutate the season or scoring');
  event.venue = 'Synthetic RS venue'; event.surface = 'Tarmac';
  loc = location();
  assert.deepEqual([loc.venue, loc.surface, loc.venueSource, loc.surfaceSource],
    ['Synthetic RS venue', 'Tarmac', 'event', 'event']);
  delete event.surface;
  loc = location();
  assert.deepEqual([loc.venue, loc.surface, loc.venueSource, loc.surfaceSource],
    ['Synthetic RS venue', 'Gravel', 'event', 'Related NR event'], 'fields use independent precedence');
  delete event.venue; delete event.surface; delete event.nrEventId;
  assert.equal(location().venue, 'Synthetic NR venue', 'explicit NR round resolves its owning event');
  result.nrRoundId = 'unknown-round';
  assert.equal(location().venue, '');
  delete result.nrRoundId;
  event.name = nr.name; event.dates = nr.dates;
  assert.equal(location().venue, '', 'matching names or dates do not create a relationship');
  event.nrEventId = 'unknown-event';
  assert.equal(location().surface, '');
  event.nrEventId = nr.id;
  result.nrRoundId = 'different-event-round';
  model.calendar.push({ id: 'different-event-round', eventId: 'other-event' });
  assert.equal(location().venue, '', 'conflicting explicit event and round links fail closed');
  delete result.nrRoundId;
  nrRound.surface = 'Tarmac';
  loc = location();
  assert.equal(loc.surface, '', 'conflicting day-specific surface is not silently selected');
  assert.equal(loc.venue, 'Synthetic NR venue', 'a conflict in one field does not hide the other');
  result.nrRoundId = nrRound.id;
  delete nr.surface;
  loc = location();
  assert.equal(loc.surface, 'Tarmac');
  assert.equal(loc.surfaceSource, 'Related NR round', 'an exact linked round may supply its own value');
  nrRound.surface = 42;
  assert.equal(location().surface, '', 'malformed day-specific metadata is not inferred');
  nrRound.surface = 'Gravel';
  nr.surface = 'Gravel';
  const future = { ...event, id: 'synthetic-future' };
  model.rallyesport.events.push(future);
  assert.equal(P.calendar(model, 'rs').events.find(row => row.id === future.id).surface, 'Gravel',
    'a linked event can supply location before any RS classification exists');
  model.rallyesport.results.push({ ...result, id: 'duplicate-result' });
  assert.equal(location().venue, '', 'multiple RS classifications cannot select a round implicitly');
  model.rallyesport.results.pop();
  model.events.push({ ...nr });
  assert.equal(location().venue, '', 'duplicate NR event identities remain ambiguous');
});
test('NR multi-day parents, RS launch and combined mapping keep distinct source children and safe links', () => {
  const { f } = fixture(), model = build(f);
  model.calendar.push({ ...model.calendar[0], id: 'R2', n: 2, date: '', day: 'Day 2' });
  model.rallyesport.events[1].nrEventId = model.events[0].id;
  model.rallyesport.events[3].nrEventId = model.rallyesport.events[2].id;
  model.events[0].links = { srs: 'javascript:alert(1)' };
  const nr = P.calendar(model, 'nr'), rs = P.calendar(model, 'rs'), combined = P.calendar(freeze(model), 'all');
  assert.equal(nr.events[0].rounds.length, 2);
  assert.equal(nr.events[0].rounds[1].published, false);
  assert.equal(nr.events[0].rounds[1].date, '');
  assert.equal(combined.events.find(row => row.badge === 'NR + RS').rounds.length, 3);
  assert.equal(combined.events.length, nr.events.length + rs.events.length - 1);
  const launch = rs.events.find(row => row.id === 'rs-r1');
  assert.equal(launch.rounds[0].label, 'Launch event');
  assert.match(C.eventCard(launch, 0), /Non-scoring event · not a championship round/);
  assert.doesNotMatch(C.calendar(nr, 0), /javascript:/);
  assert.doesNotMatch(C.calendar(rs, 0), /\/round\//);
  assert.equal(C.calendar({ year: 2026, events: [], classes: [] }, 0),
    '<div class="card empty">No events have been added to the 2026 calendar yet.</div>');
});
test('source winners respect mappings, ties, actual positions, pending finality and upcoming results without reading points', () => {
  const { f } = fixture(), model = build(f), result = model.rallyesport.results[1];
  result.classMappings = { SOURCE: 'RS4' };
  result.entries[0].class = 'SOURCE';
  result.entries[0].classPos = 1;
  result.entries[6].classPos = 2;
  function round() { return P.calendar(model, 'rs').events.find(row => row.id === result.eventId).rounds[0]; }
  assert.match(C.roundRow(round(), 0), /1 stage ·/);
  assert.equal(round().classWinners.RS4.driver, result.entries[0].driver);
  result.entries[6].classPos = 1;
  assert.equal(round().classWinners.RS4, null, 'ambiguous printed class positions do not select an arbitrary winner');
  result.entries[6].classPos = 2;
  result.entries[1].pos = 1;
  assert.equal(round().winner, null, 'ambiguous first position is not arbitrarily selected');
  result.entries[1].pos = 2;
  result.entries[0].status = 'DNS';
  assert.equal(round().winner, null, 'DNS is not the event winner');
  result.entries[0].status = 'classified';
  result.notes = ['Results are final pending post-event technical checks'];
  assert.equal(round().winner, null);
  assert.equal(round().state, 'Pending technical checks');
  result.notes = [];
  const finalRound = round();
  result.status = 'Provisional classification';
  model.rallyesport.scoring.results = [];
  assert.deepEqual(round(), { ...finalRound, state: 'Provisional classification' });
  assert.match(C.roundRow(round(), 0), /Provisional classification/);
  model.rallyesport.results = model.rallyesport.results.filter(row => row.eventId !== 'rs-r5');
  const future = P.calendar(model, 'rs').events.find(row => row.id === 'rs-r5').rounds[0];
  assert.equal(future.winner, null);
  assert.equal(future.stages, null);
  assert.equal(future.classificationHref, '#/2026/rallyesport-event/rs-r5/classification?competition=rs');
  assert.equal(future.state, 'Not published');
  const { raw } = fixture(), nrModel = build(f, { R1: raw });
  const nrFinal = P.calendar(nrModel, 'nr').events[0].rounds[0];
  assert.ok(nrFinal.winner);
  nrModel.rounds[0].provisional = true;
  assert.deepEqual(P.calendar(nrModel, 'nr').events[0].rounds[0], { ...nrFinal, state: 'Provisional classification' });
  nrModel.rounds[0].provisional = false;
  nrModel.rounds[0].finalityUnclear = true;
  assert.equal(P.calendar(nrModel, 'nr').events[0].rounds[0].winner, null);
});
