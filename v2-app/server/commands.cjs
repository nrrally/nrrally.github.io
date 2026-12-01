'use strict';

const { parseDuration, parsePoints } = require('./math.cjs');
const { calculateProgramme } = require('./calculate.cjs');
const { effectiveScope } = require('./linked-rounds.cjs');
const { archivedStartSources, canonicalPerson, sourceRole } = require('./historical-starts.cjs');

const COLLECTIONS = ['seasons', 'events', 'programmes', 'people', 'vehicles', 'policies', 'entries'];
const STATUSES = new Set(['active', 'classified', 'DNF', 'DNS', 'DSQ', 'withdrawn', 'TEST', 'unknown']);
const ELIGIBILITY = new Set(['eligible', 'ineligible', 'unknown']);
const RUN_STATUSES = new Set(['planned', 'run', 'cancelled', 'neutralized']);
function competition(league) {
  const key = String(league || '').replace(/[^a-z0-9]/gi, '').toLowerCase();
  if (['nr', 'nationalrally', 'northernregions', 'northernregionsrally'].includes(key)) return 'NR';
  if (['rs', 'rallyesport'].includes(key)) return 'RS';
  return null;
}

function emptyState() {
  return {
    format: 'nrrally-v2-local-draft', version: 1,
    source: { kind: 'empty', description: 'Local draft; not connected to the live site.' },
    seasons: [], events: [], programmes: [], people: [], vehicles: [], policies: [], entries: [],
    site: { notice: '', documents: [], guideEdition: '', analytics: 'unchanged' },
    history: []
  };
}

function text(value, label, options = {}) {
  if (typeof value !== 'string') throw new Error(`${label} must be text.`);
  const out = value.trim();
  if (!options.optional && !out) throw new Error(`${label} is required.`);
  if (out.length > (options.max || 300)) throw new Error(`${label} is too long.`);
  return out;
}

function id(value, label) {
  const out = text(value, label, { max: 160 });
  if (!/^[a-zA-Z0-9._:-]+$/.test(out) || ['__proto__', 'prototype', 'constructor'].includes(out)) {
    throw new Error(`${label} contains unsupported characters.`);
  }
  return out;
}

function list(value, label, limit = 10000) {
  if (!Array.isArray(value) || value.length > limit) throw new Error(`${label} must be a list of at most ${limit} items.`);
  return value;
}

function optionalId(value, label) {
  return value === null || value === undefined || value === '' ? null : id(value, label);
}

function date(value) {
  const out = text(value, 'Date', { optional: true, max: 10 });
  if (!out) return '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(out)) throw new Error('Date must be YYYY-MM-DD or blank.');
  const parsed = new Date(`${out}T00:00:00Z`);
  if (Number.isNaN(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== out) throw new Error('Date is invalid.');
  return out;
}

function validatePhoto(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string' || value.length > 360000) throw new Error('Photo must be at most 256 KiB.');
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) throw new Error('Use a PNG, JPEG or WebP photo.');
  let bytes;
  try { bytes = atob(match[2]); }
  catch { throw new Error('Photo encoding or size is invalid.'); }
  if (bytes.length > 256 * 1024 || btoa(bytes) !== match[2]) throw new Error('Photo encoding or size is invalid.');
  const png = bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes.charCodeAt(index) === value);
  const jpeg = bytes.length >= 3 && bytes.charCodeAt(0) === 255 && bytes.charCodeAt(1) === 216 && bytes.charCodeAt(2) === 255;
  const webp = bytes.length >= 12 && bytes.slice(0, 4) === 'RIFF' && bytes.slice(8, 12) === 'WEBP';
  if (!(match[1] === 'png' && png || match[1] === 'jpeg' && jpeg || match[1] === 'webp' && webp)) {
    throw new Error('Photo contents do not match the selected image type.');
  }
  return value;
}

function validatePolicy(input) {
  if (!input || typeof input !== 'object') throw new Error('A rules profile is required.');
  if (input.kind !== undefined && input.kind !== 'simple-v1') throw new Error('Unsupported points profile.');
  const checkScale = (value, label) => {
    if (value === null) return null;
    return list(value, label, 500).map(item => {
      const string = text(String(item), label, { max: 40 });
      parsePoints(string);
      return string;
    });
  };
  const checkValue = (value, label) => {
    if (value === null || value === undefined || value === '') return null;
    const string = text(String(value), label, { max: 40 });
    parsePoints(string);
    return string;
  };
  let classScales;
  if (input.classScales !== undefined) {
    if (input.kind !== 'simple-v1' || !input.classScales ||
        typeof input.classScales !== 'object' || Array.isArray(input.classScales))
      throw new Error('Unsupported class-specific points scales.');
    classScales = Object.create(null);
    for (const [name, scale] of Object.entries(input.classScales)) {
      const key = text(name, 'Class').replace(/\s+/g, '').toUpperCase();
      if (!key || Object.prototype.hasOwnProperty.call(classScales, key))
        throw new Error('Class-specific points scales must have distinct class names.');
      classScales[key] = checkScale(scale, 'Class-specific scale');
    }
  }
  if (!['all', 'eligible-role'].includes(input.classPopulation) ||
      !['all', 'eligible-role'].includes(input.overallPopulation)) throw new Error('Unsupported scoring population.');
  if (!['unresolved', 'shared'].includes(input.tiePolicy)) throw new Error('Unsupported scoring tie policy.');
  if (!input.rounding || !['none', 'components', 'total'].includes(input.rounding.phase)) {
    throw new Error('Choose a supported points rounding phase.');
  }
  if (input.rounding.phase !== 'none' &&
      (!['half-up', 'truncate'].includes(input.rounding.mode) ||
       !Number.isInteger(input.rounding.places) || input.rounding.places < 0 || input.rounding.places > 9)) {
    throw new Error('Choose a supported points rounding mode and precision.');
  }
  return {
    ...(input.kind === 'simple-v1' ? { kind: 'simple-v1' } : {}),
    ...(classScales ? { classScales } : {}),
    id: id(input.id, 'Profile ID'),
    seasonId: id(input.seasonId, 'Season ID'),
    name: text(input.name, 'Profile name'),
    classScale: checkScale(input.classScale, 'Class scale'),
    classTail: checkValue(input.classTail, 'Class tail'),
    overallScale: checkScale(input.overallScale, 'Overall scale'),
    overallTail: checkValue(input.overallTail, 'Overall tail'),
    classPopulation: input.classPopulation,
    overallPopulation: input.overallPopulation,
    classOnly: list(input.classOnly || [], 'Class-only list', 500).map(item => text(item, 'Class')),
    tiePolicy: input.tiePolicy,
    rounding: input.rounding.phase === 'none' ? { phase: 'none' } : {
      phase: input.rounding.phase, mode: input.rounding.mode, places: input.rounding.places
    },
    dnfPoints: checkValue(input.dnfPoints, 'DNF points'),
    excludedPoints: checkValue(input.excludedPoints, 'Excluded points'),
    evidence: text(input.evidence || '', 'Rule evidence', { optional: true, max: 2000 })
  };
}

function validateStandingsPolicy(policy) {
  if (policy === null || policy === undefined) return null;
  if (!policy || !Number.isInteger(policy.minStarts) || policy.minStarts < 0 ||
      !['shared', 'unresolved'].includes(policy.tiePolicy) || policy.aggregation !== 'sum-all' ||
      !['per-event-class', 'unknown'].includes(policy.classAggregation) ||
      !Array.isArray(policy.startStatuses) || !policy.startStatuses.length ||
      new Set(policy.startStatuses).size !== policy.startStatuses.length ||
      policy.startStatuses.some(value => !STATUSES.has(value))) throw new Error('Unsupported standings policy.');
  return {
    minStarts: policy.minStarts, tiePolicy: policy.tiePolicy, aggregation: policy.aggregation,
    classAggregation: policy.classAggregation, startStatuses: policy.startStatuses.slice()
  };
}

function validateHistoricalStart(state, programme, input, activeOnly = false) {
  const sources = archivedStartSources(state, programme);
  if (!sources || !input || !Number.isInteger(input.sourceIndex) || input.sourceIndex < 0 ||
      input.sourceIndex >= sources.length) throw new Error('The archived NR start source is unavailable.');
  const source = sources[input.sourceIndex];
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    throw new Error('The archived start source is invalid.');
  }
  if (!sourceRole(source, 'driver') && !sourceRole(source, 'codriver')) {
    throw new Error('The archived start has no recorded crew roles.');
  }
  const result = { sourceIndex: input.sourceIndex };
  for (const role of ['driver', 'codriver']) {
    const decision = input[role];
    if (!decision || typeof decision !== 'object' || Array.isArray(decision) ||
        Object.keys(decision).some(key => !['mode', 'personId'].includes(key)) ||
        !['credit', 'none', 'unknown'].includes(decision.mode)) {
      throw new Error('An archived start credit decision is invalid.');
    }
    if (decision.mode === 'credit') {
      if (!sourceRole(source, role)) throw new Error('The archived start has no recorded person in this role.');
      const personId = id(decision.personId, 'Archived start person ID');
      const original = state.people.find(person => person.id === personId);
      if (!original || !canonicalPerson(state, personId)) throw new Error('Archived start person not found.');
      if (activeOnly && original.mergedInto) throw new Error('Choose an active person for the archived start.');
      result[role] = { mode: 'credit', personId };
    } else {
      if (decision.personId !== null && decision.personId !== undefined) {
        throw new Error('An uncredited archived start cannot name a person.');
      }
      result[role] = { mode: decision.mode, personId: null };
    }
  }
  if (result.driver.personId && result.codriver.personId &&
      canonicalPerson(state, result.driver.personId).id === canonicalPerson(state, result.codriver.personId).id) {
    throw new Error('The same person cannot occupy both crew roles in an archived start.');
  }
  return result;
}

function validateAdminDetails(details, vehicles) {
  if (!details || typeof details !== 'object' || Array.isArray(details) ||
      Object.keys(details).some(key => !['msaNumber', 'rsNumber', 'defaults'].includes(key))) {
    throw new Error('Unsupported private competitor details.');
  }
  for (const field of ['msaNumber', 'rsNumber']) {
    if (details[field] !== undefined && (typeof details[field] !== 'string' ||
        details[field] !== '' && !/^[0-9]{1,30}$/.test(details[field]))) {
      throw new Error('Private membership numbers must be digit strings or blank.');
    }
  }
  if (details.defaults !== undefined) {
    if (!details.defaults || typeof details.defaults !== 'object' || Array.isArray(details.defaults) ||
        Object.keys(details.defaults).some(key => !['NR', 'RS'].includes(key))) throw new Error('Choose NR or RS entry defaults.');
    for (const value of Object.values(details.defaults)) {
      if (!value || typeof value !== 'object' || Array.isArray(value) ||
          Object.keys(value).some(key => !['car', 'vehicleId', 'vehicleLabel'].includes(key))) throw new Error('Unsupported entry default.');
      if (value.car !== undefined) text(value.car, 'Default car number', { optional: true, max: 40 });
      if (value.vehicleLabel !== undefined) text(value.vehicleLabel, 'Default vehicle', { optional: true });
      if (value.vehicleId !== undefined && value.vehicleId !== null && !vehicles.has(value.vehicleId)) {
        throw new Error('Default vehicle refers to a missing vehicle.');
      }
    }
  }
}

function checkDraftFormat(state) {
  if (!state || state.format !== 'nrrally-v2-local-draft' || ![1, 2].includes(state.version)) throw new Error('Unsupported local draft format.');
}

function checkState(state) {
  checkDraftFormat(state);
  for (const collection of COLLECTIONS) {
    const values = list(state[collection], collection, 100000);
    const ids = new Set();
    for (const item of values) {
      if (!item || typeof item !== 'object') throw new Error(`Invalid ${collection} record.`);
      id(item.id, `${collection} ID`);
      if (ids.has(item.id)) throw new Error(`Duplicate ${collection} ID.`);
      ids.add(item.id);
    }
  }
  const seasonIds = new Set(state.seasons.map(item => item.id));
  const events = new Map(state.events.map(item => [item.id, item]));
  const programmes = new Map(state.programmes.map(item => [item.id, item]));
  const policies = new Map(state.policies.map(item => [item.id, item]));
  const entries = new Map(state.entries.map(item => [item.id, item]));
  const people = new Set(state.people.map(item => item.id));
  const activePeople = new Set(state.people.filter(item => !item.mergedInto).map(item => item.id));
  const vehicles = new Set(state.vehicles.map(item => item.id));
  for (const season of state.seasons) {
    validateStandingsPolicy(season.standingsPolicy);
    const view = season.sourceEvidence && season.sourceEvidence.classView;
    if (view !== undefined && view !== null) {
      if (view.mode !== 'season-overall' || !view.roleMaps ||
          typeof view.roleMaps !== 'object' || Array.isArray(view.roleMaps) ||
          !Array.isArray(view.programmeOrder) || typeof view.hasExtraStarts !== 'boolean' ||
          new Set(view.programmeOrder).size !== view.programmeOrder.length ||
          view.programmeOrder.some(value => !programmes.has(value) || programmes.get(value).seasonId !== season.id) ||
          ['driver', 'codriver'].some(role => !view.roleMaps[role] ||
            typeof view.roleMaps[role] !== 'object' || Array.isArray(view.roleMaps[role]) ||
            Object.values(view.roleMaps[role]).some(value => typeof value !== 'string' || !value.trim()))) {
        throw new Error('Archived season class-view evidence is invalid.');
      }
    }
  }
  const privateNumbers = { msaNumber: new Set(), rsNumber: new Set() };
  for (const person of state.people) {
    validatePhoto(person.photoDataUrl);
    if (person.adminDetails !== undefined) validateAdminDetails(person.adminDetails, vehicles);
    if (!person.mergedInto) for (const field of ['msaNumber', 'rsNumber']) {
      const value = person.adminDetails?.[field];
      if (value && privateNumbers[field].has(value)) throw new Error('A private membership number is assigned to more than one active identity.');
      if (value) privateNumbers[field].add(value);
    }
    if (person.mergedInto && (!people.has(person.mergedInto) || person.mergedInto === person.id ||
        state.people.find(item => item.id === person.mergedInto).mergedInto)) {
      throw new Error('A person merge refers to a missing, merged or identical identity.');
    }
  }
  for (const event of state.events) {
    if (!seasonIds.has(event.seasonId)) throw new Error('An event refers to a missing season.');
    if (event.status !== undefined && !['draft', 'scheduled', 'cancelled', 'complete'].includes(event.status)) throw new Error('An event has an unsupported status.');
    if (event.documents !== undefined) documentList(event.documents);
    const archiveIds = new Set();
    for (const archive of list(event.sourceArchives || [], 'Archived source rosters', 10000)) {
      if (!archive || typeof archive !== 'object' || !['NR', 'RS'].includes(archive.league) ||
          !archive.record || typeof archive.record !== 'object' || Array.isArray(archive.record) ||
          !Array.isArray(archive.record.entries)) throw new Error('An archived source roster is invalid.');
      id(archive.id, 'Archived source roster ID');
      if (archiveIds.has(archive.id)) throw new Error('An archived source roster ID is duplicated.');
      archiveIds.add(archive.id);
    }
    const rosterIds = new Set();
    for (const roster of list(event.sourceRosters || [], 'Source rosters', 10000)) {
      if (!roster || typeof roster !== 'object' || !Array.isArray(roster.entries)) throw new Error('A source roster is invalid.');
      if (roster.requiresReview) {
        id(roster.id, 'Source roster ID');
        if (rosterIds.has(roster.id)) throw new Error('A source roster ID is duplicated.');
        rosterIds.add(roster.id);
      }
    }
    const linkedRows = new Set();
    for (const association of list(event.rosterAssociations || [], 'Roster associations', 10000)) {
      if (!association || typeof association !== 'object') throw new Error('A reviewed roster association is invalid.');
      const roster = (event.sourceRosters || []).find(item => item.id === association.rosterId && item.requiresReview);
      const entry = entries.get(association.entryId), programme = entry && programmes.get(entry.programmeId);
      if (!roster || !Number.isInteger(association.rowIndex) || association.rowIndex < 0 ||
          association.rowIndex >= roster.entries.length || !entry || !programme || programme.eventId !== event.id ||
          !text(association.reason, 'Roster association reason', { max: 1000 })) {
        throw new Error('A reviewed roster association is invalid or refers to another rally.');
      }
      const key = `${association.rosterId}\0${association.rowIndex}`;
      if (linkedRows.has(key)) throw new Error('A source roster row has more than one association.');
      linkedRows.add(key);
    }
  }
  for (const policy of state.policies) {
    if (!seasonIds.has(policy.seasonId)) throw new Error('A profile refers to a missing season.');
    validatePolicy(policy);
  }
  for (const programme of state.programmes) {
    if (programme.date !== undefined) date(programme.date);
    if (programme.venue !== undefined) text(programme.venue, 'Round location', { optional: true });
    const event = events.get(programme.eventId);
    if (!event || event.seasonId !== programme.seasonId || !seasonIds.has(programme.seasonId)) {
      throw new Error('A programme refers to a missing or different-season event.');
    }
    if (programme.policyId && (!policies.has(programme.policyId) ||
        policies.get(programme.policyId).seasonId !== programme.seasonId)) throw new Error('A programme refers to a different-season rules profile.');
    if (programme.countsForChampionship !== null && typeof programme.countsForChampionship !== 'boolean') throw new Error('A programme has an invalid championship state.');
    const reviewedStarts = list(programme.historicalStarts || [], 'Reviewed archived starts', 10000);
    const reviewedIndices = new Set();
    for (const review of reviewedStarts) {
      if (!review || Object.keys(review).some(key => !['sourceIndex', 'driver', 'codriver'].includes(key))) {
        throw new Error('An archived start review has unsupported fields.');
      }
      validateHistoricalStart(state, programme, review);
      if (reviewedIndices.has(review.sourceIndex)) throw new Error('An archived start has duplicate credit decisions.');
      reviewedIndices.add(review.sourceIndex);
    }
    if (!Number.isInteger(programme.resultRevision) || programme.resultRevision < 0) throw new Error('A programme revision is invalid.');
    if (programme.timingRevision !== undefined &&
        (!Number.isSafeInteger(programme.timingRevision) || programme.timingRevision < 0)) throw new Error('A timing revision is invalid.');
    if (programme.timingEpochs !== undefined && (!programme.timingEpochs ||
        typeof programme.timingEpochs !== 'object' || Array.isArray(programme.timingEpochs) ||
        ['runs', 'cells'].some(key => !programme.timingEpochs[key] || typeof programme.timingEpochs[key] !== 'object' ||
          Array.isArray(programme.timingEpochs[key]) || Object.values(programme.timingEpochs[key])
            .some(value => !Number.isSafeInteger(value) || value < 0 || value > (programme.timingRevision || 0))))) {
      throw new Error('Timing change tracking is invalid.');
    }
    const runs = list(programme.runs, 'Stage runs', 1000), ids = new Set();
    for (const run of runs) {
      id(run.id, 'Stage run ID');
      if (ids.has(run.id)) throw new Error('Duplicate stage run ID in a programme.');
      ids.add(run.id);
      if (!RUN_STATUSES.has(run.status) || typeof run.included !== 'boolean' ||
          run.retired !== undefined && typeof run.retired !== 'boolean') throw new Error('A stage run has an invalid state.');
    }
    if (programme.startList !== undefined) {
      const startList = list(programme.startList, 'Draft start list', 1000), selected = new Set();
      for (const entryId of startList) {
        id(entryId, 'Start-list entry ID');
        const entry = entries.get(entryId);
        if (!entry || entry.programmeId !== programme.id || selected.has(entryId)) {
          throw new Error('A draft start list contains a missing, duplicated or different-programme entry.');
        }
        selected.add(entryId);
      }
    }
    if (programme.multiplier !== null) parsePoints(programme.multiplier);
  }
  for (const target of state.programmes.filter(item => item.linkedTiming)) {
    if (state.version !== 2) throw new Error('Linked rounds require local draft format version 2.');
    const link = target.linkedTiming;
    const master = programmes.get(link.masterProgrammeId);
    const masterSeason = master && state.seasons.find(item => item.id === master.seasonId);
    const targetSeason = state.seasons.find(item => item.id === target.seasonId);
    if (!master || master.id === target.id || master.linkedTiming ||
        !masterSeason || !targetSeason || masterSeason.id === targetSeason.id ||
        !masterSeason.year || masterSeason.year !== targetSeason.year ||
        competition(masterSeason.league) !== 'NR' || competition(targetSeason.league) !== 'RS') {
      throw new Error('Linked rounds require explicit NR and RS leagues in the same year, with an independent NR master.');
    }
    const mappedRuns = list(link.runs, 'Linked stages', 1000);
    const mappedEntries = list(link.entries, 'Linked entrants', 1000);
    const targetEntries = state.entries.filter(item => item.programmeId === target.id);
    const masterEntries = state.entries.filter(item => item.programmeId === master.id);
    if (!target.runs.length || !targetEntries.length || mappedRuns.length !== target.runs.length ||
        mappedEntries.length !== targetEntries.length ||
        new Set(mappedRuns.map(item => item.targetRunId)).size !== mappedRuns.length ||
        new Set(mappedRuns.map(item => item.masterRunId)).size !== mappedRuns.length ||
        new Set(mappedEntries.map(item => item.targetEntryId)).size !== mappedEntries.length ||
        new Set(mappedEntries.map(item => item.masterEntryId)).size !== mappedEntries.length) {
      throw new Error('Every linked RS stage and entrant needs a distinct NR mapping.');
    }
    for (const mapping of mappedRuns) {
      if (!target.runs.some(run => run.id === mapping.targetRunId) ||
          !master.runs.some(run => run.id === mapping.masterRunId)) throw new Error('A linked stage mapping is invalid.');
    }
    for (const mapping of mappedEntries) {
      const rs = targetEntries.find(entry => entry.id === mapping.targetEntryId);
      const nr = masterEntries.find(entry => entry.id === mapping.masterEntryId);
      if (!rs || !nr || !nr.driverId || nr.driverId !== rs.driverId ||
          (nr.codriverId || rs.codriverId || nr.codriverLabel || rs.codriverLabel) &&
          (!nr.codriverId || nr.codriverId !== rs.codriverId)) {
        throw new Error('Linked crews require matching reviewed driver and co-driver identities.');
      }
    }
  }
  for (const entry of state.entries) {
    const programme = programmes.get(entry.programmeId);
    if (!programme) throw new Error('An entry refers to a missing programme.');
    if (!entry.sourceEvidence || typeof entry.sourceEvidence !== 'object' || Array.isArray(entry.sourceEvidence)) {
      throw new Error('Entry source evidence is invalid.');
    }
    if (entry.sourceEvidence.total !== null && entry.sourceEvidence.total !== undefined &&
        entry.sourceEvidence.total !== '') parseDuration(entry.sourceEvidence.total, { signed: true });
    for (const field of ['overallPosition', 'classPosition']) {
      const position = entry.sourceEvidence[field];
      if (position !== null && position !== undefined && (!Number.isInteger(position) || position < 1)) {
        throw new Error('An archived source position is invalid.');
      }
    }
    if (entry.sourceEvidence.rosterSource !== undefined) {
      const source = entry.sourceEvidence.rosterSource;
      const event = events.get(programme.eventId);
      const archive = source && typeof source === 'object' &&
        (event.sourceArchives || []).find(item => item.id === source.archiveId);
      if (!archive || !Number.isInteger(source.rowIndex) || source.rowIndex < 0 ||
          source.rowIndex >= archive.record.entries.length) {
        throw new Error('An entry refers to a missing archived source roster row.');
      }
    }
    for (const key of ['total', 'position', 'overallRank', 'classRank', 'points']) {
      if (Object.prototype.hasOwnProperty.call(entry, key)) throw new Error('Calculated fields cannot be stored on an entry.');
    }
    if (!STATUSES.has(entry.status) || !ELIGIBILITY.has(entry.driverEligibility) || !ELIGIBILITY.has(entry.codriverEligibility)) {
      throw new Error('An entry has an invalid status or eligibility.');
    }
    if (entry.driverId && !activePeople.has(entry.driverId) || entry.codriverId && !activePeople.has(entry.codriverId)) {
      throw new Error('An entry refers to a missing or merged person.');
    }
    if (!entry.driverId && !entry.driverLabel) throw new Error('An entry needs a driver identity or source label.');
    for (const role of ['driver', 'codriver']) {
      const mode = entry[role + 'CreditMode'] || 'crew';
      const creditId = entry[role + 'CreditId'];
      const label = role === 'driver' ? 'driver' : 'co-driver';
      if (!['crew', 'different', 'none', 'unknown'].includes(mode)) throw new Error('Unsupported championship credit mode.');
      if (mode === 'different' && (!creditId || !activePeople.has(creditId))) {
        throw new Error(`Select an active person for the ${label} championship credit.`);
      }
      if (mode === 'crew' && !entry[role + 'Id']) {
        throw new Error(`Select a ${label} identity for crew credit, or mark that credit not reviewed.`);
      }
    }
    if (entry.vehicleId && !vehicles.has(entry.vehicleId)) throw new Error('An entry refers to a missing vehicle.');
    const runIds = new Set(programme.runs.map(run => run.id));
    if (!entry.cells || typeof entry.cells !== 'object' || Array.isArray(entry.cells)) throw new Error('Entry timing cells are invalid.');
    for (const [runId, cell] of Object.entries(entry.cells)) {
      if (!runIds.has(runId) || !cell || typeof cell !== 'object') throw new Error('A timing cell refers to a missing stage run.');
      parseDuration(cell.source);
      parseDuration(cell.value);
      list(cell.corrections, 'Timing corrections', 10000);
      for (const correction of cell.corrections) parseDuration(correction.value);
    }
    const penaltyIds = new Set();
    for (const penalty of list(entry.penalties, 'Penalties', 1000)) {
      id(penalty.id, 'Penalty ID');
      if (penaltyIds.has(penalty.id)) throw new Error('Duplicate penalty ID on an entry.');
      penaltyIds.add(penalty.id);
      if (!['event', 'stage'].includes(penalty.scope) || typeof penalty.active !== 'boolean') throw new Error('Invalid penalty scope.');
      if (penalty.scope === 'stage' && !runIds.has(penalty.runId)) throw new Error('A penalty refers to a missing stage run.');
      if (parseDuration(penalty.value, { signed: true }) === null) throw new Error('A penalty time is required.');
    }
    for (const resolution of list(entry.sourceDiscrepancyResolutions || [], 'Source discrepancy decisions', 10000)) {
      if (!resolution || !['total', 'overallPosition', 'classPosition'].includes(resolution.field) ||
          !/^[a-f0-9]{64}$/.test(resolution.digest || '') ||
          !text(resolution.reason, 'Source discrepancy reason', { max: 1000 })) {
        throw new Error('A source discrepancy decision is invalid.');
      }
    }
  }
  if (!state.site || typeof state.site !== 'object' || !Array.isArray(state.site.documents)) throw new Error('Site content is invalid.');
  documentList(state.site.documents);
  if (!['unchanged', 'enabled', 'disabled'].includes(state.site.analytics)) throw new Error('Site analytics intent is invalid.');
  list(state.history, 'History', 100000);
  return state;
}

function applyCommand(original, command, meta) {
  checkState(original);
  if (!command || typeof command !== 'object' || typeof command.type !== 'string') throw new Error('A command type is required.');
  const state = structuredClone(original);
  const before = new Map();
  const key = (collection, entityId) => `${collection}\0${entityId}`;
  const find = (collection, entityId) => state[collection].find(item => item.id === entityId);
  const requireEntity = (collection, entityId) => {
    const entity = find(collection, id(entityId, `${collection} ID`));
    if (!entity) throw new Error(`${collection} record not found.`);
    return entity;
  };
  function touch(collection, entityId) {
    const token = key(collection, entityId);
    if (!before.has(token)) before.set(token, { collection, id: entityId, value: structuredClone(find(collection, entityId) || null) });
  }
  function add(collection, entity) {
    if (find(collection, entity.id)) throw new Error(`${collection} ID already exists.`);
    touch(collection, entity.id);
    state[collection].push(entity);
  }
  function affect(programmeId) {
    const programme = requireEntity('programmes', programmeId);
    touch('programmes', programme.id);
    if (!Number.isInteger(programme.resultRevision) || programme.resultRevision < 0) throw new Error('Programme revision is invalid.');
    programme.resultRevision++;
    return programme;
  }
  function affectTiming(programmeId, runs, cells = []) {
    const programme = affect(programmeId);
    programme.timingRevision = (programme.timingRevision || 0) + 1;
    if (!Number.isSafeInteger(programme.timingRevision)) throw new Error('Timing revision limit reached.');
    if (!programme.timingEpochs) programme.timingEpochs = { runs: {}, cells: {} };
    for (const runId of runs) programme.timingEpochs.runs[runId] = programme.timingRevision;
    for (const [entryId, runId] of cells) programme.timingEpochs.cells[JSON.stringify([entryId, runId])] = programme.timingRevision;
    return programme;
  }
  function requireMasterScope(programmeId) {
    const programme = requireEntity('programmes', programmeId);
    if (programme.linkedTiming && command.masterProgrammeId !== programme.linkedTiming.masterProgrammeId) {
      throw new Error('This RS round is linked and read-only here. Edit it from its NR master round.');
    }
  }
  const programmeCommands = new Set(['startList.set', 'programme.configure', 'historicalStart.review', 'run.add', 'run.update',
    'run.retire', 'run.restore', 'run.reorder', 'entries.add', 'entries.setStatus', 'times.set',
    'programme.confirmFinal']);
  const entryCommands = new Set(['entry.update', 'penalty.add', 'penalty.setActive', 'source.resolveDiscrepancy']);
  if (programmeCommands.has(command.type)) requireMasterScope(command.programmeId);
  if (['times.set', 'run.add', 'run.update', 'run.retire', 'run.restore', 'run.reorder'].includes(command.type) &&
      find('programmes', command.programmeId)?.linkedTiming) {
    throw new Error('Shared timing and stage changes must target the NR master runs.');
  }
  if (entryCommands.has(command.type)) requireMasterScope(requireEntity('entries', command.entryId).programmeId);
  if (['event.update', 'roster.prepareReview', 'roster.associate', 'roster.associateBatch', 'roster.clearAssociation'].includes(command.type)) {
    for (const programme of state.programmes.filter(item => item.eventId === command.eventId && item.linkedTiming)) {
      requireMasterScope(programme.id);
    }
  }
  if (command.type === 'person.merge') {
    for (const entry of state.entries.filter(item =>
      [item.driverId, item.codriverId, item.driverCreditId, item.codriverCreditId].includes(command.sourcePersonId))) {
      requireMasterScope(entry.programmeId);
    }
  }
  if (command.type === 'history.undo') {
    const prior = state.history.find(item => item.id === command.historyId);
    for (const change of prior && prior.changes || []) {
      if (change.collection === 'programmes' && change.before?.linkedTiming &&
          command.masterProgrammeId !== change.before.linkedTiming.masterProgrammeId) {
        throw new Error('Review undo of this linked RS round from its NR master round.');
      }
      if (change.collection === 'programmes' && find('programmes', change.id)) requireMasterScope(change.id);
      if (change.collection === 'entries' && find('entries', change.id)) requireMasterScope(find('entries', change.id).programmeId);
      if (change.collection === 'events') {
        for (const programme of state.programmes.filter(item => item.eventId === change.id && item.linkedTiming)) requireMasterScope(programme.id);
      }
    }
  }
  function validateRole(personId, label) {
    if (personId && requireEntity('people', personId).mergedInto) throw new Error(`Choose an active ${label} identity.`);
    return personId;
  }
  function entryInput(input, programmeId) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Entry data is required.');
    for (const forbidden of ['total', 'position', 'overallRank', 'classRank', 'points']) {
      if (Object.prototype.hasOwnProperty.call(input, forbidden)) throw new Error('Total, positions and points are calculated, not editable.');
    }
    const supported = new Set(['id', 'car', 'driverId', 'driverLabel', 'codriverId', 'codriverLabel',
      'driverEligibility', 'codriverEligibility', 'className', 'driverScoringClass', 'codriverScoringClass',
      'vehicleId', 'vehicleLabel', 'copiedFrom']);
    const unsupported = Object.keys(input).find(field => !supported.has(field));
    if (unsupported) throw new Error(`Entry field "${unsupported}" is not supported when adding entrants; use the appropriate reviewed update.`);
    const driverId = validateRole(optionalId(input.driverId, 'Driver ID'), 'driver');
    const codriverId = validateRole(optionalId(input.codriverId, 'Co-driver ID'), 'co-driver');
    if (driverId && driverId === codriverId) throw new Error('The same person cannot occupy both crew roles in this entry.');
    const vehicleId = optionalId(input.vehicleId, 'Vehicle ID');
    if (vehicleId) requireEntity('vehicles', vehicleId);
    const driverEligibility = input.driverEligibility || 'unknown';
    const codriverEligibility = input.codriverEligibility || 'unknown';
    if (!ELIGIBILITY.has(driverEligibility) || !ELIGIBILITY.has(codriverEligibility)) throw new Error('Invalid role eligibility.');
    const entry = {
      id: id(input.id, 'Entry ID'), programmeId,
      car: text(input.car || '', 'Car number', { optional: true, max: 40 }),
      driverId, driverLabel: text(input.driverLabel || '', 'Driver', { optional: true }),
      codriverId, codriverLabel: text(input.codriverLabel || '', 'Co-driver', { optional: true }),
      driverCreditMode: driverId ? 'crew' : 'unknown', driverCreditId: null,
      codriverCreditMode: codriverId ? 'crew' : input.codriverLabel ? 'unknown' : 'none', codriverCreditId: null,
      className: text(input.className || '', 'Class', { optional: true, max: 100 }),
      driverScoringClass: text(input.driverScoringClass || '', 'Driver scoring class', { optional: true, max: 100 }),
      codriverScoringClass: text(input.codriverScoringClass || '', 'Co-driver scoring class', { optional: true, max: 100 }),
      vehicleId, vehicleLabel: text(input.vehicleLabel || '', 'Vehicle', { optional: true }),
      status: 'active', driverEligibility, codriverEligibility,
      cells: {}, penalties: [], sourceEvidence: {
        originalCar: text(input.car || '', 'Car number', { optional: true, max: 40 }),
        originalDriverLabel: text(input.driverLabel || '', 'Driver', { optional: true }),
        originalCodriverLabel: text(input.codriverLabel || '', 'Co-driver', { optional: true }),
        originalClass: text(input.className || '', 'Class', { optional: true, max: 100 }),
        originalVehicleLabel: text(input.vehicleLabel || '', 'Vehicle', { optional: true })
      }, copiedFrom: input.copiedFrom || null
    };
    if (!entry.driverId && !entry.driverLabel) throw new Error('Enter or select a driver.');
    return entry;
  }
  function setTime(programme, entry, runId, value, reason) {
    const run = programme.runs.find(item => item.id === runId);
    if (!run) throw new Error('Stage run not found in this programme.');
    if (run.retired) throw new Error('Restore the retired stage before changing its timing.');
    if (entry.programmeId !== programme.id) throw new Error('Entry is in a different programme.');
    if (value !== null && typeof value !== 'string') throw new Error('Time must be text or an explicit blank.');
    const normalized = value === null || value.trim() === '' ? null : value.trim();
    try { parseDuration(normalized); }
    catch (error) {
      throw new Error(`Car ${entry.car || '(no number)'}, ${run.label}: ${error.message}`, { cause: error });
    }
    const existing = entry.cells[runId];
    if ((existing ? existing.value : null) === normalized) return false;
    touch('entries', entry.id);
    const cell = existing || { source: null, value: null, corrections: [] };
    if (cell.source === null && cell.value === null && cell.corrections.length === 0 && normalized !== null) {
      cell.source = normalized;
    } else {
      cell.corrections.push({
        value: normalized, reason: text(reason || '', 'Correction reason', { optional: true, max: 1000 }),
        at: meta.at, actor: meta.actor
      });
    }
    cell.value = normalized;
    entry.cells[runId] = cell;
    return true;
  }
  let description = '';
  switch (command.type) {
    case 'programme.linkTiming': {
      const master = requireEntity('programmes', command.masterProgrammeId);
      const target = requireEntity('programmes', command.targetProgrammeId);
      if (target.linkedTiming) throw new Error('Unlink the RS round before changing its mappings.');
      if (command.confirmIndependentDataRetained !== true || command.confirmNRMasterAndRSTarget !== true) {
        throw new Error('Review NR/RS scope and acknowledge retained independent timing before linking.');
      }
      touch('programmes', target.id);
      state.version = 2;
      target.linkedTiming = { masterProgrammeId: master.id,
        runs: structuredClone(list(command.runs, 'Linked stages', 1000)),
        entries: structuredClone(list(command.entries, 'Linked entrants', 1000)) };
      affect(target.id);
      description = 'Linked reviewed RS stage timing to the NR master; independent RS source data retained';
      break;
    }
    case 'programme.unlinkTiming': {
      const target = requireEntity('programmes', command.targetProgrammeId);
      if (!target.linkedTiming || command.masterProgrammeId !== target.linkedTiming.masterProgrammeId ||
          command.confirmRestoreIndependentTiming !== true) {
        throw new Error('Unlink from the NR master and explicitly review restoration of retained independent RS timing.');
      }
      touch('programmes', target.id);
      delete target.linkedTiming;
      affect(target.id);
      description = 'Unlinked the RS round and restored its retained independent timing';
      break;
    }
    case 'linked.entry.add': {
      const target = requireEntity('programmes', command.targetProgrammeId);
      requireMasterScope(target.id);
      if (!target.linkedTiming) throw new Error('Choose a linked RS round.');
      const masterEntry = requireEntity('entries', command.masterEntryId);
      if (masterEntry.programmeId !== target.linkedTiming.masterProgrammeId ||
          target.linkedTiming.entries.some(mapping => mapping.masterEntryId === masterEntry.id)) {
        throw new Error('Choose an unmapped entrant from the NR master.');
      }
      const entry = entryInput({ id: command.id, car: masterEntry.car,
        driverId: masterEntry.driverId, driverLabel: masterEntry.driverLabel,
        codriverId: masterEntry.codriverId, codriverLabel: masterEntry.codriverLabel,
        className: command.className || '', driverEligibility: command.driverEligibility || 'unknown',
        codriverEligibility: command.codriverEligibility || 'unknown' }, target.id);
      if (entry.car && state.entries.some(other => other.programmeId === target.id &&
          other.car.toLocaleLowerCase() === entry.car.toLocaleLowerCase())) {
        throw new Error('That car number already exists in this RS round; review the duplicate before adding it.');
      }
      add('entries', entry);
      touch('programmes', target.id);
      target.linkedTiming.entries.push({ targetEntryId: entry.id, masterEntryId: masterEntry.id });
      if (target.startList !== undefined) target.startList.push(entry.id);
      affect(target.id);
      description = 'Added an RS entrant mapped to the NR master without copying timing';
      break;
    }
    case 'linked.run.add': {
      const target = requireEntity('programmes', command.targetProgrammeId);
      requireMasterScope(target.id);
      if (!target.linkedTiming) throw new Error('Choose a linked RS round.');
      const master = requireEntity('programmes', target.linkedTiming.masterProgrammeId);
      const run = master.runs.find(item => item.id === command.masterRunId);
      const newId = id(command.id, 'RS stage run ID');
      if (!run || target.linkedTiming.runs.some(mapping => mapping.masterRunId === run.id) ||
          target.runs.some(item => item.id === newId || item.label.toLocaleLowerCase() === run.label.toLocaleLowerCase())) {
        throw new Error('Choose an unmapped NR stage with a distinct RS label and ID.');
      }
      touch('programmes', target.id);
      target.runs.push({ id: newId, label: run.label, included: run.included, status: run.status, retired: Boolean(run.retired) });
      target.linkedTiming.runs.push({ targetRunId: newId, masterRunId: run.id });
      affect(target.id);
      description = 'Mapped an additional RS stage to its NR master without copying timing';
      break;
    }
    case 'season.create': {
      const year = text(command.year || '', 'Year', { optional: true, max: 4 });
      if (year && !/^\d{4}$/.test(year)) throw new Error('Year must have four digits or be blank.');
      const sourceSeason = command.classSourceSeasonId === undefined || command.classSourceSeasonId === '' ? null :
        requireEntity('seasons', command.classSourceSeasonId);
      add('seasons', { id: id(command.id, 'Season ID'), name: text(command.name, 'Season name'),
        league: text(command.league, 'League name'), year,
        classes: sourceSeason ? [...sourceSeason.classes] : [], standingsPolicy: null });
      description = sourceSeason ?
        `Created a season draft with unreviewed class labels copied from ${sourceSeason.name}` :
        'Created a season draft';
      break;
    }
    case 'season.update': {
      const season = requireEntity('seasons', command.seasonId);
      const patch = command.patch || {};
      if (Object.keys(patch).some(field => !['name', 'league', 'year', 'classes', 'standingsPolicy'].includes(field))) throw new Error('Unsupported season field.');
      touch('seasons', season.id);
      if (patch.name !== undefined) season.name = text(patch.name, 'Season name');
      if (patch.league !== undefined) season.league = text(patch.league, 'League name');
      if (patch.year !== undefined) {
        season.year = text(patch.year, 'Year', { optional: true, max: 4 });
        if (season.year && !/^\d{4}$/.test(season.year)) throw new Error('Year must have four digits or be blank.');
      }
      if (patch.classes !== undefined) season.classes = list(patch.classes, 'Classes', 500).map(item => text(item, 'Class', { max: 100 }));
      if (patch.standingsPolicy !== undefined) {
        season.standingsPolicy = validateStandingsPolicy(patch.standingsPolicy);
      }
      description = 'Updated season details';
      break;
    }
    case 'event.create': {
      const season = requireEntity('seasons', command.seasonId);
      add('events', { id: id(command.id, 'Event ID'), seasonId: season.id, name: text(command.name, 'Event name'),
        date: date(command.date || ''), venue: text(command.venue || '', 'Venue', { optional: true }),
        status: 'draft', notes: '', documents: [] });
      description = 'Created an event draft';
      break;
    }
    case 'event.update': {
      const event = requireEntity('events', command.eventId), patch = command.patch || {};
      if (Object.keys(patch).some(field => !['name', 'date', 'venue', 'status', 'notes', 'documents'].includes(field))) throw new Error('Unsupported event field.');
      const wasCancelled = event.status === 'cancelled';
      touch('events', event.id);
      if (patch.name !== undefined) event.name = text(patch.name, 'Event name');
      if (patch.date !== undefined) event.date = date(patch.date);
      if (patch.venue !== undefined) event.venue = text(patch.venue, 'Venue', { optional: true });
      if (patch.notes !== undefined) event.notes = text(patch.notes, 'Notes', { optional: true, max: 5000 });
      if (patch.status !== undefined) {
        if (!['draft', 'scheduled', 'cancelled', 'complete'].includes(patch.status)) throw new Error('Unsupported event status.');
        event.status = patch.status;
      }
      if (patch.documents !== undefined) event.documents = documentList(patch.documents);
      if (wasCancelled !== (event.status === 'cancelled')) {
        for (const programme of state.programmes.filter(item => item.eventId === event.id)) affect(programme.id);
      }
      description = 'Updated event details';
      break;
    }
    case 'roster.prepareReview': {
      const event = requireEntity('events', command.eventId), rosters = event.sourceRosters || [];
      if (!Number.isInteger(command.rosterIndex) || command.rosterIndex < 0 ||
          command.rosterIndex >= rosters.length) throw new Error('Select an existing source roster.');
      const roster = rosters[command.rosterIndex], rosterId = id(command.rosterId, 'Source roster ID');
      if (roster.requiresReview || roster.id) throw new Error('This source roster already has an identity or review queue.');
      if (rosters.some(item => item.id === rosterId)) throw new Error('That source roster ID is already in use.');
      touch('events', event.id);
      roster.id = rosterId;
      roster.requiresReview = true;
      description = 'Prepared retained source roster rows for review without changing entries';
      break;
    }
    case 'roster.associate':
    case 'roster.associateBatch': {
      const event = requireEntity('events', command.eventId);
      const batch = command.type === 'roster.associateBatch';
      const links = batch ? list(command.links, 'Source roster associations', 1000) : [command];
      if (!links.length) throw new Error('Select at least one source roster association.');
      const reason = batch ? text(command.reason || '', 'Roster association note', { optional: true, max: 1000 }) ||
        'Operator reviewed source association' : text(command.reason, 'Roster association reason', { max: 1000 });
      const associations = [...(event.rosterAssociations || [])];
      for (const link of links) {
        if (!link || typeof link !== 'object') throw new Error('A source roster association is invalid.');
        const rosterId = id(link.rosterId, 'Source roster ID');
        const roster = (event.sourceRosters || []).find(item => item.id === rosterId && item.requiresReview);
        if (!roster || !Number.isInteger(link.rowIndex) || link.rowIndex < 0 || link.rowIndex >= roster.entries.length) {
          throw new Error('Select an existing unmatched source roster row.');
        }
        const entry = requireEntity('entries', link.entryId);
        if (requireEntity('programmes', entry.programmeId).eventId !== event.id) {
          throw new Error('Choose an entry from the same rally.');
        }
        if (associations.some(item => item.rosterId === rosterId && item.rowIndex === link.rowIndex)) {
          throw new Error('That source roster row already has a reviewed association.');
        }
        if ((entry.sourceEvidence.rosterMatched || associations.some(item => item.entryId === entry.id)) &&
            command.confirmAlreadyAssociated !== true) {
          throw new Error('That entry already has roster evidence. Explicitly review the additional association.');
        }
        associations.push({ rosterId, rowIndex: link.rowIndex, entryId: entry.id, reason, at: meta.at, actor: meta.actor });
      }
      touch('events', event.id);
      event.rosterAssociations = associations;
      description = batch ? `Associated ${links.length} reviewed source roster rows without changing timing or identities` :
        'Associated a source roster row without changing timing or identities';
      break;
    }
    case 'roster.clearAssociation': {
      const event = requireEntity('events', command.eventId);
      const rosterId = id(command.rosterId, 'Source roster ID');
      const associations = event.rosterAssociations || [];
      if (!associations.some(item => item.rosterId === rosterId && item.rowIndex === command.rowIndex)) {
        throw new Error('That source roster row has no reviewed association.');
      }
      const reason = text(command.reason, 'Association removal reason', { max: 1000 });
      touch('events', event.id);
      event.rosterAssociations = associations.filter(item => item.rosterId !== rosterId || item.rowIndex !== command.rowIndex);
      description = `Removed a reviewed source roster association: ${reason}`;
      break;
    }
    case 'programme.create': {
      const event = requireEntity('events', command.eventId);
      const programmeId = id(command.id, 'Programme ID');
      const count = command.stageCount === undefined ? 0 : command.stageCount;
      if (!Number.isInteger(count) || count < 0 || count > 100 ||
          command.stageCount !== undefined && count === 0) throw new Error('Enter a stage count from 1 to 100.');
      const runs = Array.from({ length: count }, (_, index) => ({
        id: id(`${programmeId}:ss${index + 1}`, 'Stage run ID'), label: `SS${index + 1}`, included: true, status: 'planned'
      }));
      if (command.eventDetails !== undefined) throw new Error('Shared rally details cannot be changed while creating a round.');
      let roundDetails = {};
      if (command.roundDetails !== undefined) {
        const details = command.roundDetails;
        if (!details || typeof details !== 'object' || Array.isArray(details) ||
            Object.keys(details).some(field => !['date', 'venue'].includes(field)) ||
            typeof details.date !== 'string' || typeof details.venue !== 'string') throw new Error('Unsupported round details.');
        roundDetails = { date: date(details.date), venue: text(details.venue, 'Round location', { optional: true }) };
      }
      add('programmes', { id: programmeId, seasonId: event.seasonId, eventId: event.id,
        name: text(command.name, 'Programme name'), ...roundDetails, runs, startList: [], policyId: null, multiplier: null,
        countsForChampionship: null, resultRevision: 0, finality: null });
      description = 'Created a programme draft';
      break;
    }
    case 'programme.prestage': {
      const event = requireEntity('events', command.eventId);
      const source = requireEntity('programmes', command.sourceProgrammeId);
      const targetId = id(command.id, 'Programme ID');
      const selectedRuns = list(command.runs, 'Selected stage runs', 1000);
      const selectedEntries = list(command.entries, 'Selected entries', 1000);
      if (!selectedEntries.length || !selectedRuns.length && source.sourceEvidence?.sourceStatus !== 'entry list only')
        throw new Error('Select at least one stage run and one entry.');
      const sourceRunIds = new Set(), targetRunIds = new Set(), sourceEntryIds = new Set(), targetEntryIds = new Set();
      const selectedCars = new Set();
      const runs = selectedRuns.map(selected => {
        const sourceId = id(selected.sourceRunId, 'Source run ID'), newId = id(selected.id, 'New run ID');
        const originalRun = source.runs.find(run => run.id === sourceId);
        if (!originalRun || originalRun.retired || sourceRunIds.has(sourceId) || targetRunIds.has(newId)) {
          throw new Error('Stage selection is missing, retired or duplicated.');
        }
        sourceRunIds.add(sourceId); targetRunIds.add(newId);
        return { id: newId, label: originalRun.label, included: true, status: 'planned', copiedFrom: sourceId };
      });
      add('programmes', { id: targetId, seasonId: event.seasonId, eventId: event.id,
        name: text(command.name, 'Programme name'), runs, startList: [], policyId: null, multiplier: null,
        countsForChampionship: null, resultRevision: 0, finality: null,
        copiedFrom: source.id, copiedSettingsNeedReview: true });
      for (const selected of selectedEntries) {
        const sourceId = id(selected.sourceEntryId, 'Source entry ID'), newId = id(selected.id, 'New entry ID');
        const originalEntry = requireEntity('entries', sourceId);
        if (originalEntry.programmeId !== source.id || sourceEntryIds.has(sourceId) || targetEntryIds.has(newId)) {
          throw new Error('Entry selection is missing, duplicated or from another programme.');
        }
        const car = originalEntry.car.toLocaleLowerCase();
        if (car && selectedCars.has(car) && command.allowDuplicateCar !== true) {
          throw new Error('A car number repeats in this programme; explicitly review a separate entry.');
        }
        if (car) selectedCars.add(car);
        sourceEntryIds.add(sourceId); targetEntryIds.add(newId);
        add('entries', entryInput({
          id: newId, car: originalEntry.car, driverId: originalEntry.driverId, driverLabel: originalEntry.driverLabel,
          codriverId: originalEntry.codriverId, codriverLabel: originalEntry.codriverLabel,
          className: originalEntry.className, vehicleId: originalEntry.vehicleId,
          vehicleLabel: originalEntry.vehicleLabel, copiedFrom: sourceId
        }, targetId));
        find('programmes', targetId).startList.push(newId);
      }
      description = `Pre-staged ${selectedEntries.length} entries and ${selectedRuns.length} stage runs`;
      break;
    }
    case 'startList.set': {
      const programme = requireEntity('programmes', command.programmeId);
      const entryIds = list(command.entryIds, 'Draft start list', 1000), selected = new Set();
      for (const entryId of entryIds) {
        const entry = requireEntity('entries', entryId);
        if (entry.programmeId !== programme.id || selected.has(entry.id)) {
          throw new Error('A draft start list cannot contain duplicate entries or entries from another programme.');
        }
        selected.add(entry.id);
      }
      touch('programmes', programme.id);
      programme.startList = entryIds.slice();
      description = 'Updated the draft start-list order';
      break;
    }
    case 'programme.configure': {
      const programme = requireEntity('programmes', command.programmeId), patch = command.patch || {};
      if (Object.keys(patch).some(field => !['name', 'date', 'venue', 'policyId', 'multiplier', 'countsForChampionship'].includes(field))) throw new Error('Unsupported programme field.');
      const settingsFields = ['policyId', 'multiplier', 'countsForChampionship'];
      if (command.reviewCopiedSettings !== undefined && command.reviewCopiedSettings !== true) throw new Error('Settings review must be explicit.');
      if (command.reviewCopiedSettings === true &&
          (programme.copiedSettingsNeedReview === undefined ||
            settingsFields.some(field => !Object.hasOwn(patch, field) || patch[field] === undefined))) {
        throw new Error('Review all copied championship settings, including any unknown values.');
      }
      const originalSport = JSON.stringify([programme.name, ...settingsFields.map(field => programme[field])]);
      const originalSettings = JSON.stringify(settingsFields.map(field => programme[field]));
      touch('programmes', programme.id);
      if (patch.name !== undefined) programme.name = text(patch.name, 'Programme name');
      if (patch.date !== undefined) programme.date = date(patch.date);
      if (patch.venue !== undefined) programme.venue = text(patch.venue, 'Round location', { optional: true });
      if (patch.policyId !== undefined) {
        programme.policyId = optionalId(patch.policyId, 'Profile ID');
        if (programme.policyId && requireEntity('policies', programme.policyId).seasonId !== programme.seasonId) throw new Error('Profile belongs to a different season.');
      }
      if (patch.multiplier !== undefined) {
        programme.multiplier = patch.multiplier === null || patch.multiplier === '' ? null : text(String(patch.multiplier), 'Multiplier', { max: 40 });
        if (programme.multiplier !== null) parsePoints(programme.multiplier);
      }
      if (patch.countsForChampionship !== undefined) {
        if (patch.countsForChampionship !== null && typeof patch.countsForChampionship !== 'boolean') throw new Error('Championship participation must be yes, no or unknown.');
        programme.countsForChampionship = patch.countsForChampionship;
      }
      if (JSON.stringify([programme.name, ...settingsFields.map(field => programme[field])]) !== originalSport) affect(programme.id);
      if (programme.copiedSettingsNeedReview !== undefined) {
        if (command.reviewCopiedSettings === true) programme.copiedSettingsNeedReview = false;
        else if (JSON.stringify(settingsFields.map(field => programme[field])) !== originalSettings) {
          programme.copiedSettingsNeedReview = true;
        }
      }
      description = 'Updated programme settings';
      break;
    }
    case 'run.add': {
      const programme = requireEntity('programmes', command.programmeId);
      const runId = id(command.id, 'Stage run ID');
      if (programme.runs.some(run => run.id === runId)) throw new Error('Stage run ID already exists in this programme.');
      if (typeof command.included !== 'boolean') throw new Error('Choose whether this stage counts.');
      const label = text(command.label, 'Stage label');
      if (programme.runs.some(run => run.label.toLocaleLowerCase() === label.toLocaleLowerCase())) {
        throw new Error('A stage with that label already exists, including retired stages. Restore it or choose a distinct label for a new run.');
      }
      programme.runs.push({ id: runId, label, included: command.included, status: 'planned' });
      affectTiming(programme.id, [runId]);
      description = 'Added a stage run';
      break;
    }
    case 'run.update': {
      const programme = requireEntity('programmes', command.programmeId), run = programme.runs.find(item => item.id === command.runId), patch = command.patch || {};
      if (!run) throw new Error('Stage run not found.');
      if (run.retired) throw new Error('Restore the retired stage before editing it.');
      if (Object.keys(patch).some(field => !['label', 'included', 'status'].includes(field))) throw new Error('Unsupported stage field.');
      const originalRun = JSON.stringify(run);
      touch('programmes', programme.id);
      if (patch.label !== undefined) {
        const label = text(patch.label, 'Stage label');
        if (label.toLocaleLowerCase() !== run.label.toLocaleLowerCase() &&
            programme.runs.some(other => other.id !== run.id && other.label.toLocaleLowerCase() === label.toLocaleLowerCase())) {
          throw new Error('A stage with that label already exists, including retired stages.');
        }
        run.label = label;
      }
      if (patch.included !== undefined) {
        if (typeof patch.included !== 'boolean') throw new Error('Included must be yes or no.');
        run.included = patch.included;
      }
      if (patch.status !== undefined) {
        if (!RUN_STATUSES.has(patch.status)) throw new Error('Unsupported stage status.');
        run.status = patch.status;
      }
      if (JSON.stringify(run) !== originalRun) affectTiming(programme.id, [run.id]);
      description = 'Updated a stage run';
      break;
    }
    case 'run.retire':
    case 'run.restore': {
      const programme = requireEntity('programmes', command.programmeId);
      const run = programme.runs.find(item => item.id === command.runId);
      const retire = command.type === 'run.retire';
      if (!run || Boolean(run.retired) === retire) throw new Error(retire ?
        'Choose an active stage to retire.' : 'Choose a retired stage to restore.');
      affectTiming(programme.id, [run.id]);
      run.retired = retire;
      description = retire ? 'Retired a stage without deleting its timing' : 'Restored a stage with its original timing';
      break;
    }
    case 'run.reorder': {
      const programme = requireEntity('programmes', command.programmeId), runIds = list(command.runIds, 'Stage run order', 1000);
      if (runIds.length !== programme.runs.length || new Set(runIds).size !== runIds.length ||
          runIds.some(runId => !programme.runs.some(run => run.id === runId))) throw new Error('Stage order must contain each existing run exactly once.');
      if (runIds.some((runId, index) => programme.runs[index].id !== runId)) {
        affectTiming(programme.id, runIds);
        programme.runs = runIds.map(runId => programme.runs.find(run => run.id === runId));
      }
      description = 'Reordered stage runs';
      break;
    }
    case 'person.create': {
      add('people', { id: id(command.id, 'Person ID'), name: text(command.name, 'Person name'),
        aliases: list(command.aliases || [], 'Aliases', 100).map(alias => text(alias, 'Alias')),
        bio: text(command.bio || '', 'Biography', { optional: true, max: 5000 }), links: documentList(command.links || []) });
      description = 'Created a person';
      break;
    }
    case 'person.update': {
      const person = requireEntity('people', command.personId), patch = command.patch || {};
      if (Object.keys(patch).some(field => !['name', 'aliases', 'bio', 'links'].includes(field))) throw new Error('Unsupported person field.');
      touch('people', person.id);
      if (patch.name !== undefined) person.name = text(patch.name, 'Person name');
      if (patch.aliases !== undefined) person.aliases = list(patch.aliases, 'Aliases', 100).map(alias => text(alias, 'Alias'));
      if (patch.bio !== undefined) person.bio = text(patch.bio, 'Biography', { optional: true, max: 5000 });
      if (patch.links !== undefined) person.links = documentList(patch.links);
      description = 'Updated a person without rewriting historical source names';
      break;
    }
    case 'person.adminDetails': {
      const person = requireEntity('people', command.personId);
      if (person.mergedInto) throw new Error('Edit the surviving competitor identity.');
      validateAdminDetails(command.details, new Set(state.vehicles.map(item => item.id)));
      touch('people', person.id);
      person.adminDetails = structuredClone(command.details);
      description = 'Updated private competitor numbers and competition-specific entry defaults';
      break;
    }
    case 'person.merge': {
      const source = requireEntity('people', command.sourcePersonId);
      const target = requireEntity('people', command.targetPersonId);
      if (source.id === target.id || source.mergedInto || target.mergedInto) {
        throw new Error('Choose two different, active identities for a merge.');
      }
      const reason = text(command.reason, 'Merge reason', { max: 1000 });
      if (state.entries.some(entry =>
        entry.driverId === source.id && entry.codriverId === target.id ||
        entry.driverId === target.id && entry.codriverId === source.id)) {
        throw new Error('These identities occupy both crew roles in the same entry. Resolve that crew conflict before merging.');
      }
      if (state.programmes.some(programme => (programme.historicalStarts || []).some(review =>
        [review.driver.personId, review.codriver.personId].includes(source.id) &&
        [review.driver.personId, review.codriver.personId].includes(target.id)))) {
        throw new Error('These identities occupy both crew roles in an archived start. Resolve that crew conflict before merging.');
      }
      const credits = new Map();
      for (const entry of state.entries) {
        for (const role of ['driver', 'codriver']) {
          const mode = entry[role + 'CreditMode'] || 'crew';
          const credited = mode === 'crew' ? entry[role + 'Id'] :
            mode === 'different' ? entry[role + 'CreditId'] : null;
          if (credited !== source.id && credited !== target.id) continue;
          const key = `${entry.programmeId}\0${role}`;
          if (!credits.has(key)) credits.set(key, new Set());
          credits.get(key).add(credited);
        }
      }
      for (const programme of state.programmes) for (const review of programme.historicalStarts || []) {
        for (const role of ['driver', 'codriver']) {
          const credited = review[role].mode === 'credit' ? canonicalPerson(state, review[role].personId)?.id : null;
          if (credited !== source.id && credited !== target.id) continue;
          const key = `${programme.id}\0${role}`;
          if (!credits.has(key)) credits.set(key, new Set());
          credits.get(key).add(credited);
        }
      }
      if ([...credits.values()].some(group => group.size > 1) && command.confirmConflicts !== true) {
        throw new Error('This merge combines championship credits in the same programme and role. Review the entries and classes, then explicitly acknowledge the conflict; standings will remain held.');
      }
      touch('people', source.id);
      source.mergedInto = target.id;
      const affected = new Set();
      for (const entry of state.entries) {
        const fields = ['driverId', 'codriverId', 'driverCreditId', 'codriverCreditId']
          .filter(field => entry[field] === source.id);
        if (!fields.length) continue;
        touch('entries', entry.id);
        for (const field of fields) entry[field] = target.id;
        if (!entry.identityCorrections) entry.identityCorrections = [];
        entry.identityCorrections.push({ fromPersonId: source.id, toPersonId: target.id,
          fields, reason, at: meta.at, actor: meta.actor });
        affected.add(entry.programmeId);
      }
      for (const programmeId of affected) affect(programmeId);
      description = 'Merged reviewed identities without changing source names';
      break;
    }
    case 'person.photo': {
      const person = requireEntity('people', command.personId), photo = validatePhoto(command.dataUrl);
      touch('people', person.id);
      person.photoDataUrl = photo;
      description = photo ? 'Updated a local person photo' : 'Removed a local person photo';
      break;
    }
    case 'vehicle.create': {
      add('vehicles', { id: id(command.id, 'Vehicle ID'), name: text(command.name, 'Vehicle name'),
        notes: text(command.notes || '', 'Vehicle notes', { optional: true, max: 2000 }) });
      description = 'Created a vehicle';
      break;
    }
    case 'vehicle.update': {
      const vehicle = requireEntity('vehicles', command.vehicleId), patch = command.patch || {};
      if (Object.keys(patch).some(field => !['name', 'notes'].includes(field))) throw new Error('Unsupported vehicle field.');
      touch('vehicles', vehicle.id);
      if (patch.name !== undefined) vehicle.name = text(patch.name, 'Vehicle name');
      if (patch.notes !== undefined) vehicle.notes = text(patch.notes, 'Vehicle notes', { optional: true, max: 2000 });
      description = 'Updated a vehicle without changing historical labels';
      break;
    }
    case 'policy.create': {
      const policy = validatePolicy(command.policy);
      requireEntity('seasons', policy.seasonId);
      add('policies', policy);
      description = 'Created a new immutable rules profile';
      break;
    }
    case 'entries.add': {
      const supported = new Set(['type', 'programmeId', 'entries', 'allowDuplicateCar']);
      const unsupported = Object.keys(command).find(field => !supported.has(field));
      if (unsupported) throw new Error(`Entries command field "${unsupported}" is not supported.`);
      const programme = requireEntity('programmes', command.programmeId);
      const entries = list(command.entries, 'Entries', 1000).map(item => entryInput(item, programme.id));
      if (!entries.length) throw new Error('Select at least one entry.');
      const cars = new Set(state.entries.filter(entry => entry.programmeId === programme.id && entry.car)
        .map(entry => entry.car.toLocaleLowerCase()));
      for (const entry of entries) {
        const car = entry.car.toLocaleLowerCase();
        if (car && cars.has(car) && command.allowDuplicateCar !== true) {
          throw new Error('A car number repeats in this programme; explicitly review a separate entry.');
        }
        if (car) cars.add(car);
      }
      for (const entry of entries) add('entries', entry);
      affect(programme.id);
      if (programme.startList !== undefined) programme.startList.push(...entries.map(entry => entry.id));
      description = `Pre-staged ${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}`;
      break;
    }
    case 'entries.setStatus': {
      const programme = requireEntity('programmes', command.programmeId);
      if (!STATUSES.has(command.status)) throw new Error('Unsupported entry status.');
      const ids = list(command.entryIds, 'Selected entries', 10000);
      if (!ids.length || new Set(ids).size !== ids.length) {
        throw new Error('Select one or more distinct entrants.');
      }
      const selected = ids.map(entryId => requireEntity('entries', entryId));
      if (selected.some(entry => entry.programmeId !== programme.id)) {
        throw new Error('Every selected entrant must belong to this programme.');
      }
      let changed = 0;
      for (const entry of selected) {
        if (entry.status === command.status) continue;
        touch('entries', entry.id);
        entry.status = command.status;
        changed++;
      }
      if (changed) affect(programme.id);
      description = changed ? `Updated ${changed} ${changed === 1 ? 'entry' : 'entries'} to ${command.status}` :
        'No participation status changes';
      break;
    }
    case 'entry.update': {
      const entry = requireEntity('entries', command.entryId), patch = command.patch || {};
      const allowed = ['car', 'driverId', 'driverLabel', 'codriverId', 'codriverLabel', 'className',
        'driverScoringClass', 'codriverScoringClass', 'vehicleId', 'vehicleLabel', 'status',
        'driverEligibility', 'codriverEligibility', 'driverCreditMode', 'driverCreditId',
        'codriverCreditMode', 'codriverCreditId'];
      if (Object.keys(patch).some(field => !allowed.includes(field))) throw new Error('Total, positions and points are calculated, not editable.');
      const originalEntry = JSON.stringify(entry), originalCar = entry.car;
      const originalDriverId = entry.driverId, originalCodriverId = entry.codriverId;
      const hadCodriver = Boolean(entry.codriverId || entry.codriverLabel);
      touch('entries', entry.id);
      for (const field of ['car', 'driverLabel', 'codriverLabel', 'className', 'driverScoringClass', 'codriverScoringClass', 'vehicleLabel']) {
        if (patch[field] !== undefined) entry[field] = text(patch[field], field, { optional: true });
      }
      for (const field of ['driverId', 'codriverId']) if (patch[field] !== undefined) {
        entry[field] = validateRole(optionalId(patch[field], field), field === 'driverId' ? 'driver' : 'co-driver');
      }
      if (patch.vehicleId !== undefined) {
        entry.vehicleId = optionalId(patch.vehicleId, 'Vehicle ID');
        if (entry.vehicleId) requireEntity('vehicles', entry.vehicleId);
      }
      if (patch.status !== undefined) {
        if (!STATUSES.has(patch.status)) throw new Error('Unsupported entry status.');
        entry.status = patch.status;
      }
      for (const field of ['driverEligibility', 'codriverEligibility']) if (patch[field] !== undefined) {
        if (!ELIGIBILITY.has(patch[field])) throw new Error('Unsupported role eligibility.');
        entry[field] = patch[field];
      }
      for (const role of ['driver', 'codriver']) {
        const mode = role + 'CreditMode', credit = role + 'CreditId';
        if (patch[mode] !== undefined) {
          if (!['crew', 'different', 'none', 'unknown'].includes(patch[mode])) throw new Error('Unsupported championship credit mode.');
          entry[mode] = patch[mode];
        }
        if (entry.driverId && entry.driverId === entry.codriverId &&
            (entry.driverId !== originalDriverId || entry.codriverId !== originalCodriverId)) {
          throw new Error('The same person cannot occupy both crew roles in this entry.');
        }
        if (!hadCodriver && (entry.codriverId || entry.codriverLabel) &&
            entry.codriverCreditMode === 'none' && patch.codriverCreditMode !== 'crew' &&
            patch.codriverCreditMode !== 'different') {
          entry.codriverCreditMode = 'unknown';
        }
        if (patch[credit] !== undefined) entry[credit] = validateRole(optionalId(patch[credit], credit),
          role === 'driver' ? 'driver credit' : 'co-driver credit');
      }
      if (patch.car !== undefined && entry.car && entry.car.toLocaleLowerCase() !==
          originalCar.toLocaleLowerCase() &&
          state.entries.some(other => other.id !== entry.id && other.programmeId === entry.programmeId &&
            other.car.toLocaleLowerCase() === entry.car.toLocaleLowerCase()) && command.allowDuplicateCar !== true) {
        throw new Error('A car number repeats in this programme; explicitly review a separate entry.');
      }
      if (JSON.stringify(entry) !== originalEntry) affect(entry.programmeId);
      description = 'Updated an entry';
      break;
    }
    case 'historicalStart.review': {
      const programme = requireEntity('programmes', command.programmeId);
      if (Object.keys(command).some(key =>
        !['type', 'programmeId', 'sourceIndex', 'driver', 'codriver', 'masterProgrammeId'].includes(key))) {
        throw new Error('Unsupported archived start review field.');
      }
      const review = validateHistoricalStart(state, programme, command, true);
      touch('programmes', programme.id);
      const previous = programme.historicalStarts || [];
      programme.historicalStarts = [...previous.filter(item => item.sourceIndex !== review.sourceIndex), review];
      description = 'Reviewed an archived NR start and its role credits';
      break;
    }
    case 'times.set': {
      const programme = requireEntity('programmes', command.programmeId);
      const changes = list(command.changes, 'Timing cells', 10000);
      if (!changes.length) throw new Error('No timing cells were supplied.');
      const keys = new Set();
      const changedCells = [];
      let changed = 0;
      for (const change of changes) {
        const entryId = id(change.entryId, 'Entry ID'), runId = id(change.runId, 'Stage run ID');
        const target = `${entryId}\0${runId}`;
        if (keys.has(target)) throw new Error('The timing batch contains a duplicate cell.');
        keys.add(target);
        const entry = requireEntity('entries', entryId);
        if (setTime(programme, entry, runId, change.value, command.reason)) {
          changed++; changedCells.push([entryId, runId]);
        }
      }
      if (changed) affectTiming(programme.id, [], changedCells);
      description = changed ? `Updated ${changed} timing ${changed === 1 ? 'cell' : 'cells'}` : 'No timing changes';
      break;
    }
    case 'penalty.add': {
      const entry = requireEntity('entries', command.entryId), programme = requireEntity('programmes', entry.programmeId);
      const scope = command.scope;
      if (!['event', 'stage'].includes(scope)) throw new Error('Choose event or stage penalty scope.');
      const runId = scope === 'stage' ? id(command.runId, 'Stage run ID') : null;
      if (runId && !programme.runs.some(run => run.id === runId)) throw new Error('Stage run not found.');
      if (runId && programme.runs.find(run => run.id === runId).retired) {
        throw new Error('Restore the retired stage before recording a stage adjustment.');
      }
      const value = text(command.value, 'Penalty time', { max: 40 });
      if (parseDuration(value, { signed: true }) === null) throw new Error('Penalty time is required.');
      const penaltyId = id(command.id, 'Penalty ID');
      if (entry.penalties.some(penalty => penalty.id === penaltyId)) throw new Error('Penalty ID already exists.');
      touch('entries', entry.id);
      entry.penalties.push({ id: penaltyId, scope, runId, value, active: true,
        reason: text(command.reason || '', 'Penalty reason', { optional: true, max: 1000 }) });
      affect(programme.id);
      description = 'Recorded a time adjustment';
      break;
    }
    case 'penalty.setActive': {
      const entry = requireEntity('entries', command.entryId), penalty = entry.penalties.find(item => item.id === command.penaltyId);
      if (!penalty || typeof command.active !== 'boolean') throw new Error('Penalty or active state is invalid.');
      if (penalty.active !== command.active) {
        touch('entries', entry.id);
        penalty.active = command.active;
        affect(entry.programmeId);
      }
      description = command.active ? 'Reinstated a time adjustment' : 'Excluded a time adjustment';
      break;
    }
    case 'source.resolveDiscrepancy': {
      const entry = requireEntity('entries', command.entryId);
      const programme = requireEntity('programmes', entry.programmeId);
      const field = command.field;
      if (!['total', 'overallPosition', 'classPosition'].includes(field)) throw new Error('Unsupported reported source field.');
      const calculated = calculateProgramme(state, programme.id);
      const row = calculated.results.find(item => item.entryId === entry.id);
      if (!row || row.sourceComparison[field] !== 'differs') throw new Error('There is no current source discrepancy for that field.');
      const reason = text(command.reason, 'Source discrepancy reason', { max: 1000 });
      touch('entries', entry.id);
      if (!entry.sourceDiscrepancyResolutions) entry.sourceDiscrepancyResolutions = [];
      entry.sourceDiscrepancyResolutions.push({
        field, reported: entry.sourceEvidence[field],
        calculated: field === 'total' ? row.total : field === 'overallPosition' ? row.overallRank : row.classRank,
        digest: calculated.digest, reason, at: meta.at, actor: meta.actor
      });
      affect(programme.id);
      description = 'Recorded a reviewed source discrepancy without changing the source or calculated result';
      break;
    }
    case 'programme.confirmFinal': {
      const programme = requireEntity('programmes', command.programmeId);
      const effective = effectiveScope(state, programme.id).programme;
      const event = requireEntity('events', programme.eventId);
      if (event.status === 'cancelled') throw new Error('The rally is marked cancelled; review its competition handling before finality.');
      if (effective.runs.some(run => !run.retired && run.included && ['cancelled', 'neutralized'].includes(run.status))) {
        throw new Error('Review included cancelled or neutralized stage runs before confirming finality.');
      }
      const derived = calculateProgramme(state, programme.id);
      if (!derived.includedRunIds.length || !derived.results.length ||
          derived.results.some(row => {
            const entry = state.entries.find(item => item.id === row.entryId);
            return entry.status === 'classified' && (row.issues.length || row.ties);
          })) {
        throw new Error('Finality requires complete timing and resolved ties.');
      }
      if (state.entries.some(entry => entry.programmeId === programme.id && ['active', 'unknown'].includes(entry.status))) {
        throw new Error('Review every entry status before confirming finality.');
      }
      const sourceDifferences = derived.results.some(row => {
        const entry = state.entries.find(item => item.id === row.entryId);
        return entry.status === 'classified' &&
          Object.entries(row.sourceComparison).some(([field, value]) => value === 'differs' && !row.sourceResolutions[field]);
      });
      if (sourceDifferences && command.acknowledgeSourceDifferences !== true) {
        throw new Error('Review the listed source differences before confirming local finality.');
      }
      touch('programmes', programme.id);
      programme.finality = { digest: derived.digest, resultRevision: programme.resultRevision,
        at: meta.at, actor: meta.actor, note: text(command.note || '', 'Finality note', { optional: true, max: 2000 }),
        sourceDifferencesAcknowledged: sourceDifferences };
      description = 'Recorded a local finality confirmation';
      break;
    }
    case 'site.update': {
      const patch = command.patch || {};
      if (Object.keys(patch).some(field => !['notice', 'documents', 'guideEdition', 'analytics'].includes(field))) throw new Error('Unsupported site field.');
      const previous = structuredClone(state.site);
      if (patch.notice !== undefined) state.site.notice = text(patch.notice, 'Notice', { optional: true, max: 5000 });
      if (patch.documents !== undefined) state.site.documents = documentList(patch.documents);
      if (patch.guideEdition !== undefined) state.site.guideEdition = text(patch.guideEdition, 'Guide edition', { optional: true });
      if (patch.analytics !== undefined) {
        if (!['unchanged', 'enabled', 'disabled'].includes(patch.analytics)) throw new Error('Unsupported analytics state.');
        state.site.analytics = patch.analytics;
      }
      before.set(key('site', 'site'), { collection: 'site', id: 'site', value: previous });
      description = 'Updated local site content';
      break;
    }
    case 'history.undo': {
      const prior = state.history.find(item => item.id === command.historyId);
      if (!prior || !Array.isArray(prior.changes) || !prior.changes.length) throw new Error('History entry cannot be undone.');
      if (prior.kind === 'person.merge' || !prior.kind && prior.description === 'Merged reviewed identities without changing source names') {
        const identityFields = new Set(['driverId', 'codriverId', 'driverCreditId', 'codriverCreditId', 'identityCorrections']);
        const programmeIds = new Set();
        const patches = [];
        for (const change of prior.changes) {
          const current = find(change.collection, change.id);
          if (!current || !change.before || !change.after) throw new Error('A later edit changed or removed a merge target; review the conflict.');
          const fields = [...new Set([...Object.keys(change.before), ...Object.keys(change.after)])]
            .filter(field => field !== 'version' && JSON.stringify(change.before[field]) !== JSON.stringify(change.after[field]));
          if (change.collection === 'programmes') {
            if (fields.some(field => field !== 'resultRevision')) throw new Error('The saved merge has unsupported programme changes.');
            programmeIds.add(change.id);
            continue;
          }
          if (change.collection === 'people' && fields.some(field => field !== 'mergedInto') ||
              change.collection === 'entries' && fields.some(field => !identityFields.has(field)) ||
              !['people', 'entries'].includes(change.collection)) {
            throw new Error('The saved merge has unsupported identity changes.');
          }
          for (const field of fields) {
            if (JSON.stringify(current[field]) !== JSON.stringify(change.after[field])) {
              throw new Error('A later edit changed a merged identity or its correction history; review the conflict instead of overwriting it.');
            }
          }
          patches.push({ change, current, fields });
        }
        for (const { change, current, fields } of patches) {
          touch(change.collection, change.id);
          for (const field of fields) {
            if (Object.hasOwn(change.before, field)) current[field] = structuredClone(change.before[field]);
            else delete current[field];
          }
        }
        for (const programmeId of programmeIds) affect(programmeId);
        description = 'Reversed a reviewed identity merge without overwriting disjoint later edits';
        break;
      }
      for (const change of prior.changes) {
        const current = change.collection === 'site' ? state.site : find(change.collection, change.id) || null;
        if (JSON.stringify(current) !== JSON.stringify(change.after)) throw new Error('A later edit changed this item; review the conflict instead of overwriting it.');
      }
      const timingUndo = new Map();
      const track = programmeId => {
        if (!timingUndo.has(programmeId)) timingUndo.set(programmeId, { runs: new Set(), cells: [] });
        return timingUndo.get(programmeId);
      };
      for (const change of prior.changes) {
        if (change.collection === 'programmes' && change.before && change.after &&
            JSON.stringify(change.before.runs) !== JSON.stringify(change.after.runs)) {
          for (const run of [...change.before.runs, ...change.after.runs]) track(change.id).runs.add(run.id);
        }
        if (change.collection === 'entries' && change.before && change.after) {
          const beforeCells = change.before.cells || {}, afterCells = change.after.cells || {};
          for (const runId of new Set([...Object.keys(beforeCells), ...Object.keys(afterCells)])) {
            if (JSON.stringify(beforeCells[runId]) !== JSON.stringify(afterCells[runId])) {
              track(change.before.programmeId).cells.push([change.id, runId]);
            }
          }
        }
      }
      for (const change of prior.changes) {
        if (change.collection === 'site') {
          before.set(key('site', 'site'), { collection: 'site', id: 'site', value: structuredClone(state.site) });
          state.site = structuredClone(change.before);
          continue;
        }
        touch(change.collection, change.id);
        const current = find(change.collection, change.id);
        const index = state[change.collection].findIndex(item => item.id === change.id);
        if (change.before === null) state[change.collection].splice(index, 1);
        else if (index < 0) state[change.collection].push(structuredClone(change.before));
        else {
          const restored = structuredClone(change.before);
          if (change.collection === 'programmes') {
            restored.resultRevision = current.resultRevision + 1;
            if (current.timingRevision !== undefined) restored.timingRevision = current.timingRevision;
            if (current.timingEpochs !== undefined) restored.timingEpochs = structuredClone(current.timingEpochs);
          }
          state[change.collection][index] = restored;
        }
      }
      for (const [programmeId, changed] of timingUndo) {
        if (find('programmes', programmeId)) affectTiming(programmeId, [...changed.runs], changed.cells);
      }
      description = `Reversed ${prior.description}`;
      break;
    }
    default:
      throw new Error('Unsupported command.');
  }
  const changes = [];
  for (const item of before.values()) {
    let after;
    if (item.collection === 'site') after = state.site;
    else after = find(item.collection, item.id) || null;
    if (JSON.stringify(item.value) !== JSON.stringify(after)) {
      if (item.collection !== 'site' && after) {
        after.version = Math.max(Number(item.value && item.value.version) || 0, Number(after.version) || 0) + 1;
      }
      changes.push({ collection: item.collection, id: item.id, before: item.value, after: structuredClone(after) });
    }
  }
  checkState(state);
  if (changes.length) state.history.push({ id: id(meta.operationId, 'Operation ID'), at: meta.at, actor: meta.actor,
    kind: command.type, description, changes });
  return { state, description, changed: changes.length > 0 };
}

function documentList(value) {
  return list(value, 'Documents', 1000).map(document => {
    if (!document || typeof document !== 'object') throw new Error('Document details are required.');
    const url = text(document.url || '', 'Document URL', { optional: true, max: 2000 });
    if (url && !/^https:\/\//i.test(url)) throw new Error('Document URLs must use HTTPS.');
    const result = { title: text(document.title, 'Document title'), url };
    if (document.date !== undefined) result.date = text(document.date, 'Document date', { optional: true, max: 100 });
    if (document.kind !== undefined) result.kind = text(document.kind, 'Document kind', { optional: true, max: 100 });
    return result;
  });
}

module.exports = { emptyState, checkState, checkDraftFormat, applyCommand, validatePolicy, competition };
