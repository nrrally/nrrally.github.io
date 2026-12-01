'use strict';

// Experimental, local-only adapter for the existing result components.
// It is not a public export or a complete replacement for the legacy display model.
const { calculateProgramme, classKey, effectiveTime } = require('./calculate.cjs');
const { parseDuration, formatDuration, parsePoints } = require('./math.cjs');
const { resultMetrics } = require('../../assets/public-model.js');
const { effectiveScope } = require('./linked-rounds.cjs');
const { competition, checkDraftFormat } = require('./commands.cjs');
const { sha256Text } = require('../../assets/engine.js');

function legacyDisplayFingerprint(state, seasonIds) {
  if (seasonIds !== undefined && (!Array.isArray(seasonIds) || !seasonIds.length ||
      new Set(seasonIds).size !== seasonIds.length ||
      seasonIds.some(id => typeof id !== 'string' || state.seasons.filter(season => season.id === id).length !== 1))) {
    throw new Error('Archived display season scope is invalid.');
  }
  const scoped = seasonIds === undefined ? null : new Set(seasonIds);
  const events = scoped ? state.events.filter(event => scoped.has(event.seasonId)) : state.events;
  const programmes = scoped ? state.programmes.filter(programme => scoped.has(programme.seasonId)) : state.programmes;
  const programmeIds = new Set(programmes.map(programme => programme.id));
  const entries = scoped ? state.entries.filter(entry => programmeIds.has(entry.programmeId)) : state.entries;
  const context = {
    events: events.map(({ id, sourceId, sourceEvidence, sourceRosters, sourceArchives }) =>
      ({ id, sourceId, sourceEvidence, sourceRosters, sourceArchives })),
    programmes: programmes.map(({ id, eventId, sourceEvidence }) => ({ id, eventId, sourceEvidence })),
    entries: entries.map(({ id, programmeId, car, driverId, codriverId, driverLabel, codriverLabel, vehicleId, vehicleLabel }) =>
      ({ id, programmeId, car, driverId, codriverId, driverLabel, codriverLabel, vehicleId, vehicleLabel }))
  };
  const keyName = value => String(value || '').replace(/[_\s]+/g, ' ').trim()
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const references = new Set();
  function collect(value) {
    if (typeof value === 'string') references.add(keyName(value));
    else if (Array.isArray(value)) value.forEach(collect);
    else if (value && typeof value === 'object') Object.values(value).forEach(collect);
  }
  collect(context);
  const relevant = {
    ...context,
    people: state.people.filter(person => [person.id, person.sourceId, person.name, ...(person.aliases || [])]
      .some(value => value && references.has(keyName(value))))
      .map(({ id, name, aliases, sourceId, mergedInto }) => ({ id, name, aliases, sourceId, mergedInto }))
  };
  return sha256Text(JSON.stringify(relevant));
}

function archivedSportFingerprint(state, programmeId) {
  const { programme, entries } = effectiveScope(state, programmeId);
  const { sourceEvidence, date, venue, staleAdjustments, adjustmentArchive, ...sport } = programme;
  const currentEntries = entries.map(({ sourceEvidence: evidence, ...entry }) => entry);
  const season = state.seasons.find(item => item.id === programme.seasonId);
  const policies = state.policies.filter(item => item.seasonId === programme.seasonId);
  return sha256Text(JSON.stringify({ sport, entries: currentEntries, season, policies }));
}

function seconds(value) {
  return ticksToSeconds(parseDuration(value, { signed: true }));
}

function ticksToSeconds(ticks) {
  if (ticks === null) return null;
  const result = Number(ticks) / 1000000;
  if (!Number.isFinite(result) || !Number.isSafeInteger(Number(ticks)) ||
      BigInt(Math.round(result * 1000000)) !== ticks) {
    throw new Error('This time cannot be represented safely by the legacy public display.');
  }
  return result;
}

function publicPoints(value) {
  if (value === null || value === undefined) return null;
  const exact = parsePoints(value, { derived: true });
  if (String(value).includes('/')) return null;
  const number = Number(value);
  if (!exact || !Number.isFinite(number) || String(number) !== String(value)) return null;
  return number;
}

function precision(value) {
  const fraction = typeof value === 'string' && /\.(\d+)$/.exec(value);
  return fraction ? fraction[1].length : 0;
}

function publicTotal(value, mode, source) {
  if (value === null) return '—';
  if (mode !== 'nr') {
    if (typeof source === 'string' && source && parseDuration(source) === parseDuration(value)) return source;
    return value;
  }
  const ticks = parseDuration(value);
  const whole = ticks / 1000000n;
  const hours = whole / 3600n;
  const minutes = String(whole % 3600n / 60n).padStart(2, '0');
  const seconds = String(whole % 60n).padStart(2, '0');
  const fraction = String(ticks % 1000000n).padStart(6, '0').replace(/0+$/, '') || '0';
  return `${hours}:${minutes}:${seconds}.${fraction}`;
}

function displayDuration(value, minPrecision = 1) {
  const formatted = formatDuration(value);
  const [whole, fraction = ''] = formatted.split('.');
  return whole + '.' + fraction.padEnd(minPrecision, '0');
}

function penaltyText(entry, mode) {
  const active = entry.penalties.filter(penalty => penalty.active);
  const source = entry.sourceEvidence && entry.sourceEvidence.reportedPenalty;
  if (!active.length) {
    if (!entry.penalties.length && (source === null || source === undefined || source === '')) return '—';
    if (mode === 'rs' && source && parseDuration(source, { signed: true }) === 0n) return String(source);
    return displayDuration(0n);
  }
  const total = active.reduce((sum, penalty) => {
    const value = parseDuration(penalty.value, { signed: true });
    if (value === null) throw new Error('An active adjustment has no time.');
    return sum + value;
  }, 0n);
  if (mode === 'rs' && source && parseDuration(source, { signed: true }) === total) return String(source);
  return displayDuration(total);
}

function gap(value, reference, digits) {
  if (value === null || reference === null) return '—';
  return '+' + displayDuration(parseDuration(value) - parseDuration(reference), digits);
}

function linkedNrCount(state, programme, entry, archivedNotesSafe) {
  const link = programme.linkedTiming;
  if (link) {
    const masters = state.programmes.filter(item => item.id === link.masterProgrammeId);
    if (masters.length !== 1) return null;
    const master = masters[0], seasons = state.seasons.filter(item => item.id === master.seasonId);
    if (seasons.length !== 1 || competition(seasons[0].league) !== 'NR') return null;
    const matches = link.entries.filter(item => item.targetEntryId === entry.id);
    if (matches.length !== 1 || link.entries.filter(item => item.masterEntryId === matches[0].masterEntryId).length !== 1) return null;
    const sources = state.entries.filter(item => item.programmeId === master.id && item.id === matches[0].masterEntryId);
    if (sources.length !== 1 || link.runs.length !== programme.runs.length ||
        new Set(link.runs.map(item => item.targetRunId)).size !== link.runs.length ||
        new Set(link.runs.map(item => item.masterRunId)).size !== link.runs.length ||
        link.runs.some(item => !programme.runs.some(run => run.id === item.targetRunId) ||
          !master.runs.some(run => run.id === item.masterRunId))) return null;
    const runs = master.runs.filter(run => run.included && !run.retired);
    if (runs.some(run => !['planned', 'run'].includes(run.status))) return null;
    return runs.filter(run => parseDuration(effectiveTime(sources[0], run.id)) !== null).length;
  }
  const archived = archivedNotesSafe && entry.sourceEvidence?.archivedNrStageCount;
  if (!archived || !Number.isInteger(archived.count) || archived.count < 0) return null;
  const masters = state.programmes.filter(item => item.id === archived.programmeId);
  const sources = state.entries.filter(item => item.id === archived.entryId && item.programmeId === archived.programmeId);
  if (masters.length !== 1 || sources.length !== 1 || !masters[0].sourceEvidence?.archivedSportFingerprint ||
      masters[0].sourceEvidence.archivedSportFingerprint !== archivedSportFingerprint(state, masters[0].id) ||
      !entry.driverId || !entry.codriverId || entry.driverId !== sources[0].driverId ||
      entry.codriverId !== sources[0].codriverId || entry.car !== sources[0].car) return null;
  return archived.count;
}

function projectProgression(entries, selectable, runs, observations) {
  const series = entries.map(entry => {
    const { times, total } = observations.get(entry.entryId);
    let running = 0n;
    const cum = runs.map((run, i) => {
      if (!run.included) return null;
      if (times[i] === null) running = null;
      else if (running !== null) running += times[i];
      return running;
    });
    const final = entry.status === 'classified' ? total : null;
    return { entry, times, cum: cum.concat(final), pos: [], cpos: [], gap: [], cgap: [], delta: [] };
  });
  const finalIndex = runs.length;
  const uncertainFinal = series.some(row => row.entry.status === 'classified' && row.cum[finalIndex] === null);
  for (let i = 0; i <= finalIndex; i++) {
    const final = i === finalIndex;
    const pool = final && uncertainFinal ? [] : series.filter(row => row.cum[i] !== null);
    const fastest = (rows, time) => rows.reduce((best, row) => {
      const value = time(row);
      return value !== null && (best === null || value < best) ? value : best;
    }, null);
    const cumulative = row => row.cum[i];
    const stage = row => row.times[i];
    const lead = fastest(pool, cumulative);
    const stageLead = final ? null : fastest(series, stage);
    const unknownClass = pool.some(row => !row.entry.graphClass);
    const byClass = Map.groupBy(pool, row => row.entry.graphClass);
    const classLeads = new Map([...byClass].map(([key, rows]) => [key, fastest(rows, cumulative)]));
    const rank = (rows, value) => 1 + rows.filter(row => cumulative(row) < value).length;
    for (const row of series) {
      const value = cumulative(row), key = row.entry.graphClass;
      const comparable = value !== null && lead !== null;
      const comparableClass = comparable && key && !unknownClass;
      row.pos.push(!comparable ? null : final ? row.entry.pos : rank(pool, value));
      row.cpos.push(!comparableClass ? null : final ? row.entry.classPos : rank(byClass.get(key), value));
      row.gap.push(comparable ? ticksToSeconds(value - lead) : null);
      row.cgap.push(comparableClass ? ticksToSeconds(value - classLeads.get(key)) : null);
      if (!final) row.delta.push(stage(row) !== null && stageLead !== null ? ticksToSeconds(stage(row) - stageLead) : null);
    }
  }
  const selectableIds = new Set(selectable.map(entry => entry.entryId));
  const progression = Object.create(null);
  for (const { entry, cum, pos, cpos, gap, cgap, delta } of series) {
    if (selectableIds.has(entry.entryId)) {
      progression[entry.car] = { cum: cum.map(ticksToSeconds), pos, cpos, gap, cgap, delta };
    }
  }
  return progression;
}

function projectPublicTables(state, programmeId, mode) {
  checkDraftFormat(state);
  if (!['nr', 'rs'].includes(mode)) throw new Error('Choose a supported legacy presentation mode.');
  const programmes = state.programmes.filter(item => item.id === programmeId);
  if (programmes.length !== 1) throw new Error('The programme competition scope is missing or ambiguous.');
  const target = programmes[0];
  const seasons = state.seasons.filter(item => item.id === target.seasonId);
  const events = state.events.filter(item => item.id === target.eventId);
  if (seasons.length !== 1 || events.length !== 1 || events[0].seasonId !== target.seasonId) {
    throw new Error('The programme competition scope is missing or ambiguous.');
  }
  const expected = competition(seasons[0].league);
  if (!expected) throw new Error('The programme competition is unknown.');
  if (expected.toLowerCase() !== mode) throw new Error('Presentation mode does not match the programme competition.');
  const { programme, entries } = effectiveScope(state, programmeId);
  const season = seasons[0];
  const derived = calculateProgramme(state, programmeId);
  const byId = new Map(entries.map(entry => [entry.id, entry]));
  const scopedArchive = state.source?.legacyDisplayBySeason?.[season.id];
  const archiveScope = scopedArchive ? scopedArchive.seasonIds : state.source?.legacyDisplaySeasonIds;
  const archiveFingerprint = scopedArchive ? scopedArchive.fingerprint : state.source?.legacyDisplayFingerprint;
  const archivedDisplaySafe = archiveFingerprint &&
    (archiveScope === undefined || Array.isArray(archiveScope) && archiveScope.includes(season.id)) &&
    archiveFingerprint === legacyDisplayFingerprint(state, archiveScope);
  const archivedNotesSafe = archivedDisplaySafe && programme.sourceEvidence?.archivedSportFingerprint &&
    programme.sourceEvidence.archivedSportFingerprint === archivedSportFingerprint(state, programmeId);
  const runs = programme.runs.filter(run => !run.retired);
  const observations = new Map();
  let timePrecision = 1;
  const graphEntries = derived.results.map(result => {
    const entry = byId.get(result.entryId);
    if (!entry) throw new Error('A calculated result has no entry.');
    const archived = archivedDisplaySafe && entry.sourceEvidence.archivedDisplay;
    const displayClass = archived && entry.className === archived.inputClass ? archived.className : entry.className;
    const ticks = runs.map(run => {
      if (!run.included || ['cancelled', 'neutralized'].includes(run.status)) return null;
      const value = effectiveTime(entry, run.id);
      timePrecision = Math.max(timePrecision, precision(value));
      return parseDuration(value);
    });
    const total = parseDuration(result.total);
    observations.set(entry.id, { times: ticks, total });
    const times = ticks.map(ticksToSeconds);
    const penalty = penaltyText(entry, mode);
    timePrecision = Math.max(timePrecision, precision(result.total), precision(penalty));
    return {
      entryId: entry.id, car: entry.car, driver: entry.driverLabel, codriver: entry.codriverLabel,
      cls: displayClass, printedClass: archived && entry.className === archived.inputClass ?
        entry.sourceEvidence.originalClass || entry.className : entry.className,
      graphClass: classKey(displayClass) === classKey(entry.className) ? classKey(entry.className) : '',
      status: entry.status, pos: result.overallRank, classPos: result.classRank,
      vehicle: entry.vehicleLabel || (archived && archived.vehicle) || '', times, stagePos: runs.map(() => null),
      seriesKey: `${mode}:${programme.id}:${entry.id}`, scoringNote: '',
      stagesCompleted: times.filter(value => value !== null).length,
      total: ticksToSeconds(total), totalText: publicTotal(result.total, mode, entry.sourceEvidence.total),
      pen: penalty === '—' ? null : seconds(penalty), penaltyText: penalty,
      points: result.points
    };
  });
  const preserveArchivedOrder = mode === 'rs' && archivedNotesSafe &&
    programme.sourceEvidence?.archivedMetadata && !programme.sourceEvidence.archivedMetadata.timingCalculation;
  const ordered = graphEntries.filter(entry => entry.status === 'classified')
    .sort((a, b) => (a.pos ?? Infinity) - (b.pos ?? Infinity))
    .concat(graphEntries.filter(entry => entry.status !== 'classified').sort((a, b) => {
      if (preserveArchivedOrder) return 0;
      if (a.status !== b.status) return a.status === 'DNF' ? -1 :
        b.status === 'DNF' || mode === 'rs' && archivedNotesSafe ? 1 : 0;
      if (mode === 'rs' && archivedNotesSafe) return 0;
      return b.stagesCompleted - a.stagesCompleted;
    }));
  const first = ordered.find(entry => entry.status === 'classified' && entry.pos === 1 && entry.totalText !== '—');
  const unresolvedClass = graphEntries.some(entry => entry.status === 'classified' && !entry.graphClass);
  let previous = null;
  function person(entry, role) {
    const source = byId.get(entry.entryId);
    const profile = state.people.find(item => item.id === source[role + 'Id']);
    const href = profile && !profile.mergedInto && typeof profile.sourceId === 'string' &&
      profile.sourceId && state.people.filter(item => !item.mergedInto && item.sourceId === profile.sourceId).length === 1 &&
      season && season.year ?
      `#/${encodeURIComponent(season.year)}/person/${encodeURIComponent(profile.sourceId)}?competition=${mode}` : null;
    return { name: entry[role] || '—', href };
  }
  const rows = ordered.map(entry => {
    const result = derived.results.find(item => item.entryId === entry.entryId);
    const source = byId.get(entry.entryId);
    const points = ['driver', 'codriver'].map(role => {
      const award = result.points[role];
      const detail = award.reason || (mode === 'nr' && award.class !== null && award.overall !== null ?
        `${award.overall}+${award.class}` : mode === 'rs' && award.total !== null &&
          source[role + 'Eligibility'] === 'eligible' ?
          source[role + 'ScoringClass'] || source.className : '');
      return { role, points: publicPoints(award.total), detail,
        detailHelp: award.total !== null && publicPoints(award.total) === null ?
          'This value cannot be represented by the legacy points display.' : '' };
    });
    const visibleClassPos = entry.graphClass && !unresolvedClass ? entry.classPos : null;
    const creditChanges = ['driver', 'codriver'].flatMap(role => {
      const creditMode = source[role + 'CreditMode'];
      const label = role === 'driver' ? 'Driver' : 'Co-driver';
      if (creditMode === 'none') return source[role + 'Id'] || source[role + 'Label'] ?
        [`${label}: no championship credit`] : [];
      if (creditMode !== 'different') return [];
      const credited = state.people.find(item => item.id === source[role + 'CreditId'] && !item.mergedInto);
      return [`${label} credit: ${credited ? credited.name : 'unresolved'}`];
    });
    const row = {
      entryId: entry.entryId, car: entry.car, pos: entry.pos, status: entry.status,
      driver: person(entry, 'driver'),
      codriver: person(entry, 'codriver'),
      cls: entry.cls, printedClass: entry.printedClass,
      classNote: (mode === 'nr' || visibleClassPos !== null) && entry.printedClass !== entry.cls ?
        'sheet: ' + entry.printedClass : '',
      classPos: visibleClassPos, classPosCalculated: visibleClassPos !== null,
      classPosClass: '',
      vehicle: entry.vehicle, stages: entry.stagesCompleted,
      linkedNrStages: mode === 'rs' ? linkedNrCount(state, programme, source, archivedNotesSafe) : null,
      penalty: entry.penaltyText,
      total: entry.status === 'classified' ? entry.totalText : mode === 'nr' ? entry.status :
        archivedNotesSafe && source.sourceEvidence.total && /^\d{1,9}:[0-5]\d(?::[0-5]\d)?(?:\.\d{1,6})?$/.test(source.sourceEvidence.total) ?
          source.sourceEvidence.total : '—',
      totalSourceOnly: mode === 'rs' && entry.status !== 'classified' && Boolean(archivedNotesSafe &&
        source.sourceEvidence.total && /^\d{1,9}:[0-5]\d(?::[0-5]\d)?(?:\.\d{1,6})?$/.test(source.sourceEvidence.total)),
      gap: entry.status === 'classified' && entry !== first && first ?
        gap(entry.totalText === '—' ? null : entry.totalText, first.totalText, timePrecision) : '—',
      previousGap: entry.status === 'classified' && previous && previous.totalText !== '—' ?
        gap(entry.totalText === '—' ? null : entry.totalText, previous.totalText, timePrecision) : '—',
      credit: creditChanges.join('; '), notes: archivedNotesSafe && Array.isArray(byId.get(entry.entryId).sourceEvidence.archivedPublicNotes) ?
        byId.get(entry.entryId).sourceEvidence.archivedPublicNotes : [], points
    };
    if (entry.status === 'classified') previous = entry;
    return row;
  });
  const byCar = Map.groupBy(graphEntries, entry => entry.car.toLowerCase());
  const selectable = graphEntries.filter(entry => entry.car && byCar.get(entry.car.toLowerCase()).length === 1);
  const ambiguous = selectable.length !== graphEntries.length;
  // The legacy picker and comparison tables address rows by car, not by entry ID.
  const progression = projectProgression(graphEntries, selectable, runs, observations);
  const withheld = {
    pos: 'Incomplete running times or incomplete draft classification are not ranked.',
    gap: 'Gaps use current draft timing; missing or unsupported values are blank.',
    cpos: 'Class positions are held when classification-class membership or timing is unresolved.',
    cgap: 'Class gaps are held when classification-class membership or timing is unresolved.',
    loss: 'Shown only for included stages with usable draft timing.',
    spos: 'Official stage positions are unavailable in this draft graph; they are not inferred from times.'
  };
  const classes = new Set(selectable.map(entry => entry.cls).filter(Boolean));
  const preferredClasses = mode === 'nr' && season ? season.classes.filter(cls => classes.has(cls)) : [];
  const graph = {
    id: programme.id, name: programme.name,
    stages: runs.map(run => run.label), labels: runs.map(run => run.label).concat(['Final']),
    classes: [...new Set([...preferredClasses, ...classes])],
    metrics: resultMetrics.map(({ id, label, kind, final }) => ({
      id, label, kind, final,
      help: `Local working copy, not official. ${withheld[id]}${ambiguous ?
        ' Entries without a unique car number cannot be selected in this graph.' : ''}`
    })),
    timePrecision, entries: selectable.map(({ graphClass, ...entry }) => ({
      ...entry, pos: progression[entry.car].pos[runs.length], classPos: progression[entry.car].cpos[runs.length]
    })), progression, calculatedFromTiming: true
  };
  const sourceNotesHeld = !archivedNotesSafe && entries.some(entry =>
    Array.isArray(entry.sourceEvidence.archivedPublicNotes) && entry.sourceEvidence.archivedPublicNotes.length);
  return {
    classification: {
      mode, published: false, calculatedFromTiming: true, currentFinalityConfirmed: derived.finality === 'confirmed',
      rows, awards: [],
      scoringBasis: 'Local prototype calculations; source figures remain separate evidence.' +
        (mode === 'rs' ? ' Linked NR counts use mapped, included timed stages, or unchanged archived source counts.' : '') +
        (unresolvedClass ?
          ' Class positions are held where the displayed class cannot be matched to the calculated class.' : '') +
        (sourceNotesHeld ? ' Historical source notes are held after changes; inspect the retained source evidence.' : ''),
      sourceNotesHeld
    },
    graph,
    coverage: {
      classification: ['car', 'crew labels', 'class', 'vehicle label', 'status', 'calculated total',
        'calculated overall and class positions', 'calculated role points'],
      stages: ['active run labels', 'effective times for supported included runs'],
      graph: ['current draft cumulative timing, rank, gap, class comparison and stage loss'],
      excluded: ['full public site navigation', 'official stage positions', 'standings',
        'complete identity links and scoring notes', 'official positions',
        'retained entry lists', 'responsive layout and accessibility']
    }
  };
}

module.exports = { projectPublicTables, legacyDisplayFingerprint, archivedSportFingerprint };
