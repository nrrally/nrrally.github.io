'use strict';

const { sha256Text, simplePointsScores } = require('../../assets/engine.js');
const {
  parseDuration, formatDuration, parsePoints, addPoints, multiplyPoints, roundPoints, formatPoints
} = require('./math.cjs');
const { effectiveScope } = require('./linked-rounds.cjs');
const { archivedStartSources, canonicalPerson, sourceRole } = require('./historical-starts.cjs');

const EXCLUDED_STATUSES = new Set(['DNF', 'DNS', 'DSQ', 'withdrawn', 'TEST']);

function effectiveTime(entry, runId) {
  const cell = entry.cells && entry.cells[runId];
  return cell ? cell.value : null;
}

function resultDigest(programme, entries, event) {
  const input = {
    programme: {
      id: programme.id,
      policyId: programme.policyId,
      multiplier: programme.multiplier,
      countsForChampionship: programme.countsForChampionship,
      linkedMasterRevision: programme.linkedMasterRevision,
      eventStatus: event && event.status || null,
      runs: programme.runs.map(run => ({ id: run.id, included: run.included && !run.retired, status: run.status }))
    },
    entries: entries.map(entry => ({
      id: entry.id, car: entry.car, driverLabel: entry.driverLabel, codriverLabel: entry.codriverLabel,
      status: entry.status, className: entry.className,
      driverId: entry.driverId, codriverId: entry.codriverId,
      driverCreditMode: entry.driverCreditMode, driverCreditId: entry.driverCreditId,
      codriverCreditMode: entry.codriverCreditMode, codriverCreditId: entry.codriverCreditId,
      driverEligibility: entry.driverEligibility, codriverEligibility: entry.codriverEligibility,
      driverScoringClass: entry.driverScoringClass, codriverScoringClass: entry.codriverScoringClass,
      reportedSource: {
        total: entry.sourceEvidence?.total ?? null,
        overallPosition: entry.sourceEvidence?.overallPosition ?? null,
        classPosition: entry.sourceEvidence?.classPosition ?? null
      },
      cells: programme.runs.map(run => [run.id, effectiveTime(entry, run.id)]),
      penalties: entry.penalties.map(penalty => ({
        id: penalty.id, value: penalty.value, scope: penalty.scope, runId: penalty.runId, active: penalty.active
      }))
    })).sort((a, b) => a.id.localeCompare(b.id))
  };
  return sha256Text(JSON.stringify(input));
}

function compareSource(entry, total, overallRank, classRank) {
  const reported = entry.sourceEvidence || {};
  const comparison = {};
  if (reported.total !== null && reported.total !== undefined && reported.total !== '') {
    const sourceTime = parseDuration(reported.total, { signed: true });
    comparison.total = total === null ? 'not-calculated' : sourceTime === total ? 'matches' : 'differs';
  }
  if (reported.overallPosition !== null && reported.overallPosition !== undefined) {
    comparison.overallPosition = overallRank === null ? 'not-calculated' :
      Number(reported.overallPosition) === overallRank ? 'matches' : 'differs';
  }
  if (reported.classPosition !== null && reported.classPosition !== undefined) {
    comparison.classPosition = classRank === null ? 'not-calculated' :
      Number(reported.classPosition) === classRank ? 'matches' : 'differs';
  }
  return comparison;
}

function rolePresent(entry, role) {
  return Boolean(entry[role + 'Id'] || entry[role + 'Label']);
}

function roleStatus(entry, role) {
  return entry[role + 'Eligibility'] || 'unknown';
}

function roleHasCredit(entry, role) {
  return entry[role + 'CreditMode'] !== 'none';
}

function classKey(value) {
  return String(value || '').replace(/\s+/g, '').toUpperCase();
}

function scoringClass(entry, role) {
  return classKey(entry[role + 'ScoringClass'] || entry.className);
}

function lookupAward(scale, tail, rank) {
  if (!Array.isArray(scale) || !Number.isInteger(rank) || rank < 1) return null;
  const value = rank <= scale.length ? scale[rank - 1] : tail;
  return parsePoints(value);
}

function makeAward(classAward, overallAward, multiplier, rounding) {
  if (classAward === null || overallAward === null || multiplier === null) return null;
  let c = multiplyPoints(classAward, multiplier);
  let o = multiplyPoints(overallAward, multiplier);
  if (rounding && rounding.phase === 'components') {
    c = roundPoints(c, rounding.places, rounding.mode);
    o = roundPoints(o, rounding.places, rounding.mode);
  }
  let total = addPoints(c, o);
  if (rounding && rounding.phase === 'total') total = roundPoints(total, rounding.places, rounding.mode);
  return { class: formatPoints(c), overall: formatPoints(o), total: formatPoints(total) };
}

function simpleRolePoints(row, role, simpleAward, policy, programme, event) {
  const held = reason => ({ class: null, overall: null, total: null, reason });
  if (!rolePresent(row.entry, role)) return held('No person in this role.');
  if (programme.countsForChampionship === false) return held('This programme is not a championship round.');
  if (programme.countsForChampionship !== true) return held('Championship participation is not confirmed.');
  if (event && event.status === 'cancelled') return held('The rally is cancelled.');
  if (simpleAward.reason) return held(simpleAward.reason);
  const award = makeAward(parsePoints(simpleAward.class, { derived: true }), parsePoints(simpleAward.overall, { derived: true }),
    parsePoints(programme.multiplier == null ? '1' : programme.multiplier), policy.rounding);
  return award ? { ...award, reason: '' } : held('Points for this finishing place are not configured.');
}

function rolePoints(row, role, rows, policy, programme, event, simpleAward) {
  if (policy && policy.kind === 'simple-v1') return simpleRolePoints(row, role, simpleAward, policy, programme, event);
  const entry = row.entry;
  if (!rolePresent(entry, role)) return { class: null, overall: null, total: null, reason: 'No person in this role.' };
  if (!roleHasCredit(entry, role)) return { class: null, overall: null, total: null, reason: 'No championship credit for this role.' };
  if (entry[role + 'CreditMode'] === 'unknown') return { class: null, overall: null, total: null, reason: 'Championship credit for this role is not confirmed.' };
  if (programme.countsForChampionship === false) return { class: null, overall: null, total: null, reason: 'This programme is not a championship round.' };
  if (event && event.status === 'cancelled') {
    return { class: null, overall: null, total: null, reason: 'The rally is cancelled; championship handling is not reviewed.' };
  }
  if (programme.countsForChampionship !== true) return { class: null, overall: null, total: null, reason: 'Championship participation is not confirmed.' };
  if (!policy) return { class: null, overall: null, total: null, reason: 'Championship policy is not configured.' };
  if (entry.status === 'active' || entry.status === 'unknown') {
    return { class: null, overall: null, total: null, reason: 'The entry has not been classified.' };
  }
  if (entry.status !== 'DNF' && EXCLUDED_STATUSES.has(entry.status)) {
    return { class: null, overall: null, total: null, reason: `${entry.status} is not classified; status-specific points are not configured.` };
  }
  const eligibility = roleStatus(entry, role);
  if (eligibility === 'unknown') return { class: null, overall: null, total: null, reason: 'Role eligibility is not confirmed.' };
  if (eligibility === 'ineligible') {
    const points = parsePoints(policy.excludedPoints);
    if (points !== null && points.num !== 0n) {
      return { class: null, overall: null, total: null, reason: 'Nonzero ineligible-role awards need an explicit season-credit policy.' };
    }
    return points === null ? { class: null, overall: null, total: null, reason: 'Excluded-role policy is not configured.' } :
      { class: formatPoints(points), overall: '0', total: formatPoints(points), reason: 'Not eligible for this programme.' };
  }
  if (entry.status === 'DNF') {
    const points = parsePoints(policy.dnfPoints);
    return points === null ? { class: null, overall: null, total: null, reason: 'DNF scoring is not configured.' } :
      { class: formatPoints(points), overall: '0', total: formatPoints(points), reason: 'DNF.' };
  }
  if (row.total === null) return { class: null, overall: null, total: null, reason: 'Stage timing is incomplete.' };
  if (rows.some(other => other !== row && !EXCLUDED_STATUSES.has(other.entry.status) &&
      other.entry.status !== 'unknown' && other.total === null)) {
    return { class: null, overall: null, total: null, reason: 'Other active entries have incomplete timing.' };
  }
  if (rows.some(other => ['active', 'unknown'].includes(other.entry.status))) {
    return { class: null, overall: null, total: null, reason: 'An entry status is unresolved.' };
  }
  const cls = scoringClass(entry, role);
  if (!cls) return { class: null, overall: null, total: null, reason: 'Scoring class is not known.' };
  const completed = rows.filter(other => other.total !== null && !EXCLUDED_STATUSES.has(other.entry.status) &&
    other.entry.status !== 'unknown');
  const roleEligible = other => rolePresent(other.entry, role) && roleHasCredit(other.entry, role) &&
    other.entry[role + 'CreditMode'] !== 'unknown' &&
    roleStatus(other.entry, role) === 'eligible';
  const uncertaintyBefore = other => other !== row && other.total <= row.total &&
    rolePresent(other.entry, role) && roleHasCredit(other.entry, role) &&
    (roleStatus(other.entry, role) === 'unknown' ||
      roleStatus(other.entry, role) === 'eligible' && other.entry[role + 'CreditMode'] === 'unknown');
  const usesRoleClass = policy.classPopulation === 'eligible-role';
  const usesRoleOverall = policy.overallPopulation === 'eligible-role';
  if (usesRoleClass && completed.some(other => uncertaintyBefore(other) &&
      (!scoringClass(other.entry, role) || scoringClass(other.entry, role) === cls))) {
    return { class: null, overall: null, total: null, reason: 'Another role eligibility or credit may change the class award.' };
  }
  const classRows = completed.filter(other =>
    scoringClass(other.entry, role) === cls && (!usesRoleClass || roleEligible(other)));
  if (completed.some(other => other !== row && other.total <= row.total &&
      !scoringClass(other.entry, role) && (!usesRoleClass ||
        roleHasCredit(other.entry, role) && roleStatus(other.entry, role) !== 'ineligible'))) {
    return { class: null, overall: null, total: null, reason: 'Another scoring class is unresolved.' };
  }
  const classOnly = new Set((policy.classOnly || []).map(classKey));
  const overallEnabled = !classOnly.has(cls);
  const zeroOverall = Array.isArray(policy.overallScale) && policy.overallScale.length > 0 &&
    policy.overallScale.every(value => {
      const points = parsePoints(value);
      return points !== null && points.num === 0n;
    }) && (() => {
      const points = parsePoints(policy.overallTail);
      return points !== null && points.num === 0n;
    })();
  if (overallEnabled && !zeroOverall && usesRoleOverall && completed.some(other => uncertaintyBefore(other) &&
      !classOnly.has(scoringClass(other.entry, role)))) {
    return { class: null, overall: null, total: null, reason: 'Another role eligibility or credit may change the overall award.' };
  }
  const overallRows = completed.filter(other => !classOnly.has(scoringClass(other.entry, role)) &&
    (!usesRoleOverall || roleEligible(other)));
  const classRank = 1 + classRows.filter(other => other.total < row.total).length;
  const overallRank = 1 + overallRows.filter(other => other.total < row.total).length;
  const classTied = classRows.some(other => other !== row && other.total === row.total);
  const overallTied = overallEnabled && !zeroOverall && overallRows.some(other => other !== row && other.total === row.total);
  if (policy.tiePolicy !== 'shared' && (classTied || overallTied)) {
    return { class: null, overall: null, total: null, reason: 'A scoring tie needs a supported decision.' };
  }
  const classAward = lookupAward(policy.classScale, policy.classTail, classRank);
  const overallAward = overallEnabled ? lookupAward(policy.overallScale, policy.overallTail, overallRank) : parsePoints('0');
  const multiplier = parsePoints(programme.multiplier);
  const award = makeAward(classAward, overallAward, multiplier, policy.rounding);
  return award ? { ...award, reason: '' } :
    { class: formatPoints(classAward), overall: formatPoints(overallAward), total: null,
      reason: 'A points component or multiplier is not configured.' };
}

function calculateProgramme(state, programmeId) {
  const { programme, entries } = effectiveScope(state, programmeId);
  const event = state.events.find(item => item.id === programme.eventId);
  const policy = programme.policyId ? state.policies.find(item => item.id === programme.policyId) : null;
  const included = programme.runs.filter(run => run.included && !run.retired);
  const badRuns = included.filter(run => run.status === 'cancelled');
  const neutralizedRuns = included.filter(run => run.status === 'neutralized');
  const rows = entries.map(entry => {
    const issues = [];
    if (!included.length) issues.push('No stage runs are included.');
    if (badRuns.length) issues.push('An included run is marked cancelled.');
    if (neutralizedRuns.length) issues.push('An included run is neutralized; its timing treatment is not supported.');
    let total = included.length && !badRuns.length && !neutralizedRuns.length ? 0n : null;
    for (const run of included) {
      const time = parseDuration(effectiveTime(entry, run.id));
      if (time === null) { total = null; issues.push(`${run.label}: time is blank.`); }
      else if (total !== null) total += time;
    }
    if (total !== null) {
      for (const penalty of entry.penalties) {
        if (!penalty.active) continue;
        if (penalty.scope === 'stage') {
          const run = programme.runs.find(item => item.id === penalty.runId);
          if (!run || !run.included || run.retired) {
            total = null;
            issues.push('A stage penalty needs an applicability decision for an excluded run.');
            break;
          }
        }
        const value = parseDuration(penalty.value, { signed: true });
        if (value === null) { total = null; issues.push('A recorded penalty has no time.'); break; }
        total += value;
      }
    }
    if (total !== null && total < 0n) {
      total = null;
      issues.push('Time adjustments would produce a negative elapsed total.');
    }
    if (EXCLUDED_STATUSES.has(entry.status) || entry.status === 'unknown') total = null;
    return { entry, total, issues };
  });
  const completed = rows.filter(row => row.total !== null);
  const simpleAwards = policy?.kind === 'simple-v1' ? simplePointsScores(rows.map(row => ({
    status: row.entry.status, className: row.entry.className, order: row.total
  })), policy) : null;
  const digest = resultDigest(programme, entries, event);
  const finality = !programme.finality ? 'provisional' :
    programme.finality.digest === digest && programme.finality.resultRevision === programme.resultRevision
      ? 'confirmed' : 'amended';
  const results = rows.map((row, index) => {
    const overallRank = row.total === null ? null : 1 + completed.filter(other => other.total < row.total).length;
    const classUnknown = row.total !== null && completed.some(other =>
      other !== row && other.total <= row.total && !classKey(other.entry.className));
    const classRank = row.total === null || !classKey(row.entry.className) || classUnknown ? null :
      1 + completed.filter(other => classKey(other.entry.className) === classKey(row.entry.className) && other.total < row.total).length;
    const ties = row.total !== null && completed.some(other => other !== row && other.total === row.total);
    const sourceComparison = compareSource(row.entry, row.total, overallRank, classRank);
    const sourceResolutions = Object.fromEntries((row.entry.sourceDiscrepancyResolutions || [])
      .filter(item => item.digest === digest && sourceComparison[item.field] === 'differs')
      .map(item => [item.field, { reason: item.reason, at: item.at }]));
    return {
      entryId: row.entry.id, total: formatDuration(row.total), overallRank, classRank, ties,
      issues: row.issues,
      points: {
        driver: rolePoints(row, 'driver', rows, policy, programme, event, simpleAwards?.[index]),
        codriver: rolePoints(row, 'codriver', rows, policy, programme, event, simpleAwards?.[index])
      },
      sourceComparison, sourceResolutions
    };
  });
  return { programmeId, finality, digest, includedRunIds: included.map(run => run.id), results };
}

function unstartedProgramme(state, original) {
  const event = state.events.find(item => item.id === original.eventId);
  if (!event || !['draft', 'scheduled'].includes(event.status) ||
      original.finality || original.sourceEvidence) return false;
  const { programme, entries } = effectiveScope(state, original.id);
  if (original.linkedTiming) {
    const master = state.programmes.find(item => item.id === original.linkedTiming.masterProgrammeId);
    if (!master || master.finality || master.sourceEvidence) return false;
  }
  const runsArePlanned = runs => runs.every(run =>
    run.status === 'planned' && run.included === true && !run.retired);
  if (!runsArePlanned(original.runs) || !runsArePlanned(programme.runs)) return false;
  const basicEvidence = new Set(['originalCar', 'originalDriverLabel', 'originalCodriverLabel', 'originalClass', 'originalVehicleLabel']);
  const cleanEntry = entry => entry.status === 'active' &&
    Object.keys(entry.cells || {}).length === 0 && (entry.penalties || []).length === 0 &&
    Object.keys(entry.sourceEvidence || {}).every(key => basicEvidence.has(key));
  return entries.every(cleanEntry) &&
    state.entries.filter(entry => entry.programmeId === original.id).every(cleanEntry) &&
    (!original.linkedTiming || state.entries.filter(entry =>
      entry.programmeId === original.linkedTiming.masterProgrammeId).every(cleanEntry));
}

function calculateStandings(state, seasonId) {
  const season = state.seasons.find(item => item.id === seasonId);
  if (!season) throw new Error('Season not found.');
  const rules = season.standingsPolicy || null;
  const seasonProgrammes = state.programmes.filter(item => item.seasonId === seasonId);
  const programmes = seasonProgrammes.filter(item => item.countsForChampionship !== false);
  const upcomingProgrammeIds = seasonProgrammes.filter(programme => unstartedProgramme(state, programme)).map(programme => programme.id);
  const upcoming = new Set(upcomingProgrammeIds);
  const unresolvedEmptyProgrammeIds = programmes.filter(programme => !upcoming.has(programme.id) &&
    !state.entries.some(entry => entry.programmeId === programme.id)).map(programme => programme.id);
  const tables = { driver: new Map(), codriver: new Map() };
  const classTables = { driver: new Map(), codriver: new Map() };
  const unresolvedCredits = { driver: 0, codriver: 0 };
  const unresolvedClasses = { driver: 0, codriver: 0 };
  const unresolvedAwards = { driver: 0, codriver: 0 };
  const historicalStartsPending = { driver: 0, codriver: 0 };
  const historicalNonScoring = { driver: new Map(), codriver: new Map() };
  const archivedLeague = String(season.league || '').replace(/[^a-z0-9]/gi, '').toLowerCase();
  const archivedRS = state.source?.kind === 'offline-sports-snapshot' && season.id === 'season:rs:2026' &&
    season.year === '2026' && ['rs', 'rallyesport'].includes(archivedLeague);
  function recordFor(table, id, name) {
    if (!table.has(id)) table.set(id, {
      personId: id, name, total: parsePoints('0'), pending: false, starts: 0, startsPending: false,
      rounds: [], classes: new Set(), programmes: new Set(), classHistory: []
    });
    return table.get(id);
  }
  function addRound(row, programme, entry, role, point, simple) {
    if (row.programmes.has(programme.id)) {
      row.pending = true;
      row.startsPending = true;
      row.rounds.push({ programmeId: programme.id, points: null, reason: 'Duplicate championship credit in one programme needs review.' });
      return;
    }
    row.programmes.add(programme.id);
    const eligibility = simple ? 'eligible' : roleStatus(entry, role);
    const cls = simple ? classKey(entry.className) : scoringClass(entry, role);
    const amount = parsePoints(point.total, { derived: true });
    if (amount === null) {
      if (!['DNS', 'withdrawn', 'TEST'].includes(entry.status) && eligibility !== 'ineligible') row.pending = true;
    } else row.total = addPoints(row.total, amount);
    const event = state.events.find(item => item.id === programme.eventId);
    if (['active', 'unknown'].includes(entry.status) || programme.countsForChampionship === null ||
        event && event.status === 'cancelled' || rules && rules.startStatuses.includes(entry.status) &&
          eligibility === 'unknown') row.startsPending = true;
    else if (rules && rules.startStatuses.includes(entry.status) && eligibility === 'eligible') row.starts++;
    if (cls) row.classes.add(cls);
    if (!['DNS', 'withdrawn', 'TEST'].includes(entry.status)) {
      row.classHistory.push({ programmeId: programme.id,
        className: simple ? classKey(entry.className) : scoringClass(entry, 'driver'), status: entry.status });
    }
    row.rounds.push({ programmeId: programme.id, points: point.total, reason: point.reason });
  }
  function addCredit(programme, entry, role, point, id, simple = false) {
    const person = state.people.find(item => item.id === id);
    const name = person && person.name || entry[role + 'Label'] || id;
    const row = recordFor(tables[role], id, name);
    addRound(row, programme, entry, role, point, simple);
    const className = simple ? classKey(entry.className) : scoringClass(entry, role);
    if (!className) {
      if (!['DNS', 'withdrawn', 'TEST'].includes(entry.status)) unresolvedClasses[role]++;
      return;
    }
    if (!classTables[role].has(className)) classTables[role].set(className, new Map());
    addRound(recordFor(classTables[role].get(className), id, name), programme, entry, role, point, simple);
  }
  for (const programme of programmes) {
    if (upcoming.has(programme.id)) continue;
    const calculated = calculateProgramme(state, programme.id);
    const policy = state.policies.find(item => item.id === programme.policyId);
    const simple = policy && policy.kind === 'simple-v1';
    const event = state.events.find(item => item.id === programme.eventId);
    const excludedPoints = policy ? parsePoints(policy.excludedPoints) : null;
    const zeroExcluded = excludedPoints !== null && excludedPoints.num === 0n &&
      programme.countsForChampionship === true && event && event.status !== 'cancelled';
    for (const result of calculated.results) {
      const entry = state.entries.find(item => item.id === result.entryId);
      for (const role of ['driver', 'codriver']) {
        const mode = simple ? 'crew' : entry[role + 'CreditMode'] || 'crew';
        const eligibility = simple ? 'eligible' : roleStatus(entry, role);
        const point = result.points[role];
        if (!zeroExcluded && eligibility === 'ineligible' && rolePresent(entry, role) &&
            roleHasCredit(entry, role) && point.total === null &&
            !['DNS', 'withdrawn', 'TEST'].includes(entry.status)) unresolvedAwards[role]++;
        if ((mode === 'unknown' || mode === 'crew' && !entry[role + 'Id'] ||
            mode === 'different' && !entry[role + 'CreditId']) && rolePresent(entry, role) && eligibility !== 'ineligible' &&
            !['DNS', 'withdrawn', 'TEST'].includes(entry.status)) unresolvedCredits[role]++;
        const id = mode === 'none' || mode === 'unknown' ? null :
          mode === 'different' ? entry[role + 'CreditId'] : entry[role + 'Id'];
        if (archivedRS && id && entry.sourceEvidence?.archivedEntry && roleStatus(entry, role) === 'ineligible' &&
            classKey(entry[role + 'ScoringClass']) === 'RS0' && point.total === '0') {
          const person = state.people.find(item => item.id === id && !item.mergedInto);
          if (person) {
            if (!historicalNonScoring[role].has(id)) {
              historicalNonScoring[role].set(id, { personId: id, name: person.name, rounds: [] });
            }
            historicalNonScoring[role].get(id).rounds.push({ programmeId: programme.id, points: '0' });
          }
        }
        if (!id || eligibility === 'ineligible') continue;
        addCredit(programme, entry, role, point, id, simple);
      }
    }
    const sources = archivedStartSources(state, programme) || [];
    for (const [sourceIndex, source] of sources.entries()) {
      if (!source || typeof source !== 'object' || Array.isArray(source)) {
        historicalStartsPending.driver++;
        historicalStartsPending.codriver++;
        continue;
      }
      const review = (programme.historicalStarts || []).find(item => item.sourceIndex === sourceIndex);
      if (!sourceRole(source, 'driver') && !sourceRole(source, 'codriver')) {
        historicalStartsPending.driver++;
        historicalStartsPending.codriver++;
        continue;
      }
      for (const role of ['driver', 'codriver']) {
        if (source[role] != null && typeof source[role] !== 'string') {
          historicalStartsPending[role]++;
          continue;
        }
        if (!sourceRole(source, role)) continue;
        const decision = review && review[role];
        if (!decision || decision.mode === 'unknown') { historicalStartsPending[role]++; continue; }
        if (decision.mode === 'none') continue;
        const person = canonicalPerson(state, decision.personId);
        if (!person) { historicalStartsPending[role]++; continue; }
        const entry = { status: 'DNF', className: typeof source.class === 'string' ? source.class : '',
          driverEligibility: 'eligible', codriverEligibility: 'eligible' };
        const confirmed = programme.countsForChampionship === true && event && event.status !== 'cancelled';
        addCredit(programme, entry, role, confirmed ?
          { total: '0', reason: 'Archived start recorded as DNF with zero points.' } :
          { total: null, reason: 'Championship treatment of this archived start is not confirmed.' }, person.id);
      }
    }
  }
  const classView = season.sourceEvidence && season.sourceEvidence.classView;
  const seasonClassView = classView && classView.mode === 'season-overall' &&
    classView.roleMaps && Array.isArray(classView.programmeOrder);
  if (seasonClassView && classView.hasExtraStarts &&
      !state.programmes.filter(item => item.seasonId === seasonId)
        .some(item => (archivedStartSources(state, item) || []).length)) {
    historicalStartsPending.driver++;
    historicalStartsPending.codriver++;
  }
  const out = { upcomingProgrammeIds, unresolvedEmptyProgrammeIds, unresolvedCredits, unresolvedClasses, unresolvedAwards, historicalStartsPending, classStandings: {},
    historicalNonScoring: Object.fromEntries(['driver', 'codriver'].map(role =>
      [role, [...historicalNonScoring[role].values()].sort((a, b) => a.name.localeCompare(b.name))])),
    classViewBasis: seasonClassView ? 'season-overall' : 'per-event-class',
    unresolvedSeasonClasses: { driver: 0, codriver: 0 },
    historicalExtraStartsUnrepresented: historicalStartsPending.driver > 0 || historicalStartsPending.codriver > 0 };
  function serialize(role, rows, isClass) {
    const eligibilityOf = row => {
      const global = tables[role].get(row.personId);
      return !rules || global.startsPending ? 'unknown' :
        global.starts >= rules.minStarts ? 'eligible' : 'ineligible';
    };
    return rows.map(row => {
      const global = tables[role].get(row.personId);
      const eligibility = eligibilityOf(row);
      const allPending = rows.some(other => other.pending);
      const uncertainEligibility = rows.some(other => eligibilityOf(other) === 'unknown');
      const eligibleRows = rows.filter(other => eligibilityOf(other) === 'eligible');
      const tied = eligibleRows.some(other => other !== row && other.total.num * row.total.den === row.total.num * other.total.den);
      const policyBlocked = !rules || eligibility !== 'eligible' ||
        isClass && rules.classAggregation !== 'per-event-class' ||
        tied && rules.tiePolicy !== 'shared';
      const provisionalRank = 1 + rows.filter(other =>
        other.total.num * row.total.den > row.total.num * other.total.den).length;
      const eligibleRank = 1 + eligibleRows.filter(other =>
        other.total.num * row.total.den > row.total.num * other.total.den).length;
      return {
        personId: row.personId, name: row.name, total: row.pending ? null : formatPoints(row.total),
        provisionalTotal: formatPoints(row.total), pending: row.pending, starts: rules ? global.starts : null,
        eligibility, provisionalRank,
        rank: row.pending || unresolvedEmptyProgrammeIds.length || unresolvedCredits[role] || unresolvedAwards[role] || historicalStartsPending[role] ||
          allPending || uncertainEligibility || policyBlocked ||
          isClass && unresolvedClasses[role] ? null : eligibleRank,
        classes: [...row.classes], rounds: row.rounds
      };
    }).sort((a, b) => a.provisionalRank - b.provisionalRank || a.name.localeCompare(b.name));
  }
  for (const role of ['driver', 'codriver']) {
    const rows = [...tables[role].values()];
    out[role] = serialize(role, rows, false);
    if (!seasonClassView) {
      out.classStandings[role] = Object.fromEntries([...classTables[role]].map(([className, values]) =>
        [className, serialize(role, [...values.values()], true)]));
      continue;
    }
    const groups = new Map();
    const order = new Map(classView.programmeOrder.map((id, index) => [id, index]));
    const map = classView.roleMaps[role] || {};
    for (const row of rows) {
      const person = state.people.find(item => item.id === row.personId);
      const merged = state.people.some(item => item.mergedInto === row.personId);
      const mapped = person && person.sourceId && Object.prototype.hasOwnProperty.call(map, person.sourceId) ?
        map[person.sourceId] : null;
      const history = row.classHistory;
      if (!history.length) continue;
      const keys = new Set(history.map(item => classKey(item.className)));
      let cls = '';
      if (!merged && mapped !== null) cls = typeof mapped === 'string' ? mapped : '';
      else if (!merged && !keys.has('') && keys.size === 1) cls = history[0].className;
      else if (!merged && history.length && !keys.has('') &&
          history.every(item => order.has(item.programmeId) && !['active', 'unknown'].includes(item.status)) &&
          new Set(history.map(item => item.programmeId)).size === history.length) {
        cls = [...history].sort((a, b) => order.get(b.programmeId) - order.get(a.programmeId))[0].className;
      }
      if (!cls) { out.unresolvedSeasonClasses[role]++; continue; }
      if (!groups.has(cls)) groups.set(cls, []);
      groups.get(cls).push(row.personId);
    }
    out.classStandings[role] = Object.fromEntries([...groups].map(([cls, ids]) => {
      const members = new Set(ids);
      const filtered = out[role].filter(row => members.has(row.personId));
      return [cls, filtered.map((row, index) => ({ ...row, rank: null, provisionalRank: index + 1 }))];
    }));
  }
  return out;
}

module.exports = { calculateProgramme, calculateStandings, resultDigest, makeAward, classKey, effectiveTime };
