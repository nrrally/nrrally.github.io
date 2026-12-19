'use strict';

const { createTimingBaseline, importWorkingTiming, reviewLegacyTiming } = require('./legacy-timing-bridge.cjs');
const { derive, impact } = require('./derive.cjs');
const { calculateProgramme } = require('./calculate.cjs');
const { validateScratch, validateFormScratch, checkScratchTargets } = require('./buffers.cjs');
const { addPreparation, publicState, reviewPreparation, reviewWorksheet, reviewClassAssignment, removeUnmatchedClassAssignment, applySimpleScoring,
  preparationCommands } = require('./preparation.cjs');
const { applyCommand, checkState } = require('./commands.cjs');
const AI = require('../../assets/ai-import.js');
const E = require('../../assets/engine.js');
const MI = require('../../assets/membership-identifiers.js');
const ADMIN_HOST_CONTRACT = 'nrrally-v2-host-31';
const NUMBERS_PATH = 'data/membership-numbers.json';
const clone = value => JSON.parse(JSON.stringify(value));
const fail = (message, code = 'unsupported_operation') => {
  const error = new Error(message);
  error.code = code;
  throw error;
};

function mergeSports(states) {
  const merged = clone(states[0]);
  const fingerprints = Object.create(null);
  for (const [index, state] of states.entries()) {
    if (JSON.stringify(state.people) !== JSON.stringify(merged.people))
      fail('The shared competitor registry differs between imported seasons.');
    const seasonIds = state.source.legacyDisplaySeasonIds;
    for (const seasonId of seasonIds)
      fingerprints[seasonId] = { seasonIds: clone(seasonIds), fingerprint: state.source.legacyDisplayFingerprint };
    if (!index) continue;
    for (const key of ['seasons', 'events', 'programmes', 'policies', 'entries']) {
      const ids = new Set(merged[key].map(item => item.id));
      if (state[key].some(item => ids.has(item.id))) fail('Imported season identifiers overlap.');
      merged[key].push(...clone(state[key]));
    }
    merged.version = Math.max(merged.version, state.version);
  }
  merged.source.legacyDisplayBySeason = fingerprints;
  checkState(merged);
  return merged;
}

function scoringTransition(documents, year, mode) {
  const season = documents[`data/seasons/${year}/season.json`];
  const rounds = {};
  for (const meta of season.rounds || []) {
    const round = documents[`data/seasons/${year}/rounds/${meta.id}.json`];
    if (round) rounds[meta.id] = round;
  }
  const model = E.buildSeason({ season, rounds, people: documents['data/people.json'],
    nrPointsUnconfigured: AI.nrRulesReviewRequired(season) });
  if (mode === 'rs') {
    const rs = model.rallyesport, score = rs.scoring, tables = score.standings || score.provisionalStandings;
    return {
      status: score.status, reason: score.reason,
      rounds: rs.results.map(result => {
        const eventScores = score.results.find(item => item.resultId === result.id);
        return { id: result.id, entries: result.entries.map(entry => {
          const item = eventScores?.entries?.find(value => value.car === String(entry.car));
          return { car: String(entry.car), className: item?.driverEligibility?.scoringClass ||
            entry.scoredClass || entry.class || '', points: item?.driverPoints ?? null };
        }) };
      }),
      drivers: (tables?.overallDrivers || []).map(row => ({ id: row.id, name: row.name, total: row.points, rank: row.rank })),
      codrivers: (tables?.overallCodrivers || []).map(row => ({ id: row.id, name: row.name, total: row.points, rank: row.rank }))
    };
  }
  return {
    rounds: model.rounds.map(round => ({ id: round.id, entries: round.entries.map(entry => ({
      car: entry.car, className: entry.cls, points: entry.points?.total ?? null
    })) })),
    drivers: model.standings.drivers.map(row => ({ id: row.id, name: row.name, total: row.total, rank: row.rank })),
    codrivers: model.standings.codrivers.map(row => ({ id: row.id, name: row.name, total: row.total, rank: row.rank }))
  };
}

function createAdminTransport(host) {
  const intents = new Map(), receipts = new Map(), timing = new Map(), forms = new Map();
  let scope;
  function currentFrom(source) {
    const archives = new Map(), sports = new Map();
    if (source.documents['data/seasons/2026/season.json']) {
      const archive = createTimingBaseline(source.documents, source.revision, 2026);
      archives.set(2026, archive);
      sports.set(2026, importWorkingTiming(archive, source.documents));
    }
    const years = [...new Set(AI.preparationCatalog(source.documents).map(item => item.year))];
    for (const year of years) {
      const season = source.documents[`data/seasons/${year}/season.json`], rs = season.rallyesport;
      if (rs !== undefined && (!rs || !Array.isArray(rs.events) || !Array.isArray(rs.results) ||
          rs.entryLists !== undefined && !Array.isArray(rs.entryLists)) ||
          sports.size && !(season.rounds || []).some(round => round.results) &&
          !(rs?.results || []).length && !(rs?.entryLists || []).length) continue;
      const futureArchive = createTimingBaseline(source.documents, source.revision, year);
      archives.set(year, futureArchive);
      sports.set(year, importWorkingTiming(futureArchive, source.documents));
    }
    if (!sports.size) fail('No supported working season is available for the v2 workspace.');
    const state = addPreparation(mergeSports([...sports.values()]), source.documents);
    const numbers = source.documents[NUMBERS_PATH];
    const numberIssues = MI.validateNumbersDoc(numbers, source.documents['data/people.json']);
    for (const person of state.people) {
      if (numberIssues.length) {
        person.privateNumbersIssue = numberIssues[0];
        continue;
      }
      const saved = numbers?.people?.[person.sourceId];
      person.privateNumbers = { msaNumber: saved?.msaNumber || '', rsNumbers: clone(saved?.rsNumbers || []) };
    }
    state.source.description = 'Authenticated admin working copy; reviewed changes remain unpublished until the existing Review & publish.';
    state.source.activeRally = clone(source.documents['data/site.json'].activeRally || null);
    const site = source.documents['data/site.json'];
    state.source.siteBasics = { siteName: site.siteName || '', tagline: site.tagline || '',
      intro: site.info?.intro || '', email: site.contact?.email || '', contactNote: site.contact?.note || '' };
    state.source.siteLinks = { social: clone(site.social || []), document: clone(site.info?.documents || []) };
    const preparation = source.documents[AI.preparationPath];
    const available = record => state.programmes.some(item =>
      item.seasonId === `season:${record.mode}:${record.year}` &&
      item.sourceEvidence?.sourceId === record.resultId);
    state.source.unmatchedAdjustments = clone((preparation?.adjustments || []).filter(record => !available(record)));
    state.source.unmatchedAdjustmentArchive = clone((preparation?.adjustmentArchive || [])
      .filter(item => !available(item.record)));
    return { source, archives, sports, state };
  }
  function current() {
    return currentFrom(host.read(ADMIN_HOST_CONTRACT));
  }
  function review(operation) {
    const { source, archives, sports, state } = current();
    if (!operation || typeof operation.operationId !== 'string' || !operation.operationId ||
        operation.expectedRevision !== source.revision)
      fail('The working copy changed. Refresh and review this edit again.', 'revision_conflict');
    const command = operation.command;
    if (!command || !['classification.correct', 'times.set', 'entries.setStatus', 'programme.linkTiming', 'programme.detachTiming', 'rs.snapshot.update', 'linked.run.add', 'linked.entry.add', 'nr.run.add', 'nr.entry.add', 'rs.run.add', 'rs.entry.add', 'run.update', 'person.update', 'person.create', 'person.numbers', 'person.identity', 'person.photo', 'finality.confirm', 'activeRally.update', 'site.updateBasics', 'site.updateLink', 'penalty.add', 'penalty.setActive', 'penalty.reconcile', 'penalty.reconcileUnmatched', 'season.materialize'].includes(command.type) &&
        !preparationCommands.has(command.type) && !['calendar.update', 'worksheet.create', 'worksheet.update', 'worksheet.convert', 'worksheet.createCalendar', 'worksheet.start',
          'classAssignment.set', 'classAssignment.removeUnmatched', 'classAssignment.apply', 'simpleScoring.apply'].includes(command.type))
      fail('This operation is not integrated yet. Use the existing admin for this task.');
    const biography = command.type === 'person.update';
    const personCreate = command.type === 'person.create';
    const personNumbers = command.type === 'person.numbers';
    const personIdentity = command.type === 'person.identity';
    const personPhoto = command.type === 'person.photo';
    const finality = command.type === 'finality.confirm';
    const activeRally = command.type === 'activeRally.update';
    const siteBasics = command.type === 'site.updateBasics';
    const siteLink = command.type === 'site.updateLink';
    const adjustment = ['penalty.add', 'penalty.setActive'].includes(command.type);
    const reconciliation = ['penalty.reconcile', 'penalty.reconcileUnmatched'].includes(command.type);
    const materialize = command.type === 'season.materialize';
    const preparation = preparationCommands.has(command.type) &&
      (command.type !== 'run.update' || state.programmes.some(item =>
        item.id === command.programmeId && item.privatePreparation));
    const worksheet = ['worksheet.create', 'worksheet.update'].includes(command.type);
    const worksheetStart = command.type === 'worksheet.start';
    const worksheetConvert = command.type === 'worksheet.convert';
    const calendarWorksheet = command.type === 'worksheet.createCalendar';
    const calendarUpdate = command.type === 'calendar.update';
    const classificationUpdate = command.type === 'classification.correct';
    const classAssignment = ['classAssignment.set', 'classAssignment.removeUnmatched'].includes(command.type);
    const classApply = command.type === 'classAssignment.apply';
    const simpleScoring = command.type === 'simpleScoring.apply';
    let result;
    if (classificationUpdate) {
      if (Object.keys(command).sort().join(',') !== 'change,programmeId,reason,type')
        fail('Choose a classification and review its correction.');
      const programme = state.programmes.find(item => item.id === command.programmeId && !item.privatePreparation);
      const season = programme && state.seasons.find(item => item.id === programme.seasonId);
      const mode = season?.id.startsWith('season:nr:') ? 'nr' : season?.id.startsWith('season:rs:') ? 'rs' : '';
      if (!programme?.sourceEvidence?.sourceId || !season || !mode) fail('Choose a saved classification.');
      const spec = { year: Number(season.year), mode, resultId: programme.sourceEvidence.sourceId,
        change: command.change, reason: command.reason };
      const change = AI.updateWorkingClassification(source.documents, spec);
      result = { ...change, state: currentFrom({ ...source, documents: change.documents }).state,
        category: 'classification-update', classificationUpdate: spec,
        description: 'Corrected saved classification details' };
    } else if (simpleScoring || classApply) {
      if (classApply) {
        if (Object.keys(command).sort().join(',') !== 'seasonId,type' || typeof command.seasonId !== 'string')
          fail('Choose a season with saved car-class drafts.');
        const change = AI.applyPreparationClasses(source.documents, command.seasonId);
        result = { ...change, category: 'class-assignments',
          classAssignments: { seasonId: command.seasonId }, description: 'Applied reviewed car classes' };
      } else result = applySimpleScoring(source, state, command);
      const year = Number(command.seasonId.slice(-4));
      const mode = command.seasonId.startsWith('season:rs:') ? 'rs' : 'nr';
      const season = result.documents[`data/seasons/${year}/season.json`];
      result.scoringTransition = { before: scoringTransition(source.documents, year, mode),
        after: scoringTransition(result.documents, year, mode),
        policy: mode === 'rs' ? season.rallyesport.simpleScoring || null : season.simpleScoring || null,
        pointsUnconfigured: mode === 'nr' ? AI.nrRulesReviewRequired(season) :
          E.calculateRallyeSportScoring(season.rallyesport, season,
            result.documents['data/people.json']).status === 'unconfigured' };
      result.state = currentFrom({ ...source, documents: result.documents }).state;
    } else if (calendarUpdate) {
      if (Object.keys(command).sort().join(',') !== 'eventId,patch,type' || typeof command.eventId !== 'string')
        fail('Choose an existing rally and review its calendar details.');
      const event = state.events.filter(item => item.id === command.eventId && !item.privatePreparation);
      if (event.length !== 1 || typeof event[0].sourceId !== 'string')
        fail('The working rally is missing or ambiguous.');
      const spec = { seasonId: event[0].seasonId, eventId: event[0].sourceId, patch: command.patch };
      const change = AI.updateWorkingCalendarEvent(source.documents, spec.seasonId, spec.eventId, spec.patch);
      result = { ...change, state: currentFrom({ ...source, documents: change.documents }).state,
        category: 'calendar-update', calendarUpdate: spec,
        description: Object.hasOwn(spec.patch, 'entryEvidence') ? 'Reviewed rally entry evidence' :
          Object.hasOwn(spec.patch, 'addRound') ? 'Added an NR calendar round without results' : 'Updated working rally details' };
    } else if (worksheetStart) {
      if (Object.keys(command).sort().join(',') !== 'eventId,id,stageCount,targetId,type')
        fail('Choose an existing rally and round, and enter its stage count.');
      const event = state.events.find(item => item.id === command.eventId && !item.privatePreparation);
      const target = event?.worksheetTargets?.find(item => item.id === command.targetId && !item.programmeId);
      if (!target) fail('That target has changed, already has a worksheet, or does not belong to this rally.');
      const prepared = reviewPreparation(source, state, { ...operation, command: {
        type: 'programme.create', id: command.id, eventId: event.id,
        name: event.seasonId.startsWith('season:nr:') ? `${event.name} · ${target.label}` : event.name,
        stageCount: command.stageCount
      } });
      const next = { ...source, documents: prepared.documents };
      result = reviewWorksheet(next, currentFrom(next).state,
        { type: 'worksheet.create', programmeId: command.id, targetId: target.id });
      result.state = currentFrom({ ...source, documents: result.documents }).state;
    } else if (calendarWorksheet) {
      if (Object.keys(command).sort().join(',') !== 'championship,programmeId,type' ||
          typeof command.programmeId !== 'string' ||
          command.championship !== null && typeof command.championship !== 'boolean')
        fail('Review the planned rally and championship status.');
      const change = AI.createPreparationCalendarWorksheet(source.documents, command.programmeId, command.championship);
      result = { ...change, state: currentFrom({ ...source, documents: change.documents }).state,
        category: 'calendar-worksheet',
        calendarWorksheet: { programmeId: command.programmeId, championship: command.championship },
        description: `Created working calendar target ${change.targetId} and a private worksheet` };
    } else if (worksheetConvert) {
      if (Object.keys(command).sort().join(',') !== 'confirmComplete,programmeId,type' ||
          command.confirmComplete !== true || typeof command.programmeId !== 'string')
        fail('Confirm that the complete worksheet classification was reviewed.');
      const conversion = AI.materializePreparationWorksheet(source.documents, command.programmeId);
      const errors = AI.validateDocuments(conversion.documents).filter(issue => issue.level === 'error');
      if (errors.length) fail(errors.map(issue => `${issue.path}: ${issue.msg}`).join('\n'));
      const after = currentFrom({ ...source, documents: conversion.documents });
      result = { ...conversion, state: after.state, category: 'worksheet-convert',
        worksheetConversion: { programmeId: command.programmeId },
        description: 'Created a reviewed working classification from the private worksheet' };
    } else if (materialize) {
      if (Object.keys(command).sort().join(',') !== 'confirmPlaceholders,from,makeCurrent,seasonId,type' ||
          command.confirmPlaceholders !== true || !Number.isInteger(command.from) ||
          typeof command.makeCurrent !== 'boolean')
        fail('Confirm that copied settings are placeholders, not approved rules.');
      const plan = state.seasons.find(item => item.id === command.seasonId && item.privatePreparation);
      const year = Number(plan?.year);
      if (!plan || !Number.isInteger(year) || year < 2027 || year > 2100)
        fail('Choose a private future-season plan for an eligible year.');
      const seasonCreate = { year, from: command.from, makeCurrent: command.makeCurrent };
      const fresh = AI.createEmptySeason(source.documents, year, command.from, command.makeCurrent);
      const documents = clone(source.documents);
      documents['data/site.json'] = fresh.site;
      documents[`data/seasons/${year}/season.json`] = fresh.season;
      const errors = AI.validateDocuments(documents).filter(issue => issue.level === 'error');
      if (errors.length) fail(errors.map(issue => `${issue.path}: ${issue.msg}`).join('\n'));
      result = { documents, changedPaths: ['data/site.json', `data/seasons/${year}/season.json`],
        state: addPreparation(mergeSports([...sports.values()]), documents), seasonCreate,
        category: 'season-create', description: 'Created an empty working season with unapproved placeholder settings' };
    } else if (activeRally) {
      if (Object.keys(command).sort().join(',') !== 'enabled,name,type,url')
        fail('Review the active-rally notice and destination.');
      const spec = { enabled: command.enabled, name: command.name, url: command.url };
      const change = AI.updateWorkingActiveRally(source.documents, spec.enabled, spec.name, spec.url);
      result = { ...change, state: currentFrom({ ...source, documents: change.documents }).state,
        category: 'active-rally-update', activeRallyUpdate: spec,
        description: 'Updated the active-rally notice' };
    } else if (personNumbers) {
      if (Object.keys(command).sort().join(',') !== 'msaNumber,personId,rsNumbers,type')
        fail('Review the private competitor numbers.');
      const person = state.people.filter(item => item.id === command.personId);
      if (person.length !== 1 || !person[0].sourceId || person[0].mergedInto)
        fail('The existing competitor identity is missing or ambiguous.');
      const spec = { personId: person[0].sourceId, msaNumber: command.msaNumber, rsNumbers: command.rsNumbers };
      const next = MI.updateNumbers(source.documents[NUMBERS_PATH], source.documents['data/people.json'],
        spec.personId, spec.msaNumber, spec.rsNumbers);
      if (JSON.stringify(next) === JSON.stringify(source.documents[NUMBERS_PATH] || null))
        fail('No private competitor numbers changed.');
      const documents = clone(source.documents);
      documents[NUMBERS_PATH] = next;
      result = { documents, changedPaths: [NUMBERS_PATH], category: 'person-numbers',
        personNumbers: spec, state: currentFrom({ ...source, documents }).state,
        description: 'Updated private competitor numbers' };
    } else if (finality) {
      if (Object.keys(command).sort().join(',') !== 'confirmFinal,note,programmeId,type' ||
          command.confirmFinal !== true)
        fail('Confirm that this exact classification is final.');
      const programme = state.programmes.filter(item => item.id === command.programmeId);
      const season = programme.length === 1 && state.seasons.find(item => item.id === programme[0].seasonId);
      const year = Number(season?.year);
      const mode = season?.id === `season:nr:${year}` ? 'nr' :
        season?.id === `season:rs:${year}` ? 'rs' : '';
      const resultId = programme[0]?.sourceEvidence?.sourceId;
      if (!Number.isInteger(year) || !['nr', 'rs'].includes(mode) || typeof resultId !== 'string' ||
          programme[0].privatePreparation || programme[0].sourceEvidence.sourceStatus === 'entry list only')
        fail('Choose an existing classification before confirming finality.');
      const spec = { year, mode, resultId, note: command.note };
      const change = AI.confirmWorkingFinality(source.documents, year, mode, resultId, command.note);
      const before = scoringTransition(source.documents, year, mode);
      const after = scoringTransition(change.documents, year, mode);
      result = { ...change, state: currentFrom({ ...source, documents: change.documents }).state,
        category: 'finality-confirm', finalityConfirmation: spec,
        scoringTransition: { before, after },
        description: 'Confirmed this classification final' };
    } else if (siteBasics) {
      if (Object.keys(command).sort().join(',') !== 'patch,type')
        fail('Review the site text and contact details.');
      const change = AI.updateWorkingSiteBasics(source.documents, command.patch);
      result = { ...change, state: currentFrom({ ...source, documents: change.documents }).state,
        category: 'site-basics', siteBasics: command.patch, description: 'Updated site text and contact details' };
    } else if (siteLink) {
      if (Object.keys(command).sort().join(',') !== 'index,kind,patch,type')
        fail('Review the site link details.');
      const spec = { kind: command.kind, index: command.index, patch: command.patch };
      const change = AI.updateWorkingSiteLink(source.documents, spec.kind, spec.index, spec.patch);
      result = { ...change, state: currentFrom({ ...source, documents: change.documents }).state,
        category: 'site-link', siteLink: spec, description: 'Updated a site link' };
    } else if (personPhoto) {
      if (Object.keys(command).sort().join(',') !== 'b64,personId,type')
        fail('Review the competitor photo.');
      const person = state.people.filter(item => item.id === command.personId);
      if (person.length !== 1 || !person[0].sourceId || person[0].mergedInto)
        fail('The existing competitor identity is missing or ambiguous.');
      const spec = { personId: person[0].sourceId, b64: command.b64 };
      const change = AI.updateWorkingPersonPhoto(source.documents, spec.personId, spec.b64);
      result = { ...change, state: currentFrom({ ...source, documents: change.documents }).state,
        category: 'person-photo', personPhoto: spec,
        description: command.b64 === null ? 'Removed a competitor photo' : 'Updated a competitor photo' };
    } else if (personIdentity) {
      if (Object.keys(command).sort().join(',') !== 'aliases,name,personId,type')
        fail('Review the competitor name and alternate spellings.');
      const person = state.people.filter(item => item.id === command.personId);
      if (person.length !== 1 || !person[0].sourceId || person[0].mergedInto)
        fail('The existing competitor identity is missing or ambiguous.');
      const spec = { personId: person[0].sourceId, name: command.name, aliases: command.aliases };
      const change = AI.updateWorkingPersonIdentity(source.documents, spec.personId, spec.name, spec.aliases);
      result = { ...change, state: currentFrom({ ...source, documents: change.documents }).state,
        category: 'person-identity', personIdentity: spec,
        description: 'Updated a competitor name and alternate spellings' };
    } else if (personCreate) {
      if (Object.keys(command).sort().join(',') !== 'bio,name,type')
        fail('Review the new competitor name and biography.');
      const change = AI.createWorkingPerson(source.documents, command.name, command.bio);
      result = { ...change, state: currentFrom({ ...source, documents: change.documents }).state,
        category: 'person-create', personCreate: { name: command.name, bio: command.bio },
        description: 'Added a new competitor profile' };
    } else if (biography) {
      if (Object.keys(command).sort().join(',') !== 'patch,personId,type' || !command.patch ||
          Object.keys(command.patch).join(',') !== 'bio' || typeof command.patch.bio !== 'string' ||
          command.patch.bio.length > 700)
        fail('Only an existing profile biography of at most 700 characters is supported here.');
      const person = state.people.filter(item => item.id === command.personId);
      if (person.length !== 1 || !person[0].sourceId || person[0].mergedInto)
        fail('The existing competitor identity is missing or ambiguous.');
      const legacy = source.documents['data/people.json'];
      const matches = legacy && Array.isArray(legacy.people) ?
        legacy.people.filter(item => item.id === person[0].sourceId) : [];
      if (matches.length !== 1 || (matches[0].bio || '') !== (person[0].bio || '') ||
          matches[0].name !== person[0].name)
        fail('The existing profile changed. Refresh and review it again.', 'revision_conflict');
      const applied = applyCommand(state, command, {
        operationId: operation.operationId, actor: source.actor, at: new Date().toISOString()
      });
      if (!applied.changed) fail('No biography changes were made.');
      const documents = clone(source.documents);
      documents['data/people.json'].people.find(item => item.id === person[0].sourceId).bio =
        applied.state.people.find(item => item.id === command.personId).bio;
      const errors = AI.validateDocuments(documents).filter(issue => issue.level === 'error');
      if (errors.length) fail(errors.map(issue => `${issue.path}: ${issue.msg}`).join('\n'));
      result = { documents, changedPaths: ['data/people.json'], state: applied.state,
        description: 'Updated an existing profile biography' };
    } else if (reconciliation) {
      const unmatched = command.type === 'penalty.reconcileUnmatched';
      const fields = unmatched ? 'car,confirmArchive,mode,reason,resultId,type,year' :
        'car,confirmArchive,programmeId,reason,type';
      if (Object.keys(command).sort().join(',') !== fields ||
          command.confirmArchive !== true || typeof command.car !== 'string' ||
          typeof command.reason !== 'string' || !command.reason.trim() || command.reason.length > 150 ||
          /[\u0000-\u001f\u007f]/.test(command.reason) ||
          !/^[a-zA-Z0-9._:-]{1,160}$/.test(operation.operationId) ||
          typeof source.actor !== 'string' || !source.actor.trim() || source.actor.length > 300)
        fail('Confirm the retained details and record a reason for archiving them.');
      const programme = state.programmes.find(item => item.id === command.programmeId);
      const conflicts = unmatched ? state.source.unmatchedAdjustments : programme?.staleAdjustments || [];
      const selected = conflicts.filter(item => item.car === command.car && (!unmatched ||
        item.year === command.year && item.mode === command.mode && item.resultId === command.resultId));
      const season = programme && state.seasons.find(item => item.id === programme.seasonId);
      const year = season && Number(season.year), archive = archives.get(year);
      if (selected.length !== 1 || (!unmatched && !archive))
        fail('The conflicting adjustment record is missing or ambiguous.');
      const documents = clone(source.documents), prep = documents[AI.preparationPath];
      const record = selected[0];
      const match = item => item.year === record.year && item.mode === record.mode &&
        item.resultId === record.resultId && item.car === record.car;
      if (!prep || (prep.adjustments || []).filter(match).length !== 1)
        fail('The retained adjustment record changed. Refresh and review it again.', 'revision_conflict');
      prep.adjustments = prep.adjustments.filter(item => !match(item));
      prep.adjustmentArchive = [...(prep.adjustmentArchive || []), {
        record: clone(record), reason: command.reason.trim(), actor: source.actor,
        at: new Date().toISOString(), operationId: operation.operationId
      }];
      const errors = AI.validateDocuments(documents).filter(issue => issue.level === 'error');
      if (errors.length) fail(errors.map(issue => `${issue.path}: ${issue.msg}`).join('\n'));
      if (archive) sports.set(year, importWorkingTiming(archive, documents));
      result = { documents, changedPaths: [AI.preparationPath],
        state: addPreparation(mergeSports([...sports.values()]), documents),
        category: 'adjustment-reconcile', description: 'Archived mismatched adjustment details' };
    } else if (classAssignment) result = command.type === 'classAssignment.set' ?
      reviewClassAssignment(source, state, command) : removeUnmatchedClassAssignment(source, state, command);
    else if (preparation) result = reviewPreparation(source, state, operation);
    else if (worksheet) result = reviewWorksheet(source, state, command);
    else {
      const programmeId = command.programmeId || command.targetProgrammeId ||
        (adjustment && state.entries.find(item => item.id === command.entryId)?.programmeId);
      const programme = state.programmes.find(item => item.id === programmeId);
      const season = programme && state.seasons.find(item => item.id === programme.seasonId);
      const year = season && Number(season.year), archive = archives.get(year);
      if (!archive) fail('This classification is not available for v2 timing review.');
      result = reviewLegacyTiming({ archive, documents: source.documents, revision: source.revision,
        operations: [{ id: operation.operationId, command, reason: command.reason,
          actor: source.actor, at: new Date().toISOString() }] });
      sports.set(year, result.state);
      result.state = addPreparation(mergeSports([...sports.values()]), result.documents);
      if (adjustment) result.category = 'adjustment';
    }
    checkScratchTargets([...timing.values()], state, result.state);
    return { source, result, preview: { revision: source.revision, changed: true,
      description: classificationUpdate || preparation || worksheet || worksheetStart || worksheetConvert || calendarWorksheet || calendarUpdate || biography || personCreate || personNumbers || personIdentity || personPhoto || finality || activeRally || siteBasics || siteLink || reconciliation || materialize || classAssignment || simpleScoring || classApply ? result.description : adjustment ? 'Stage reviewed time adjustment' : command.type === 'times.set' ? 'Stage reviewed timing corrections' : command.type === 'entries.setStatus' ? 'Stage reviewed classification statuses' :
        command.type === 'rs.snapshot.update' ? result.description :
        command.type === 'programme.linkTiming' ? 'Stage reviewed NR to RS timing link' :
          command.type === 'programme.detachTiming' ? 'Stage reviewed unlink keeping current RS times' :
            command.type === 'nr.entry.add' ? 'Stage reviewed additional NR crew' :
            command.type === 'rs.entry.add' ? 'Stage reviewed additional RS crew' :
            command.type === 'nr.run.add' ? 'Stage reviewed additional NR stage' :
            command.type === 'rs.run.add' ? 'Stage reviewed additional RS stage' :
              command.type === 'linked.run.add' ? 'Stage reviewed additional linked RS stage' :
              command.type === 'linked.entry.add' ? 'Stage reviewed additional linked RS crew' : 'Stage reviewed stage cancellation',
      impact: simpleScoring || classApply ? { programmes: [], standings: [] } : impact(publicState(state), publicState(result.state)),
      ...(classificationUpdate ? { classificationReview: result.classificationReview } : {}),
      ...(simpleScoring || classApply || finality ? { scoringTransition: result.scoringTransition } : {}) } };
  }
  async function request(path, body) {
    host.read(ADMIN_HOST_CONTRACT);
    if (path === '/api/bootstrap') return { capability: 'signed-in-admin-working-copy' };
    if (path === '/api/state') {
      const { source, state } = current();
      return { revision: source.revision, durability: 'admin-working-copy-in-memory',
        state, derived: derive(publicState(state)) };
    }
    if (path === '/api/simple-points-preview') {
      const { source, state } = current();
      if (!body || Object.keys(body).sort().join(',') !== 'expectedRevision,policyId,programmeId' ||
          body.expectedRevision !== source.revision)
        fail('The working copy changed. Refresh and try the points preview again.', 'revision_conflict');
      const programme = state.programmes.find(item => item.id === body.programmeId && !item.privatePreparation);
      const policy = state.policies.find(item => item.id === body.policyId && item.kind === 'simple-v1' &&
        item.privatePreparation && item.seasonId === programme?.seasonId);
      if (!programme || !policy) fail('Choose an imported classification and a simple points draft for its season.');
      const entries = state.entries.filter(item => item.programmeId === programme.id);
      const seasonMatch = /^season:(nr|rs):(\d{4})$/.exec(programme.seasonId);
      if ((state.source.unmatchedClassAssignments || []).some(item => seasonMatch &&
          item.mode === seasonMatch[1] && item.year === Number(seasonMatch[2]) &&
          item.resultId === programme.sourceEvidence?.sourceId))
        fail('An unmatched class draft belongs to this classification. Review it in Content & recovery before previewing.');
      const assignments = (state.source.classAssignments || []).filter(item =>
        entries.some(entry => entry.id === item.entryId));
      if (assignments.some(item => item.stale))
        fail('A class draft has changed source details. Review it before calculating this preview.');
      const preview = clone(state);
      preview.programmes.find(item => item.id === programme.id).policyId = policy.id;
      for (const assignment of assignments)
        preview.entries.find(item => item.id === assignment.entryId).className = assignment.className;
      return { revision: source.revision, result: calculateProgramme(preview, programme.id),
        classes: Object.fromEntries(preview.entries.filter(item => item.programmeId === programme.id)
          .map(item => [item.id, item.className])) };
    }
    if (path === '/api/scope') {
      if (body !== undefined) scope = { seasonId: String(body.seasonId), programmeId: String(body.programmeId) };
      return body === undefined ? clone(scope || {
        seasonId: `season:nr:${host.read(ADMIN_HOST_CONTRACT).selectedYear || 2026}`, programmeId: ''
      }) : { saved: true };
    }
    if (path === '/api/preview') return review(body).preview;
    if (path === '/api/intents' && body === undefined)
      return { intents: [...intents.values()].map(item => ({
        ...clone(item), receipt: receipts.get(item.operation.operationId)?.receipt || null
      })) };
    if (path === '/api/intents') {
      if (body.backup !== undefined) fail('Use the existing admin backup and restore workflow.');
      review(body.operation);
      const id = body.operation.operationId, previous = intents.get(id);
      if (previous && JSON.stringify(previous.operation) !== JSON.stringify(body.operation))
        fail('This operation ID already refers to a different edit.', 'revision_conflict');
      intents.set(id, { operation: clone(body.operation), preparedAt: new Date().toISOString() });
      return { prepared: true };
    }
    if (path === '/api/commit') {
      const saved = receipts.get(body.operationId);
      if (saved) {
        if (saved.operation !== JSON.stringify(body)) fail('This operation ID was already used.', 'revision_conflict');
        return { receipt: { ...saved.receipt, replayed: true } };
      }
      const prepared = intents.get(body.operationId);
      if (!prepared || JSON.stringify(prepared.operation) !== JSON.stringify(body))
        fail('Review this exact operation before staging it.', 'revision_conflict');
      const { source, result, preview } = review(body);
      const revision = host.stage({ source, documents: result.documents,
        changedPaths: result.changedPaths, reason: body.command.type === 'worksheet.convert' ?
          'Reviewed worksheet classification' : body.command.type === 'calendar.update' ?
            'Reviewed rally calendar details' : body.command.type === 'worksheet.createCalendar' ?
            'Reviewed calendar and private worksheet' : ['simpleScoring.apply', 'classAssignment.apply'].includes(body.command.type) ?
            result.description : body.command.reason, category: result.category,
        seasonCreate: result.seasonCreate, worksheetConversion: result.worksheetConversion,
        calendarWorksheet: result.calendarWorksheet, calendarUpdate: result.calendarUpdate, classificationUpdate: result.classificationUpdate,
        simpleScoring: result.simpleScoring, classAssignments: result.classAssignments,
        personCreate: result.personCreate, personNumbers: result.personNumbers,
        personIdentity: result.personIdentity, personPhoto: result.personPhoto, finalityConfirmation: result.finalityConfirmation,
        activeRallyUpdate: result.activeRallyUpdate, siteBasics: result.siteBasics, siteLink: result.siteLink,
        manualSourceRetention: result.manualSourceRetention }, ADMIN_HOST_CONTRACT);
      const receipt = { operationId: body.operationId, revision, description: preview.description };
      receipts.set(body.operationId, { operation: JSON.stringify(body), receipt });
      return { receipt };
    }
    if (path.startsWith('/api/receipt/')) {
      const saved = receipts.get(decodeURIComponent(path.slice('/api/receipt/'.length)));
      return { status: saved ? 'committed' : 'not-seen', receipt: saved?.receipt || null };
    }
    if (path === '/api/intents/resolve') {
      if (body.action === 'acknowledge' && !receipts.has(body.operationId))
        fail('A staged receipt is required before acknowledgement.', 'readback_incomplete');
      if (body.action === 'discard' && receipts.has(body.operationId))
        fail('This edit is already staged. Use the existing admin discard or History workflow.');
      intents.delete(body.operationId);
      return { cleared: true };
    }
    if (path === '/api/scratch' || path === '/api/form-buffers') {
      const store = path === '/api/scratch' ? timing : forms;
      if (body === undefined) return { buffers: clone([...store.values()].filter(buffer =>
        path === '/api/scratch' ? buffer.changes.length : buffer.fields.length)) };
      const values = path === '/api/scratch' ? validateScratch(body, current().state) : validateFormScratch(body);
      const key = JSON.stringify([body.clientId, body.programmeId || body.formKey]), previous = store.get(key);
      if (previous && previous.sequence >= body.sequence) return { saved: false };
      store.set(key, clone({ ...body, [path === '/api/scratch' ? 'changes' : 'fields']: values,
        updatedAt: new Date().toISOString() }));
      return { saved: true };
    }
    if (path === '/api/form-buffers/discard') {
      const key = JSON.stringify([body.clientId, body.formKey]), previous = forms.get(key);
      if (previous && previous.sequence !== body.sequence) return { discarded: false };
      forms.delete(key);
      return { discarded: true };
    }
    fail('This v2 task is not integrated. Use the existing admin; no data was changed.');
  }
  return {
    request,
    hasPendingReview: () => intents.size > 0,
    hasUnfinished: () => intents.size > 0 || [...timing.values()].some(buffer => buffer.changes.length) ||
      [...forms.values()].some(buffer => buffer.fields.length)
  };
}

module.exports = { ADMIN_HOST_CONTRACT, createAdminTransport };
