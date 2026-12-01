'use strict';

const { sha256Text } = require('../../assets/engine.js');
const { emptyState, checkState, validatePolicy } = require('./commands.cjs');
const { parseDuration } = require('./math.cjs');

function key(prefix, value) {
  if (typeof value !== 'string' || !value.trim()) throw new Error('An archived source identifier is missing or invalid.');
  const bytes = new TextEncoder().encode(value);
  if (bytes.length > 97) throw new Error('An archived source identifier cannot be mapped safely.');
  const encoded = btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  if (!encoded || encoded.length > 130) throw new Error('An archived source identifier cannot be mapped safely.');
  return `${prefix}:${encoded}`;
}

function sourceText(value) {
  return value === null || value === undefined ? null : String(value);
}

function importSportsBaseline(snapshot, legacyEngine) {
  const future = Boolean(snapshot && snapshot.publicSeasonFuture);
  const selected = snapshot && (future ? snapshot.publicSeasonFuture : snapshot.publicSeason2026);
  if (!snapshot || snapshot.format !== 'nrrally-v2-private-sports-baseline' || snapshot.version !== 1 ||
      !Number.isSafeInteger(snapshot.revision) || snapshot.revision < 0 ||
      !selected || (future && snapshot.publicSeason2026) || !snapshot.publicPeople ||
      !Array.isArray(snapshot.publicPeople.people) || !Array.isArray(snapshot.reviewedEventMultipliers)) {
    throw new Error('Unsupported or incomplete sanitized offline sports baseline.');
  }
  const source = selected.season;
  const rounds = selected.rounds;
  const year = source && Number(source.year);
  const hasRallyeSport = source && source.rallyesport !== undefined;
  const rallyeSport = hasRallyeSport ? source.rallyesport : { events: [], results: [], entryLists: [] };
  if (!source || !/^\d{4}$/.test(String(source.year)) || !Number.isInteger(year) ||
      (future ? year <= 2026 : year !== 2026) || !rounds || (!future && !hasRallyeSport) ||
      !rallyeSport || !Array.isArray(rallyeSport.results) ||
      (rallyeSport.entryLists !== undefined && !Array.isArray(rallyeSport.entryLists))) {
    throw new Error('The offline baseline does not contain the expected archived sports model.');
  }
  const seasonKey = prefix => future ? `${prefix}:${year}` : prefix;
  const model = legacyEngine.buildSeason({ season: source, rounds, people: snapshot.publicPeople, publicProjection: true });
  const representedRounds = new Set(model.rounds.map(round => String(round.id)));
  if (Object.keys(rounds).some(id => !representedRounds.has(id))) {
    throw new Error('An archived NR round has no calendar mapping; import would omit source data.');
  }
  const multiplierEvents = new Set();
  for (const review of snapshot.reviewedEventMultipliers) {
    if (!review || typeof review.id !== 'string' || !review.id || multiplierEvents.has(review.id)) {
      throw new Error('Archived RS event multiplier reviews have missing or duplicate identifiers.');
    }
    multiplierEvents.add(review.id);
  }
  const peopleIndex = legacyEngine.peopleIndex(snapshot.publicPeople);
  const state = emptyState();
  state.source = {
    kind: 'offline-sports-snapshot', revision: snapshot.revision, readTime: snapshot.readTime,
    sourceSha256: snapshot.sourceSha256,
    description: 'Sanitized, private, as-of offline copy; never connected to live data.'
  };
  const peopleBySource = new Map();
  for (const person of snapshot.publicPeople.people) {
    const personId = key('person', person.id);
    if (peopleBySource.has(person.id)) throw new Error('The archived people registry has duplicate identities.');
    if (person.bio != null && (typeof person.bio !== 'string' || person.bio.length > 5000)) {
      throw new Error('An archived public biography cannot be imported safely.');
    }
    peopleBySource.set(person.id, { id: personId, name: String(person.name || '') });
    state.people.push({ id: personId, name: String(person.name || ''), aliases: Array.isArray(person.aliases) ?
      person.aliases.map(String) : [], bio: person.bio || '', sourceId: String(person.id), sourceEvidence: 'Public archived registry',
      archivedProfile: structuredClone(person) });
  }
  const resolvedPerson = sourceId => sourceId && peopleBySource.has(sourceId) ? peopleBySource.get(sourceId).id : null;
  const personName = sourceId => sourceId && peopleBySource.has(sourceId) ? peopleBySource.get(sourceId).name : '';
  const nrSeasonId = `season:nr:${year}`, rsSeasonId = `season:rs:${year}`;
  state.seasons.push({
    id: nrSeasonId, name: String(source.championship || `Northern Regions Rally ${year}`),
    league: 'National Rally', year: String(year), classes: (source.classes || []).map(item => String(item.id)),
    sourceEvidence: { status: source.status, minStarts: source.minStarts,
      archivedCalendar: structuredClone(source.rounds || []) }
  });
  if (hasRallyeSport) state.seasons.push({
    id: rsSeasonId, name: `RallyeSport ${year}`, league: 'RallyeSport', year: String(year), classes: [],
    sourceEvidence: { ruleset: rallyeSport.ruleset, eligibilityPolicy: rallyeSport.eligibilityPolicy }
  });
  const nrPolicyId = source.simpleScoring ? `policy:nr:${year}:simple` : future ? null : 'policy:nr:2026:archive';
  const rsPolicyId = rallyeSport.simpleScoring ? `policy:rs:${year}:simple` : future ? null : 'policy:rs:2026:archive';
  if (source.simpleScoring) state.policies.push(validatePolicy({
    id: nrPolicyId, seasonId: nrSeasonId, name: 'Active simple points', kind: 'simple-v1',
    classScale: source.simpleScoring.classScale, classScales: source.simpleScoring.classScales, classTail: null,
    overallScale: source.simpleScoring.overallScale, overallTail: null,
    classPopulation: 'all', overallPopulation: 'all', classOnly: [], tiePolicy: 'unresolved',
    rounding: { phase: 'none' }, dnfPoints: null, excludedPoints: null, evidence: ''
  }));
  if (!future && !source.simpleScoring) state.policies.push(validatePolicy({
    id: nrPolicyId, seasonId: nrSeasonId, name: '2026 archived NR points',
    classScale: source.pointsScale.cls, classTail: '0',
    overallScale: source.pointsScale.overall, overallTail: '0',
    classPopulation: 'all', overallPopulation: 'all',
    classOnly: (source.classes || []).filter(item => item.classOnly).map(item => String(item.id)),
    tiePolicy: 'unresolved', rounding: { phase: 'none' }, dnfPoints: '0', excludedPoints: '0',
    evidence: 'Archived 2026 public points scale; profile is not a 2027 rule.'
  }));
  if (rallyeSport.simpleScoring) state.policies.push(validatePolicy({
    id: rsPolicyId, seasonId: rsSeasonId, name: 'Active simple points', kind: 'simple-v1',
    classScale: rallyeSport.simpleScoring.classScale, classScales: rallyeSport.simpleScoring.classScales, classTail: null,
    overallScale: rallyeSport.simpleScoring.overallScale, overallTail: null,
    classPopulation: 'all', overallPopulation: 'all', classOnly: [], tiePolicy: 'unresolved',
    rounding: { phase: 'none' }, dnfPoints: null, excludedPoints: null, evidence: ''
  }));
  if (!future && !rallyeSport.simpleScoring) state.policies.push(validatePolicy({
    id: rsPolicyId, seasonId: rsSeasonId, name: '2026 archived RS points',
    classScale: [15, 12, 10, 8, 7, 6, 5, 4, 3, 2], classTail: '1',
    overallScale: ['0'], overallTail: '0',
    classPopulation: 'eligible-role', overallPopulation: 'eligible-role',
    classOnly: [], tiePolicy: 'unresolved', rounding: { phase: 'none' }, dnfPoints: '0', excludedPoints: '0',
    evidence: 'Archived 2026 legacy scoring scale and reviewed event multipliers; not a 2027 rule.'
  }));
  const nrEvents = new Map(), rsEvents = new Map();
  for (const event of source.events || []) {
    const id = key(seasonKey('event:nr'), event.id);
    nrEvents.set(event.id, id);
    state.events.push({
      id, seasonId: nrSeasonId, name: String(event.name || ''), date: '', venue: String(event.venue || ''),
      sourceId: String(event.id),
      sourceEvidence: { dates: event.dates, short: event.short, surface: event.surface, links: event.links,
        archivedEvent: structuredClone(event) }
    });
  }
  for (const event of rallyeSport.events || []) {
    const id = key(seasonKey('event:rs'), event.id);
    rsEvents.set(event.id, id);
    state.events.push({
      id, seasonId: rsSeasonId, name: String(event.name || ''), date: '', venue: String(event.venue || ''),
      sourceId: String(event.id), sourceEvidence: { dates: event.dates, countsForChampionship: event.countsForChampionship,
        ...(Object.hasOwn(event, 'nrEventId') ? { nrEventId: event.nrEventId } : {}),
        archivedEvent: structuredClone(event) }
    });
  }
  function archiveRoster(event, archiveId, league, record) {
    if (!Array.isArray(record.entries)) throw new Error('An archived source roster has no entry rows.');
    if (!event.sourceArchives) event.sourceArchives = [];
    event.sourceArchives.push({ id: archiveId, league, record: structuredClone(record) });
  }
  for (const [rosterIndex, list] of (source.entryLists || []).entries()) {
    const event = state.events.find(item => item.id === nrEvents.get(list.eventId));
    if (!event) throw new Error('An archived entry list refers to a missing event.');
    archiveRoster(event, `source-roster:nr:${rosterIndex}`, 'NR', list);
    if (!event.sourceRosters) event.sourceRosters = [];
    event.sourceRosters.push({
      id: `source-roster:nr:${rosterIndex}`, requiresReview: true,
      roundIds: Array.isArray(list.roundIds) ? list.roundIds.map(String) : [], complete: Boolean(list.complete),
      source: list.source, entries: (list.entries || []).map(entry => ({
        car: sourceText(entry.car), driver: sourceText(entry.driver), codriver: sourceText(entry.codriver),
        className: sourceText(entry.class), vehicle: sourceText(entry.vehicle),
        roundIds: Array.isArray(entry.roundIds) ? entry.roundIds.map(String) : [],
        status: sourceText(entry.status)
      }))
    });
  }
  const reports = { nrEntries: 0, rsEntries: 0, timingSlots: 0, populatedSlots: 0,
    unresolvedRoles: 0, unmatchedRosterRows: 0 };
  function makeProgramme({ id, eventId, seasonId, name, policyId, multiplier, counts, runs, sourceEvidence }) {
    if (!eventId) throw new Error('An archived programme refers to a missing event.');
    const programme = {
      id, eventId, seasonId, name: String(name || ''), policyId, multiplier,
      countsForChampionship: counts, runs, resultRevision: 0, finality: null, sourceEvidence
    };
    state.programmes.push(programme);
    return programme;
  }
  function cellsFrom(rawTimes, runs) {
    if (!Array.isArray(rawTimes) || rawTimes.length !== runs.length) {
      throw new Error('An archived timing row does not match its recorded stage programme.');
    }
    const cells = {};
    for (let i = 0; i < runs.length; i++) {
      const value = sourceText(rawTimes[i]);
      parseDuration(value);
      cells[runs[i].id] = { source: value, value: value === '' ? null : value, corrections: [] };
      reports.timingSlots++;
      if (value !== null && value !== '') reports.populatedSlots++;
    }
    return cells;
  }
  function penaltyFrom(value, entryId) {
    if (value === null || value === undefined || value === '') return [];
    const text = String(value), amount = parseDuration(text, { signed: true });
    return amount === 0n ? [] : [{
      id: `${entryId}:penalty`, value: text, scope: 'event', runId: null,
      reason: 'Recorded in archived source', active: true
    }];
  }
  function credit(modelEntry, role, actual) {
    const explicitNone = role === 'codriver' && modelEntry.noCreditCodriver;
    if (explicitNone) return { mode: 'none', id: null };
    if (!actual && modelEntry[role]) return { mode: 'unknown', id: null };
    const creditId = modelEntry[role === 'driver' ? 'champDriverId' : 'champCodriverId'];
    if (creditId) {
      const mapped = resolvedPerson(creditId);
      if (!mapped) return { mode: 'unknown', id: null };
      return mapped === actual ? { mode: 'crew', id: null } : { mode: 'different', id: mapped };
    }
    if (actual) return { mode: 'crew', id: null };
    return { mode: modelEntry[role] ? 'unknown' : 'none', id: null };
  }
  function createEntry(programme, raw, projected, index, info, league, resultSource) {
    const entryId = `${programme.id}:entry:${index + 1}`;
    const resolveObservedRole = role => {
      if (!raw[role]) return null;
      if (league === 'rs' && raw.publicIdentity != null) {
        const identity = raw.publicIdentity;
        if (typeof identity !== 'object' || Array.isArray(identity)) return null;
        const field = role + 'Id';
        if (Object.hasOwn(identity, field)) {
          const sourceId = identity[field];
          return typeof sourceId === 'string' && sourceId && sourceId === projected[field] ?
            resolvedPerson(sourceId) : null;
        }
      }
      const observed = peopleIndex.resolve(raw[role]);
      return observed.known && !observed.ambiguous && observed.id === projected[role + 'Id'] ?
        resolvedPerson(observed.id) : null;
    };
    let driverId = resolveObservedRole('driver'), codriverId = resolveObservedRole('codriver');
    if (driverId && driverId === codriverId) driverId = codriverId = null;
    const driverCredit = credit(projected, 'driver', driverId), codriverCredit = credit(projected, 'codriver', codriverId);
    if (projected.driver && !driverId) reports.unresolvedRoles++;
    if (projected.codriver && !codriverId) reports.unresolvedRoles++;
    const driverInfo = info && info.driverEligibility;
    const codriverInfo = info && info.codriverEligibility;
    const enteredClass = String(league === 'rs' && (future || rallyeSport.simpleScoring) ?
      raw.scoredClass || projected.class || '' : projected.cls || projected.class || '');
    const nrClassMap = source.classMap && source.classMap.drivers || {};
    const nrClassIsInherited = league === 'nr' && !raw.scoredClass &&
      (!Object.keys(nrClassMap).length || Boolean(projected.champDriverId) &&
        !nrClassMap[projected.champDriverId]) &&
      String(raw.class || '').trim().toUpperCase() === enteredClass.trim().toUpperCase();
    const rsClassIsInherited = league === 'rs' && resultSource &&
      !Object.keys(resultSource.classMappings || {}).length &&
      String(raw.class || '').trim().toUpperCase() === enteredClass.trim().toUpperCase();
    const importedClass = roleInfo => {
      if (future) return '';
      const calculated = String(roleInfo && roleInfo.scoringClass || enteredClass);
      if (nrClassIsInherited || rsClassIsInherited && roleInfo && roleInfo.status === 'eligible' &&
          calculated.trim().toUpperCase() === enteredClass.trim().toUpperCase()) return '';
      return calculated;
    };
    const roleEligibility = (roleInfo, label) => {
      if (future) return 'unknown';
      if (league === 'nr') return label ? 'eligible' : 'unknown';
      if (roleInfo && roleInfo.status === 'event-non-scoring') return 'ineligible';
      return roleInfo && ['eligible', 'ineligible'].includes(roleInfo.status) ? roleInfo.status : 'unknown';
    };
    const status = projected.status;
    if (!['active', 'classified', 'DNF', 'DNS', 'DSQ', 'withdrawn', 'TEST', 'unknown'].includes(status)) {
      throw new Error('An archived result has an unsupported participation status.');
    }
    const penalty = league === 'nr' ? raw.pen : raw.penalty;
    const entry = {
      id: entryId, programmeId: programme.id, car: String(projected.car || ''),
      driverId, driverLabel: String(raw.driver || ''), codriverId, codriverLabel: String(raw.codriver || ''),
      driverCreditMode: driverCredit.mode, driverCreditId: driverCredit.id,
      codriverCreditMode: codriverCredit.mode, codriverCreditId: codriverCredit.id,
      className: enteredClass,
      driverScoringClass: importedClass(driverInfo),
      codriverScoringClass: importedClass(codriverInfo),
      vehicleId: null, vehicleLabel: String(raw.vehicle || ''), status,
      driverEligibility: roleEligibility(driverInfo, raw.driver),
      codriverEligibility: roleEligibility(codriverInfo, raw.codriver),
      cells: cellsFrom(raw.times, programme.runs), penalties: penaltyFrom(penalty, entryId),
      sourceEvidence: {
        archivedEntry: structuredClone(raw),
        archivedPublicNotes: Array.isArray(projected.notes) ?
          projected.notes.map(note => require('../../assets/public-model.js').publicSourceNote(note, league,
            resultSource || { id: programme.sourceEvidence.sourceId }, projected)).filter(Boolean) : [],
        originalCar: sourceText(raw.car), originalDriverLabel: sourceText(raw.driver),
        originalCodriverLabel: sourceText(raw.codriver), originalClass: sourceText(raw.class),
        originalVehicleLabel: sourceText(raw.vehicle),
        total: sourceText(raw.total), overallPosition: raw.pos === undefined ? null : raw.pos,
        classPosition: raw.classPos === undefined ? null : raw.classPos,
        stagePositions: Array.isArray(raw.stagePos) ? raw.stagePos.slice() : [],
        reportedPenalty: sourceText(penalty), sourceStatus: sourceText(raw.status),
        driverIdentityResolved: Boolean(driverId), codriverIdentityResolved: Boolean(codriverId),
        reportedPublicIdentity: raw.publicIdentity == null ? null : structuredClone(raw.publicIdentity),
        legacyAward: future ? null : league === 'nr' ? projected.points : info && {
          driver: info.driverPoints, codriver: info.codriverPoints
        }
      }, copiedFrom: null
    };
    if (league === 'nr') entry.sourceEvidence.archivedDisplay = {
      inputClass: entry.className, className: entry.className, vehicle: entry.vehicleLabel
    };
    state.entries.push(entry);
    reports[league + 'Entries']++;
    return entry;
  }
  for (const round of model.rounds) {
    const raw = rounds[round.id];
    if (!raw || !Array.isArray(raw.entries) || raw.entries.length !== round.entries.length) {
      throw new Error('An archived NR round cannot be mapped without losing rows.');
    }
    const programmeId = key(seasonKey('programme:nr'), round.id);
    const descriptors = (source.rounds || []).filter(item => item.id === round.id);
    if (descriptors.length > 1) throw new Error('An archived NR round has ambiguous calendar descriptors.');
    const descriptor = descriptors[0];
    const { entries: omittedEntries, ...metadata } = raw;
    const programme = makeProgramme({
      id: programmeId, eventId: nrEvents.get(round.eventId), seasonId: nrSeasonId,
      name: round.title, policyId: nrPolicyId,
      multiplier: future && !source.simpleScoring ? null : '1',
      counts: future && !source.simpleScoring ? null : true,
      runs: round.stages.map((label, index) => ({
        id: `${programmeId}:run:${index + 1}`, label: String(label), included: true, status: 'run',
        sourceEvidence: { originalIndex: index }
      })),
      sourceEvidence: { sourceId: round.id, sourceStatus: round.status, source: raw.source,
        currentFinalityConfirmed: round.currentFinalityConfirmed === true,
        workingFinality: round.currentFinalityConfirmed ? 'final' : legacyEngine.sourceFinality(raw, 'nr'),
        day: round.day, roundNumber: round.n, archivedMetadata: structuredClone(metadata),
        ...(descriptor ? { archivedRound: structuredClone(descriptor) } : {}) }
    });
    raw.entries.forEach((entry, index) => createEntry(programme, entry, round.entries[index], index, null, 'nr', round));
  }
  const nrClassMap = source.classMap || {};
  state.seasons.find(item => item.id === nrSeasonId).sourceEvidence.classView = {
    mode: 'season-overall', roleMaps: {
      driver: structuredClone(nrClassMap.drivers || {}),
      codriver: structuredClone(nrClassMap.codrivers || {})
    },
    programmeOrder: model.rounds.map(round => key(seasonKey('programme:nr'), round.id)),
    hasExtraStarts: model.rounds.some(round => Array.isArray(round.extraStarts) && round.extraStarts.length > 0)
  };
  const rsProgrammes = new Map();
  for (const result of model.rallyesport.results) {
    const raw = rallyeSport.results.find(item => item.id === result.id);
    const event = rallyeSport.events.find(item => item.id === result.eventId);
    if (!raw || !event || raw.entries.length !== result.entries.length) {
      throw new Error('An archived RS result cannot be mapped without losing rows.');
    }
    const score = model.rallyesport.scoring.results.find(item => item.resultId === result.id);
    const scoreByCar = new Map();
    for (const row of score && score.entries || []) {
      const car = String(row.car);
      if (scoreByCar.has(car)) throw new Error('Archived RS scoring has an ambiguous car number.');
      scoreByCar.set(car, row);
    }
    const multiplier = snapshot.reviewedEventMultipliers.find(item => item.id === result.eventId);
    const programmeId = key(seasonKey('programme:rs'), result.id);
    const { entries: omittedEntries, ...metadata } = raw;
    const programme = makeProgramme({
      id: programmeId, eventId: rsEvents.get(result.eventId), seasonId: rsSeasonId,
      name: String(result.name || event.name || ''), policyId: rsPolicyId,
      multiplier: rallyeSport.simpleScoring ? '1' : !future && multiplier && typeof multiplier.doublePoints === 'boolean' ?
        multiplier.doublePoints ? '2' : '1' : null,
      counts: typeof event.countsForChampionship === 'boolean' ? event.countsForChampionship : null,
      runs: result.stages.map((run, index) => ({
        id: `${programmeId}:run:${index + 1}`, label: String(run.label), included: true, status: 'run',
        sourceEvidence: { originalStageId: sourceText(run.id), originalIndex: index }
      })),
      sourceEvidence: { sourceId: result.id, sourceStatus: result.status, source: raw.source,
        currentFinalityConfirmed: result.currentFinalityConfirmed === true,
        workingFinality: result.currentFinalityConfirmed ? 'final' : legacyEngine.sourceFinality(raw, 'rs'),
        archivedMetadata: structuredClone(metadata) }
    });
    const projections = [];
    raw.entries.forEach((entry, index) => {
      const projected = result.entries[index];
      projections.push({ projected, entry: createEntry(programme, entry, projected, index,
        !future && score && score.status === 'ready' ? scoreByCar.get(String(projected.car)) : null, 'rs', raw) });
    });
    if (!rsProgrammes.has(result.eventId)) rsProgrammes.set(result.eventId, []);
    rsProgrammes.get(result.eventId).push({ programme, projections });
  }
  for (const [rosterIndex, roster] of (rallyeSport.entryLists || []).entries()) {
    const eventId = rsEvents.get(roster.eventId);
    if (!eventId) throw new Error('An archived RS roster refers to a missing event.');
    const savedEvent = state.events.find(item => item.id === eventId);
    const archiveId = `source-roster:rs:${rosterIndex}`;
    archiveRoster(savedEvent, archiveId, 'RS', roster);
    const options = rsProgrammes.get(roster.eventId) || [];
    const event = rallyeSport.events.find(item => item.id === roster.eventId);
    if (options.length === 0) {
      const programmeId = key(seasonKey('programme:rs:roster'), roster.eventId);
      const programme = makeProgramme({
        id: programmeId, eventId, seasonId: rsSeasonId, name: `${event.name} - entry list`,
        policyId: rsPolicyId, multiplier: null,
        counts: typeof event.countsForChampionship === 'boolean' ? event.countsForChampionship : null,
        runs: [], sourceEvidence: { sourceId: roster.eventId, sourceStatus: 'entry list only' }
      });
      roster.entries.forEach((item, index) => {
        const driverId = resolvedPerson(item.driverId), codriverId = resolvedPerson(item.codriverId);
        state.entries.push({
          id: `${programme.id}:entry:${index + 1}`, programmeId: programme.id, car: String(item.car || ''),
          driverId, driverLabel: personName(item.driverId), codriverId, codriverLabel: personName(item.codriverId),
          driverCreditMode: driverId ? 'crew' : 'unknown', driverCreditId: null,
          codriverCreditMode: codriverId ? 'crew' : 'unknown', codriverCreditId: null,
          className: String(item.enteredClass || ''), driverScoringClass: '', codriverScoringClass: '',
          vehicleId: null, vehicleLabel: String(item.vehicle || ''), status: 'active',
          driverEligibility: 'unknown', codriverEligibility: 'unknown', cells: {}, penalties: [],
          sourceEvidence: { rosterOnly: true, rosterSource: { archiveId, rowIndex: index } }, copiedFrom: null
        });
      });
      continue;
    }
    if (options.length !== 1) {
      reports.unmatchedRosterRows += roster.entries.length;
      if (!savedEvent.sourceRosters) savedEvent.sourceRosters = [];
      const digest = sha256Text(JSON.stringify([roster.eventId, rosterIndex]));
      savedEvent.sourceRosters.push({ ...structuredClone(roster), id: `roster-${digest}`,
        requiresReview: true, sourceArchiveId: archiveId });
      continue;
    }
    const rows = options[0].projections;
    const graph = roster.entries.map(item => rows.filter(row =>
      item.driverId && item.codriverId && String(item.car) === String(row.projected.car) &&
      item.driverId === row.projected.driverId && item.codriverId === row.projected.codriverId));
    const reverse = new Map();
    for (const candidates of graph) for (const candidate of candidates) {
      reverse.set(candidate.entry.id, (reverse.get(candidate.entry.id) || 0) + 1);
    }
    roster.entries.forEach((item, index) => {
      const candidates = graph[index];
      if (candidates.length === 1 && reverse.get(candidates[0].entry.id) === 1) {
        candidates[0].entry.sourceEvidence.rosterMatched = true;
        candidates[0].entry.sourceEvidence.rosterSource = { archiveId, rowIndex: index };
      } else {
        reports.unmatchedRosterRows++;
        if (!savedEvent.sourceRosters) savedEvent.sourceRosters = [];
        const digest = sha256Text(JSON.stringify([roster.eventId, rosterIndex, index]));
        savedEvent.sourceRosters.push({ id: `roster-${digest}`, entries: [structuredClone(item)],
          requiresReview: true, sourceArchiveId: archiveId, sourceRowIndex: index });
      }
    });
  }
  state.site.documents = Array.isArray(source.documents) ? structuredClone(source.documents) : [];
  const publicModel = require('../../assets/public-model.js');
  for (const programme of state.programmes.filter(item => item.seasonId === rsSeasonId &&
      item.sourceEvidence && item.sourceEvidence.sourceStatus !== 'entry list only')) {
    const display = publicModel.result(model, 'rs', programme.sourceEvidence.sourceId, 'classification', {});
    if (!display || !display.graph) throw new Error('An archived public result cannot be inspected.');
    const entries = state.entries.filter(item => item.programmeId === programme.id);
    for (const entry of entries) {
      const localMatches = entries.filter(item => item.car === entry.car);
      const publicMatches = display.graph.entries.filter(item => item.car === entry.car);
      if (localMatches.length !== 1 || publicMatches.length !== 1) continue;
      const row = publicMatches[0];
      entry.sourceEvidence.archivedDisplay = {
        inputClass: entry.className, className: row.cls, vehicle: row.vehicle || ''
      };
      const displayed = display.rows.filter(item => item.car === entry.car);
      const roundId = programme.sourceEvidence.archivedMetadata.nrRoundId;
      const masters = state.programmes.filter(item => item.seasonId === nrSeasonId &&
        item.sourceEvidence?.sourceId === roundId);
      if (displayed.length === 1 && Number.isInteger(displayed[0].linkedNrStages) &&
          displayed[0].linkedNrStages >= 0 && masters.length === 1) {
        const sources = state.entries.filter(item => item.programmeId === masters[0].id && item.car === entry.car);
        if (sources.length === 1 && entry.driverId && entry.codriverId &&
            entry.driverId === sources[0].driverId && entry.codriverId === sources[0].codriverId) {
          entry.sourceEvidence.archivedNrStageCount = {
            programmeId: masters[0].id, entryId: sources[0].id, count: displayed[0].linkedNrStages
          };
        }
      }
    }
  }
  const projection = require('./public-projection.cjs');
  for (const programme of state.programmes) {
    programme.sourceEvidence.archivedSportFingerprint = projection.archivedSportFingerprint(state, programme.id);
  }
  state.source.legacyDisplaySeasonIds = hasRallyeSport ? [nrSeasonId, rsSeasonId] : [nrSeasonId];
  state.source.legacyDisplayFingerprint = projection.legacyDisplayFingerprint(state, state.source.legacyDisplaySeasonIds);
  state.source.importReport = reports;
  checkState(state);
  return state;
}

module.exports = { importSportsBaseline };
