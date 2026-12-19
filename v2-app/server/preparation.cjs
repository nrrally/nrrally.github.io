'use strict';

const AI = require('../../assets/ai-import.js');
const E = require('../../assets/engine.js');
const { applyCommand, checkState } = require('./commands.cjs');

const clone = value => JSON.parse(JSON.stringify(value));
const path = AI.preparationPath;
const allowed = {
  'season.create': ['type', 'id', 'name', 'league', 'year', 'classSourceSeasonId'],
  'policy.create': ['type', 'policy'],
  'vehicle.create': ['type', 'id', 'name', 'notes'],
  'vehicle.update': ['type', 'vehicleId', 'patch'],
  'event.create': ['type', 'id', 'seasonId', 'name', 'date', 'venue'],
  'event.update': ['type', 'eventId', 'patch'],
  'programme.create': ['type', 'id', 'eventId', 'name', 'stageCount', 'roundDetails'],
  'programme.prestage': ['type', 'id', 'eventId', 'sourceProgrammeId', 'name', 'allowDuplicateCar', 'runs', 'entries'],
  'programme.configure': ['type', 'programmeId', 'patch'],
  'run.add': ['type', 'programmeId', 'id', 'label', 'included'],
  'run.update': ['type', 'programmeId', 'runId', 'patch'],
  'run.retire': ['type', 'programmeId', 'runId'],
  'run.restore': ['type', 'programmeId', 'runId'],
  'run.reorder': ['type', 'programmeId', 'runIds'],
  'entries.add': ['type', 'programmeId', 'entries', 'allowDuplicateCar'],
  'entry.update': ['type', 'entryId', 'patch', 'allowDuplicateCar'],
  'startList.set': ['type', 'programmeId', 'entryIds']
};
const crewFields = ['id', 'car', 'driverId', 'driverLabel', 'codriverId', 'codriverLabel',
  'className', 'vehicleId', 'vehicleLabel'];

function onlyFields(value, fields, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(key => !fields.includes(key)))
    throw new Error(`${label} contains unsupported fields.`);
}

function assignmentSource(state, documents, entry) {
  const programme = state.programmes.find(item => item.id === entry.programmeId);
  const season = programme && state.seasons.find(item => item.id === programme.seasonId);
  const match = season && /^season:(nr|rs):(\d{4})$/.exec(season.id);
  const resultId = programme?.sourceEvidence?.sourceId;
  if (!match || typeof resultId !== 'string' || entry.privatePreparation) return null;
  const year = Number(match[2]), mode = match[1];
  const seasonDoc = documents[`data/seasons/${year}/season.json`];
  const results = mode === 'nr' ? [documents[`data/seasons/${year}/rounds/${resultId}.json`]].filter(Boolean) :
    (seasonDoc?.rallyesport?.results || []).filter(item => item.id === resultId);
  if (results.length !== 1) return null;
  const result = results[0];
  const rows = result?.entries?.filter(item => String(item.car) === String(entry.car)) || [];
  if (rows.length !== 1) return null;
  const row = rows[0], car = String(row.car);
  const sourceFingerprint = AI.classificationClassFingerprint(year, mode, resultId, row, entry.className || '');
  return { year, mode, resultId, car, sourceFingerprint };
}

function syncClassAssignments(state, documents) {
  state.source.classAssignments = [];
  state.source.unmatchedClassAssignments = [];
  if (!documents[path]?.classAssignments?.length) return;
  const candidatesByKey = new Map();
  for (const entry of state.entries) {
    const source = assignmentSource(state, documents, entry);
    if (!source) continue;
    const key = JSON.stringify([source.year, source.mode, source.resultId, source.car]);
    if (!candidatesByKey.has(key)) candidatesByKey.set(key, []);
    candidatesByKey.get(key).push({ entry, source });
  }
  for (const record of documents[path]?.classAssignments || []) {
    const candidates = candidatesByKey.get(JSON.stringify([record.year, record.mode, record.resultId, record.car])) || [];
    if (candidates.length !== 1) {
      state.source.unmatchedClassAssignments.push(clone(record));
      continue;
    }
    const { entry, source } = candidates[0];
    state.source.classAssignments.push({ entryId: entry.id, className: record.className,
      stale: source.sourceFingerprint !== record.sourceFingerprint });
  }
}

function addPreparation(state, documents) {
  const saved = documents[path];
  const errors = AI.validatePreparation(saved, documents);
  if (errors.length) throw new Error(`Private preparation is invalid: ${errors.join(' ')}`);
  state.source.preparationWorksheets = clone(saved?.worksheets || []);
  state.source.preparationTargets = [];
  for (const programme of saved?.programmes || []) {
    const scope = AI.preparationScope(saved, programme, documents);
    const season = scope && documents[`data/seasons/${scope.year}/season.json`];
    if (!scope || !season) continue;
    const targets = scope.mode === 'nr' ?
      (season.rounds || []).filter(round => !round.results &&
        !documents[`data/seasons/${scope.year}/rounds/${round.id}.json`])
        .map(round => ({ id: round.id, label: [
          (season.events || []).find(event => event.id === round.eventId)?.name || round.eventId,
          round.day, round.date
        ].filter(Boolean).join(' · ') })) :
      (season.rallyesport?.events || [])
        .filter(event => !(season.rallyesport.results || []).some(result => result.eventId === event.id))
        .map(event => ({ id: event.id, label: event.name || event.id }));
    state.source.preparationTargets.push({ programmeId: programme.id, year: scope.year,
      mode: scope.mode, targets });
  }
  for (const catalogue of AI.preparationCatalog(documents)) {
    const seasonId = `season:${catalogue.mode}:${catalogue.year}`;
    if (!state.seasons.some(season => season.id === seasonId)) state.seasons.push({
      id: seasonId, name: String(catalogue.name),
      league: catalogue.mode === 'nr' ? 'National Rally' : 'RallyeSport',
      year: String(catalogue.year), classes: [], standingsPolicy: null, workingCatalogueOnly: true
    });
    for (const event of catalogue.events) {
      const eventId = AI.preparationSourceId(`event:${catalogue.mode}:${catalogue.year}`, event.id);
      if (!eventId) throw new Error('A working rally ID cannot be mapped safely.');
      const imported = state.events.find(item => item.id === eventId);
      if (imported && (imported.seasonId !== seasonId || imported.sourceId !== event.id))
        throw new Error('A working rally ID refers to a different imported rally.');
      if (!imported) state.events.push({ id: eventId, seasonId, name: String(event.name || ''), date: '',
        venue: String(event.venue || ''), sourceId: event.id, workingCatalogueOnly: true,
        sourceEvidence: { dates: event.dates, ...(catalogue.mode === 'nr' ? { links: event.links } : {}) } });
    }
  }
  for (const event of state.events) {
    const match = /^season:(nr|rs):(\d{4})$/.exec(event.seasonId);
    if (!match || !event.sourceId) continue;
    const [, mode, year] = match, season = documents[`data/seasons/${year}/season.json`];
    if (!season) continue;
    const owner = mode === 'nr' ? season : season.rallyesport;
    if (!owner) continue;
    event.entryEvidence = {
      mode, list: clone((owner.entryLists || []).find(list => list.eventId === event.sourceId) || null),
      rounds: mode === 'nr' ? (season.rounds || []).filter(round => round.eventId === event.sourceId)
        .map(round => ({ id: round.id, label: [round.id, round.day, round.date].filter(Boolean).join(' · ') })) : []
    };
    const targets = mode === 'nr' ?
      (season.rounds || []).filter(round => round.eventId === event.sourceId)
        .map(round => ({ id: round.id, label: [round.id, round.day, round.date].filter(Boolean).join(' · '),
          classified: Boolean(round.results || documents[`data/seasons/${year}/rounds/${round.id}.json`]) })) :
      [{ id: event.sourceId, label: event.name,
        classified: (season.rallyesport?.results || []).some(result => result.eventId === event.sourceId) }];
    event.worksheetTargets = targets.flatMap(({ id, label, classified }) => {
      const sheet = saved?.worksheets?.find(item =>
        item.year === Number(year) && item.mode === mode && item.targetId === id);
      return sheet ? [{ id, label, programmeId: sheet.programmeId }] : classified ? [] : [{ id, label }];
    });
  }
  if (!saved) { syncClassAssignments(state, documents); checkState(state); return state; }
  for (const vehicle of saved.vehicles || []) state.vehicles.push({ ...clone(vehicle), privatePreparation: true });
  for (const season of saved.seasons || []) state.seasons.push({
    ...clone(season), classes: [], standingsPolicy: null, privatePreparation: true,
    workingSeasonExists: Boolean(documents[`data/seasons/${season.year}/season.json`])
  });
  for (const event of saved.events) state.events.push({
    ...clone(event), status: 'draft', notes: '', documents: [], privatePreparation: true
  });
  for (const programme of saved.programmes) state.programmes.push({
    ...clone(programme), runs: programme.runs.map(run => ({ ...clone(run), status: 'planned' })),
    policyId: null, multiplier: null, countsForChampionship: null,
    resultRevision: 0, finality: null, privatePreparation: true
  });
  for (const entry of saved.entries) state.entries.push({
    ...clone(entry), driverCreditMode: 'unknown', driverCreditId: null,
    codriverCreditMode: 'unknown', codriverCreditId: null,
    driverScoringClass: '', codriverScoringClass: '', status: 'active',
    driverEligibility: 'unknown', codriverEligibility: 'unknown',
    cells: {}, penalties: [], sourceEvidence: {}, privatePreparation: true
  });
  for (const profile of saved.simpleProfiles || []) state.policies.push({
    id: profile.id, seasonId: profile.seasonId, name: profile.name, kind: profile.kind,
    classScale: clone(profile.classScale),
    classScales: Object.fromEntries(profile.classScales.map(item => [item.className, clone(item.scale)])),
    classTail: null, overallScale: clone(profile.overallScale), overallTail: null,
    classPopulation: 'all', overallPopulation: 'all', classOnly: [], tiePolicy: 'unresolved',
    rounding: { phase: 'none' }, dnfPoints: null, excludedPoints: null, evidence: '',
    privatePreparation: true
  });
  syncClassAssignments(state, documents);
  checkState(state);
  return state;
}

function publicState(state) {
  const privateProgrammes = new Set(state.programmes.filter(item => item.privatePreparation).map(item => item.id));
  const { activeRally, siteBasics, unmatchedAdjustments, unmatchedAdjustmentArchive, preparationWorksheets, preparationTargets,
    classAssignments, unmatchedClassAssignments, ...source } = state.source;
  return { ...state,
    source,
    people: state.people.map(({ privateNumbers, privateNumbersIssue, ...person }) => person),
    vehicles: state.vehicles.filter(item => !item.privatePreparation),
    seasons: state.seasons.filter(item => !item.privatePreparation && !item.workingCatalogueOnly),
    events: state.events.filter(item => !item.privatePreparation && !item.workingCatalogueOnly)
      .map(({ worksheetTargets, entryEvidence, ...event }) => event),
    programmes: state.programmes.filter(item => !item.privatePreparation),
    policies: state.policies.filter(item => !item.privatePreparation),
    entries: state.entries.filter(item => !privateProgrammes.has(item.programmeId)) };
}

function reviewWorksheet(source, state, command) {
  const documents = clone(source.documents), prep = documents[path];
  if (!prep || !state.programmes.some(item => item.id === command.programmeId && item.privatePreparation))
    throw new Error('Choose a saved private programme.');
  const scope = AI.preparationScope(prep, prep.programmes.find(item => item.id === command.programmeId), documents);
  if (!scope) throw new Error('The prepared programme no longer has a working season.');
  if (command.type === 'worksheet.create') {
    onlyFields(command, ['type', 'programmeId', 'targetId'], 'Worksheet creation');
    const targets = state.source.preparationTargets.find(item => item.programmeId === command.programmeId);
    if (!targets || !targets.targets.some(item => item.id === command.targetId))
      throw new Error('Choose an available working round or event.');
    let resultId = command.targetId;
    if (scope.mode === 'rs') {
      const results = documents[`data/seasons/${scope.year}/season.json`].rallyesport.results || [];
      const prefix = `${command.targetId}-classification`;
      resultId = prefix;
      for (let suffix = 2; results.some(item => item.id === resultId); suffix++) resultId = `${prefix}-${suffix}`;
    }
    const sheet = AI.preparationWorksheet(documents, command.programmeId, scope.year, scope.mode, command.targetId, resultId);
    prep.worksheets = [...(prep.worksheets || []), sheet];
  } else if (command.type === 'worksheet.update') {
    onlyFields(command, ['type', 'programmeId', 'worksheet'], 'Worksheet changes');
    const index = (prep.worksheets || []).findIndex(item => item.programmeId === command.programmeId);
    const before = index < 0 ? null : prep.worksheets[index], after = command.worksheet;
    if (!before || !after || typeof after !== 'object' || Array.isArray(after))
      throw new Error('The private worksheet is missing.');
    for (const field of ['programmeId', 'year', 'mode', 'targetId', 'resultId', 'stages']) {
      if (JSON.stringify(before[field]) !== JSON.stringify(after[field]))
        throw new Error('Worksheet changes cannot replace its selected target or stages.');
    }
    if (JSON.stringify(before) === JSON.stringify(after)) throw new Error('No worksheet changes were made.');
    prep.worksheets[index] = clone(after);
  } else throw new Error('Unsupported worksheet operation.');
  const errors = AI.validateDocuments(documents).filter(issue => issue.level === 'error');
  if (errors.length) throw new Error(errors.map(issue => `${issue.path}: ${issue.msg}`).join('\n'));
  const next = clone(state);
  next.source.preparationWorksheets = clone(prep.worksheets);
  return { documents, changedPaths: [path], state: next,
    description: command.type === 'worksheet.create' ? 'Created a private results worksheet' : 'Saved a private results worksheet' };
}

function serialize(state, prior) {
  const programmes = state.programmes.filter(item => item.privatePreparation);
  const programmeIds = new Set(programmes.map(item => item.id));
  return {
    version: 1,
    ...(state.vehicles.some(item => item.privatePreparation) ? { vehicles: state.vehicles
      .filter(item => item.privatePreparation).map(({ id, name, notes }) => ({ id, name, notes })) } : {}),
    ...(state.seasons.some(item => item.privatePreparation) ? { seasons: state.seasons.filter(item => item.privatePreparation)
      .map(item => ({ id: item.id, name: item.name, league: item.league, year: item.year })) } : {}),
    events: state.events.filter(item => item.privatePreparation).map(item => ({
      id: item.id, seasonId: item.seasonId, name: item.name, date: item.date, venue: item.venue
    })),
    programmes: programmes.map(item => ({
      id: item.id, seasonId: item.seasonId, eventId: item.eventId, name: item.name,
      ...(item.date !== undefined ? { date: item.date } : {}),
      ...(item.venue !== undefined ? { venue: item.venue } : {}),
      runs: item.runs.map(run => ({ id: run.id, label: run.label, included: run.included,
        ...(run.retired !== undefined ? { retired: run.retired } : {}) })),
      startList: item.startList,
      ...(item.copiedFrom ? { copiedFrom: item.copiedFrom } : {})
    })),
    entries: state.entries.filter(item => programmeIds.has(item.programmeId)).map(item => ({
      id: item.id, programmeId: item.programmeId, car: item.car,
      driverId: item.driverId, driverLabel: item.driverLabel,
      codriverId: item.codriverId, codriverLabel: item.codriverLabel,
      className: item.className, vehicleId: item.vehicleId, vehicleLabel: item.vehicleLabel,
      ...(item.copiedFrom ? { copiedFrom: item.copiedFrom } : {})
    })),
    ...(prior?.worksheets ? { worksheets: clone(prior.worksheets) } : {}),
    ...(prior?.adjustments ? { adjustments: clone(prior.adjustments) } : {}),
    ...(prior?.adjustmentArchive ? { adjustmentArchive: clone(prior.adjustmentArchive) } : {}),
    ...(prior?.classAssignments ? { classAssignments: clone(prior.classAssignments) } : {}),
    ...(state.policies.some(item => item.privatePreparation) ? {
      simpleProfiles: state.policies.filter(item => item.privatePreparation).map(item => {
        const existing = (prior?.simpleProfiles || []).find(profile => profile.id === item.id);
        return existing ? clone(existing) : {
          id: item.id, seasonId: item.seasonId, name: item.name, kind: item.kind, classScale: clone(item.classScale),
          overallScale: clone(item.overallScale),
          classScales: Object.entries(item.classScales || {}).map(([className, scale]) => ({
            className, scale: clone(scale)
          }))
        };
      })
    } : {})
  };
}

function reviewClassAssignment(source, state, command) {
  onlyFields(command, ['type', 'entryId', 'className', 'confirmReplace'], 'Class assignment');
  if (typeof command.entryId !== 'string' || typeof command.className !== 'string' ||
      command.className !== command.className.trim() || command.className.length > 80 ||
      /[\u0000-\u001f\u007f]/.test(command.className) ||
      command.confirmReplace !== undefined && typeof command.confirmReplace !== 'boolean')
    throw new Error('Enter a class of at most 80 characters.');
  const entry = state.entries.find(item => item.id === command.entryId);
  const identity = entry && assignmentSource(state, source.documents, entry);
  if (!identity) throw new Error('This car is missing or ambiguous in its working classification.');
  const documents = clone(source.documents);
  const prep = documents[path] || { version: 1, events: [], programmes: [], entries: [] };
  const sameKey = item => item.year === identity.year && item.mode === identity.mode &&
    item.resultId === identity.resultId && item.car === identity.car;
  const existing = (prep.classAssignments || []).find(sameKey);
  if (existing && existing.sourceFingerprint !== identity.sourceFingerprint && command.confirmReplace !== true)
    throw new Error('This car’s source details changed. Compare them before replacing the draft assignment.');
  if ((!existing && !command.className) || existing && existing.className === command.className &&
      existing.sourceFingerprint === identity.sourceFingerprint)
    throw new Error('No class assignment changes were made.');
  const records = (prep.classAssignments || []).filter(item => !sameKey(item));
  if (command.className) records.push({ ...identity, className: command.className });
  prep.classAssignments = records;
  documents[path] = prep;
  const errors = AI.validateDocuments(documents).filter(issue => issue.level === 'error');
  if (errors.length) throw new Error(errors.map(issue => `${issue.path}: ${issue.msg}`).join('\n'));
  const next = clone(state);
  syncClassAssignments(next, documents);
  return { documents, changedPaths: [path], state: next, description: 'Saved a private car-class assignment draft' };
}

function removeUnmatchedClassAssignment(source, state, command) {
  onlyFields(command, ['type', 'year', 'mode', 'resultId', 'car', 'confirmRemove'], 'Class draft removal');
  if (!Number.isInteger(command.year) || !['nr', 'rs'].includes(command.mode) ||
      typeof command.resultId !== 'string' || typeof command.car !== 'string' || command.confirmRemove !== true)
    throw new Error('Confirm the unmatched class draft to remove.');
  const sameKey = item => item.year === command.year && item.mode === command.mode &&
    item.resultId === command.resultId && item.car === command.car;
  if ((state.source.unmatchedClassAssignments || []).filter(sameKey).length !== 1)
    throw new Error('The unmatched class draft changed. Refresh and review it again.');
  const documents = clone(source.documents), prep = documents[path];
  if (!prep || (prep.classAssignments || []).filter(sameKey).length !== 1)
    throw new Error('The unmatched class draft is missing or ambiguous.');
  prep.classAssignments = prep.classAssignments.filter(item => !sameKey(item));
  const errors = AI.validateDocuments(documents).filter(issue => issue.level === 'error');
  if (errors.length) throw new Error(errors.map(issue => `${issue.path}: ${issue.msg}`).join('\n'));
  const next = clone(state);
  syncClassAssignments(next, documents);
  return { documents, changedPaths: [path], state: next, description: 'Removed an unmatched private class draft' };
}

function applySimpleScoring(source, state, command) {
  onlyFields(command, ['type', 'seasonId', 'policyId'], 'Simple scoring');
  const match = typeof command.seasonId === 'string' && /^season:(nr|rs):(\d{4})$/.exec(command.seasonId);
  if (!match || typeof command.policyId !== 'string') throw new Error('Choose a season and a saved points draft.');
  const mode = match[1], year = Number(match[2]), prep = source.documents[path];
  if (!prep) throw new Error('The saved points draft is missing.');
  const assignments = (prep.classAssignments || []).filter(item => item.year === year && item.mode === mode);
  if ((state.source.unmatchedClassAssignments || []).some(item => item.year === year && item.mode === mode))
    throw new Error('Review the unmatched class drafts for this season before applying points.');
  for (const assignment of assignments) {
    const matches = state.entries.filter(entry => {
      const identity = assignmentSource(state, source.documents, entry);
      return identity && identity.year === year && identity.mode === mode &&
        identity.resultId === assignment.resultId && identity.car === assignment.car;
    });
    if (matches.length !== 1 || assignmentSource(state, source.documents, matches[0]).sourceFingerprint !== assignment.sourceFingerprint)
      throw new Error('A class draft has changed or ambiguous source details. Review it before applying points.');
  }
  const result = AI.applyPreparationSimpleScoring(source.documents, command.seasonId, command.policyId);
  return { ...result, category: 'simple-scoring', simpleScoring: { seasonId: command.seasonId, policyId: command.policyId },
    description: `Applied simple ${mode.toUpperCase()} points and car classes to the working season` };
}

function reviewPreparation(source, state, operation) {
  const command = operation.command, fields = allowed[command.type];
  if (!fields) throw new Error('This preparation operation is not supported.');
  onlyFields(command, fields, 'Preparation operation');
  if (command.type === 'policy.create') {
    const policy = command.policy;
    onlyFields(policy, ['id', 'seasonId', 'name', 'kind', 'classScale', 'classScales', 'classTail',
      'overallScale', 'overallTail', 'classPopulation', 'overallPopulation', 'classOnly',
      'tiePolicy', 'rounding', 'dnfPoints', 'excludedPoints', 'evidence'], 'Draft points profile');
    if (policy.kind !== 'simple-v1' || policy.classPopulation !== 'all' ||
        policy.overallPopulation !== 'all' || !Array.isArray(policy.classOnly) || policy.classOnly.length ||
        policy.tiePolicy !== 'unresolved' || JSON.stringify(policy.rounding) !== '{"phase":"none"}' ||
        policy.classTail !== null || policy.overallTail !== null ||
        policy.dnfPoints !== null || policy.excludedPoints !== null || policy.evidence !== '')
      throw new Error('Only an unactivated simple points draft is supported here.');
  }
  if (command.type === 'season.create' && (command.classSourceSeasonId ||
      !['National Rally', 'RallyeSport'].includes(command.league) || !/^\d{4}$/.test(command.year || '')))
    throw new Error('Choose a competition and year without copying unreviewed sporting settings.');
  if (command.type === 'event.update') {
    if (!state.events.some(item => item.id === command.eventId && item.privatePreparation))
      throw new Error('Only private draft rallies can be edited here.');
    onlyFields(command.patch, ['name', 'date', 'venue'], 'Rally changes');
  }
  if (command.type === 'vehicle.update') {
    if (!state.vehicles.some(item => item.id === command.vehicleId && item.privatePreparation))
      throw new Error('Only private vehicle records can be edited here.');
    onlyFields(command.patch, ['name', 'notes'], 'Vehicle changes');
  }
  if (command.type === 'programme.configure') onlyFields(command.patch, ['name', 'date', 'venue'], 'Programme changes');
  if (command.type === 'run.update') onlyFields(command.patch, ['label', 'included'], 'Planned stage changes');
  if (command.type === 'entry.update') onlyFields(command.patch, crewFields.filter(field => field !== 'id'), 'Crew changes');
  if (command.type === 'entries.add') {
    if (!Array.isArray(command.entries)) throw new Error('A list of draft crews is required.');
    command.entries.forEach(entry => onlyFields(entry, crewFields, 'Draft crew'));
  }
  if (command.type === 'programme.prestage') {
    if (!Array.isArray(command.runs) || !Array.isArray(command.entries)) throw new Error('Select stages and crews to copy.');
    command.runs.forEach(run => onlyFields(run, ['id', 'sourceRunId'], 'Stage selection'));
    command.entries.forEach(entry => onlyFields(entry, ['id', 'sourceEntryId'], 'Crew selection'));
  }
  if (!['season.create', 'policy.create', 'vehicle.create', 'vehicle.update', 'event.create', 'event.update', 'programme.create', 'programme.prestage'].includes(command.type)) {
    const entry = command.type === 'entry.update' && state.entries.find(item => item.id === command.entryId);
    const programmeId = entry ? entry.programmeId : command.programmeId;
    if (!state.programmes.some(item => item.id === programmeId && item.privatePreparation))
      throw new Error('Only a private draft programme can be changed through this setup.');
  }
  const result = applyCommand(state, command, {
    operationId: operation.operationId, actor: source.actor, at: new Date().toISOString()
  });
  if (command.type === 'season.create') result.state.seasons.find(item => item.id === command.id).privatePreparation = true;
  if (command.type === 'policy.create') result.state.policies.find(item => item.id === command.policy.id).privatePreparation = true;
  if (command.type === 'vehicle.create') result.state.vehicles.find(item => item.id === command.id).privatePreparation = true;
  if (command.type === 'event.create') result.state.events.find(item => item.id === command.id).privatePreparation = true;
  if (command.type === 'programme.create' || command.type === 'programme.prestage')
    result.state.programmes.find(item => item.id === command.id).privatePreparation = true;
  const before = publicState(state), after = publicState(result.state);
  for (const key of ['seasons', 'events', 'programmes', 'people', 'vehicles', 'policies', 'entries']) {
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key]))
      throw new Error('Preparation must not change existing records or classifications.');
  }
  const documents = clone(source.documents), prior = documents[path];
  const prepared = serialize(result.state, prior);
  if (JSON.stringify(prior) === JSON.stringify(prepared)) throw new Error('No private preparation changes were made.');
  documents[path] = prepared;
  const errors = AI.validateDocuments(documents).filter(issue => issue.level === 'error');
  if (errors.length) throw new Error(errors.map(issue => `${issue.path}: ${issue.msg}`).join('\n'));
  return { documents, changedPaths: [path], state: result.state, description: result.description };
}

module.exports = { addPreparation, publicState, reviewPreparation, reviewWorksheet, reviewClassAssignment, removeUnmatchedClassAssignment, applySimpleScoring,
  preparationCommands: new Set(Object.keys(allowed)) };
