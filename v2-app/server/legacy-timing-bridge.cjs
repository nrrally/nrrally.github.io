'use strict';

// Offline review only. The existing admin remains responsible for staging and publishing.
const E = require('../../assets/engine.js');
const AI = require('../../assets/ai-import.js');
const MI = require('../../assets/membership-identifiers.js');
const { importSportsBaseline } = require('./legacy-import.cjs');
const { applyCommand, checkState, competition } = require('./commands.cjs');
const { calculateProgramme } = require('./calculate.cjs');
const { effectiveScope } = require('./linked-rounds.cjs');
const { parseDuration, formatDuration, parsePoints } = require('./math.cjs');

const clone = value => JSON.parse(JSON.stringify(value));
const fail = message => { throw new Error(message); };
const requireValue = (condition, message) => { if (!condition) fail(message); };
const canonical = value => Array.isArray(value) ? value.map(canonical) :
  value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort()
    .map(key => [key, canonical(value[key])])) : value;
const same = (left, right) => JSON.stringify(canonical(clone(left))) === JSON.stringify(canonical(clone(right)));
const only = (items, predicate, message) => {
  const found = items.filter(predicate);
  requireValue(found.length === 1, message);
  return found[0];
};
const time = value => parseDuration(value == null || value === '' ? null : String(value), { signed: true });

function pointsEqual(left, right) {
  const a = parsePoints(left == null ? null : String(left), { derived: true });
  const b = parsePoints(right == null ? null : String(right), { derived: true });
  return a === null || b === null ? a === b : a.num * b.den === b.num * a.den;
}

function context(state, docs, programmeId) {
  const programme = only(state.programmes, item => item.id === programmeId, 'The v2 round is missing or ambiguous.');
  const season = only(state.seasons, item => item.id === programme.seasonId, 'The v2 season is missing or ambiguous.');
  const mode = competition(season.league);
  requireValue(mode && /^\d{4}$/.test(season.year) && Number(season.year) >= 2026,
    'Only an imported NR or RS classification can be reviewed.');
  const sourceId = programme.sourceEvidence && programme.sourceEvidence.sourceId;
  requireValue(typeof sourceId === 'string' && sourceId, 'The original classification identifier is missing.');
  const seasonPath = `data/seasons/${season.year}/season.json`;
  const seasonDoc = docs[seasonPath];
  requireValue(seasonDoc && docs['data/people.json'], 'The complete legacy working documents are required.');
  const roundPath = `data/seasons/${season.year}/rounds/${sourceId}.json`;
  const raw = mode === 'NR' ? docs[roundPath] :
    only(seasonDoc.rallyesport.results, item => item.id === sourceId, 'The RS working classification is missing or ambiguous.');
  requireValue(raw && Array.isArray(raw.entries) && Array.isArray(raw.stages), 'The working classification is incomplete.');
  return { programme, season, mode, sourceId, seasonDoc, seasonPath, roundPath, raw };
}

function projectedWorking(docs, year) {
  const season = docs[`data/seasons/${year}/season.json`];
  const people = docs['data/people.json'];
  requireValue(season && String(season.year) === String(year) && people && Array.isArray(season.rounds),
    'The complete selected-season working documents are required.');
  const rounds = {};
  for (const round of season.rounds.filter(item => item.results)) {
    const raw = docs[`data/seasons/${year}/rounds/${round.id}.json`];
    requireValue(raw, 'A published NR round is missing from the working documents.');
    rounds[round.id] = AI.projectPublic(raw, people);
  }
  return { season: AI.projectPublic(season, people), rounds, people: MI.publicPeople(people) };
}

function createTimingBaseline(documents, revision, year = 2026) {
  requireValue(Number.isSafeInteger(revision) && revision >= 0, 'A current working revision is required.');
  requireValue(Number.isInteger(year) && year >= 2026 && year <= 9999, 'A supported season year is required.');
  const projected = projectedWorking(documents, year);
  const rs = documents[`data/seasons/${year}/season.json`].rallyesport;
  const events = rs === undefined && year > 2026 ? [] : rs?.events;
  requireValue(Array.isArray(events), 'The complete selected-season RS events are required.');
  return {
    format: 'nrrally-v2-private-sports-baseline', version: 1, revision,
    readTime: new Date().toISOString(), sourceSha256: E.sha256Text(JSON.stringify(projected)),
    publicPeople: projected.people,
    reviewedEventMultipliers: events.map(event => ({ id: event.id,
      doublePoints: typeof event.doublePoints === 'boolean' ? event.doublePoints : null })),
    [year === 2026 ? 'publicSeason2026' : 'publicSeasonFuture']: { season: projected.season, rounds: projected.rounds }
  };
}

function archiveYear(archive) {
  const source = archive.publicSeasonFuture || archive.publicSeason2026;
  const year = Number(source?.season?.year);
  requireValue(Number.isInteger(year) && year >= 2026 && year <= 9999, 'The imported season year is invalid.');
  return year;
}

function stageKey(run) {
  return run.sourceEvidence?.originalStageId || run.label;
}

function adjustmentIdentity(state, docs, programmeId, entry) {
  const c = context(state, docs, programmeId);
  const raw = only(c.raw.entries, item => String(item.car) === String(entry.car),
    'The adjustment crew is missing or ambiguous.');
  const sourceStages = c.mode === 'NR' ? c.raw.timingSource?.stages || c.raw.stages :
    c.raw.timingCalculation?.sourceStages || c.raw.stages;
  const sourceEntries = c.mode === 'NR' ? c.raw.timingSource?.entries || c.raw.entries :
    c.raw.timingCalculation?.sourceEntries || c.raw.entries;
  const originals = sourceEntries.filter(item => String(item.car) === String(entry.car));
  const additions = (c.mode === 'RS' ? c.raw.timingCalculation?.addedEntries || [] :
    c.raw.timingSource?.addedEntries || []).filter(item => item.car === String(entry.car));
  requireValue(originals.length === 1 && !additions.length ||
    !originals.length && additions.length === 1,
    'The original adjustment crew is missing or ambiguous.');
  const original = originals[0];
  const extraStages = c.mode === 'RS' && c.raw.timingCalculation?.version >= 4 &&
    c.raw.timingCalculation.addedStageObservations ?
    c.raw.timingCalculation.addedStageObservations.map(stage => ({ stageId: stage.stageId,
      observation: stage.values.find(value => value.car === String(entry.car)) || null })) : null;
  const sourceFingerprint = E.sha256Text(JSON.stringify(original ? { stages: sourceStages,
    car: String(original.car), status: original.status || 'classified', className: original.class || '',
    times: original.times, penalty: (c.mode === 'NR' ? original.pen : original.penalty) ?? null,
    ...(extraStages ? { extraStages } : {}) } :
    c.mode === 'RS' && additions[0].stages ? { origin: 'independent-rs-crew', entry: additions[0],
      ...(extraStages ? { extraStages } : {}) } :
    c.mode === 'RS' ? { origin: 'reviewed-linked-crew', car: additions[0].car, nrCar: additions[0].nrCar,
      ...(extraStages ? { extraStages } : {}) } :
      { origin: 'reviewed-nr-crew', entry: additions[0] }));
  return { year: Number(c.season.year), mode: c.mode.toLowerCase(), resultId: c.sourceId,
    car: String(raw.car), driver: String(raw.driver || ''), codriver: String(raw.codriver || ''),
    stages: c.programme.runs.map(stageKey), sourceFingerprint,
    aggregate: (c.mode === 'NR' ? raw.pen : raw.penalty) ?? null };
}

function restoreAdjustments(state, docs, year) {
  const preparation = docs[AI.preparationPath], records = preparation?.adjustments || [];
  for (const archived of preparation?.adjustmentArchive || []) {
    const record = archived.record;
    if (record.year !== year) continue;
    const programme = state.programmes.find(item => item.seasonId === `season:${record.mode}:${year}` &&
      item.sourceEvidence?.sourceId === record.resultId);
    if (!programme) continue;
    if (!programme.adjustmentArchive) programme.adjustmentArchive = [];
    programme.adjustmentArchive.push(clone(archived));
  }
  for (const record of records.filter(item => item.year === year)) {
    const programme = state.programmes.find(item => item.seasonId === `season:${record.mode}:${year}` &&
      item.sourceEvidence?.sourceId === record.resultId);
    if (!programme) continue;
    const entry = state.entries.find(item => item.programmeId === programme.id && item.car === record.car);
    const identity = entry && adjustmentIdentity(state, docs, programme.id, entry);
    const runs = effectiveScope(state, programme.id).programme.runs;
    const sum = record.adjustments.filter(item => item.active).reduce((total, item) => total + time(item.value), 0n);
    const invalidStage = record.adjustments.some(item => item.active && item.scope === 'stage' &&
      !runs.some(run => stageKey(run) === item.stageKey && run.included && !run.retired && run.status === 'run'));
    if (!identity || identity.driver !== record.driver || identity.codriver !== record.codriver ||
        !same(identity.stages, record.stages) || identity.sourceFingerprint !== record.sourceFingerprint ||
        time(identity.aggregate) !== time(record.aggregate) ||
        (time(identity.aggregate) || 0n) !== sum || invalidStage) {
      if (!programme.staleAdjustments) programme.staleAdjustments = [];
      programme.staleAdjustments.push(clone(record));
      continue;
    }
    entry.penalties = record.adjustments.map(item => ({
      id: item.id, value: item.value, scope: item.scope,
      runId: item.scope === 'stage' ? only(programme.runs, run => stageKey(run) === item.stageKey,
        'A saved adjustment stage is missing or ambiguous.').id : null,
      reason: item.reason, active: item.active
    }));
  }
}

function saveAdjustments(state, docs, programmeId, entryId) {
  const entry = only(state.entries, item => item.id === entryId && item.programmeId === programmeId,
    'The adjustment crew is missing or ambiguous.');
  const identity = adjustmentIdentity(state, docs, programmeId, entry);
  const programme = only(state.programmes, item => item.id === programmeId, 'The adjustment round is missing.');
  const record = { ...identity, adjustments: entry.penalties.map(item => ({
    id: item.id, value: item.value, scope: item.scope,
    stageKey: item.scope === 'stage' ? stageKey(only(programme.runs, run => run.id === item.runId,
      'An adjustment stage is missing.')) : null,
    reason: item.reason, active: item.active
  })) };
  const prep = docs[AI.preparationPath] || { version: 1, events: [], programmes: [], entries: [] };
  const records = prep.adjustments || [];
  prep.adjustments = records.filter(item => !(item.year === record.year && item.mode === record.mode &&
    item.resultId === record.resultId && item.car === record.car));
  prep.adjustments.push(record);
  docs[AI.preparationPath] = prep;
}

function restoreSourceRuns(state, programme, sourceStages, sourceEntries, mode, independent, programmeStages = sourceStages, addedEntries = [], addedStageObservations = []) {
  const entries = state.entries.filter(entry => entry.programmeId === programme.id);
  const stageId = mode === 'NR' ? stage => stage.label : stage => stage.sourceEvidence?.originalStageId;
  const originalId = mode === 'NR' ? stage => stage : stage => stage.id;
  const oldRuns = new Map(programme.runs.map(run => [stageId(run), run]));
  const originalRows = new Map(sourceEntries.map(entry => [String(entry.car), entry]));
  const addedRows = new Map(addedEntries.map(entry => [String(entry.car), entry]));
  const stages = programmeStages.map((stage, index) => {
    const key = originalId(stage), old = oldRuns.get(key);
    const sourceIndex = sourceStages.findIndex(item => originalId(item) === key);
    return {
      old, sourceIndex,
      run: { ...(old || {}), id: `${programme.id}:run:${index + 1}`,
        label: mode === 'NR' ? stage : stage.label, included: Boolean(old),
        status: old ? 'run' : 'cancelled',
        sourceEvidence: mode === 'NR' ? { originalIndex: index } : { originalIndex: index, originalStageId: key } }
    };
  });
  requireValue(stages.filter(item => item.old).length === programme.runs.length &&
    (mode === 'NR' && addedEntries.length ? entries.length === sourceEntries.length + addedEntries.length :
      mode === 'RS' && programmeStages !== sourceStages ? entries.length >= sourceEntries.length :
      entries.length === sourceEntries.length), 'Original timing stages or crews no longer match the working classification.');
  for (const entry of entries) {
    const original = originalRows.get(String(entry.car));
    const added = addedRows.get(String(entry.car));
    requireValue((original || added || mode === 'RS' && programmeStages !== sourceStages) &&
      (!original || Array.isArray(original.times) && original.times.length === sourceStages.length),
      'Original timing observations cannot be matched to the working crews.');
    const oldCells = entry.cells, cells = {};
    stages.forEach(({ old, run, sourceIndex }) => {
      const addedIndex = added?.stages ? added.stages.findIndex(stage =>
        mode === 'NR' ? stage === run.label : stage.id === stageId(old || run)) : -1;
      const additionalStage = mode === 'RS' ? addedStageObservations.find(item => item.stageId === stageId(old || run)) : null;
      const observation = additionalStage?.values.find(item => item.car === String(entry.car));
      const sourceValue = original && sourceIndex >= 0 ? original.times[sourceIndex] :
        added && addedIndex >= 0 ? added.times[addedIndex] : observation?.time ?? null;
      const source = sourceValue == null || sourceValue === '' ? null : String(sourceValue);
      const current = old && oldCells[old.id];
      requireValue(!old || current, 'An active timing observation is missing.');
      cells[run.id] = { source, value: independent || !current ? source : current.value, corrections: [] };
    });
    entry.cells = cells;
  }
  programme.runs = stages.map(item => item.run);
}

function importWorkingTiming(archive, documents) {
  ensureSource(archive, documents, archive.revision);
  const errors = AI.validateDocuments(documents).filter(issue => issue.level === 'error');
  if (errors.length) fail(errors.map(issue => `${issue.path}: ${issue.msg}`).join('\n'));
  const state = importSportsBaseline(archive, E);
  const year = archiveYear(archive);
  const season = documents[`data/seasons/${year}/season.json`];
  for (const programme of state.programmes.filter(item => item.seasonId === `season:nr:${year}`)) {
    const sourceId = programme.sourceEvidence?.sourceId;
    const raw = documents[`data/seasons/${year}/rounds/${sourceId}.json`];
    if (raw?.timingSource) restoreSourceRuns(state, programme, raw.timingSource.stages,
      raw.timingSource.entries, 'NR', false, raw.timingSource.programmeStages || raw.timingSource.stages,
      raw.timingSource.addedEntries || []);
  }
  for (const raw of season.rallyesport?.results || []) {
    const calculation = raw.timingCalculation;
    if (!calculation || ![2, 3, 4, 5].includes(calculation.version)) continue;
    const target = only(state.programmes, item => item.seasonId === `season:rs:${year}` &&
      item.sourceEvidence?.sourceId === raw.id, 'The RS working classification is missing from the v2 view.');
    restoreSourceRuns(state, target, calculation.sourceStages, calculation.sourceEntries, 'RS',
      Boolean(calculation.linked), calculation.programmeStages || calculation.sourceStages,
      (calculation.addedEntries || []).filter(entry => entry.stages),
      calculation.addedStageObservations || []);
    if (!calculation.linked) continue;
    const master = only(state.programmes, item => item.seasonId === `season:nr:${year}` &&
      item.sourceEvidence?.sourceId === raw.nrRoundId, 'The linked NR master is missing from the v2 view.');
    const targetEntries = state.entries.filter(entry => entry.programmeId === target.id);
    const masterEntries = state.entries.filter(entry => entry.programmeId === master.id);
    target.linkedTiming = {
      masterProgrammeId: master.id,
      runs: calculation.linked.stages.map(mapping => ({
        targetRunId: only(target.runs, run => run.sourceEvidence.originalStageId === mapping.rsStageId,
          'A reviewed RS stage mapping is missing or ambiguous.').id,
        masterRunId: only(master.runs, run => run.label === mapping.nrStage,
          'A reviewed NR stage mapping is missing or ambiguous.').id
      })),
      entries: calculation.linked.entries.map(mapping => ({
        targetEntryId: only(targetEntries, entry => String(entry.car) === mapping.rsCar,
          'A reviewed RS crew mapping is missing or ambiguous.').id,
        masterEntryId: only(masterEntries, entry => String(entry.car) === mapping.nrCar,
          'A reviewed NR crew mapping is missing or ambiguous.').id
      }))
    };
    state.version = 2;
  }
  restoreAdjustments(state, documents, year);
  checkState(state);
  return state;
}

function ensureSource(archive, docs, revision) {
  requireValue(archive && archive.format === 'nrrally-v2-private-sports-baseline' &&
    archive.version === 1 && Number.isSafeInteger(revision) && revision === archive.revision,
  'The working revision does not match the imported offline baseline.');
  const selected = archive.publicSeasonFuture || archive.publicSeason2026;
  const projected = projectedWorking(docs, archiveYear(archive));
  requireValue(same(projected.season, selected.season) &&
    same(projected.rounds, selected.rounds) && same(projected.people, archive.publicPeople),
  'The working documents do not match the imported public baseline; reload and review the current data.');
}

function requireParity(state, docs, programmeId) {
  const c = context(state, docs, programmeId);
  const projected = projectedWorking(docs, Number(c.season.year));
  const model = E.buildSeason({ season: projected.season, rounds: projected.rounds,
    people: projected.people, publicProjection: true });
  const local = calculateProgramme(state, programmeId);
  const scope = effectiveScope(state, programmeId);
  const runs = scope.programme.runs.filter(run => run.included && !run.retired && run.status === 'run');
  requireValue(!c.programme.staleAdjustments?.length,
    'Saved adjustment details no longer match this classification. Review them before changing this round.');
  requireValue(runs.length === c.raw.stages.length && runs.every((run, i) => c.mode === 'NR' ?
    c.raw.stages[i] === run.label : c.raw.stages[i].id === run.sourceEvidence?.originalStageId),
  'The v2 and existing classification stages do not match.');
  requireValue(scope.entries.length === c.raw.entries.length, 'The v2 and existing classification crews do not match.');
  const nrRound = c.mode === 'NR' ? only(model.rounds, item => item.id === c.sourceId, 'The NR public result is missing.') : null;
  const rsScore = c.mode === 'RS' ? model.rallyesport.scoring.results.find(item => item.resultId === c.sourceId) : null;
  const policy = state.policies.find(item => item.id === c.programme.policyId);
  const simple = policy?.kind === 'simple-v1';
  for (const entry of scope.entries) {
    const raw = only(c.raw.entries, item => String(item.car) === String(entry.car), 'A classification car is missing or ambiguous.');
    const row = only(local.results, item => item.entryId === entry.id, 'A v2 classification row is missing or ambiguous.');
    requireValue(entry.sourceEvidence?.originalCar === String(raw.car) &&
      entry.sourceEvidence?.originalDriverLabel === String(raw.driver || '') &&
      entry.sourceEvidence?.originalCodriverLabel === String(raw.codriver || '') &&
      entry.status === (raw.status || 'classified') && Array.isArray(raw.times) && raw.times.length === runs.length &&
      runs.every((run, i) => time(entry.cells[run.id]?.value) === time(raw.times[i])),
    'The v2 and existing source rows or effective timing differ.');
    const penalties = entry.penalties.filter(item => item.active);
    requireValue(penalties.every(item => item.scope === 'event' ||
      runs.some(run => run.id === item.runId)) &&
      penalties.reduce((sum, item) => sum + time(item.value), 0n) === time((c.mode === 'NR' ? raw.pen : raw.penalty) || '0:00'),
    'The v2 and existing penalties differ or a stage adjustment needs an applicability decision.');
    if (entry.status === 'classified') {
      requireValue(time(row.total) === time(raw.total) && row.overallRank === raw.pos &&
        (c.mode === 'NR' || row.classRank === raw.classPos ||
          c.raw.source?.manualEntry === true && !c.raw.timingCalculation && raw.classPos == null),
      'The v2 and existing classification totals or positions differ.');
    }
    if (c.season.year !== '2026' && !simple) {
      requireValue(!c.programme.policyId && ['driver', 'codriver'].every(role => row.points[role].total === null),
        'Future-season points must remain held during timing review.');
    } else if (c.mode === 'NR') {
      const scored = only(nrRound.entries, item => String(item.car) === String(raw.car), 'The NR scoring row is missing or ambiguous.');
      for (const role of ['driver', 'codriver']) {
        if (!entry[role + 'Label'] || !simple && entry[role + 'CreditMode'] === 'none') continue;
        requireValue(pointsEqual(row.points[role].total, scored.points && scored.points.total),
          'The v2 and existing NR points differ; scoring needs review before integration.');
      }
    } else {
      const scored = rsScore && rsScore.entries && rsScore.entries.find(item => String(item.car) === String(raw.car));
      for (const role of ['driver', 'codriver']) {
        if (!entry[role + 'Label'] || !simple && entry[role + 'CreditMode'] === 'none') continue;
        requireValue(pointsEqual(row.points[role].total, scored && scored[role + 'Points']),
          'The v2 and existing RS points or scoring readiness differ; scoring needs review before integration.');
      }
    }
  }
}

function resultOrThrow(result) {
  if (!result.result || result.issues.length) fail(result.issues.map(issue => issue.msg).join('\n') || 'The existing engine could not calculate this change.');
  return result.result;
}

function linkedMapping(state, master, target) {
  const masterEntries = state.entries.filter(item => item.programmeId === master.id);
  const targetEntries = state.entries.filter(item => item.programmeId === target.id);
  const link = target.linkedTiming;
  requireValue(link && link.masterProgrammeId === master.id, 'The NR-to-RS link has not been reviewed.');
  return {
    stages: target.runs.map(run => {
      const mapping = only(link.runs, item => item.targetRunId === run.id, 'A linked stage mapping is missing or ambiguous.');
      const nr = only(master.runs, item => item.id === mapping.masterRunId, 'A linked NR stage is missing or ambiguous.');
      return { rsStageId: run.sourceEvidence.originalStageId, nrStage: nr.label };
    }),
    entries: targetEntries.map(entry => {
      const mapping = only(link.entries, item => item.targetEntryId === entry.id, 'A linked crew mapping is missing or ambiguous.');
      const nr = only(masterEntries, item => item.id === mapping.masterEntryId, 'A linked NR crew is missing or ambiguous.');
      return { rsCar: entry.car, nrCar: nr.car };
    })
  };
}

function applyLink(state, docs, command) {
  const master = context(state, docs, command.masterProgrammeId);
  const target = context(state, docs, command.targetProgrammeId);
  requireValue(master.mode === 'NR' && target.mode === 'RS' && !target.programme.linkedTiming,
    'Choose an independent RS classification and its NR master.');
  requireParity(state, docs, master.programme.id);
  requireParity(state, docs, target.programme.id);
  const requested = { ...target.programme, linkedTiming: {
    masterProgrammeId: master.programme.id, runs: command.runs, entries: command.entries
  } };
  const mapping = linkedMapping(state, master.programme, requested);
  const result = resultOrThrow(E.linkRallyeSportTiming(target.raw, master.raw,
    { confirmed: true, stages: mapping.stages, entries: mapping.entries }, docs['data/people.json']));
  const index = target.seasonDoc.rallyesport.results.indexOf(target.raw);
  target.seasonDoc.rallyesport.results[index] = result;
  return [target.programme.id];
}

function manualRs(result) {
  return result.source?.manualEntry === true && !result.timingCalculation && !result.nrRoundId;
}

function recalculateManualRs(nextState, programmeId, result, changedRuns = new Set()) {
  const scope = effectiveScope(nextState, programmeId);
  const calculated = calculateProgramme(nextState, programmeId);
  for (const entry of scope.entries) {
    const raw = only(result.entries, item => String(item.car) === String(entry.car),
      'A classification car is missing or ambiguous.');
    const row = only(calculated.results, item => item.entryId === entry.id,
      'A classification row is missing or ambiguous.');
    if (entry.status === 'classified')
      requireValue(row.total !== null && row.overallRank !== null && row.classRank !== null && !row.ties,
        'Complete timing and an untied classification are needed to recalculate this result.');
    raw.status = entry.status;
    for (let i = 0; i < scope.programme.runs.length; i++) {
      const run = scope.programme.runs[i];
      if (changedRuns.has(run.id)) raw.times[i] = entry.cells[run.id]?.value ?? null;
    }
    if (raw.stagePos && changedRuns.size)
      raw.stagePos = raw.stagePos.map((value, i) => changedRuns.has(scope.programme.runs[i].id) ? null : value);
    if (time(raw.total) !== time(row.total)) raw.total = row.total;
    raw.pos = row.overallRank;
    raw.classPos = row.classRank;
  }
  result.status = 'Provisional classification';
  delete result.finalityReview;
  delete result.currentFinalityReview;
  delete result.classOrderReview;
  return result;
}

function manualRsObservation(value, status, label) {
  requireValue(value === null || typeof value === 'string', `${label}: enter a time or leave it blank.`);
  const normalized = value === null || !value.trim() ? null : value.trim();
  let parsed;
  try { parsed = parseDuration(normalized); }
  catch (error) { fail(`${label}: ${error.message}`); }
  requireValue(parsed === null || parsed > 0n, `${label}: enter a positive stage time.`);
  requireValue(status !== 'classified' || parsed !== null, `${label}: a classified crew needs a stage time.`);
  requireValue(status !== 'DNS' || parsed === null, `${label}: a DNS crew cannot have a stage time.`);
  return normalized;
}

function addManualRsStage(state, target, command, meta) {
  const id = typeof command.id === 'string' ? command.id.trim() : '';
  const label = typeof command.label === 'string' ? command.label.trim() : '';
  requireValue(/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(id) && !['__proto__', 'prototype', 'constructor'].includes(id) &&
    label && label.length <= 40 && !/[\u0000-\u001f\u007f]/.test(label) &&
    target.raw.stages.length < 100 && !target.raw.stages.some(stage =>
      stage.id === id || stage.label.toLocaleLowerCase() === label.toLocaleLowerCase()),
  'Enter a distinct stage ID and label.');
  const entries = state.entries.filter(entry => entry.programmeId === target.programme.id);
  requireValue(command.values.length === entries.length, 'Enter one observation for each crew.');
  const seen = new Set();
  const values = command.values.map(value => {
    requireValue(value && Object.keys(value).sort().join(',') === 'entryId,time',
      'Enter one observation for each crew.');
    const entry = only(entries, item => item.id === value.entryId, 'A stage crew is missing or ambiguous.');
    requireValue(!seen.has(entry.id), 'Enter one observation for each crew.');
    seen.add(entry.id);
    return { entry, time: manualRsObservation(value.time, entry.status, `Car ${entry.car}, ${label}`) };
  });
  let next = applyCommand(state, { type: 'run.add', programmeId: target.programme.id, id, label, included: true }, meta).state;
  next = applyCommand(next, { type: 'run.update', programmeId: target.programme.id, runId: id,
    patch: { status: 'run' } }, meta).state;
  next = applyCommand(next, { type: 'times.set', programmeId: target.programme.id,
    changes: values.map(value => ({ entryId: value.entry.id, runId: id, value: value.time })) }, meta).state;
  const result = clone(target.raw);
  result.stages.push({ id, label });
  for (const value of values) {
    const raw = only(result.entries, item => String(item.car) === String(value.entry.car),
      'A stage crew is missing or ambiguous.');
    raw.times.push(value.time);
    if (!Array.isArray(raw.stagePos)) raw.stagePos = target.raw.stages.map(() => null);
    raw.stagePos.push(null);
    if (Array.isArray(raw.timeEvidence)) raw.timeEvidence.push(null);
  }
  return recalculateManualRs(next, target.programme.id, result, new Set([id]));
}

function addManualRsCrew(state, target, command, meta, driver, codriver, runs) {
  const car = typeof command.car === 'string' ? command.car.trim() : '';
  const className = typeof command.className === 'string' ? command.className.trim() : '';
  const vehicle = typeof command.vehicle === 'string' ? command.vehicle.trim() : null;
  requireValue(car && car.length <= 40 && !/[\u0000-\u001f\u007f]/.test(car) &&
    !target.raw.entries.some(entry => String(entry.car) === car),
  'Enter a unique car number.');
  requireValue(className && className.length <= 80 && !/[\u0000-\u001f\u007f]/.test(className) &&
    vehicle !== null && vehicle.length <= 200 && !/[\u0000-\u001f\u007f]/.test(vehicle),
  'Enter a class and an optional vehicle.');
  requireValue(['classified', 'DNF', 'DNS'].includes(command.status),
    'Choose classified, DNF or DNS.');
  const times = command.times.map((item, index) =>
    manualRsObservation(item.time, command.status, `Car ${car}, ${runs[index].label}`));
  let serial = target.raw.entries.length + 1;
  let entryId = `${target.programme.id}:entry:${serial}`;
  while (state.entries.some(entry => entry.id === entryId)) entryId = `${target.programme.id}:entry:${++serial}`;
  let next = applyCommand(state, { type: 'entries.add', programmeId: target.programme.id, entries: [{
    id: entryId, car, driverId: driver.id, driverLabel: driver.name,
    codriverId: codriver?.id || null, codriverLabel: codriver?.name || '', className, vehicleLabel: vehicle
  }] }, meta).state;
  next = applyCommand(next, { type: 'entries.setStatus', programmeId: target.programme.id,
    entryIds: [entryId], status: command.status }, meta).state;
  next = applyCommand(next, { type: 'times.set', programmeId: target.programme.id,
    changes: runs.map((run, index) => ({ entryId, runId: run.id, value: times[index] })) }, meta).state;
  const result = clone(target.raw);
  result.entries.forEach(entry => {
    if (Array.isArray(entry.stagePos)) entry.stagePos = entry.stagePos.map(() => null);
  });
  result.entries.push({ car, driver: driver.name, codriver: codriver?.name || '', class: className, vehicle,
    status: command.status, pos: null, classPos: null, times,
    stagePos: runs.map(() => null), penalty: null, total: null, notes: [],
    identityReview: { driverId: driver.sourceId, codriverId: codriver?.sourceId || null,
      evidence: 'Selected competitor profiles.' } });
  return recalculateManualRs(next, target.programme.id, result);
}

function applyManualRs(state, nextState, docs, command) {
  const c = context(state, docs, command.programmeId);
  requireParity(state, docs, c.programme.id);
  const changedRuns = new Set(command.type === 'times.set' ? command.changes.map(change => change.runId) : []);
  const result = recalculateManualRs(nextState, c.programme.id, clone(c.raw), changedRuns);
  c.seasonDoc.rallyesport.results[c.seasonDoc.rallyesport.results.indexOf(c.raw)] = result;
  return [c.programme.id];
}

function applyStandaloneRs(state, nextState, docs, command) {
  const c = context(state, docs, command.programmeId);
  requireValue(c.mode === 'RS' && (command.type === 'entries.setStatus' ||
    !c.programme.linkedTiming && !c.raw.nrRoundId),
  'Linked or legacy-reused RS timing must be reviewed through its NR master.');
  if (manualRs(c.raw))
    return applyManualRs(state, nextState, docs, command);
  requireParity(state, docs, c.programme.id);
  if (command.type === 'entries.setStatus') {
    requireValue(!c.raw.nrRoundId || c.programme.linkedTiming &&
      command.masterProgrammeId === c.programme.linkedTiming.masterProgrammeId,
    'Review this linked RS status from its NR master.');
    const changes = command.entryIds.map(entryId => {
      const entry = only(state.entries, item => item.id === entryId && item.programmeId === c.programme.id,
        'A status crew is missing or ambiguous.');
      return { car: entry.car, status: command.status };
    });
    const result = resultOrThrow(E.correctRallyeSportTiming(c.raw, changes));
    c.seasonDoc.rallyesport.results[c.seasonDoc.rallyesport.results.indexOf(c.raw)] = result;
    return [c.programme.id];
  }
  const changes = new Map();
  for (const change of command.changes) {
    const entry = only(state.entries, item => item.id === change.entryId && item.programmeId === c.programme.id,
      'A correction crew is missing or ambiguous.');
    const run = only(c.programme.runs, item => item.id === change.runId && item.included && !item.retired && item.status === 'run',
      'A correction stage is missing or not active.');
    const index = c.raw.stages.findIndex(item => item.id === run.sourceEvidence?.originalStageId);
    requireValue(index >= 0, 'A correction stage is absent from the source classification.');
    const raw = only(c.raw.entries, item => String(item.car) === String(entry.car), 'A correction car is missing or ambiguous.');
    if (!changes.has(entry.car)) changes.set(entry.car, { car: entry.car, times: raw.times.slice() });
    changes.get(entry.car).times[index] = change.value;
  }
  const result = resultOrThrow(E.correctRallyeSportTiming(c.raw, [...changes.values()]));
  c.seasonDoc.rallyesport.results[c.seasonDoc.rallyesport.results.indexOf(c.raw)] = result;
  return [c.programme.id];
}

function applyAdjustment(before, after, docs, command) {
  const entry = only(after.entries, item => item.id === command.entryId, 'The adjustment crew is missing.');
  const c = context(before, docs, entry.programmeId);
  requireParity(before, docs, c.programme.id);
  const scope = effectiveScope(after, c.programme.id);
  const current = only(scope.entries, item => item.id === entry.id, 'The adjustment crew is missing.');
  const activeRuns = scope.programme.runs.filter(run => run.included && !run.retired && run.status === 'run');
  let total = 0n;
  for (const adjustment of current.penalties.filter(item => item.active)) {
    requireValue(adjustment.scope === 'event' || activeRuns.some(run => run.id === adjustment.runId),
      'An adjustment on an excluded stage needs an explicit applicability decision.');
    total += time(adjustment.value);
  }
  requireValue(total >= 0n, 'The combined penalty cannot be negative in the existing classification.');
  const precision = c.mode === 'RS' ? c.raw.timingCalculation?.precision : 1;
  requireValue(Number.isInteger(precision) && precision >= 0 && precision <= 3,
    'This classification does not support a reviewed penalty correction.');
  requireValue(total % (10n ** BigInt(6 - precision)) === 0n,
    `The combined penalty must fit the classification precision (${precision} decimal places).`);
  const existing = only(c.raw.entries, item => String(item.car) === String(entry.car),
    'The adjustment car is missing or ambiguous.');
  const oldValue = c.mode === 'NR' ? existing.pen : existing.penalty;
  if ((time(oldValue) || 0n) !== total) {
    let value = formatDuration(total);
    if (c.mode === 'RS') {
      const parts = value.split('.');
      value = parts[0] + (precision ? '.' + (parts[1] || '').padEnd(precision, '0') : '');
      const result = resultOrThrow(E.correctRallyeSportTiming(c.raw, [{ car: entry.car, penalty: value }]));
      c.seasonDoc.rallyesport.results[c.seasonDoc.rallyesport.results.indexOf(c.raw)] = result;
    } else {
      const edited = clone(c.raw);
      only(edited.entries, item => String(item.car) === String(entry.car),
        'The adjustment car is missing or ambiguous.').pen = value;
      docs[c.roundPath] = resultOrThrow(E.correctNrTiming(c.raw, edited));
      if (c.seasonDoc.msa) c.seasonDoc.msa.confirmedRounds =
        (c.seasonDoc.msa.confirmedRounds || []).filter(id => id !== c.sourceId);
    }
  }
  saveAdjustments(after, docs, c.programme.id, entry.id);
  return [c.programme.id];
}

function applyNr(state, docs, command) {
  const c = context(state, docs, command.programmeId);
  requireValue(c.mode === 'NR' && !c.programme.linkedTiming, 'Choose an independent NR master classification.');
  requireParity(state, docs, c.programme.id);
  const dependencies = (c.seasonDoc.rallyesport?.results || []).filter(result => result.nrRoundId === c.sourceId);
  const targets = dependencies.map(raw => {
    requireValue(raw.timingCalculation?.linked, 'A legacy RS result references this NR round without a reviewed ongoing link.');
    const target = only(state.programmes, item => item.sourceEvidence?.sourceId === raw.id &&
      item.linkedTiming?.masterProgrammeId === c.programme.id, 'A linked RS result is missing from the v2 draft.');
    const mapping = linkedMapping(state, c.programme, target);
    requireValue(same(mapping.stages, raw.timingCalculation.linked.stages) &&
      same(mapping.entries, raw.timingCalculation.linked.entries),
    'The reviewed v2 and existing NR-to-RS mappings differ.');
    requireParity(state, docs, target.id);
    return { raw, target };
  });
  const edited = clone(c.raw);
  if (command.type === 'times.set') {
    for (const change of command.changes) {
      const entry = only(state.entries, item => item.id === change.entryId && item.programmeId === c.programme.id,
        'A correction crew is missing or ambiguous.');
      const run = only(c.programme.runs, item => item.id === change.runId && item.included && !item.retired && item.status === 'run',
        'A correction stage is missing or not active.');
      const index = edited.stages.indexOf(run.label);
      requireValue(index >= 0, 'A correction stage is absent from the NR source.');
      only(edited.entries, item => String(item.car) === String(entry.car), 'A correction car is missing or ambiguous.').times[index] = change.value;
    }
  } else if (command.type === 'entries.setStatus') {
    for (const entryId of command.entryIds) {
      const entry = only(state.entries, item => item.id === entryId && item.programmeId === c.programme.id,
        'A status crew is missing or ambiguous.');
      only(edited.entries, item => String(item.car) === String(entry.car),
        'A status car is missing or ambiguous.').status = command.status;
    }
  } else {
    requireValue(command.type === 'run.update' && command.patch &&
      Object.keys(command.patch).length === 2 && command.patch.included === false && command.patch.status === 'cancelled',
    'Only an explicitly cancelled, excluded NR stage is supported.');
    const run = only(c.programme.runs, item => item.id === command.runId && item.included && !item.retired && item.status === 'run',
      'The cancelled stage is missing or not active.');
    const affectedRuns = [{ programmeId: c.programme.id, runId: run.id }].concat(targets.flatMap(({ target }) =>
      target.linkedTiming.runs.filter(mapping => mapping.masterRunId === run.id)
        .map(mapping => ({ programmeId: target.id, runId: mapping.targetRunId }))));
    requireValue(!state.entries.some(entry => affectedRuns.some(item => item.programmeId === entry.programmeId &&
      entry.penalties.some(penalty => penalty.active && penalty.scope === 'stage' && penalty.runId === item.runId))),
    'An adjustment on this stage needs an explicit applicability decision before cancellation.');
    const index = edited.stages.indexOf(run.label);
    requireValue(index >= 0, 'The cancelled stage is absent from the NR source.');
    edited.stages.splice(index, 1);
    edited.entries.forEach(entry => { entry.times.splice(index, 1); entry.stagePos.splice(index, 1); });
  }
  const nr = resultOrThrow(E.correctNrTiming(c.raw, edited));
  docs[c.roundPath] = nr;
  for (const { raw } of targets) {
    const cancelled = raw.timingCalculation.linked.stages.filter(stage => !nr.stages.includes(stage.nrStage)).map(stage => stage.nrStage);
    const synchronized = resultOrThrow(E.syncLinkedRallyeSportTiming(raw, nr, docs['data/people.json'],
      { cancelledNrStages: cancelled }));
    c.seasonDoc.rallyesport.results[c.seasonDoc.rallyesport.results.indexOf(raw)] = synchronized;
  }
  if (c.seasonDoc.msa) c.seasonDoc.msa.confirmedRounds = (c.seasonDoc.msa.confirmedRounds || []).filter(id => id !== c.sourceId);
  return [c.programme.id, ...targets.map(item => item.target.id)];
}

function reviewLegacyTiming({ archive, documents, revision, operations }) {
  requireValue(Array.isArray(operations) && operations.length > 0, 'Review at least one timing operation.');
  ensureSource(archive, documents, revision);
  const docs = clone(documents);
  let state = importWorkingTiming(archive, docs);
  const reasons = [];
  for (const operation of operations) {
    const command = operation && operation.command;
    requireValue(command && ['programme.linkTiming', 'programme.detachTiming', 'linked.run.add', 'linked.entry.add', 'nr.run.add', 'nr.entry.add', 'rs.run.add', 'rs.entry.add', 'entries.setStatus', 'times.set', 'run.update', 'penalty.add', 'penalty.setActive'].includes(command.type),
      'This v2 operation is not supported by the existing timing workflow.');
    requireValue(typeof operation.reason === 'string' && operation.reason.trim() &&
      operation.reason.length <= 150 && !/[\u0000-\u001f\u007f]/.test(operation.reason),
    'Record a concise reason for each timing change.');
    if (['times.set', 'entries.setStatus', 'penalty.add', 'penalty.setActive'].includes(command.type)) requireValue(command.reason === operation.reason,
      'The v2 correction and History reasons must match.');
    if (command.type === 'entries.setStatus') {
      requireValue(['classified', 'DNF', 'DNS'].includes(command.status),
        'Choose an explicit classified, DNF or DNS status supported by this classification.');
      requireValue(Object.keys(command).every(key =>
        ['type', 'programmeId', 'masterProgrammeId', 'entryIds', 'status', 'reason'].includes(key)),
      'Review only the selected entry statuses.');
    }
    if (command.type === 'programme.detachTiming') {
      requireValue(Object.keys(command).sort().join(',') === 'confirmKeepEffective,masterProgrammeId,reason,targetProgrammeId,type' &&
        command.confirmKeepEffective === true && command.reason === operation.reason,
      'Confirm keeping the currently displayed RS timing and record a reason.');
      const master = context(state, docs, command.masterProgrammeId);
      const target = context(state, docs, command.targetProgrammeId);
      requireValue(master.mode === 'NR' && target.mode === 'RS' &&
        target.programme.linkedTiming?.masterProgrammeId === master.programme.id,
      'Choose the reviewed NR master and linked RS classification.');
      requireParity(state, docs, master.programme.id);
      requireParity(state, docs, target.programme.id);
      const result = resultOrThrow(E.detachRallyeSportTiming(target.raw, master.raw, docs['data/people.json']));
      target.seasonDoc.rallyesport.results[target.seasonDoc.rallyesport.results.indexOf(target.raw)] = result;
      const updatedArchive = createTimingBaseline(docs, revision, Number(target.season.year));
      state = importWorkingTiming(updatedArchive, docs);
      requireParity(state, docs, target.programme.id);
      reasons.push(operation.reason.trim());
      continue;
    }
    if (command.type === 'linked.run.add') {
      requireValue(Object.keys(command).sort().join(',') === 'id,masterProgrammeId,masterRunId,reason,targetProgrammeId,type' &&
        command.reason === operation.reason, 'Review the additional mapped stage and record a reason.');
      const master = context(state, docs, command.masterProgrammeId);
      const target = context(state, docs, command.targetProgrammeId);
      requireValue(master.mode === 'NR' && target.mode === 'RS' &&
        target.programme.linkedTiming?.masterProgrammeId === master.programme.id,
      'Choose the reviewed NR master and linked RS classification.');
      requireParity(state, docs, master.programme.id);
      requireParity(state, docs, target.programme.id);
      const run = only(master.programme.runs, item => item.id === command.masterRunId &&
        item.included && !item.retired && item.status === 'run', 'Choose an active NR stage.');
      const result = resultOrThrow(E.addLinkedRallyeSportStage(target.raw, master.raw,
        docs['data/people.json'], { id: command.id, nrStage: run.label }));
      target.seasonDoc.rallyesport.results[target.seasonDoc.rallyesport.results.indexOf(target.raw)] = result;
      const updatedArchive = createTimingBaseline(docs, revision, Number(target.season.year));
      state = importWorkingTiming(updatedArchive, docs);
      requireParity(state, docs, target.programme.id);
      reasons.push(operation.reason.trim());
      continue;
    }
    if (command.type === 'linked.entry.add') {
      requireValue(Object.keys(command).sort().join(',') === 'className,masterEntryId,masterProgrammeId,reason,status,targetProgrammeId,type' &&
        command.reason === operation.reason, 'Review the additional mapped crew, RS class and status, and record a reason.');
      const master = context(state, docs, command.masterProgrammeId);
      const target = context(state, docs, command.targetProgrammeId);
      requireValue(master.mode === 'NR' && target.mode === 'RS' &&
        target.programme.linkedTiming?.masterProgrammeId === master.programme.id,
      'Choose the reviewed NR master and linked RS classification.');
      requireParity(state, docs, master.programme.id);
      requireParity(state, docs, target.programme.id);
      const entry = only(state.entries, item => item.id === command.masterEntryId &&
        item.programmeId === master.programme.id, 'Choose an NR crew from this classification.');
      const result = resultOrThrow(E.addLinkedRallyeSportCrew(target.raw, master.raw,
        docs['data/people.json'], { nrCar: entry.car, className: command.className, status: command.status }));
      target.seasonDoc.rallyesport.results[target.seasonDoc.rallyesport.results.indexOf(target.raw)] = result;
      const updatedArchive = createTimingBaseline(docs, revision, Number(target.season.year));
      state = importWorkingTiming(updatedArchive, docs);
      requireParity(state, docs, target.programme.id);
      reasons.push(operation.reason.trim());
      continue;
    }
    if (command.type === 'nr.run.add') {
      requireValue(Object.keys(command).sort().join(',') === 'label,programmeId,reason,type,values' &&
        command.reason === operation.reason && Array.isArray(command.values),
      'Review the new stage, each crew observation and the reason.');
      const master = context(state, docs, command.programmeId);
      requireValue(master.mode === 'NR', 'Choose an existing NR classification.');
      requireParity(state, docs, master.programme.id);
      requireValue(typeof command.label === 'string' && !master.programme.runs.some(run =>
        run.label.toLocaleLowerCase() === command.label.toLocaleLowerCase()),
      'Choose a distinct stage label.');
      const targets = (master.seasonDoc.rallyesport?.results || []).filter(item => item.nrRoundId === master.sourceId)
        .map(raw => {
          requireValue(raw.timingCalculation?.linked,
            'An RS result references this NR round without a reviewed ongoing link.');
          const target = only(state.programmes, item => item.sourceEvidence?.sourceId === raw.id &&
            item.linkedTiming?.masterProgrammeId === master.programme.id,
          'A linked RS result is missing or ambiguous.');
          requireParity(state, docs, target.id);
          return target.id;
        });
      const entries = state.entries.filter(item => item.programmeId === master.programme.id);
      const values = command.values.map(value => {
        requireValue(value && Object.keys(value).sort().join(',') === 'entryId,time' &&
          (value.time === null || typeof value.time === 'string'), 'Enter an observation or blank for each crew.');
        const entry = only(entries, item => item.id === value.entryId, 'A stage crew is missing or ambiguous.');
        return { car: entry.car, time: value.time };
      });
      const result = resultOrThrow(E.addNrTimingStage(master.raw, command.label, values));
      docs[master.roundPath] = result;
      if (master.seasonDoc.msa) master.seasonDoc.msa.confirmedRounds =
        (master.seasonDoc.msa.confirmedRounds || []).filter(id => id !== master.sourceId);
      const updatedArchive = createTimingBaseline(docs, revision, Number(master.season.year));
      state = importWorkingTiming(updatedArchive, docs);
      requireParity(state, docs, master.programme.id);
      targets.forEach(id => requireParity(state, docs, id));
      reasons.push(operation.reason.trim());
      continue;
    }
    if (command.type === 'nr.entry.add') {
      requireValue(Object.keys(command).sort().join(',') === 'car,className,codriverId,driverId,programmeId,reason,status,times,type,vehicle' &&
        command.reason === operation.reason && Array.isArray(command.times),
      'Review the new car, crew, class, status and stage times.');
      const master = context(state, docs, command.programmeId);
      requireValue(master.mode === 'NR', 'Choose an existing NR classification.');
      requireParity(state, docs, master.programme.id);
      const people = docs['data/people.json'], index = E.peopleIndex(people);
      const person = (id, optional) => {
        if (optional && id === '') return '';
        const selected = only(state.people, item => item.id === id && item.sourceId && !item.mergedInto,
          'Choose an existing, unambiguous competitor profile.');
        const raw = only(people.people, item => item.id === selected.sourceId,
          'The competitor profile is missing or ambiguous.');
        const resolved = index.resolve(raw.name);
        requireValue(resolved.known && !resolved.ambiguous && resolved.id === raw.id,
          'The competitor name is ambiguous and needs identity review.');
        return raw.name;
      };
      requireValue(!command.codriverId || command.codriverId !== command.driverId,
        'The driver and co-driver must be different people.');
      const driver = person(command.driverId, false), codriver = person(command.codriverId, true);
      const runs = master.programme.runs.filter(run => run.included && !run.retired && run.status === 'run');
      requireValue(command.times.length === runs.length && command.times.every((value, i) =>
        value && Object.keys(value).sort().join(',') === 'runId,time' && value.runId === runs[i].id &&
        (value.time === null || typeof value.time === 'string')),
      'Enter one observation for each active stage in order.');
      const targets = (master.seasonDoc.rallyesport?.results || []).filter(item => item.nrRoundId === master.sourceId)
        .map(raw => {
          requireValue(raw.timingCalculation?.linked,
            'An RS result references this NR round without a reviewed ongoing link.');
          const target = only(state.programmes, item => item.sourceEvidence?.sourceId === raw.id &&
            item.linkedTiming?.masterProgrammeId === master.programme.id,
          'A linked RS result is missing or ambiguous.');
          requireParity(state, docs, target.id);
          return target.id;
        });
      const result = resultOrThrow(E.addNrTimingCrew(master.raw, {
        car: command.car, driver, codriver, class: command.className, vehicle: command.vehicle,
        status: command.status, times: command.times.map(item => item.time)
      }));
      docs[master.roundPath] = result;
      if (master.seasonDoc.msa) master.seasonDoc.msa.confirmedRounds =
        (master.seasonDoc.msa.confirmedRounds || []).filter(id => id !== master.sourceId);
      const updatedArchive = createTimingBaseline(docs, revision, Number(master.season.year));
      state = importWorkingTiming(updatedArchive, docs);
      requireParity(state, docs, master.programme.id);
      targets.forEach(id => requireParity(state, docs, id));
      reasons.push(operation.reason.trim());
      continue;
    }
    if (command.type === 'rs.run.add') {
      requireValue(Object.keys(command).sort().join(',') === 'id,label,programmeId,reason,type,values' &&
        command.reason === operation.reason && Array.isArray(command.values),
      'Review the new stage, each crew observation and the reason.');
      const target = context(state, docs, command.programmeId);
      requireValue(target.mode === 'RS' && !target.programme.linkedTiming && !target.raw.nrRoundId,
        'Choose an independent RS classification.');
      requireParity(state, docs, target.programme.id);
      const entries = state.entries.filter(item => item.programmeId === target.programme.id);
      const values = command.values.map(value => {
        requireValue(value && Object.keys(value).sort().join(',') === 'entryId,time' &&
          (value.time === null || typeof value.time === 'string'), 'Enter an observation or blank for each crew.');
        const entry = only(entries, item => item.id === value.entryId, 'A stage crew is missing or ambiguous.');
        return { car: entry.car, time: value.time };
      });
      const meta = { operationId: operation.id, actor: operation.actor, at: operation.at };
      const result = manualRs(target.raw) ? addManualRsStage(state, target, command, meta) :
        resultOrThrow(E.addRallyeSportTimingStage(target.raw, { id: command.id, label: command.label }, values));
      target.seasonDoc.rallyesport.results[target.seasonDoc.rallyesport.results.indexOf(target.raw)] = result;
      const updatedArchive = createTimingBaseline(docs, revision, Number(target.season.year));
      state = importWorkingTiming(updatedArchive, docs);
      requireParity(state, docs, target.programme.id);
      reasons.push(operation.reason.trim());
      continue;
    }
    if (command.type === 'rs.entry.add') {
      requireValue(Object.keys(command).sort().join(',') === 'car,className,codriverId,driverId,programmeId,reason,status,times,type,vehicle' &&
        command.reason === operation.reason && Array.isArray(command.times),
      'Review the new car, crew, class, status and stage times.');
      const target = context(state, docs, command.programmeId);
      requireValue(target.mode === 'RS' && !target.programme.linkedTiming && !target.raw.nrRoundId,
        'Choose an independent RS classification.');
      requireParity(state, docs, target.programme.id);
      const people = docs['data/people.json'], index = E.peopleIndex(people), manual = manualRs(target.raw);
      const person = (id, optional) => {
        if (optional && id === '') return null;
        const selected = only(state.people, item => item.id === id && item.sourceId && !item.mergedInto,
          'Choose an existing competitor profile.');
        const raw = only(people.people, item => item.id === selected.sourceId,
          'The competitor profile is missing or ambiguous.');
        if (!manual) {
          const resolved = index.resolve(raw.name);
          requireValue(resolved.known && !resolved.ambiguous && resolved.id === raw.id,
            'The competitor name is ambiguous and needs identity review.');
        }
        return { id: selected.id, sourceId: raw.id, name: raw.name };
      };
      requireValue(!command.codriverId || command.codriverId !== command.driverId,
        'The driver and co-driver must be different people.');
      const runs = target.programme.runs.filter(run => run.included && !run.retired && run.status === 'run');
      requireValue(command.times.length === runs.length && command.times.every((value, i) =>
        value && Object.keys(value).sort().join(',') === 'runId,time' && value.runId === runs[i].id &&
        (value.time === null || typeof value.time === 'string')),
      'Enter one observation for each active stage in order.');
      const driver = person(command.driverId, false), codriver = person(command.codriverId, true);
      const meta = { operationId: operation.id, actor: operation.actor, at: operation.at };
      const result = manual ? addManualRsCrew(state, target, command, meta, driver, codriver, runs) :
        resultOrThrow(E.addRallyeSportTimingCrew(target.raw, people, {
          car: command.car, driver: driver.name, codriver: codriver?.name || '',
          class: command.className, vehicle: command.vehicle, status: command.status,
          times: command.times.map(item => item.time)
        }));
      target.seasonDoc.rallyesport.results[target.seasonDoc.rallyesport.results.indexOf(target.raw)] = result;
      const updatedArchive = createTimingBaseline(docs, revision, Number(target.season.year));
      state = importWorkingTiming(updatedArchive, docs);
      requireParity(state, docs, target.programme.id);
      reasons.push(operation.reason.trim());
      continue;
    }
    const applied = applyCommand(state, command, { operationId: operation.id, actor: operation.actor, at: operation.at });
    requireValue(applied.changed, 'The v2 operation did not change the draft.');
    const affected = ['penalty.add', 'penalty.setActive'].includes(command.type) ? applyAdjustment(state, applied.state, docs, command) :
      command.type === 'programme.linkTiming' ? applyLink(state, docs, command) :
      context(state, docs, command.programmeId).mode === 'RS' ?
        (requireValue(['times.set', 'entries.setStatus'].includes(command.type), 'Independent RS stage cancellation is not supported.'), applyStandaloneRs(state, applied.state, docs, command)) :
        applyNr(state, docs, command);
    state = applied.state;
    affected.forEach(id => requireParity(state, docs, id));
    reasons.push(operation.reason.trim());
  }
  const errors = AI.validateDocuments(docs).filter(issue => issue.level === 'error');
  if (errors.length) fail(errors.map(issue => `${issue.path}: ${issue.msg}`).join('\n'));
  const historyMessage = 'V2 timing: ' + reasons.join('; ');
  requireValue(historyMessage.length <= 200, 'The History reasons exceed the existing publish message limit; review smaller batches.');
  const changedPaths = Object.keys(docs).filter(path =>
    !Object.hasOwn(documents, path) || !same(docs[path], documents[path]));
  return { documents: docs, state, changedPaths, historyMessage,
    publication: 'Not published. The signed-in admin must review finality and use the existing guarded publish and History path.' };
}

module.exports = { createTimingBaseline, importWorkingTiming, reviewLegacyTiming };
