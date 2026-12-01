/* Read-only public display facts. No DOM, provider access or sporting calculations. */
(function (root) {
  'use strict';
  var E = typeof module !== 'undefined' && module.exports ? require('./engine.js') : root.NREngine;

  /**
   * Home rows use stable identity/role, published rank, points, classes, starts and
   * round contributions. A numeric zero is known; null is unavailable, never zero.
   * startsLowerBound preserves established starts when other appearances are unresolved.
   * Adapters own sporting interpretation; components own wording and markup.
   * @typedef {{id:string,name:string,rank:number|null,points:number|null,
   * classes:string[],starts:number|null,startsLowerBound:boolean,qualifier:string,ineligible:boolean,
   * href:string,bars:Array<{label:string,points:number|null,status:string}>}} HomeRow
   * @typedef {{available:boolean,provisional:boolean,basis:string,reason:string,scope:string}} HomeScoring
   * @typedef {{rounds:number|null,listedRounds:number|null,events:number|null,
   * drivers:number|null,stages:number|null}} HomeCounts
   * @typedef {{id:string,basis:string,href:string,rows:HomeRow[]}} HomeClass
   * @typedef {{year:number,competition:{id:string,name:string},description:string,
   * hasResults:boolean,scoring:HomeScoring,counts:HomeCounts,drivers:HomeRow[],
   * codrivers:HomeRow[],classes:HomeClass[],latestHref:string|null,
   * ineligibleNote:string,
   * links:{standings:string,codriverStandings:string,calendar:string,info:string,
   * crews:string,guide:string}}} HomeDisplay
   */
  function href(year, competition, path, query) {
    var params = Object.assign({}, query, { competition: competition });
    return '#/' + year + path + '?' + Object.keys(params).map(function (key) {
      return encodeURIComponent(key) + '=' + encodeURIComponent(params[key]);
    }).join('&');
  }
  function nrNationalContext(notices, personId, role, onlyRound, onlyCar) {
    return notices.filter(function (notice) {
      return notice.personId === personId && (!role || notice.role === role) &&
        (!onlyRound || notice.roundId === onlyRound) && (!onlyCar || notice.car === onlyCar);
    }).map(function (notice) {
      return 'R' + notice.roundNumber + ' ' + notice.printedClass +
        (notice.scoredClass === notice.printedClass ? '' : ' (scored ' + notice.scoredClass + ')') + ' ' +
        (notice.role === 'driver' ? 'driver' : 'co-driver') +
        ' (event entry ' + notice.nationalClass + ')';
    });
  }
  function rsChampionshipStatus(model, event) {
    if (!event) return null;
    if (typeof event.countsForChampionship === 'boolean') return event.countsForChampionship;
    if (model.rallyesport.simpleScoring) return null;
    return model.year > 2026 ? null : true;
  }
  function rsScope(model, event, kind) {
    var status = rsChampionshipStatus(model, event);
    return status === null ? 'Championship status unavailable' :
      status ? 'Championship ' + kind : 'Non-scoring event · not a championship round';
  }
  function rsAppearances(model, id, includeUnresolved) {
    var all = [], rs = model.rallyesport;
    rs.results.forEach(function (result) {
      var score = (rs.scoring.results || []).filter(function (row) { return row.resultId === result.id; })[0];
      result.entries.forEach(function (entry) {
        ['driver', 'codriver'].forEach(function (role) {
          if (!entry[role] || !entry[role + 'Known'] && !includeUnresolved && !rs.simpleScoring || id && entry[role + 'Id'] !== id) return;
          var scoreEntry = score && score.status === 'ready' && (score.entries || []).filter(function (row) { return row.car === String(entry.car); })[0];
          all.push({
            id: entry[role + 'Known'] || rs.simpleScoring ? entry[role + 'Id'] : '',
            key: entry[role + 'Known'] || rs.simpleScoring ? entry[role + 'Id'] : result.id + ':' + entry.car + ':' + role,
            name: entry[role], role: role, entry: entry, result: result,
            championshipRound: rsChampionshipStatus(model, rs.events.filter(function (event) { return event.id === result.eventId; })[0]),
            eligibility: scoreEntry && scoreEntry[role + 'Eligibility'] || (model.year <= 2026 && E.rallyeSportLaunchRS0(entry) ?
              { status: 'launch-only', scoringClass: 'RS0', reason: 'Launch-only user classification; no championship points or rank.' } : null),
            points: scoreEntry && scoreEntry[role + 'Points'],
            classPoints: scoreEntry && scoreEntry[role + 'ClassPoints'],
            overallPoints: scoreEntry && scoreEntry[role + 'OverallPoints']
          });
        });
      });
    });
    return all;
  }
  /** Optional role selects role-round starts; omitted role deduplicates all crew roles. */
  function rsStartFacts(model, id, role) {
    if (!id) return { count: null, lowerBound: false };
    var started = Object.create(null), uncertain = Object.create(null), recorded = false;
    rsAppearances(model, id, true).forEach(function (appearance) {
      if (appearance.championshipRound === false || role && appearance.role !== role) return;
      recorded = true;
      var roundId = appearance.result.eventId, entry = appearance.entry;
      if (appearance.championshipRound === null && entry.status !== 'DNS') uncertain[roundId] = true;
      else if (E.sourceStatusStarted(entry)) started[roundId] = true;
      // Legacy TEST is excluded from role starts, not evidence of an exact crew total.
      else if (entry.status !== 'DNS' && (entry.status !== 'TEST' || !role)) uncertain[roundId] = true;
    });
    var lowerBound = Object.keys(uncertain).some(function (roundId) { return !started[roundId]; });
    var count = Object.keys(started).length;
    return { count: !recorded || lowerBound && !count ? null : count, lowerBound: lowerBound };
  }
  function rsRoundsStarted(model, id, role) {
    // This count is a minimum when rsStartFacts reports unresolved appearances.
    return rsStartFacts(model, id, role).count;
  }
  function rsPersonRoundPoints(model, id, role, cls) {
    var points = Object.create(null);
    rsAppearances(model, id).filter(function (appearance) {
      return appearance.championshipRound && appearance.role === role && (!cls || appearance.eligibility && appearance.eligibility.scoringClass === cls);
    }).forEach(function (appearance) {
      if (model.rallyesport.simpleScoring) {
        var id = appearance.result.id, prior = points[id], className = appearance.eligibility && appearance.eligibility.scoringClass;
        function sum(a, b) {
          if (a == null || b == null) return null;
          return E.formatPoints(E.addPoints(E.parsePoints(a, { derived: true }), E.parsePoints(b, { derived: true })));
        }
        var classes = prior ? prior.classes : Object.create(null);
        if (className) classes[className] = prior && Object.prototype.hasOwnProperty.call(classes, className) ?
          sum(classes[className], appearance.classPoints) : appearance.classPoints;
        points[id] = { pts: prior ? sum(prior.pts, appearance.points) : appearance.points,
          o: prior ? sum(prior.o, appearance.overallPoints) : appearance.overallPoints,
          c: prior ? sum(prior.c, appearance.classPoints) : appearance.classPoints,
          status: appearance.entry.status, classes: classes };
        return;
      }
      if (typeof appearance.points !== 'number') return;
      var key = appearance.result.id, value = points[key];
      var scoringClass = !appearance.eligibility ? 'Class unavailable' :
        appearance.eligibility.status === 'eligible' ? appearance.eligibility.scoringClass || 'Class unavailable' : 'RS0';
      var classes = value ? value.classes : Object.create(null);
      if (scoringClass) classes[scoringClass] = (classes[scoringClass] || 0) + appearance.points;
      points[key] = { pts: (value ? value.pts : 0) + appearance.points, o: 0,
        c: (value ? value.pts : 0) + appearance.points, status: appearance.entry.status, classes: classes };
    });
    return points;
  }
  function base(model, key, name, tagline) {
    return {
      year: model.year, competition: { id: key, name: name }, description: tagline || '',
      hasResults: false, scoring: { available: false, provisional: false, basis: '', reason: '', scope: '' },
      counts: { rounds: null, listedRounds: null, events: null, drivers: null, stages: null },
      drivers: [], codrivers: [], classes: [], latestHref: null,
      links: { standings: href(model.year, key, '/standings'), codriverStandings: href(model.year, key, '/standings/codrivers'),
        calendar: href(model.year, key, '/rounds'),
        info: href(model.year, key, '/info'), crews: href(model.year, key, '/crews'), guide: '#/getting-started' }
    };
  }
  function nrHome(model, site) {
    var home = base(model, 'nr', model.championship, site && site.tagline);
    home.hasResults = model.rounds.length > 0;
    var pending = model.simpleScoring ? [] : model.rounds.filter(function (round) { return !round.confirmed; });
    var nonFinal = model.rounds.filter(function (round) { return classification(round, 'nr') !== 'Final classification'; });
    home.scoring = {
      available: home.hasResults && !model.nrPointsUnconfigured, provisional: pending.length > 0 || nonFinal.length > 0,
      basis: model.nrPointsUnconfigured ? 'Points unavailable.' : 'Overall + class points.',
      reason: [
        model.nrPointsUnconfigured ? 'Championship points are unavailable until a points profile is configured.' : '',
        nonFinal.length ? 'Includes classifications not yet final: ' + nonFinal.map(function (round) { return 'R' + round.n; }).join(', ') + '.' : '',
        pending.length ? 'Awaiting championship confirmation: ' + pending.map(function (round) { return 'R' + round.n; }).join(', ') + '.' : ''
      ].filter(Boolean).join(' '),
      scope: model.nrPointsUnconfigured ? 'Classifications are available; championship points and standings are not configured.' :
        model.simpleScoring ? 'Points use the configured overall and class scales; unresolved awards are held.' :
        'Provisional points; official eligibility and championship decisions follow current MSA/NRC publications.'
    };
    function row(raw, rank, role) {
      return { id: raw.id, name: raw.name, rank: rank == null ? raw.rank : rank,
        points: raw.total, classes: raw.cls ? [raw.cls] : [], starts: raw.starts, startsLowerBound: false,
        qualifier: model.simpleScoring ? '' : raw.eligible ? 'Eligible' : 'Minimum starts not met',
        ineligible: raw.eligible === false,
        href: href(model.year, 'nr', '/person/' + encodeURIComponent(raw.id)),
        bars: model.rounds.map(function (round) {
          var value = raw.rounds[round.id];
          return { label: 'R' + round.n, points: value ? value.pts : null,
            status: value ? value.status : 'No recorded start' };
        }) };
    }
    function eligibilityNote(rows) {
      return rows.some(function (value) { return value.ineligible; }) ?
        '* Fewer than five recorded starts.' : '';
    }
    home.drivers = model.standings.drivers.map(function (raw) { return row(raw, null, 'driver'); });
    home.codrivers = model.standings.codrivers.map(function (raw) { return row(raw, null, 'codriver'); });
    home.classes = model.classes.filter(function (cls) {
      return !cls.classOnly || model.standings.drivers.some(function (raw) { return raw.cls === cls.id; });
    }).map(function (cls) {
      return { id: cls.id, basis: 'Overall standings filtered by class.',
        href: href(model.year, 'nr', '/standings', { 'class': cls.id }),
        rows: model.standings.drivers.filter(function (raw) { return raw.cls === cls.id; })
          .map(function (raw, i) { return row(raw, model.simpleScoring && raw.rank === null ? null : i + 1, 'driver'); }) };
    });
    home.ineligibleNote = eligibilityNote(home.drivers.slice(0, 5).concat(home.drivers.filter(function (row) {
      return row.rank === 1;
    }), home.codrivers.slice(0, 5), home.codrivers.filter(function (row) { return row.rank === 1; }),
      home.classes.reduce(function (rows, cls) { return rows.concat(cls.rows.slice(0, 3)); }, [])));
    home.counts = { rounds: model.rounds.length, listedRounds: model.calendar.length,
      events: model.events.length, drivers: home.hasResults ? home.drivers.length : null,
      stages: home.hasResults ? model.rounds.reduce(function (sum, round) { return sum + round.stages.length; }, 0) : null };
    if (home.hasResults) home.latestHref = href(model.year, 'nr', '/round/' + encodeURIComponent(model.rounds[model.rounds.length - 1].id));
    return home;
  }
  function rsHome(model, site) {
    var home = base(model, 'rs', 'RallyeSport', site && site.tagline);
    var rs = model.rallyesport, scoring = rs.scoring;
    var tables = scoring.status === 'ready' ? scoring.standings : scoring.provisionalStandings;
    var counted = rs.events.filter(function (event) { return rsChampionshipStatus(model, event) === true; });
    var unknownEvents = rs.events.some(function (event) { return rsChampionshipStatus(model, event) === null; });
    var results = counted.map(function (event) {
      return rs.results.filter(function (result) { return result.eventId === event.id; })[0];
    }).filter(Boolean);
    home.hasResults = rs.results.length > 0;
    home.scoring = {
      available: !!tables, provisional: !!tables && scoring.status !== 'ready',
      basis: rs.simpleScoring ? 'Overall + class points.' : model.year > 2026 ? 'Championship points are unavailable for this season.' :
        'Class points also form the overall total; no separate overall award.',
      reason: model.year > 2026 && scoring.status === 'unconfigured' ?
        'No supported RS scoring rules are configured for this season.' : scoring.reason || '',
      scope: unknownEvents ? 'Championship event status is unavailable; event and stage counts include published results.' :
        'Starts require championship-round evidence. Event and stage counts include non-scoring events; championship figures exclude them.'
    };
    function rows(key) { return tables && tables[key] || []; }
    function row(raw, role) {
      var classes = (rs.simpleScoring && tables ? Object.keys(tables[role === 'driver' ? 'classDrivers' : 'classCodrivers']) : ['RS2', 'RS4']).filter(function (cls) {
        var classTable = tables && tables[role === 'driver' ? 'classDrivers' : 'classCodrivers'];
        return classTable && (classTable[cls] || []).some(function (value) { return value.id === raw.id && (rs.simpleScoring || value.rank != null); });
      });
      var hasRound = rsAppearances(model, raw.id, true).some(function (appearance) {
        return appearance.championshipRound && appearance.role === role;
      });
      var points = rsPersonRoundPoints(model, raw.id, role), starts = rsStartFacts(model, raw.id, role);
      return { id: raw.id, name: raw.name, rank: raw.rank, points: raw.points, classes: classes,
        starts: hasRound ? starts.count : null, startsLowerBound: hasRound && starts.lowerBound,
        qualifier: rs.simpleScoring ? '' : raw.eligibilityStatus === 'eligible' ? 'Eligible' : 'Scoring status unavailable',
        ineligible: raw.eligibilityStatus != null && raw.eligibilityStatus !== 'eligible',
        href: href(model.year, 'rs', '/person/' + encodeURIComponent(raw.id)),
        bars: results.map(function (result) {
          var event = counted.filter(function (event) { return event.id === result.eventId; })[0], value = points[result.id];
          return { label: event.roundNumber == null ? 'Round unavailable' : 'R' + event.roundNumber,
            points: value ? value.pts : null, status: value ? value.status : 'No scored result' };
        }) };
    }
    home.drivers = rows('overallDrivers').filter(function (raw) { return rs.simpleScoring || raw.rank != null; }).map(function (raw) { return row(raw, 'driver'); });
    home.codrivers = rows('overallCodrivers').filter(function (raw) { return rs.simpleScoring || raw.rank != null; }).map(function (raw) { return row(raw, 'codriver'); });
    home.classes = (rs.simpleScoring && tables ? Object.keys(tables.classDrivers) : model.year > 2026 ? [] : ['RS2', 'RS4']).map(function (cls) {
      return { id: cls, basis: 'Class standings.', href: href(model.year, 'rs', '/standings', { 'class': cls }),
        rows: (tables && tables.classDrivers[cls] || []).filter(function (raw) { return rs.simpleScoring || raw.rank != null; })
          .map(function (raw) { return row(raw, 'driver'); }) };
    });
    var visibleRows = home.drivers.slice(0, 5).concat(home.drivers.filter(function (row) { return row.rank === 1; }),
      home.codrivers.slice(0, 5), home.codrivers.filter(function (row) { return row.rank === 1; }),
      home.classes.reduce(function (all, cls) { return all.concat(cls.rows.slice(0, 3)); }, []));
    home.ineligibleNote = visibleRows.some(function (value) { return value.ineligible; }) ?
      '* RS0 · Non-Scoring; no championship points or rank.' : '';
    home.counts = { rounds: unknownEvents ? null : results.length, listedRounds: unknownEvents ? null : counted.length, events: rs.events.length,
      drivers: tables ? home.drivers.length : null,
      stages: home.hasResults ? rs.results.reduce(function (sum, result) { return sum + result.stages.length; }, 0) : null };
    var latest = rs.events.slice().reverse().map(function (event) {
      return rs.results.filter(function (result) { return result.eventId === event.id; })[0];
    }).filter(Boolean)[0];
    if (latest) home.latestHref = href(model.year, 'rs', '/rallyesport/' + encodeURIComponent(latest.id) + '/graph');
    return home;
  }
  /** @returns {HomeDisplay} */
  function home(model, competition, site) {
    if (competition === 'nr') return nrHome(model, site);
    if (competition === 'rs') return rsHome(model, site);
    throw new Error('Unsupported public display competition: ' + competition);
  }
  /**
   * Event links carry their source owner, never an implied classification identity.
   * @typedef {{url:string,label:string}} EventLink
   * @typedef {{driver:string,codriver:string}|null} Winner
   * @typedef {{id:string,label:string,event:string,date:string,dateIso:string,day:string,
   * scope:string,href:string|null,classificationHref:string|null,source:EventLink[],
   * published:boolean,state:string,stages:number|null,classified:number|null,
   * entryNote:string,winner:Winner,classWinners:Object<string,Winner>}} RoundDisplay
   * @typedef {{id:string,name:string,badge:string,date:string,dateSource:string,sortDate:string,
   * venue:string,surface:string,venueSource?:string,surfaceSource?:string,scope:string,entryNote:string,links:EventLink[],
   * related:Array<{label:string,links:EventLink[]}>,rounds:RoundDisplay[]}} EventDisplay
   * @typedef {{year:number,classes:string[],events:EventDisplay[]}} CalendarDisplay
   */
  function dateIso(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return '';
    var date = new Date(value + 'T12:00:00Z');
    return !isNaN(date) && date.toISOString().slice(0, 10) === value ? value : '';
  }
  function dateTextIso(value) {
    if (dateIso(value)) return value;
    var match = /^\s*(\d{1,2})(?:\s*(?:\/|–|-)\s*(\d{1,2}))?\s+([A-Za-z]+)\s+(\d{4})\s*$/.exec(String(value || ''));
    var months = { jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
      may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, september: 9,
      oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12 };
    if (!match) return '';
    var month = months[match[3].toLowerCase()];
    if (!month) return '';
    var prefix = match[4] + '-' + String(month).padStart(2, '0') + '-';
    if (match[2] && (Number(match[2]) < Number(match[1]) || !dateIso(prefix + match[2].padStart(2, '0')))) return '';
    return dateIso(prefix + match[1].padStart(2, '0'));
  }
  function displayDate(value) {
    var text = String(value || '').trim();
    return /^\d{4}-\d{2}-\d{2}$/.test(text) && !dateIso(text) ? '' : text;
  }
  function eventLinks(event, list) {
    var links = event.links || {};
    var values = [['results', 'Official results'], ['entryList', 'Entry list'], ['srs', 'Supplementary regs'],
      ['noticeboard', 'Noticeboard'], ['spectatorGuide', 'Spectator guide']].filter(function (item) {
      return !!links[item[0]];
    }).map(function (item) { return { url: links[item[0]], label: item[1] }; });
    if (list && list.source && list.source.url && String(list.source.url).trim() !== String(links.entryList || '').trim())
      values.push({ url: list.source.url, label: 'Entry source' });
    return values;
  }
  function nrEventDate(model, event) {
    var dates = model.calendar.filter(function (row) { return row.eventId === event.id; })
      .map(function (row) { return dateIso(row.date); }).filter(Boolean).sort();
    var iso = dateIso(event.startDate) || dates[0] || dateTextIso(event.dates);
    return { text: displayDate(event.dates) || dateIso(event.startDate) || dates.join(' / '), iso: iso || '', source: 'event' };
  }
  function rsEventDate(model, event) {
    if (event.dates || dateIso(event.startDate))
      return { text: displayDate(event.dates) || dateIso(event.startDate), iso: dateIso(event.startDate) || dateTextIso(event.dates), source: 'event' };
    var linked = model.events.filter(function (row) { return row.id === event.nrEventId; })[0];
    if (linked) {
      var date = nrEventDate(model, linked);
      return { text: date.text, iso: date.iso, source: 'Related NR event dates' };
    }
    return { text: '', iso: '', source: 'event' };
  }
  function linkedNrEvent(model, event, result) {
    var round = result && result.nrRoundId;
    var rounds = round ? model.calendar.filter(function (row) { return row.id === round; }) : [];
    if (round && rounds.length !== 1) return null;
    var id = event.nrEventId || rounds[0] && rounds[0].eventId;
    if (!id || rounds.length && rounds[0].eventId !== id) return null;
    var events = model.events.filter(function (row) { return row.id === id; });
    return events.length === 1 ? { event: events[0], roundId: round || '' } : null;
  }
  function recordedStageTimeCount(times) {
    if (!Array.isArray(times)) return null;
    var count = 0;
    for (var i = 0; i < times.length; i++) {
      if (times[i] == null) continue;
      if (typeof times[i] !== 'number' || !Number.isFinite(times[i]) || times[i] < 0) return null;
      count++;
    }
    return count;
  }
  function linkedNrStageCount(model, event, result, entry) {
    if (!result || !result.nrRoundId) return null;
    function hasName(value) { return typeof value === 'string' && value.trim() !== '' && value.trim() !== '—'; }
    var link = linkedNrEvent(model, event, result);
    if (!link || link.roundId !== result.nrRoundId) return null;
    var rounds = model.rounds.filter(function (round) {
      return round.id === result.nrRoundId && round.eventId === link.event.id;
    });
    if (rounds.length !== 1 || !entry.driverKnown || !entry.driverId || entry.driverAmbiguous || entry.codriverAmbiguous ||
      !hasName(entry.codriver) || !entry.codriverKnown || !entry.codriverId) return null;
    var matches = rounds[0].entries.filter(function (row) {
      return String(row.car) === String(entry.car);
    });
    if (matches.length !== 1) return null;
    var nrEntry = matches[0], nrHasCodriver = hasName(nrEntry.codriver);
    if (!nrEntry.driverKnown || nrEntry.driverId !== entry.driverId || nrEntry.driverAmbiguous || nrEntry.codriverAmbiguous || !nrHasCodriver ||
      !nrEntry.codriverKnown || !nrEntry.codriverId || nrEntry.codriverId !== entry.codriverId) return null;
    var count = nrEntry.stagesCompleted;
    return Number.isInteger(count) && count >= 0 ? count : null;
  }
  function rsVehicle(model, result, entry) {
    if (typeof entry.vehicle === 'string' && entry.vehicle.trim()) return entry.vehicle;
    var events = model.rallyesport.events.filter(function (event) { return event.id === result.eventId; });
    var link = events.length === 1 && linkedNrEvent(model, events[0], result);
    if (!link || !entry.driverKnown || entry.codriver && !entry.codriverKnown) return '';
    var sources = model.rounds.filter(function (round) {
      return round.eventId === link.event.id && (!link.roundId || round.id === link.roundId);
    }).map(function (round) { return round.entries; });
    model.entryLists.filter(function (list) { return list.eventId === link.event.id; }).forEach(function (list) {
      sources.push(list.entries.filter(function (row) {
        return !link.roundId || !row.roundIds.length || row.roundIds.indexOf(link.roundId) >= 0;
      }));
    });
    var vehicles = [], conflict = false;
    sources.forEach(function (rows) {
      var matches = rows.filter(function (row) { return String(row.car) === String(entry.car); });
      if (matches.length > 1) conflict = true;
      matches.forEach(function (row) {
        if (!row.driverKnown || entry.codriver && !row.codriverKnown ||
          row.driverId !== entry.driverId || (row.codriverId || '') !== (entry.codriverId || '')) conflict = true;
        if (typeof row.vehicle === 'string' && row.vehicle.trim()) vehicles.push(row.vehicle.trim());
      });
    });
    return !conflict && vehicles.length && vehicles.every(function (vehicle) {
      return vehicle.replace(/\s+/g, ' ').toLowerCase() === vehicles[0].replace(/\s+/g, ' ').toLowerCase();
    }) ? vehicles[0] : '';
  }
  function rsEventLocation(model, event) {
    function text(value) { return typeof value === 'string' ? value.trim() : ''; }
    function invalid(value) { return value != null && typeof value !== 'string'; }
    var own = { venue: text(event.venue), surface: text(event.surface) };
    var out = { venue: own.venue, surface: own.surface, venueSource: 'event', surfaceSource: 'event' };
    var results = model.rallyesport.results.filter(function (row) { return row.eventId === event.id; });
    if (results.length > 1) return out;
    var roundId = results[0] && results[0].nrRoundId, round = null;
    if (roundId) {
      var rounds = model.calendar.filter(function (row) { return row.id === roundId; });
      if (rounds.length !== 1 || !rounds[0].eventId) return out;
      round = rounds[0];
    }
    if (event.nrEventId && round && event.nrEventId !== round.eventId) return out;
    var eventId = event.nrEventId || round && round.eventId;
    if (!eventId) return out;
    var linked = model.events.filter(function (row) { return row.id === eventId; });
    if (linked.length !== 1) return out;
    var rawRounds = model.raw && Array.isArray(model.raw.rounds) ? model.raw.rounds : model.calendar;
    var eventRounds = rawRounds.filter(function (row) { return row.eventId === eventId; });
    var selected = round && rawRounds.filter(function (row) { return row.id === round.id; });
    if (selected && (selected.length !== 1 || selected[0].eventId !== eventId)) return out;
    ['venue', 'surface'].forEach(function (field) {
      if (own[field]) return;
      var eventValue = text(linked[0][field]), roundValue = selected && text(selected[0][field]);
      var evidence = roundValue ? [selected[0]] : eventRounds;
      if (invalid(linked[0][field]) || evidence.some(function (item) { return invalid(item[field]); })) return;
      if (eventValue && evidence.some(function (item) {
        var value = text(item[field]);
        return value && value.toLowerCase() !== eventValue.toLowerCase();
      })) return;
      if (eventValue) {
        out[field] = eventValue;
        out[field + 'Source'] = 'Related NR event';
      } else if (roundValue) {
        out[field] = roundValue;
        out[field + 'Source'] = 'Related NR round';
      }
    });
    return out;
  }
  function classification(result, mode) {
    if (!result) return 'Not published';
    if (result.currentFinalityConfirmed === true) return 'Final classification';
    var state = E.sourceFinality(result, mode);
    if (E.sourceChecksPending(result, mode)) return state === 'provisional' ?
      'Provisional classification — technical checks pending' : 'Pending technical checks';
    if (state === 'provisional' || result.provisional && !result.finalityUnclear) return 'Provisional classification';
    if (state === 'final') return 'Final classification';
    return 'Finality unclear';
  }
  function sourceNote(note, result, entry) {
    var text = note.replace(/(\bno[- ]time DNF rows have no stage evidence)\s+and are not assumed to be starters(?=[.!;]|$)/gi, '$1');
    if (E.sourceStatusStarted(entry)) text = text.replace(/;\s*start not established(?=[.!;]|$)/gi, '');
    if (result.currentFinalityConfirmed)
      text = text.replace(/\bresults are final pending post[- ]event technical checks(?: such as fuel testing)?(?=[.!;]|$)[.!]?/gi, '');
    return text === note ? note : text.replace(/^[\s;,]+|[\s;,]+$/g, '').replace(/^Source footer:\s*$/i, '').trim();
  }
  function publicSourceNote(note, mode, result, entry) {
    var text = sourceNote(note, result, entry);
    if (mode === 'rs' && (
      /^For this R1 classification only, the user confirmed that/i.test(text) ||
      /^Launch-only effective classification: RS0 for the explicitly reviewed crew, both roles\./i.test(text) ||
      /^The source heading\/status remains Provisional Official Classification.*The user confirmed this supplied result may be treated as final for scoring;/i.test(text) ||
      /^Identity review: the user confirmed /i.test(text)
    )) return '';
    if (mode === 'rs') {
      text = text.replace(/(^|[\s;:,.!?])No licence numbers are transcribed\.?(?=$|[\s;:,.!?])/gi, '$1')
        .replace(/\s{2,}/g, ' ').trim();
      if (!text) return '';
    }
    if (mode === 'nr' && result.id === 'R1' && /SS2 does not appear on the sheet; SS4 shows the same/i.test(text))
      return 'Stage times are shown as published in the linked classification.';
    if (mode === 'nr' && result.id === 'R4' && /Some stage times are round figures .* appear to be allocated times/i.test(text))
      return 'Stage times are shown as published in the linked classification.';
    if (mode === 'nr' && result.id === 'R3' && /Sportity and NRC published this signed classification as final/i.test(text))
      return 'The linked source is headed “Provisional Official Classification 8/8”. Consult the current NRC/MSA publication for classification status.';
    return text;
  }
  function sourceWinner(result, mode, cls) {
    var entries = result.entries.filter(function (entry) {
      var effective = mode === 'nr' ? entry.cls : E.rallyeSportLaunchRS0(entry) ? 'RS0' :
        (result.classMappings || {})[E.normClass(entry['class'])] || entry['class'];
      return entry.status === 'classified' && Number.isInteger(entry.pos) && entry.pos > 0 && (!cls || effective === cls);
    });
    var useClassPos = !!cls && entries.length && entries.every(function (entry) {
      return Number.isInteger(entry.classPos) && entry.classPos > 0;
    });
    function position(entry) { return useClassPos ? entry.classPos : entry.pos; }
    entries.sort(function (a, b) { return position(a) - position(b); });
    if (!entries.length || !cls && position(entries[0]) !== 1 ||
      entries.length > 1 && position(entries[0]) === position(entries[1])) return null;
    if (!(cls && mode === 'nr' ? entries[0].champDriver : entries[0].driver)) return null;
    return { driver: cls && mode === 'nr' ? entries[0].champDriver : entries[0].driver,
      codriver: cls && mode === 'nr' ? entries[0].champCodriver : entries[0].codriver };
  }
  function roundDisplay(model, mode, event, meta, result, classes, entryNote) {
    var state = classification(result, mode);
    var showWinners = state === 'Final classification' || state === 'Provisional classification';
    var path = mode === 'nr' ? '/round/' + encodeURIComponent(meta.id) :
      result ? '/rallyesport/' + encodeURIComponent(result.id) : '/rallyesport-event/' + encodeURIComponent(event.id);
    var row = { id: meta.id, label: meta.label, event: event.name, date: meta.date || '',
      dateIso: dateIso(meta.date) || dateTextIso(meta.date), day: meta.day || '',
      scope: mode === 'rs' ? rsScope(model, event, 'round') :
        event.countsForChampionship === false ? 'Non-scoring event · not a championship round' : 'Championship round',
      href: path ? href(model.year, mode, path + (mode === 'rs' ? '/graph' : '')) : null,
      classificationHref: result || mode === 'rs' ? href(model.year, mode, path + '/classification') : null,
      source: result && result.source && result.source.url ? [{ url: result.source.url, label: 'Source' }] : [],
      published: !!result, state: state,
      stages: result ? result.stages.length : null,
      classified: result ? result.entries.filter(function (entry) { return entry.status === 'classified'; }).length : null,
      entryNote: entryNote || '', winner: showWinners ? sourceWinner(result, mode, '') : null, classWinners: {} };
    classes.forEach(function (cls) { row.classWinners[cls] = showWinners ? sourceWinner(result, mode, cls) : null; });
    return row;
  }
  function nrCalendar(model) {
    var classes = model.classes.map(function (cls) { return cls.id; });
    return { year: model.year, classes: classes, events: model.events.map(function (event) {
      var list = model.entryLists.filter(function (row) { return row.eventId === event.id; })[0];
      var date = nrEventDate(model, event);
      return { id: event.id, name: event.name, badge: 'NR', date: date.text, dateSource: date.source,
        sortDate: date.iso, venue: event.venue || '', surface: event.surface || '', scope: 'Championship event',
        entryNote: list && (list.eventEntries || list.complete) ? list.eventEntries + ' documented event ' +
          (list.eventEntries === 1 ? 'entry' : 'entries') +
          (list.complete ? '' : ' (partial)') : '',
        links: eventLinks(event, list), related: [],
        rounds: model.calendar.filter(function (row) { return row.eventId === event.id; }).map(function (meta) {
          var result = model.rounds.filter(function (row) { return row.id === meta.id; })[0], note = '';
          if (list) {
            var count = list.entries.filter(function (entry) { return entry.roundIds.indexOf(meta.id) >= 0; }).length;
            var unknown = list.entries.some(function (entry) { return !entry.roundIds.length; });
            var complete = list.complete && list.roundIds.indexOf(meta.id) >= 0 && !unknown;
            note = count || complete ? count + ' documented round ' + (count === 1 ? 'entry' : 'entries') +
              (complete ? '' : ' (partial day coverage)') : 'round entry coverage ' + (unknown ? 'unknown' : 'incomplete');
            if (unknown && count) note += '; other entries have unknown day scope';
          }
          return roundDisplay(model, 'nr', event, { id: meta.id, label: 'R' + meta.n,
            date: dateIso(meta.date), day: meta.day }, result, classes, note);
        }) };
    }) };
  }
  function rsCalendar(model) {
    var scoring = model.rallyesport.scoring;
    var tables = scoring.standings || scoring.provisionalStandings;
    var classes = model.rallyesport.simpleScoring && tables ? Object.keys(tables.classDrivers) :
      model.year > 2026 ? [] : ['RS2', 'RS4'];
    return { year: model.year, classes: classes, events: model.rallyesport.events.map(function (event) {
      var results = model.rallyesport.results.filter(function (row) { return row.eventId === event.id; });
      var link = results.length <= 1 && linkedNrEvent(model, event, results[0]);
      var linked = link && link.event;
      var list = linked && model.entryLists.filter(function (row) { return row.eventId === linked.id; })[0];
      var date = rsEventDate(model, event);
      var links = eventLinks(event), seen = {};
      links.forEach(function (link) { seen[link.url] = true; });
      (linked ? eventLinks(linked, list) : []).forEach(function (link) {
        if (!seen[link.url] && !links.some(function (own) { return own.label === link.label; })) {
          links.push({ url: link.url, label: link.label === 'Official results' ? 'Official NR results' : link.label });
          seen[link.url] = true;
        }
      });
      var result = model.rallyesport.results.filter(function (row) { return row.eventId === event.id; })[0];
      var ownList = (model.rallyesport.entryLists || []).filter(function (row) { return row.eventId === event.id; })[0];
      var location = rsEventLocation(model, event);
      return { id: event.id, name: event.name, badge: 'RS', date: date.text, dateSource: date.source,
        sortDate: date.iso, venue: location.venue, surface: location.surface,
        venueSource: location.venueSource, surfaceSource: location.surfaceSource,
        scope: rsScope(model, event, 'event'),
        entryNote: ownList ? ownList.entries.length + ' RS entries received' + (ownList.complete ? '' : ' (partial list)') : list ? 'Entry list for the shared event' :
          links.some(function (link) { return link.label === 'Entry list'; }) ? 'Event entry list linked below' : '',
        links: links, related: [],
        rounds: [roundDisplay(model, 'rs', event, { id: event.id,
          label: event.countsForChampionship === false ? model.year > 2026 ? 'Non-scoring event' : 'Launch event' :
            event.roundNumber == null ? 'Round unavailable' : 'R' + event.roundNumber,
          date: date.source === 'event' ? date.text : '' }, result, classes, '')] };
    }) };
  }
  /** @returns {CalendarDisplay} */
  function calendar(model, mode) {
    var display;
    if (mode === 'nr') display = nrCalendar(model);
    else if (mode === 'rs') display = rsCalendar(model);
    else if (mode === 'all') {
      display = nrCalendar(model);
      var parents = display.events.slice();
      var rs = rsCalendar(model);
      display.classes = display.classes.concat(rs.classes);
      rs.events.forEach(function (event) {
        var source = model.rallyesport.events.filter(function (row) { return row.id === event.id; })[0];
        var parent = parents.filter(function (row) { return row.id === source.nrEventId; })[0];
        if (!parent) display.events.push(event);
        else {
          parent.badge = 'NR + RS';
          event.rounds.forEach(function (row) { row.label = 'RS ' + row.label; });
          parent.rounds = parent.rounds.concat(event.rounds);
          var ownLinks = event.links.filter(function (link) {
            return !parent.links.some(function (own) { return own.url === link.url; });
          });
          if (ownLinks.length) parent.related.push({ label: 'Related RS event links', links: ownLinks });
        }
      });
    } else throw new Error('Unsupported calendar competition: ' + mode);
    display.events = display.events.map(function (event, index) { return { event: event, index: index }; })
      .sort(function (a, b) {
        var first = a.event.sortDate, second = b.event.sortDate;
        if (first && second && first !== second) return first < second ? -1 : 1;
        if (!!first !== !!second) return first ? -1 : 1;
        return a.index - b.index;
      }).map(function (row) { return row.event; });
    return display;
  }
  /**
   * Standings extend HomeRow without changing sporting order or published totals.
   * Columns contain source-owned round links; cells distinguish missing from zero.
   * Filtered NR positions are ordinals within the filtered overall order, not
   * independent class awards. RS positions always come from the published table.
   * @typedef {{points:number|null,status:string,detail:string,description:string}} PointsDisplay
   * @typedef {{label:string,selected:boolean,href:string}} StandingsControl
   * @typedef {HomeRow & {overallRank:number|null,classPoints:number|null,
   * ineligible:boolean,cells:PointsDisplay[]}} StandingsRow
   * @typedef {{year:number,title:string,role:string,selectedClass:string,showBreak:boolean,
   * hasResults:boolean,emptyState:'no-results'|'unavailable'|'no-starts'|'no-points',
   * scoring:HomeScoring,classes:Array<{id:string,description:string}>,
   * columns:Array<{id:string,label:string,name:string,description:string,href:string,note:string}>,
   * rows:StandingsRow[],notes:Array<{text:string,links:Array<{label:string,url:string}>}>,
   * links:{calendar:string,crews:string},
   * controls:{roles:StandingsControl[],classes:StandingsControl[],points:StandingsControl[]}}} StandingsDisplay
   */
  function rsStarterMinimumNote(scoring, year) {
    if (year !== 2026 || !scoring.starterMinimum) return '';
    return scoring.starterMinimum.basis === 'user-reported-review' ? '' :
      '2026 RS event minimum: 15 starters as printed in SSR V1.';
  }
  function standingsHref(model, mode, role, cls, split) {
    var query = {};
    if (cls) query['class'] = cls;
    if (split) query.pts = 'split';
    return href(model.year, mode, '/standings' + (role === 'codriver' ? '/codrivers' : ''), query);
  }
  /** @returns {StandingsDisplay} */
  function standings(model, mode, role, query) {
    if (role !== 'driver' && role !== 'codriver') throw new Error('Unsupported standings role: ' + role);
    var nationalNotices = mode === 'nr' ? E.nrNationalEntryDiagnostics(model, model.nrNationalEntries) : [];
    var overview = home(model, mode), q = query || {}, display = {
      year: model.year, title: role === 'driver' ? 'Drivers' : 'Co-drivers', role: role,
      selectedClass: '', showBreak: q.pts === 'split', hasResults: overview.hasResults,
      emptyState: !overview.hasResults ? 'no-results' : !overview.scoring.available ? 'unavailable' : 'no-points',
      scoring: Object.assign({}, overview.scoring), classes: [], columns: [], rows: [], notes: [],
      links: Object.assign({}, overview.links), controls: { roles: [], classes: [], points: [] }
    };
    var homeRows = role === 'driver' ? overview.drivers : overview.codrivers;
    function note(text, links) { if (text) display.notes.push({ text: text, links: links || [] }); }
    function cell(value, missing, detail, description) {
      return { points: value ? value.pts : null, status: value ? value.status : missing,
        detail: value ? detail : '', description: value ? description : missing };
    }
    if (mode === 'nr') {
      if (!model.simpleScoring && model.rounds.some(function (round) { return !round.confirmed; })) display.scoring.reason +=
        ' Points are calculated here from the official classifications, not yet confirmed by MSA.';
      var used = {};
      model.rounds.forEach(function (round) { round.entries.forEach(function (entry) { used[entry.cls] = true; }); });
      display.classes = model.classes.filter(function (cls) { return !cls.classOnly || used[cls.id]; })
        .map(function (cls) { return { id: cls.id, description: cls.desc || '' }; });
      display.selectedClass = display.classes.some(function (cls) { return cls.id === q['class']; }) ? q['class'] : '';
      display.columns = model.rounds.map(function (round) {
        var event = model.events.filter(function (event) { return event.id === round.eventId; })[0];
        return { id: round.id, label: 'R' + round.n, name: event ? event.short || event.name : round.name || round.id,
          description: (event ? event.name : round.eventId || round.id) + (round.day ? ' · ' + round.day : ''),
          href: href(model.year, mode, '/round/' + encodeURIComponent(round.id)),
          note: model.nrPointsUnconfigured ? 'Championship points are not configured.' :
            model.simpleScoring ? 'Calculated using the configured points profile.' :
            round.confirmed ? '' : 'Calculated on this site from the official classification; not yet in the MSA standings.' };
      });
      var rawRows = role === 'driver' ? model.standings.drivers : model.standings.codrivers;
      if (overview.hasResults && !rawRows.length) display.emptyState = 'no-starts';
      display.rows = rawRows.filter(function (raw) { return !display.selectedClass || raw.cls === display.selectedClass; })
        .map(function (raw, index) {
          var row = Object.assign({}, homeRows.filter(function (row) { return row.id === raw.id; })[0]);
          row.rank = display.selectedClass && (!model.simpleScoring || raw.rank !== null) ? index + 1 : raw.rank;
          row.overallRank = raw.rank;
          row.nationalContext = nrNationalContext(nationalNotices, raw.id, role);
          row.ineligible = !raw.eligible;
          row.classPoints = model.simpleScoring ? E.parsePoints('0') : 0;
          row.cells = model.rounds.map(function (round) {
            var value = raw.rounds[round.id];
            if (value && model.simpleScoring) {
              if (value.c == null || row.classPoints === null) row.classPoints = null;
              else row.classPoints = E.addPoints(row.classPoints, E.parsePoints(value.c, { derived: true }));
            } else if (value) row.classPoints += value.c;
            return cell(value, 'No recorded championship start', value && (model.simpleScoring && value.pts == null ?
              'Points held' : value.status === 'DNF' ? 'DNF' : value.o + '+' + value.c),
              value && (model.simpleScoring && value.pts == null ? 'Points held; no award is configured for this result.' :
                value.status === 'DNF' ? 'DNF (started, 0 points)' +
                (value.msaOnly ? ' — start recorded by MSA; car not on the sheet' : '') :
                value.pos + ' overall (' + value.o + ') + ' + value.classPos + ' in ' + value.cls + ' (' + value.c + ') · car ' + value.car));
          });
          if (model.simpleScoring) row.classPoints = E.formatPoints(row.classPoints);
          return row;
        });
      note(model.nrPointsUnconfigured ? 'Championship points and standings are unavailable until a points profile is configured.' :
        model.simpleScoring ? 'Points use the configured overall and class scales. Unresolved awards and tied standings are held.' :
        'Provisional points; official eligibility and championship decisions follow current MSA/NRC publications.');
      var confirmation = model.simpleScoring ? null : nrConfirmation(model);
      if (confirmation) note(confirmation,
        (model.msa.url ? [{ label: model.msa.label || 'MSA standings', url: model.msa.url }] : [])
          .concat([{ label: 'Data notes', url: href(model.year, mode, '/about') }]));
    } else {
      var rs = model.rallyesport, scoring = rs.scoring, entryPolicy = E.rallyeSportEntryPolicy(rs);
      var tables = scoring.status === 'ready' ? scoring.standings : scoring.provisionalStandings;
      display.classes = (rs.simpleScoring && tables ? Object.keys(tables[role === 'driver' ? 'classDrivers' : 'classCodrivers']) : model.year > 2026 ? [] :
        entryPolicy && !(tables && (tables[role === 'driver' ? 'classDrivers' : 'classCodrivers'].RS0 || []).length) ? ['RS2', 'RS4'] : ['RS2', 'RS4', 'RS0'])
        .map(function (cls) { return { id: cls, description: '' }; });
      display.selectedClass = display.classes.some(function (cls) { return cls.id === q['class']; }) ? q['class'] : '';
      var overall = tables && tables[role === 'driver' ? 'overallDrivers' : 'overallCodrivers'] || [];
      var classTables = tables && tables[role === 'driver' ? 'classDrivers' : 'classCodrivers'] || {};
      var selected = display.selectedClass ? classTables[display.selectedClass] || [] : overall;
      display.columns = rs.events.filter(function (event) { return event.countsForChampionship !== false; })
        .map(function (event) {
          var result = rs.results.filter(function (result) { return result.eventId === event.id; })[0];
          if (!result) return null;
          var score = (scoring.results || []).filter(function (score) { return score.resultId === result.id; })[0];
          return { id: result.id, label: event.roundNumber == null ? event.name : 'R' + event.roundNumber,
            name: event.name, description: event.name,
            href: href(model.year, mode, '/rallyesport/' + encodeURIComponent(result.id) + '/classification'),
            note: score && score.status === 'ready' ? /^Provisional classification/.test(classification(result, 'rs')) ?
              'Provisional round points.' : '' : 'Points unavailable; excluded from cumulative totals.' };
        }).filter(Boolean);
      display.rows = selected.map(function (raw) {
        var known = homeRows.filter(function (row) { return row.id === raw.id; })[0];
        var appearances = known ? [] : rsAppearances(model, raw.id, true);
        var byRound = rsPersonRoundPoints(model, raw.id, role, display.selectedClass);
        var overallRow = overall.filter(function (row) { return row.id === raw.id; })[0];
        var starts = rsStartFacts(model, raw.id, role);
        var hasRound = appearances.some(function (item) { return item.championshipRound && item.role === role; });
        var row = Object.assign({}, known || {
          id: raw.id, name: raw.name, classes: [], bars: [],
          starts: hasRound ? starts.count : null, startsLowerBound: hasRound && starts.lowerBound,
          href: href(model.year, mode, '/person/' + encodeURIComponent(raw.id))
        });
        row.rank = raw.rank; row.points = raw.points;
        row.classes = !rs.simpleScoring && raw.rank == null ? ['RS0'] :
          (rs.simpleScoring ? Object.keys(classTables) : ['RS2', 'RS4']).filter(function (cls) {
          return (!display.selectedClass || display.selectedClass === cls) &&
            (classTables[cls] || []).some(function (person) { return person.id === raw.id && (rs.simpleScoring || person.rank != null); });
        });
        row.qualifier = rs.simpleScoring ? '' : raw.rank == null ? 'RS0 · Non-Scoring' : 'Eligible';
        row.ineligible = !rs.simpleScoring && raw.rank == null;
        row.nationalContext = [];
        row.overallRank = overallRow ? overallRow.rank : null;
        row.classPoints = raw.points;
        if (rs.simpleScoring) {
          var classTotal = E.parsePoints('0'), hasClassAward = false;
          Object.keys(byRound).forEach(function (id) {
            hasClassAward = true;
            if (byRound[id].c == null || classTotal === null) classTotal = null;
            else classTotal = E.addPoints(classTotal, E.parsePoints(byRound[id].c, { derived: true }));
          });
          row.classPoints = hasClassAward ? E.formatPoints(classTotal) : null;
        }
        row.cells = display.columns.map(function (column) {
          var value = byRound[column.id];
          var detail = value ? (rs.simpleScoring && value.pts == null ? 'Points held · ' : value.status === 'DNF' ? 'DNF · ' : '') +
            (rs.simpleScoring && value.o != null ? 'Overall ' + value.o + ' · ' : '') +
            Object.keys(value.classes).map(function (cls) { return cls + ' ' + value.classes[cls]; }).join(' · ') : '';
          return cell(value, 'Unavailable / no scored result', detail, value && value.status + ' · ' + detail);
        });
        return row;
      });
      if (rs.simpleScoring) note('Points use the configured overall and class scales. Unresolved awards and tied standings are held.');
      else if (model.year <= 2026) note('Overall totals reuse class points; no separate overall points are added. Each round shows its scoring class in the points breakdown. Equal totals share a displayed position; consult the official standings for any championship tie-break.');
      if (display.selectedClass) note('This view uses independent published class ranks and class totals. Overall pos retains the published overall rank.');
      if (!rs.simpleScoring && model.year <= 2026 && !entryPolicy) note('RS0 · Non-Scoring · No championship points or rank.');
      note(rsStarterMinimumNote(scoring, model.year));
      if (scoring.provisionalStandings && scoring.status !== 'ready') note('Provisional cumulative points: ready events only; blocked events are excluded, not scored as zero.');
      (scoring.excludedProvisionalEvents || []).forEach(function (excluded) {
        var event = rs.events.filter(function (event) { return event.id === excluded.eventId; })[0];
        note('Not scored: ' + (event ? event.name : excluded.eventId) + ' — ' + excluded.reason);
      });
    }
    var selectedClass = display.classes.filter(function (cls) { return cls.id === display.selectedClass; })[0];
    if (selectedClass) note(selectedClass.description);
    if (display.rows.some(function (row) { return row.ineligible; }))
      display.ineligibleNote = mode === 'nr' ? '* Fewer than five recorded starts.' :
        '* RS0 · Non-Scoring; no championship points or rank.';
    ['driver', 'codriver'].forEach(function (other) {
      display.controls.roles.push({ label: other === 'driver' ? 'Drivers' : 'Co-drivers', selected: role === other,
        href: standingsHref(model, mode, other, display.selectedClass, display.showBreak) });
    });
    [{ id: '' }].concat(display.classes).forEach(function (cls) {
      display.controls.classes.push({ label: cls.id || 'All classes', selected: display.selectedClass === cls.id,
        href: standingsHref(model, mode, role, cls.id, display.showBreak) });
    });
    [false, true].forEach(function (split) {
      display.controls.points.push({ label: split ? 'Points breakdown' : 'Points', selected: display.showBreak === split,
        href: standingsHref(model, mode, role, display.selectedClass, split) });
    });
    return display;
  }
  var RESULT_METRICS = [
    { id: 'pos', label: 'Position', kind: 'rank', final: true, help: 'Position within this competition after each stage (stage times only). “Final” marks the displayed classification endpoint, including penalties; it does not confirm that the source document is final.' },
    { id: 'gap', label: 'Gap to leader', kind: 'time', final: true, help: 'Cumulative time behind this competition’s leader after each stage. “Final” uses official totals, including penalties.' },
    { id: 'cpos', label: 'Class position', kind: 'rank', final: true, help: 'Position within each crew’s classification class after each stage. “Final” is the official class order.' },
    { id: 'cgap', label: 'Class gap', kind: 'time', final: true, help: 'Cumulative time behind the leader of the same classification class after each stage.' },
    { id: 'loss', label: 'Time lost', kind: 'time', final: false, help: 'Time lost to the fastest time in this competition on each stage (official stage times).' },
    { id: 'spos', label: 'Stage result', kind: 'rank', final: false, help: 'Official stage position printed on the classification; missing positions are not inferred from times.' }
  ];
  function orderedResultEntries(entries) {
    return entries.filter(function (entry) { return entry.status === 'classified'; })
      .sort(function (a, b) { return a.pos - b.pos; }).concat(
        entries.filter(function (entry) { return entry.status !== 'classified'; }).sort(function (a, b) {
          if (a.status !== b.status) return a.status === 'DNF' ? -1 : 1;
          return (b.stagesCompleted || 0) - (a.stagesCompleted || 0);
        }));
  }
  function resultClass(model, result, entry) {
    return model.year <= 2026 && E.rallyeSportLaunchRS0(entry) ? 'RS0' :
      (model.year > 2026 || model.rallyesport.simpleScoring) && entry.scoredClass ? entry.scoredClass :
      (result.classMappings || {})[E.normClass(entry['class'])] || entry['class'];
  }
  function launchEligibility(entry, year) {
    return year <= 2026 && E.rallyeSportLaunchRS0(entry) ?
      { status: 'launch-only', scoringClass: 'RS0', reason: 'Launch-only user classification; no championship points or rank.' } : null;
  }
  /**
   * Normalized graph data, not a synthetic NR round. Progressions retain the engine's
   * own source axes/positions. Precision is explicit for both competitions.
   * @typedef {{car:string,driver:string,codriver:string,driverId:string,codriverId:string,
   * driverHref:string|null,codriverHref:string|null,status:string,pos:number|null,
   * classPos:number|null,cls:string,printedClass:string,vehicle:string,
   * times:Array<number|null>,stagePos:Array<number|null>,total:number|null,pen:number|null,
   * totalText:string,penaltyText:string,seriesKey:string,scoringNote:string}} ResultGraphEntry
   * @typedef {{cum:Array<number|null>,pos:Array<number|null>,cpos:Array<number|null>,
   * gap:Array<number|null>,cgap:Array<number|null>,delta:Array<number|null>}} ResultProgression
   * @typedef {{id:string,name:string,timePrecision:number,stages:string[],labels:string[],
   * entries:ResultGraphEntry[],progression:Object<string,ResultProgression>,
   * classes:string[],metrics:Array<{id:string,label:string,kind:string,final:boolean,help:string}>}} ResultGraph
   */
  function resultGraph(model, mode, id) {
    if (mode !== 'nr' && mode !== 'rs') throw new Error('Unsupported result competition: ' + mode);
    var raw = (mode === 'nr' ? model.rounds : model.rallyesport.results).filter(function (row) { return row.id === id; })[0];
    if (!raw) return null;
    var events = mode === 'nr' ? model.events : model.rallyesport.events;
    var event = events.filter(function (event) { return event.id === raw.eventId; })[0] || { name: raw.eventId };
    var graph = { id: raw.id, name: event.name, timePrecision: 1, stages: [], labels: [],
      entries: [], progression: {}, classes: [], metrics: RESULT_METRICS.map(function (metric) {
        return raw.currentFinalityConfirmed && metric.id === 'pos' ?
          Object.assign({}, metric, { help: 'Position within this competition after each stage (stage times only). “Final” marks the displayed classification endpoint, including penalties; it does not confirm that the source document is final.' }) : metric;
      }) };
    if (mode === 'rs' && raw.timingCalculation) graph.calculatedFromTiming = true;
    if (mode === 'nr') {
      graph.stages = raw.stages.slice(); graph.labels = raw.labels.slice(); graph.progression = raw.progression;
      graph.entries = raw.entries.map(function (entry) {
        return Object.assign({}, entry, { seriesKey: entry.car, printedClass: entry.printedClass,
          driverHref: entry.driverId ? href(model.year, mode, '/person/' + encodeURIComponent(entry.driverId)) : null,
          codriverHref: entry.codriverId ? href(model.year, mode, '/person/' + encodeURIComponent(entry.codriverId)) : null,
          totalText: entry.total == null ? '—' : E.fmtTime(entry.total, true),
          penaltyText: entry.pen == null ? '—' : E.fmtTime(entry.pen), scoringNote: '' });
      });
    } else {
      var score = (model.rallyesport.scoring.results || []).filter(function (row) { return row.resultId === id; })[0], byCar = {};
      (score && score.entries || []).forEach(function (row) { byCar[row.car] = row; });
      graph.stages = raw.stages.map(function (stage) { return stage.label || stage.id; });
      graph.labels = graph.stages.concat(['Final']);
      graph.entries = raw.entries.map(function (entry) {
        var points = byCar[String(entry.car)] || {}, driver = points.driverEligibility || launchEligibility(entry, model.year);
        var codriver = points.codriverEligibility || (entry.codriver ? launchEligibility(entry, model.year) : null);
        var classPosition = rsClassPosition(raw, entry);
        return { car: String(entry.car), status: entry.status, pos: entry.pos, classPos: classPosition.value,
          classPosCalculated: classPosition.calculated,
          driver: entry.driver, codriver: entry.codriver, driverId: entry.driverId, codriverId: entry.codriverId,
          vehicle: rsVehicle(model, raw, entry), cls: resultClass(model, raw, entry), printedClass: entry['class'],
          seriesKey: 'RS:' + raw.id + ':' + entry.car,
          driverHref: entry.driverKnown ? href(model.year, mode, '/person/' + encodeURIComponent(entry.driverId)) : null,
          codriverHref: entry.codriverKnown ? href(model.year, mode, '/person/' + encodeURIComponent(entry.codriverId)) : null,
          driverEligibility: driver ? { status: driver.status, scoringClass: driver.scoringClass } : null,
          codriverEligibility: codriver ? { status: codriver.status, scoringClass: codriver.scoringClass } : null,
          scoringNote: [['Driver', driver], ['Co-driver', codriver]].filter(function (row) { return row[1] && row[1].status !== 'eligible'; })
            .map(function (row) { return row[0] + ' championship scoring: RS0 · Non-Scoring*'; }).join('; '),
          times: raw.stages.map(function (stage, i) { return E.parseRallyeSportTime((entry.times || [])[i]); }),
          stagePos: raw.stages.map(function (stage, i) { return (entry.stagePos || [])[i] == null ? null : entry.stagePos[i]; }),
          totalText: entry.total || '—', penaltyText: entry.penalty || '—',
          total: E.parseRallyeSportTime(entry.total), pen: E.parseRallyeSportTime(entry.penalty) };
      });
      var source = Object.assign({}, raw, { stages: raw.stages.map(function (stage) {
        return Object.assign({}, stage, { nrStage: stage.id });
      }) });
      RESULT_METRICS.forEach(function (metric) {
        E.buildRallyeSportGraph(source, raw.stages.map(function (stage) { return stage.id; }), metric.id).forEach(function (series) {
          var car = String(series.entry.car);
          if (!graph.progression[car]) graph.progression[car] = { cum: series.cumulative };
          graph.progression[car][metric.id === 'loss' ? 'delta' : metric.id] = series.values;
          graph.timePrecision = Math.max(graph.timePrecision, series.timePrecision);
        });
      });
    }
    graph.classes = mode === 'nr' ? model.classes.map(function (cls) { return cls.id; }).filter(function (cls) {
      return graph.entries.some(function (entry) { return entry.cls === cls; });
    }) : Array.from(new Set(graph.entries.map(function (entry) { return entry.cls; })));
    return graph;
  }
  function resultTime(seconds, precision, hours) {
    if (seconds == null || !Number.isFinite(seconds)) return '—';
    if (precision === 1) return E.fmtTime(seconds, hours);
    var negative = seconds < 0, value = Math.abs(seconds), h = Math.floor(value / 3600);
    value -= h * 3600;
    var m = Math.floor(value / 60), s = Number((value - m * 60).toFixed(precision));
    if (s >= 60) { m++; s = 0; }
    if (m >= 60) { h++; m = 0; }
    return (negative ? '−' : '') + (hours || h ? h + ':' + String(m).padStart(2, '0') + ':' : m + ':') +
      s.toFixed(precision).padStart(precision + 3, '0');
  }
  function resultPerson(entry, role, identity) {
    return { id: identity[role + 'Known'] && !identity[role + 'Ambiguous'] ? entry[role + 'Id'] || null : null,
      name: entry[role] || '—', href: entry[role + 'Href'] || null };
  }
  function rsClassPosition(result, entry) {
    var review = result.classOrder, row = review && review.status === 'ready' &&
      review.entries.filter(function (candidate) { return candidate.car === entry.car; })[0];
    return { value: row ? row.classPos : entry.classPos, calculated: !!row && row.kind === 'calculated' };
  }
  /**
   * ResultDisplay owns only public source/award/navigation facts; all HTML belongs
   * to shared components. Empty dates/times/awards stay explicitly unavailable.
   * @typedef {{name:string,href:string|null}} ResultPerson
   * @typedef {{role:string,points:number|null,detail:string,detailHelp:string}} ResultRolePoints
   * @typedef {{car:string,pos:number|null,status:string,driver:ResultPerson,codriver:ResultPerson,
   * cls:string,printedClass:string,classNote:string,classPos:number|null,vehicle:string,
   * stages:number|null,penalty:string,total:string,gap:string,previousGap:string,
   * credit:string,notes:string[],points:ResultRolePoints[]}} ResultRow
   * @typedef {{label:string,href:string,selected:boolean}} ResultNavigation
   * @typedef {{complete:boolean,source:{title:string,date:string,url:string},
   * entries:Array<{car:string,driverId:string,codriverId:string,driver:string,codriver:string,
   * enteredClass:string,vehicle:string}>}} ReceivedEntries
   * @typedef {{year:number,id:string,tab:string,name:string,published:boolean,scope:string,
   * date:string,dateSource:string,dateIso:string,day:string,venue:string,surface:string,venueSource:string,surfaceSource:string,
   * stages:string[],state:string,currentFinalityConfirmed:boolean,roundCount:number,sourceTitle:string,sourceStatus:string,
   * pointsLabel:string,pointsStatus:string,scoringBasis:string,scoringReason:string,
   * graph:ResultGraph|null,rows:ResultRow[],receivedEntries:ReceivedEntries|null|undefined,qualification:string,notes:string[],
   * navigation:ResultNavigation[],previous:string|null,next:string|null,
   * sourceLinks:EventLink[],eventLinks:EventLink[],related:Array<{label:string,links:EventLink[]}>,
   * tabs:Array<{id:string,label:string,href:string,selected:boolean}>}} ResultDisplay
   */
  function eventResult(model, eventId, tab, query) {
    var event = model.rallyesport.events.filter(function (row) { return row.id === eventId; })[0];
    if (!event) return null;
    var raw = model.rallyesport.results.filter(function (row) { return row.eventId === eventId; })[0];
    return result(model, 'rs', raw ? raw.id : null, tab, query, eventId);
  }
  function result(model, mode, id, tab, query, routeEventId) {
    if (mode !== 'nr' && mode !== 'rs') throw new Error('Unsupported result competition: ' + mode);
    var nationalNotices = mode === 'nr' ? E.nrNationalEntryDiagnostics(model, model.nrNationalEntries) : [];
    var q = query || {}, active = ['graph', 'classification', 'stages'].indexOf(tab) >= 0 ? tab : 'graph';
    var graph = resultGraph(model, mode, id);
    var raw = (mode === 'nr' ? model.rounds : model.rallyesport.results).filter(function (row) { return row.id === id; })[0];
    var meta = mode === 'nr' ? model.calendar.filter(function (row) { return row.id === id; })[0] : null;
    if (!raw && !meta && !routeEventId) return null;
    var eventId = routeEventId || (raw ? raw.eventId : meta.eventId);
    var event = (mode === 'nr' ? model.events : model.rallyesport.events).filter(function (row) { return row.id === eventId; })[0] ||
      { id: eventId, name: eventId, links: {} };
    var dates = mode === 'nr' ? { text: dateIso((raw || meta).date), source: 'event' } : rsEventDate(model, event);
    var score = mode === 'rs' && (model.rallyesport.scoring.results || []).filter(function (row) { return row.resultId === id; })[0];
    var ready = mode === 'nr' ? !!raw && !model.nrPointsUnconfigured :
      !!score && score.status === 'ready' && event.countsForChampionship !== false;
    var path = mode === 'nr' ? '/round/' : '/rallyesport/';
    function url(resultId, view, keep) {
      var params = {};
      if (keep && q.cars != null) params.cars = q.cars;
      if (keep && q.m != null) params.m = q.m;
      return href(model.year, mode, routeEventId ?
        '/rallyesport-event/' + encodeURIComponent(routeEventId) + '/' + view :
        path + encodeURIComponent(resultId) + '/' + view, params).replace(/%2C/gi, ',');
    }
    var sourceRows = mode === 'nr' ? model.rounds : model.rallyesport.results.slice().sort(function (a, b) {
      return model.rallyesport.events.findIndex(function (event) { return event.id === a.eventId; }) -
        model.rallyesport.events.findIndex(function (event) { return event.id === b.eventId; });
    });
    var index = sourceRows.findIndex(function (row) { return row.id === id; });
    var calendarEvent = calendar(model, mode).events.filter(function (row) { return row.id === eventId; })[0];
    var location = mode === 'rs' ? rsEventLocation(model, event) : {
      venue: event.venue || '', surface: event.surface || '', venueSource: 'event', surfaceSource: 'event'
    };
    var championshipStatus = '';
    if (mode === 'nr') {
      var nrRound = raw || meta;
      if (nrRound && nrRound.n != null) championshipStatus = 'Round ' + nrRound.n;
    } else if (typeof event.countsForChampionship === 'boolean') {
      championshipStatus = event.countsForChampionship === false ? 'Non-scoring event · not a championship round' :
        event.roundNumber == null ? 'Championship event' : 'Round ' + event.roundNumber;
    }
    var display = { year: model.year, mode: mode, id: id || routeEventId, tab: active, name: event.name, published: !!raw,
      championshipStatus: championshipStatus,
      scope: mode === 'nr' ? 'Round ' + (raw || meta).n : rsChampionshipStatus(model, event) === null ?
        'Championship status unavailable' : event.countsForChampionship === false ? 'Non-scoring event' :
        event.roundNumber == null ? 'Championship round' : 'Round ' + event.roundNumber,
      date: dates.text, dateSource: dates.source, dateIso: mode === 'nr' ? dateIso((raw || meta).date) : dates.iso,
      day: mode === 'nr' ? (raw || meta).day || '' : '', venue: location.venue, surface: location.surface,
      currentFinalityConfirmed: !!(raw && raw.currentFinalityConfirmed),
      venueSource: location.venueSource, surfaceSource: location.surfaceSource,
      stages: graph ? graph.stages.slice() : [], state: classification(raw, mode),
      roundCount: mode === 'nr' ? model.calendar.length :
        model.rallyesport.events.some(function (event) { return rsChampionshipStatus(model, event) === null; }) ? null :
          model.rallyesport.events.filter(function (event) { return rsChampionshipStatus(model, event) === true; }).length,
      pointsStatus: event.countsForChampionship === false ? 'not-scoring' :
        mode === 'nr' && ready && raw && raw.confirmed ? 'confirmed' : ready ? 'calculated' : 'unavailable',
      sourceTitle: raw && raw.title || '', sourceStatus: raw && raw.status || '',
      pointsLabel: event.countsForChampionship === false ? 'Non-scoring event' : mode === 'nr' ?
        ready ? raw.confirmed ? 'MSA comparison recorded' : 'Points calculated' : 'Points unavailable' : ready ? 'Points available' : 'Points unavailable',
      scoringBasis: event.countsForChampionship === false ?
        'Non-scoring event: retained for event statistics, results and graphs; excluded from championship totals and round counts.' :
        mode === 'nr' ? model.nrPointsUnconfigured ? 'Championship points are unavailable until a points profile is configured.' :
          'Points are shown for each recorded role.' : model.rallyesport.simpleScoring ?
        'Points use the configured overall and class scales.' : model.year > 2026 ?
        'Championship points are unavailable for this season.' :
        'Driver and co-driver points are shown separately.',
      scoringReason: event.countsForChampionship === false ? '' : mode === 'rs' ?
        score && score.reason || overviewReason() :
        model.nrPointsUnconfigured ? 'Championship points are unavailable until a points profile is configured.' :
        model.simpleScoring ? 'Points use the configured overall and class scales.' :
        raw && !raw.confirmed ? 'Points calculated on this site; not yet confirmed by MSA.' : '',
      graph: graph, rows: [], awards: [], notes: [], participation: null, qualification: '',
      eventLinks: calendarEvent ? calendarEvent.links : [], related: calendarEvent ? calendarEvent.related : [],
      sourceLinks: [], navigation: sourceRows.map(function (row) {
        var parent = (mode === 'nr' ? model.events : model.rallyesport.events).filter(function (event) { return event.id === row.eventId; })[0];
        return { label: mode === 'nr' ? 'R' + row.n + ' ' + (parent ? parent.short || parent.name : row.eventId) :
          parent ? parent.name : row.title || row.id, href: url(row.id, active, false), selected: row.id === id };
      }), previous: index > 0 ? url(sourceRows[index - 1].id, active, false) : null,
      next: index >= 0 && index < sourceRows.length - 1 ? url(sourceRows[index + 1].id, active, false) : null,
      links: { rounds: href(model.year, mode, '/rounds'), crews: href(model.year, mode, '/crews'), info: href(model.year, mode, '/info') },
      tabs: ['graph', 'classification', 'stages'].map(function (view) {
        return { id: view, label: view === 'graph' ? 'Stage graph' : view === 'classification' ? 'Classification' : 'Stage times',
          href: url(id, view, true), selected: view === active };
      }) };
    function overviewReason() {
      var scoring = model.rallyesport.scoring;
      return model.year > 2026 && scoring.status === 'unconfigured' ?
        'No supported RS scoring rules are configured for this season.' :
        scoring.reason || 'No championship scoring review is published for this event.';
    }
    if (mode === 'rs') {
      var list = (model.rallyesport.entryLists || []).filter(function (row) { return row.eventId === eventId; })[0];
      display.receivedEntries = list || null;
      function eventUrl(event, view) {
        var published = !routeEventId && model.rallyesport.results.filter(function (row) { return row.eventId === event.id; })[0];
        return href(model.year, 'rs', (published ? '/rallyesport/' + encodeURIComponent(published.id) :
          '/rallyesport-event/' + encodeURIComponent(event.id)) + '/' + view);
      }
      var eventIndex = model.rallyesport.events.findIndex(function (row) { return row.id === eventId; });
      display.navigation = model.rallyesport.events.map(function (row) {
        return { label: row.name, href: eventUrl(row, active), selected: row.id === eventId };
      });
      display.previous = eventIndex > 0 ? eventUrl(model.rallyesport.events[eventIndex - 1], active) : null;
      display.next = eventIndex < model.rallyesport.events.length - 1 ? eventUrl(model.rallyesport.events[eventIndex + 1], active) : null;
      if (!raw) {
        display.state = 'Pre-event entries';
        display.pointsLabel = 'No result points';
        display.scoringBasis = 'Entries do not establish starts, results, eligibility or championship points.';
        display.scoringReason = '';
      }
    }
    if (!raw) return display;
    if (raw.timingCalculation) display.calculatedFromTiming = true;
    if (mode === 'rs' && ready && /^Provisional classification/.test(display.state)) display.pointsLabel = 'Provisional points';
    var source = raw.source || {};
    if (source.url || mode === 'nr' && event.links && event.links.results)
      display.sourceLinks.push({ label: raw.timingCalculation ? 'Marshals timing source' : 'Official source classification', url: source.url || event.links.results });
    if (source.pdf) display.sourceLinks.push({ label: 'Copy of the PDF', url: source.pdf });
    display.notes = (raw.notes || []).map(function (note) { return publicSourceNote(note, mode, raw); }).filter(Boolean);
    if (source.file) display.notes.unshift('Source: ' + source.file);
    if (source.manualEntry === true) display.notes.unshift(source.file || source.url || source.description ?
      'Classification entered manually.' : 'Classification entered manually; no source reference supplied.');
    if (event.countsForChampionship === false) display.notes.push('Non-scoring event: retained for event statistics, results and graphs; excluded from championship totals and round counts.');
    if (mode === 'rs') {
      var mapped = Array.from(new Set(Object.keys(raw.classMappings || {}).map(function (key) { return raw.classMappings[key]; })));
      if (mapped.length) display.notes.push('Displayed classes: ' + mapped.join(', ') + '. Event-specific source class mapping applied; printed categories remain in the official source.');
      if (raw.entries.some(E.rallyeSportLaunchRS0))
        display.notes.push('Printed TEST category/status remains source evidence, not a supported championship class or status. No timing or source row was removed.');
      display.notes.push(raw.timingCalculation ?
        'Totals and event/class positions are calculated from stage times plus penalties. Original timing is retained and checked against marshals Final Time; corrected values are recalculated. Official confirmation is separate.' :
        source.manualEntry === true ? 'Manually entered finish order and timing are retained. Missing times stay missing; final positions are not inferred from stage sums.' :
        'Source records, finish order and timing are preserved. Missing times stay missing; final positions are not inferred from stage sums.');
      display.notes.push(raw.timingCalculation ?
        'Calculated event class positions are separate from championship class-role ranks.' :
        'Printed class positions are source facts, not championship class-role ranks. ' +
          (model.year > 2026 && !ready ? 'Championship scoring is unavailable.' :
            'The separate scoring order shows role-specific positions.'));
      var minimum = rsStarterMinimumNote(model.rallyesport.scoring, model.year);
      if (minimum) display.notes.push(minimum);
      if (model.year <= 2026 && !E.rallyeSportEntryPolicy(model.rallyesport)) display.notes.push('RS0 · Non-Scoring · No championship points or rank.');
    }
    var byCar = {};
    (score && score.entries || []).forEach(function (row) { byCar[row.car] = row; });
    var entries = mode === 'nr' || raw.timingCalculation ? orderedResultEntries(graph.entries) : graph.entries;
    var first = entries.filter(function (entry) { return entry.status === 'classified' && entry.pos === 1 && entry.total != null; })[0], previous = null;
    display.rows = entries.map(function (entry) {
      var original = raw.entries.filter(function (row) { return String(row.car) === entry.car; })[0], points = byCar[entry.car] || {};
      var row = { car: entry.car, pos: entry.pos, status: entry.status, driver: resultPerson(entry, 'driver', original),
        codriver: resultPerson(entry, 'codriver', original), cls: entry.cls, printedClass: entry.printedClass,
        classNote: (mode === 'nr' || entry.classPosCalculated ||
          (model.year > 2026 || model.rallyesport.simpleScoring) && original.scoredClass) &&
          entry.printedClass !== entry.cls ? 'sheet: ' + entry.printedClass : '',
        classPos: entry.classPos, classPosCalculated: !!entry.classPosCalculated,
        classPosClass: (entry.classPosCalculated || mode === 'rs' &&
          (model.year > 2026 || model.rallyesport.simpleScoring) && original.scoredClass) &&
          entry.classPos != null && E.normClass(entry.printedClass) !== E.normClass(entry.cls) ? entry.printedClass : '',
        vehicle: entry.vehicle || '', stages: entry.stagesCompleted == null ? null : entry.stagesCompleted,
        penalty: mode === 'nr' ? entry.pen == null ? '—' : E.fmtTime(entry.pen) : original.penalty || '—',
        total: mode === 'nr' ? entry.status === 'classified' ? entry.total == null ? '—' : E.fmtTime(entry.total, true) : entry.status : original.total || '—',
        gap: '—', previousGap: '—', credit: '',
        notes: (original.notes || []).map(function (note) { return publicSourceNote(note, mode, raw, original); }).filter(Boolean), points: [] };
      if (mode === 'rs') {
        row.stages = recordedStageTimeCount(entry.times);
        row.linkedNrStages = linkedNrStageCount(model, event, raw, original);
      }
      if (mode === 'nr') {
        ['driver', 'codriver'].forEach(function (role) {
          var printedId = entry[role + 'Id'];
          var isCredited = printedId && (role === 'driver' ? printedId === entry.champDriverId :
            !entry.noCreditCodriver && printedId === entry.champCodriverId);
          row[role].nationalContext = isCredited ? nrNationalContext(nationalNotices, printedId, role, raw.id, entry.car) : [];
        });
      }
      if (entry.status === 'classified' && entry.total != null) {
        if (first && entry !== first) row.gap = '+' + resultTime(Number((entry.total - first.total).toFixed(graph.timePrecision)), graph.timePrecision);
        if (previous && previous.total != null) row.previousGap = '+' + resultTime(Number((entry.total - previous.total).toFixed(graph.timePrecision)), graph.timePrecision);
      }
      if (entry.status === 'classified') previous = entry;
      if (mode === 'nr' && (entry.champDriver !== entry.driver || entry.champCodriver !== entry.codriver || entry.noCreditCodriver))
        row.credit = 'Points credited to ' + entry.champDriver + (entry.noCreditCodriver ? ' (no co-driver start counted)' : ' / ' + entry.champCodriver);
      ['driver', 'codriver'].forEach(function (role) {
        var info = mode === 'rs' ? points[role + 'Eligibility'] || (entry[role] ? launchEligibility(original, model.year) : null) : null;
        var credited = mode === 'nr' ? entry[role === 'driver' ? 'champDriver' : 'champCodriver'] &&
          !(role === 'codriver' && entry.noCreditCodriver) : entry[role];
        var amount = !ready || !credited ? null :
          mode === 'nr' ? entry.points ? entry.points.total : null : points[role + 'Points'] == null ? null : points[role + 'Points'];
        var detail = mode === 'nr' ? !credited ? 'No championship credit' :
          model.simpleScoring && entry.points && entry.points.reason ? entry.points.reason :
          entry.points ? entry.points.overall + '+' + entry.points.cls :
          entry.status === 'DNS' ? 'DNS · no championship award' : '' :
          info ? model.rallyesport.simpleScoring ? info.reason ||
            info.scoringClass + ' · ' + points[role + 'OverallPoints'] + '+' + points[role + 'ClassPoints'] :
            info.status === 'eligible' ? info.scoringClass : 'RS0 · Non-Scoring' : 'Scoring status unavailable';
        var detailHelp = info && info.status !== 'eligible' ?
          'No championship points or rank.' : '';
        row.points.push({ role: role, points: amount, detail: detail, detailHelp: detailHelp });
        if (detailHelp) display.qualification = 'RS0 · Non-Scoring* — No championship points or rank.';
        if (credited && entry.status !== 'DNS' && (mode === 'nr' && entry.points ||
          mode === 'rs' && ready && info)) {
          display.awards.push({ name: mode === 'nr' ? entry[role === 'driver' ? 'champDriver' : 'champCodriver'] : entry[role],
            href: mode === 'nr' ? href(model.year, mode, '/person/' + encodeURIComponent(entry[role === 'driver' ? 'champDriverId' : 'champCodriverId'])) :
              entry[role + 'Href'], role: role, car: entry.car,
            officialPosition: entry.pos,
            rank: mode === 'nr' ? entry.status === 'classified' ? entry.classPos : null : info.status === 'eligible' ? info.scoringPosition : null,
            status: mode === 'nr' ? 'eligible' : info.status,
            cls: mode === 'nr' ? entry.cls : info.scoringClass, detail: detail, points: amount });
        }
      });
      if (mode === 'rs') display.awards.sort(function (a, b) {
        var aRanked = a.status === 'eligible' && a.rank != null, bRanked = b.status === 'eligible' && b.rank != null;
        if (aRanked !== bRanked) return aRanked ? -1 : 1;
        if (aRanked && a.cls !== b.cls) return a.cls < b.cls ? -1 : 1;
        if (aRanked && a.rank !== b.rank) return a.rank - b.rank;
        if ((a.status === 'eligible') !== (b.status === 'eligible')) return a.status === 'eligible' ? -1 : 1;
        return a.name.localeCompare(b.name) || a.role.localeCompare(b.role);
      });
      return row;
    });
    if (mode === 'nr') {
      display.notes.push('Class positions and points use the scored class. Printed class differences and credited identities are shown separately.');
      (raw.extraStarts || []).forEach(function (entry) { if (entry.note) display.notes.push('Also recorded: ' + entry.note); });
      display.rows.forEach(function (row) { row.notes.forEach(function (note) { display.notes.push('Car ' + row.car + ': ' + note); }); });
      if (raw.entryParticipation) display.participation = {
        complete: raw.entryParticipation.complete, source: raw.entryParticipation.source,
        entries: raw.entryParticipation.entries.map(function (entry) {
          return { car: entry.car, driver: entry.driver, codriver: entry.codriver, cls: entry['class'],
            recordedStart: entry.recordedStart, recordedDNS: entry.recordedDNS, status: entry.status,
            driverHref: href(model.year, mode, '/person/' + encodeURIComponent(entry.driverId)),
            codriverHref: href(model.year, mode, '/person/' + encodeURIComponent(entry.codriverId)) };
        })
      };
    }
    return display;
  }
  function scoringText(info) {
    return !info ? 'Scoring status unavailable' : info.status === 'eligible' ?
      info.scoringClass : 'RS0 · Non-Scoring*';
  }
  function nrConfirmation(model) {
    var confirmed = model.rounds.filter(function (round) { return round.confirmed; }).map(function (round) { return 'R' + round.n; });
    return confirmed.length && model.msa ? confirmed.join(', ') + ' points checked against ' +
      (model.msa.label || 'MSA standings') + (model.msa.generated ? ' (' + model.msa.generated + ')' : '') +
      '. For official results and points, consult NRC South Africa and Motorsport South Africa.' : '';
  }
  function roleName(role) { return role === 'driver' ? 'Driver' : 'Co-driver'; }
  var ROLE_NOTE = 'Scoring labels describe championship points only. Source classification and timing remain unchanged.';
  /**
   * Directory/profile facts are role records, not interchangeable entry/start counts.
   * Null is unavailable. Unresolved RS source names have no invented profile URL.
   * @typedef {{id:string,name:string,href:string|null,roles:string[],classes:string[],
   * status:string,driver:Object|null,codriver:Object|null,starts:Array<number|null>,startsLowerBound:boolean[],
   * startsCount:number|null,startsCountLowerBound:boolean,events:number,championshipEvents:number,entered:number|null,cars:string[],
   * apps:Object[],entries:Object[]}} DirectoryRow
   */
  function directoryStarts(model, mode, id) {
    if (!id) return { count: null, lowerBound: false };
    if (mode === 'rs') {
      var facts = rsStartFacts(model, id);
      return { count: facts.count, lowerBound: facts.lowerBound };
    }
    var started = Object.create(null), uncertain = Object.create(null);
    var person = (model.people || []).filter(function (row) { return row.id === id; })[0];
    (person && person.apps || []).forEach(function (app) {
      if (app.status === 'classified' || app.status === 'DNF') started[app.r] = true;
      else if (app.status !== 'DNS') uncertain[app.r] = true;
    });
    if (Object.keys(uncertain).some(function (roundId) { return !started[roundId]; }))
      return { count: null, lowerBound: false };
    var count = Object.keys(started).length;
    return { count: count || null, lowerBound: false };
  }
  function directory(model, mode, profiles) {
    if (mode !== 'nr' && mode !== 'rs') throw new Error('Unsupported directory competition: ' + mode);
    var nationalNotices = mode === 'nr' ? E.nrNationalEntryDiagnostics(model, model.nrNationalEntries) : [];
    var people = {}, sourceIneligible = Object.create(null), tables = mode === 'nr' ? model.standings :
      model.rallyesport.scoring.status === 'ready' ? model.rallyesport.scoring.standings : model.rallyesport.scoring.provisionalStandings;
    function person(key, id, name) {
      return people[key] || (people[key] = { id: id, name: profiles && profiles[id] ? profiles[id].name : name,
        href: id ? href(model.year, mode, '/person/' + encodeURIComponent(id)) : null,
        roles: [], classes: [], status: '', driver: null, codriver: null, starts: [null, null], startsLowerBound: [false, false],
        events: 0, championshipEvents: 0, entered: null, cars: [], apps: [], entries: [] });
    }
    if (mode === 'nr') model.people.forEach(function (raw) {
      var row = person(raw.id, raw.id, raw.name);
      row.entries = raw.entries.map(function (entry) {
        var parent = model.events.filter(function (event) { return event.id === entry.eventId; })[0];
        return { event: parent ? parent.short || parent.name : entry.eventId, eventId: entry.eventId,
          rounds: entry.roundIds.slice(), car: entry.car, cls: entry.cls, partner: entry.partner, role: entry.role,
          status: entry.status, recordedStart: entry.recordedStart,
          source: entry.source && entry.source.url || '' };
      });
      raw.apps.forEach(function (app) {
        var round = model.rounds.filter(function (round) { return round.id === app.r; })[0];
        if (!round) return;
        var event = model.events.filter(function (event) { return event.id === round.eventId; })[0];
        var entry = round.entries.filter(function (entry) { return entry.car === app.car; })[0];
        var partnerId = entry && (entry.driver === app.partner ? entry.driverId :
          entry.codriver === app.partner ? entry.codriverId : null);
        row.apps.push({ eventId: round.eventId, event: event ? event.short || event.name : round.eventId,
          round: 'R' + round.n, roundId: round.id, day: round.day, order: model.rounds.indexOf(round), championship: true, car: app.car,
          role: (app.role || app.credited) === 'co-driver' ? 'codriver' : 'driver',
          creditedRole: app.credited ? app.credited === 'co-driver' ? 'codriver' : 'driver' : null,
          partner: app.partner, partnerHref: partnerId ? href(model.year, mode, '/person/' + encodeURIComponent(partnerId)) : null,
          vehicle: app.vehicle || '', cls: app.cls, classPos: app.classPos,
          status: app.status, pos: app.pos, points: app.pts, credited: !!app.credited,
          scoring: app.credited ? 'Credited championship role' : 'Printed role; championship credit assigned elsewhere',
          note: app.msaOnly ? 'Start recorded in the MSA standings; car absent from this classification.' :
            !app.credited ? 'Printed on the sheet; no championship credit is recorded for this role.' :
            !app.role ? 'Championship credit: ' + roleName(app.credited) + '; not named on the classification.' :
            app.role && app.role !== app.credited ? 'Printed ' + roleName(app.role) +
              '; championship credit: ' + roleName(app.credited) + '.' : '',
          href: href(model.year, mode, '/round/' + encodeURIComponent(round.id)),
          graphHref: app.msaOnly ? null : href(model.year, mode, '/round/' + encodeURIComponent(round.id) + '/graph', { cars: app.car }),
          stagePos: entry ? entry.stagePos.slice() : [] });
      });
    });
    if (mode === 'rs') rsAppearances(model, null, true).forEach(function (app) {
      var row = person(app.key, app.id, app.name), entry = app.entry, result = app.result;
      var classPosition = rsClassPosition(result, entry), displayClass = resultClass(model, result, entry);
      if (app.championshipRound && app.eligibility && app.eligibility.status !== 'eligible')
        sourceIneligible[app.key] = true;
      var event = model.rallyesport.events.filter(function (event) { return event.id === result.eventId; })[0];
      row.apps.push({ eventId: result.eventId, event: event ? event.name : result.eventId,
        round: app.championshipRound === null ? 'Championship status unavailable' :
          app.championshipRound ? event && event.roundNumber != null ? 'R' + event.roundNumber : 'Championship round' : 'Non-scoring event',
        day: '', order: model.rallyesport.events.indexOf(event), championship: app.championshipRound, role: app.role, car: String(entry.car),
        partner: entry[app.role === 'driver' ? 'codriver' : 'driver'],
        partnerHref: entry[(app.role === 'driver' ? 'codriver' : 'driver') + 'Known'] ?
          href(model.year, mode, '/person/' + encodeURIComponent(entry[(app.role === 'driver' ? 'codriver' : 'driver') + 'Id'])) : null,
        vehicle: rsVehicle(model, result, entry),
        cls: displayClass, classPos: classPosition.value, classPosCalculated: classPosition.calculated,
        currentFinalityConfirmed: !!result.currentFinalityConfirmed,
        classPosClass: (classPosition.calculated || (model.year > 2026 || model.rallyesport.simpleScoring) && entry.scoredClass) &&
          classPosition.value != null && E.normClass(entry['class']) !== E.normClass(displayClass) ? entry['class'] : '',
        status: entry.status, pos: entry.pos,
        points: app.championshipRound && typeof app.points === 'number' ? app.points : null, credited: false,
        scoring: app.championshipRound === false && !app.eligibility ? 'Non-scoring event' : scoringText(app.eligibility),
        note: app.eligibility && app.eligibility.status !== 'eligible' ? 'RS0 · Non-Scoring. ' + ROLE_NOTE : '',
        href: href(model.year, mode, '/rallyesport/' + encodeURIComponent(result.id)),
        graphHref: href(model.year, mode, '/rallyesport/' + encodeURIComponent(result.id) + '/graph', { cars: entry.car }),
        stagePos: (entry.stagePos || []).slice() });
      if (result.timingCalculation) row.apps[row.apps.length - 1].calculatedFromTiming = true;
      if (app.eligibility && app.eligibility.status === 'eligible' && app.eligibility.scoringClass &&
        row.classes.indexOf(app.eligibility.scoringClass) < 0) row.classes.push(app.eligibility.scoringClass);
    });
    var rows = Object.keys(people).map(function (key) {
      var row = people[key], apps = row.apps;
      apps.sort(function (a, b) { return a.order - b.order; });
      row.roles = ['driver', 'codriver'].filter(function (role) {
        return apps.some(function (app) { return app.role === role || app.creditedRole === role; }) ||
          row.entries.some(function (entry) { return (entry.role === 'co-driver' ? 'codriver' : entry.role) === role; });
      });
      row.classes = Array.from(new Set(row.classes.concat(apps.map(function (app) { return app.cls; }),
        row.entries.map(function (entry) { return entry.cls; })).filter(Boolean))).sort();
      row.cars = Array.from(new Set(apps.concat(row.entries).map(function (app) { return String(app.car); })));
      row.events = new Set(apps.map(function (app) { return app.eventId; })).size;
      row.championshipEvents = apps.some(function (app) { return app.championship === null; }) ? null :
        new Set(apps.filter(function (app) { return app.championship; }).map(function (app) { return app.roundId || app.eventId; })).size;
      row.entered = mode === 'nr' && model.entryLists.length ? new Set(row.entries.map(function (entry) { return entry.eventId; })).size : null;
      ['driver', 'codriver'].forEach(function (role, i) {
        var source = tables && tables[mode === 'nr' ? role === 'driver' ? 'drivers' : 'codrivers' :
          role === 'driver' ? 'overallDrivers' : 'overallCodrivers'] || [];
        var standing = source.filter(function (value) { return value.id === row.id; })[0];
        row[role] = standing ? { rank: standing.rank, points: mode === 'nr' ? standing.total : standing.points,
          ineligible: mode === 'nr' ? !standing.eligible : standing.rank == null,
          qualifier: mode === 'nr' ? standing.eligible ? 'Eligible' : 'Minimum starts not met' :
            model.rallyesport.scoring.status === 'ready' ? 'Published class points' : 'Provisional' } : null;
        var starts = mode === 'rs' && row.id ? rsStartFacts(model, row.id, role) : null;
        var hasRoleRound = apps.some(function (app) { return app.championship && app.role === role; });
        row.starts[i] = mode === 'nr' ? standing ? standing.starts : 0 :
          starts ? starts.count == null && !hasRoleRound && !starts.lowerBound ? 0 : starts.count : null;
        row.startsLowerBound[i] = !!(starts && starts.lowerBound);
      });
      var starts = directoryStarts(model, mode, row.id);
      row.startsCount = starts.count; row.startsCountLowerBound = starts.lowerBound;
      row.hasIneligible = !!(row.driver && row.driver.ineligible || row.codriver && row.codriver.ineligible ||
        sourceIneligible[key]);
      row.nationalContext = mode === 'nr' ? nrNationalContext(nationalNotices, row.id) : [];
      row.status = apps.some(function (app) { return app.scoring.indexOf('Non-Scoring') >= 0; }) ? 'RS0 · Non-Scoring' : '';
      return row;
    }).sort(function (a, b) { return a.name.localeCompare(b.name); });
    return { year: model.year, rows: rows,
      mode: mode,
      ineligibleNote: rows.some(function (row) { return row.hasIneligible; }) ?
        mode === 'nr' ? '* Fewer than five recorded starts.' :
          '* RS0 · Non-Scoring; no championship points or rank.' : '',
      basis: 'Starts are counts shown in these tables; official eligibility is determined by the applicable rules and officials.' +
        (rows.some(function (row) { return row.startsCountLowerBound; }) ?
          ' + means at least this many starts; other recorded appearances have unavailable ' +
            (model.year > 2026 ? 'championship or classification' : 'classification') + ' status.' : ''),
      note: mode === 'rs' ? ROLE_NOTE :
        'Entries, printed roles and credited starts are independent; missing entry coverage is not zero.' };
  }
  function profile(models, mode, id, publicProfile) {
    var seasons = models.map(function (model) {
      var row = directory(model, mode).rows.filter(function (row) { return row.id === id; })[0];
      if (!row) return null;
      var charts = ['driver', 'codriver'].filter(function (role) {
        return row.apps.some(function (app) { return app.role === role || app.creditedRole === role; });
      }).map(function (role) {
        var standing = model.standings[role === 'driver' ? 'drivers' : 'codrivers'].filter(function (row) { return row.id === id; })[0];
        var rounds = mode === 'nr' ? model.rounds : model.rallyesport.events.filter(function (event) {
          return rsChampionshipStatus(model, event) === true;
        }).map(function (event) {
          var result = model.rallyesport.results.filter(function (result) { return result.eventId === event.id; })[0];
          return result ? { id: result.id, eventId: event.id, n: event.roundNumber == null ? '?' : event.roundNumber } : null;
        }).filter(Boolean);
        return { role: role, standing: row[role], classOnly: mode === 'rs',
          model: { rounds: rounds, events: mode === 'nr' ? model.events : model.rallyesport.events, pointsScale: model.pointsScale },
          row: { rounds: mode === 'nr' ? standing ? standing.rounds : {} : rsPersonRoundPoints(model, id, role) } };
      });
      return { year: model.year, row: row, charts: charts, href: href(model.year, mode, '/standings') };
    }).filter(Boolean);
    if (!publicProfile && !seasons.length) return null;
    var all = [], starts = 0, unknownStarts = false;
    seasons.forEach(function (season) {
      all = all.concat(season.row.apps);
      season.row.starts.forEach(function (value, index) {
        if (value == null || season.row.startsLowerBound[index]) unknownStarts = true;
        if (value != null) starts += value;
      });
    });
    var scored = mode === 'nr' ? all.filter(function (app) { return app.credited && app.status !== 'DNS'; }) : all;
    var finishes = scored.filter(function (app) { return app.status === 'classified'; });
    var positions = finishes.map(function (app) { return app.pos; }).filter(function (pos) { return pos != null; });
    var stagePositions = scored.reduce(function (out, app) { return out.concat(app.stagePos); }, []);
    var roles = Array.from(new Set(seasons.reduce(function (out, season) { return out.concat(season.row.roles); }, [])));
    return { name: publicProfile ? publicProfile.name : seasons[0].row.name, roles: roles, seasons: seasons,
      startsLowerBound: mode === 'rs' && unknownStarts && starts > 0,
      stats: [
        ['Starts', unknownStarts && (mode !== 'rs' || !starts) ? null : starts], ['Event appearances', all.length],
        ['Championship appearances', all.some(function (app) { return app.championship === null; }) ? null :
          all.filter(function (app) { return app.championship; }).length],
        ['Finishes', finishes.length], ['Best result', positions.length ? E.ord(Math.min.apply(null, positions)) : null],
        ['Recorded 1st places', positions.length === finishes.length ? positions.filter(function (pos) { return pos === 1; }).length : null],
        ['Podiums', positions.length === finishes.length ? positions.filter(function (pos) { return pos <= 3; }).length : null],
        ['Recorded stage wins', stagePositions.some(function (pos) { return pos != null; }) ?
          stagePositions.filter(function (pos) { return pos === 1; }).length : scored.length ? null : 0]],
      basis: (mode === 'nr' ? 'Finish and win statistics use credited championship roles.' :
        'Finish and win statistics use published source roles, including non-scoring events.') +
        ' Starts are counts shown in these tables; official eligibility is determined by the applicable rules and officials.' +
        (mode === 'rs' && unknownStarts ? ' + means at least this many starts; other recorded appearances have unavailable ' +
          (seasons.some(function (season) { return season.year > 2026; }) ? 'championship or classification' : 'classification') + ' status.' : ''),
      note: mode === 'rs' ? ROLE_NOTE :
        'Printed and credited roles can differ; recorded starts and results use their own evidence.' };
  }
  function information(model, mode, site, metadata) {
    var rules = metadata && metadata.ruleset, shared = site && site.info || {};
    return { year: model.year, name: mode === 'nr' ? model.championship : 'RallyeSport',
      documents: mode === 'nr' ? (model.documents || []).map(function (doc) { return Object.assign({}, doc); }) :
        rules && rules.sourceUrl ? [{ title: rules.title, url: rules.sourceUrl, date: rules.issueDate,
          kind: 'Regulations', note: (rules.version ? 'Edition ' + rules.version + '. ' : '') +
            'Published source edition; applicability and reviewed scoring qualifications remain separate.' }] : [],
      calendar: calendar(model, mode), links: { about: href(model.year, mode, '/about'), crews: href(model.year, mode, '/crews'),
        info: href(model.year, mode, '/info'), rounds: href(model.year, mode, '/rounds') },
      intro: shared.intro === 'The MSA Northern Regions Regional Rally Championship runs alongside the national rounds held in the Northern Regions. This site publishes the official classifications, the championship standings and stage-by-stage graphs for Northern Regions crews.' ?
        'This site displays results transcribed from official classifications and independently compiles standings and stage graphs for Northern Regions crews.' :
        shared.intro || '',
      sharedDocuments: (shared.documents || []).map(function (doc) { return Object.assign({}, doc); }) };
  }
  function sources(model, mode) {
    var display = information(model, mode), facts = standings(model, mode, 'driver', {}), rows = mode === 'nr' ? model.rounds : model.rallyesport.results;
    display.results = rows.map(function (raw) { return result(model, mode, raw.id, 'classification'); });
    display.sections = [];
    if (rows.length) {
      var points = { title: 'Points', paragraphs: [facts.scoring.basis, facts.scoring.reason, facts.scoring.scope], links: [] };
      if (mode === 'nr') {
        points.paragraphs.push(nrConfirmation(model));
        if (model.msa && model.msa.url) points.links.push({ label: model.msa.label || 'MSA standings', url: model.msa.url });
      } else {
        points.paragraphs.push(rsStarterMinimumNote(model.rallyesport.scoring, model.year));
        if (model.rallyesport.scoring.provisionalStandings)
          points.paragraphs.push('Provisional cumulative points include ready events only; blocked events are excluded, not scored as zero.');
      }
      display.sections.push(points, { title: 'Stage graphs', paragraphs: [
        'Graphs use this competition’s own stage axes and source times. Missing observations stay missing; published stage positions are not inferred.',
        'Final is the classification endpoint, including penalties, not certification of source finality. Source qualifications and championship awards remain separate.'
      ], links: [] });
    }
    display.entries = mode === 'nr' ? model.entryLists.map(function (list) {
      var event = model.events.filter(function (event) { return event.id === list.eventId; })[0];
      return { label: (event ? event.name : list.eventId) + (list.complete ? ' (complete list)' : ' (partial coverage)'), url: list.source.url };
    }) : [];
    display.notes = mode === 'nr' ? (model.notes || []).map(function (note) {
      return /^MSA's points PDF lists the top 19 drivers and co-drivers only,/i.test(note) ?
        'Points not listed in the cited MSA standings are calculated on this site.' : note;
    }) : [];
    display.classes = mode === 'nr' ? model.classes.map(function (cls) { return { id: cls.id,
      text: (cls.desc || '') + (cls.classOnly ? ' (class points only)' : '') }; }) :
      Array.from(new Set(display.results.reduce(function (out, result) {
        return out.concat(result.rows.map(function (row) { return row.cls; }));
      }, []))).map(function (cls) { return { id: cls, text: 'Source classification class; championship role awards are separate.' }; });
    return display;
  }
  var api = { home: home, nrHome: nrHome, rsHome: rsHome, standings: standings,
    directory: directory, profile: profile, information: information, sources: sources,
    result: result, eventResult: eventResult, resultGraph: resultGraph, resultTime: resultTime, resultMetrics: RESULT_METRICS,
    orderedResultEntries: orderedResultEntries, publicSourceNote: publicSourceNote,
    rsStarterMinimumNote: rsStarterMinimumNote, calendar: calendar, eventLinks: eventLinks,
    rsEventDate: rsEventDate,
    rsAppearances: rsAppearances, rsStartFacts: rsStartFacts, rsRoundsStarted: rsRoundsStarted, rsPersonRoundPoints: rsPersonRoundPoints };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.NRPublicModel = api;
})(typeof window !== 'undefined' ? window : globalThis);
