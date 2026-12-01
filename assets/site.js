/* Northern Regions Rally — public site (no dependencies).
   The code holds no results. Results come from the published copy in the database (the public/
   documents in Cloud Firestore, read through its REST API without signing in). Standings, points and stage
   progressions are computed in the browser with assets/engine.js. */
(function () {
  'use strict';
  var E = window.NREngine;
  var app = document.getElementById('app');
  var resultsLoader = document.getElementById('results-loader');
  var renderRequest = 0;

  /* ------------------------------------------------------------------ helpers */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  var r1 = E.r1, fmtTime = E.fmtTime, ord = E.ord, slug = E.slug;
  function fmtDate(iso) {
    if (!iso) return '';
    var d = calendarDate(iso);
    if (!d) return 'Date to be confirmed';
    return d.toLocaleDateString('en-ZA', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  }
  function calendarDate(iso) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return null;
    var d = new Date(iso + 'T12:00:00Z');
    return !isNaN(d) && d.toISOString().slice(0, 10) === iso ? d : null;
  }
  function calendarStatus(iso) {
    if (!calendarDate(iso)) return 'Date to be confirmed';
    // South African calendar days are UTC+02:00, independent of the visitor's timezone.
    var today = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString().slice(0, 10);
    return iso < today ? 'Awaiting results' : iso === today ? 'Scheduled today' : 'Upcoming';
  }
  function safeUrl(u) { u = String(u || '').trim(); return /^(https?:|mailto:)/i.test(u) || /^[\w./-]+$/.test(u) ? u : ''; }
  function ext(u, text, cls) { u = safeUrl(u); return u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener"' + (cls ? ' class="' + cls + '"' : '') + '>' + text + '</a>' : ''; }
  var PALETTE = ['#ff5a1f', '#3e7ff0', '#2f9e66', '#e5484d', '#a855f7', '#e39b12', '#06b6d4', '#ec4899', '#84cc16', '#8b5e3c', '#64748b', '#14b8a6', '#c2410c', '#1d4ed8', '#15803d', '#be123c', '#7e22ce', '#a16207', '#0e7490', '#9d174d'];

  /* ------------------------------------------------------------------ data loading (the database only) */
  var FB = window.NR_FIREBASE || {};
  var DBURL = FB.projectId ? 'https://firestore.googleapis.com/v1/projects/' + encodeURIComponent(FB.projectId) + '/databases/(default)/documents' : '';
  var ST = { site: null, people: null, profiles: {}, models: {}, displayMetadata: {}, pending: {}, photos: {}, error: null };
  var published = window.NRPublishedData.create({ projectId: FB.projectId, engine: E,
    fetch: function (url, options) { return fetch(url, options); },
    sitePromise: window.NRRallyNotice && window.NRRallyNotice.sitePromise });
  function loadSiteAndPeople() {
    return published.context().then(function (data) {
      return [data.site, data.people];
    });
  }
  function loadPhoto(id) {   // profile photos published in the database (photo: "db:<id>")
    if (ST.photos[id] !== undefined) return Promise.resolve(ST.photos[id]);
    return fetch(DBURL + '/photos/' + encodeURIComponent(id), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { ST.photos[id] = d && d.fields && d.fields.b64 ? d.fields.b64.stringValue : null; return ST.photos[id]; }, function () { return null; });
  }
  function seasonList() { return ((ST.site && ST.site.seasons) || []).map(function (s) { return +s.year; }).sort(function (a, b) { return b - a; }); }
  function loadSeason(year) {
    if (ST.models[year]) return Promise.resolve(ST.models[year]);
    if (ST.pending[year]) return ST.pending[year];
    ST.pending[year] = published.season(year, ST.people).then(function (model) {
      var rules = model.raw.rallyesport && model.raw.rallyesport.ruleset;
      ST.displayMetadata[year] = { ruleset: rules ? { title: rules.title, sourceUrl: rules.sourceUrl,
        issueDate: rules.issueDate, version: rules.version } : null };
      ST.models[year] = model;
      return model;
    });
    ST.pending[year].catch(function () { delete ST.pending[year]; });
    return ST.pending[year];
  }

  /* ------------------------------------------------------------------ current season context */
  var D = null, YEAR = null, SP = '';
  var roundsById = {}, eventsById = {}, standingIdx = { driver: {}, codriver: {} }, ROUND_IDS = [], CLASSES = [], CLASS_DESC = {}, lastRound = null;
  function useSeason(model) {
    D = model; YEAR = model.year; SP = '/' + YEAR;
    roundsById = {}; eventsById = {}; standingIdx = { driver: {}, codriver: {} };
    D.rounds.forEach(function (r) { roundsById[r.id] = r; });
    D.events.forEach(function (e) { eventsById[e.id] = e; });
    D.standings.drivers.forEach(function (r) { standingIdx.driver[r.id] = r; });
    D.standings.codrivers.forEach(function (r) { standingIdx.codriver[r.id] = r; });
    ROUND_IDS = D.rounds.map(function (r) { return r.id; });
    CLASS_DESC = {}; D.classes.forEach(function (c) { CLASS_DESC[c.id] = c.desc || ''; });
    var used = {}; D.rounds.forEach(function (r) { r.entries.forEach(function (e) { used[e.cls] = 1; }); });
    CLASSES = D.classes.filter(function (c) { return !c.classOnly || used[c.id]; }).map(function (c) { return c.id; });
    lastRound = D.rounds[D.rounds.length - 1] || null;
  }
  /* ------------------------------------------------------------------ routing */
  function parseHash() {
    var h = (location.hash || '').replace(/^#/, '');
    var qi = h.indexOf('?'); var path = qi >= 0 ? h.slice(0, qi) : h; var qs = qi >= 0 ? h.slice(qi + 1) : '';
    var q = {};
    qs.split('&').forEach(function (kv) { if (!kv) return; var i = kv.indexOf('='); try { q[decodeURIComponent(i >= 0 ? kv.slice(0, i) : kv)] = decodeURIComponent(i >= 0 ? kv.slice(i + 1) : ''); } catch (e) { /* ignore bad query */ } });
    var parts = path.split('/').filter(Boolean), year = null;
    if (parts[0] && /^\d{4}$/.test(parts[0])) year = +parts.shift();
    return { parts: parts, q: q, path: path || '/', year: year };
  }
  function qstr(q) {
    var keys = Object.keys(q || {}).filter(function (k) { return q[k] != null && q[k] !== ''; });
    return keys.length ? '?' + keys.map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(q[k]).replace(/%2C/g, ','); }).join('&') : '';
  }
  function buildHash(path, q) { return '#' + SP + path + qstr(Object.assign({}, q, { competition: competition })); }
  function sh(path) { return buildHash(path || '', {}); }
  var competition = window.NRDisplay.competition(), welcomePending = false;
  function routeCompetition(h) {
    if (h.parts[0] === 'rallyesport' || h.parts[0] === 'rallyesport-event') return 'rs';
    if (h.parts[0] === 'round') return 'nr';
    if (h.q.competition === 'nr' || h.q.competition === 'rs') return h.q.competition;
    if (h.q.leaders === 'rs' || h.q.classes === 'rs' || h.q.results === 'rs') return 'rs';
    return competition;
  }
  function rememberCompetition(mode) {
    competition = mode;
    window.NRDisplay.setCompetition(mode);
  }
  function competitionHref(href, mode) {
    var hash = href.replace(/^#/, ''), split = hash.indexOf('?');
    var path = split < 0 ? hash : hash.slice(0, split), params = new URLSearchParams(split < 0 ? '' : hash.slice(split + 1));
    params.delete('leaders'); params.delete('classes'); params.delete('results');
    params.set('competition', mode);
    return '#' + path + '?' + params.toString().replace(/%2C/gi, ',');
  }
  function switchCompetition() {
    var h = parseHash(), next = competition === 'nr' ? 'rs' : 'nr', path = h.path;
    welcomePending = next === 'rs';
    if (h.parts[0] === 'round') {
      var matches = D.rallyesport.results.filter(function (result) { return result.nrRoundId === h.parts[1]; });
      path = SP + (matches.length === 1 ? '/rallyesport/' + encodeURIComponent(matches[0].id) +
        '/' + (h.parts[2] === 'classification' ? 'classification' : h.parts[2] === 'stages' ? 'stages' : 'graph') : '/rounds');
    } else if (h.parts[0] === 'rallyesport-event') {
      path = SP + '/rounds';
    } else if (h.parts[0] === 'rallyesport') {
      var result = D.rallyesport.results.filter(function (row) { return row.id === h.parts[1]; })[0];
      path = SP + (result && roundsById[result.nrRoundId] ? '/round/' + result.nrRoundId +
        '/' + (h.parts[2] === 'classification' ? 'classification' : h.parts[2] === 'stages' ? 'stages' : 'graph') : '/rounds');
    }
    // Competition-specific car selections, classes and metrics are not transferable.
    rememberCompetition(next);
    location.hash = '#' + path + qstr({ competition: next });
  }
  function showCompetitionWelcome() {
    if (!welcomePending) return;
    welcomePending = false;
    window.NRDisplay.welcome(sh('/info'), true);
  }
  var lastPath = null;
  function setQuery(patch) {
    var cur = parseHash(); var q = {}; var k;
    for (k in cur.q) q[k] = cur.q[k];
    for (k in patch) q[k] = patch[k];
    var h = '#' + cur.path + qstr(q);
    var replaced = false;
    try { history.replaceState(null, '', h); replaced = true; } catch (err) { replaced = false; }
    if (replaced) render(); else location.hash = h;
  }

  /* ------------------------------------------------------------------ shell */
  function header(active) {
    var S = ST.site || { siteName: 'Northern Regions Rally' }, guide = active === 'getting-started';
    var NAV = [['', 'Home', sh('')], ['standings', 'Standings', sh('/standings')], ['rounds', 'Rounds & graphs', sh('/rounds')], ['crews', 'Crews', sh('/crews')], ['getting-started', 'Getting started', sh('/getting-started')], ['info', 'Info', sh('/info')]];
    var links = NAV.map(function (n) {
      var on = n[0] === active || (n[0] === 'rounds' && (active === 'round' || active === 'rallyesport-event')) || (n[0] === 'crews' && active === 'person') || (n[0] === 'info' && active === 'about');
      return '<a href="' + n[2] + '"' + (on ? ' class="active" aria-current="page"' : '') + '>' + n[1] + '</a>';
    }).join('');
    var years = seasonList();
    var sel = years.length > 1 ? '<label class="season-sel"><span class="sr-only">Season</span><select id="seasonSel">' + years.map(function (y) {
      return '<option value="' + y + '"' + (y === YEAR ? ' selected' : '') + '>' + y + ' season</option>';
    }).join('') + '</select></label>' : YEAR ? '<span class="season-pill" title="Season">' + esc(YEAR) + '</span>' : '';
    return '<header class="site-header public-header"><div class="checker" aria-hidden="true"></div><div class="header-inner">' +
      '<a class="brand" href="#/" aria-label="' + esc(S.siteName) + ' home">' + logoImg() +
      '<span class="brand-text"><strong>' + esc(S.siteName) + '</strong><span>' + (guide ? 'Getting started' : esc(YEAR) + (competition === 'rs' ? ' RallyeSport' : ' Championship')) + '</span></span></a>' +
      '<button class="nav-toggle" id="navigationToggle" type="button" aria-label="Main menu" aria-controls="publicNav" aria-expanded="false">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path class="nav-bars" d="M4 6h16M4 12h16M4 18h16"/>' +
      '<path class="nav-cross" d="m6 6 12 12M6 18 18 6"/></svg><span>MENU</span></button>' +
      '<nav class="nav public-nav" id="publicNav" aria-label="Main">' + links + '</nav>' + sel +
      window.NRDisplay.controls() +
      '</div></header>';
  }
  function logoImg() {
    return '<img class="brand-mark" src="assets/official-logo.jpg" alt="" width="270" height="143">';
  }
  function footer() {
    var social = ((ST.site && ST.site.social) || []).filter(function (s) { return safeUrl(s.url); });
    return '<footer class="footer"><div class="footer-inner"><span>' + esc(competition === 'rs' ? 'RallyeSport' : D ? D.championship : 'Northern Regions Rally') + ' · Independently compiled, source-derived information.</span>' +
      '<span class="footer-links">' + social.map(function (s) { return ext(s.url, socialIcon(s.network) + '<span class="sr-only">' + esc(s.label) + '</span>', 'soc-mini'); }).join('') +
      '<a href="' + sh('/info') + '">Info &amp; regulations</a><a href="' + sh('/rallyesport') + '">RallyeSport</a><a href="' + sh('/about') + '">Sources &amp; data notes</a><a href="disclaimer.html">Independence &amp; disclaimer</a><a href="privacy.html">Privacy &amp; analytics</a></span></div></footer>';
  }

  /* ------------------------------------------------------------------ render */
  var mounts = [], navigationFocusPending = false, navigationLastFocus = null;
  function setNavigation(open, restoreFocus) {
    var button = document.getElementById('navigationToggle'), nav = document.getElementById('publicNav');
    if (!button || !nav) return;
    button.setAttribute('aria-expanded', String(open));
    nav.classList.toggle('is-open', open);
    if (restoreFocus) button.focus({ preventScroll: true });
  }
  function mountNavigation() {
    var button = document.getElementById('navigationToggle'), nav = document.getElementById('publicNav');
    button.addEventListener('click', function () { setNavigation(button.getAttribute('aria-expanded') !== 'true'); });
    nav.addEventListener('click', function (event) {
      var link = event.target.closest('a');
      if (!link || button.getAttribute('aria-expanded') !== 'true') return;
      navigationFocusPending = link.getAttribute('href') !== location.hash;
      setNavigation(false, true);
    });
  }
  function finishResultsLoader(fade) {
    if (!resultsLoader) return;
    var loader = resultsLoader;
    resultsLoader = null;
    if (fade && loader.getAnimations && window.matchMedia('(prefers-reduced-motion: no-preference)').matches) {
      loader.setAttribute('aria-hidden', 'true');
      loader.classList.add('is-fading');
      var exit = loader.getAnimations().filter(function (animation) { return animation.animationName === 'loader-scene-out'; })[0];
      if (exit) {
        // Bound the overlay even if painting the ready route delays animation frames.
        var deadline = window.setTimeout(remove, exit.effect.getTiming().duration);
        function remove() { window.clearTimeout(deadline); loader.remove(); }
        exit.finished.then(remove, remove);
        return;
      }
    }
    loader.remove();
  }
  function render() {
    var request = ++renderRequest;
    window.NRDisplay.closeWelcome();
    var h = parseHash(); var parts = h.parts;
    rememberCompetition(routeCompetition(h));
    var canonical = competitionHref(location.hash || '#/', competition);
    if (canonical !== location.hash) history.replaceState(null, '', canonical);
    var page = parts[0] || '';
    if (page === 'getting-started') {
      var guideYears = seasonList(), guideYear = h.year || YEAR || (ST.site && +ST.site.currentSeason);
      if (guideYears.length && guideYears.indexOf(guideYear) < 0) guideYear = +ST.site.currentSeason;
      YEAR = guideYear || null; SP = YEAR ? '/' + YEAR : '';
      mounts = []; graph.reset();
      renderView(window.NRGettingStarted.view(), page, h);
      return;
    }
    if (!ST.site) {
      if (ST.error) showLoadError(ST.error);
      return;
    }
    var year = h.year || YEAR || +ST.site.currentSeason;
    if (seasonList().indexOf(year) < 0) year = +ST.site.currentSeason;
    var need = page === 'person' ? seasonList() : [year];
    var missing = need.filter(function (y) { return !ST.models[y]; });
    if (missing.length) {
      if (!resultsLoader) app.innerHTML = '<div class="loading" role="status" aria-live="polite"><div class="checker" aria-hidden="true"></div><p>Loading results…</p></div>';
      var loadingHash = location.hash;
      Promise.all(missing.map(loadSeason)).then(function () {
        if (request === renderRequest && loadingHash === location.hash) render();
      }, function (err) {
        if (request === renderRequest && loadingHash === location.hash) showLoadError(err);
      });
      return;
    }
    useSeason(ST.models[year]);
    var view;
    mounts = []; graph.reset();
    try {
      switch (page) {
        case '': view = viewHome(h.q); break;
        case 'standings': view = competition === 'rs' ? viewRsStandings(parts[1] === 'codrivers' ? 'codriver' : 'driver', h.q) :
          viewStandings(parts[1] === 'codrivers' ? 'codriver' : 'driver', h.q); break;
        case 'rounds': view = viewRounds(h.q); break;
        case 'round': view = viewRound(parts[1], parts[2] || 'graph', h.q); break;
        case 'rallyesport': view = !parts[1] ? viewRallyeSport('') :
          parts[2] === 'classification' ? viewRallyeSport(parts[1], h.q) : viewRsGraph(parts[1], h.q, parts[2] === 'stages' ? 'stages' : 'graph'); break;
        case 'rallyesport-event': view = viewResult('rs', parts[1], parts[2], h.q, true); break;
        case 'crews': view = competition === 'rs' ? viewRsCrews() : viewCrews(); break;
        case 'person': view = (competition === 'rs' ? viewRsPerson : viewPerson)(parts[1] ? decodeURIComponent(parts[1]) : ''); break;
        case 'about': view = competition === 'rs' ? viewRsSources() : viewAbout(); break;
        case 'info': view = viewInfo(); break;
        default: view = notFound();
      }
    } catch (err) {
      view = { error: true, title: 'Error', html: '<div class="card empty">Something went wrong showing this page.<br><span class="small mono">' + esc(err && err.message) + '</span></div>' };
      if (window.console) console.error(err);
    }
    renderView(view, page, h);
  }
  function renderView(view, page, h) {
    var parts = h.parts, pathKey = h.path;
    var keepScroll = lastPath === pathKey ? window.scrollY : 0;
    app.innerHTML = header(page) + '<main id="main">' + view.html + '</main>' + footer();
    Array.prototype.forEach.call(app.querySelectorAll('a[href^="#"]'), function (link) {
      var href = link.getAttribute('href');
      if (href.indexOf('#/') !== 0) return;
      var target = href.replace(/^#\/(?:\d{4}\/)?/, '').split(/[/?]/)[0];
      if (target === 'getting-started' && YEAR) href = href.replace(/^#\/(?:\d{4}\/)?getting-started/, '#/' + YEAR + '/getting-started');
      link.setAttribute('href', competitionHref(href, target === 'rallyesport' || target === 'rallyesport-event' ? 'rs' : target === 'round' ? 'nr' : competition));
    });
    document.title = (view.title ? view.title + ' — ' : '') + (ST.site ? ST.site.siteName : 'Northern Regions Rally') + (page === 'getting-started' ? '' : ' ' + YEAR);
    window.NRDisplay.mount(switchCompetition);
    mountNavigation();
    var ss = document.getElementById('seasonSel');
    if (ss) ss.addEventListener('change', function () {
      var keep = { standings: 1, rounds: 1, crews: 1, about: 1, info: 1, 'getting-started': 1 };
      location.hash = '#/' + ss.value + (keep[page] ? '/' + page + ((page === 'standings' || page === 'getting-started') && parts[1] ? '/' + parts[1] : '') : '') +
        qstr({ competition: competition });
    });
    mounts.forEach(function (fn) { fn(); });
    var explorer = document.getElementById('publicExplorerRound');
    if (explorer) explorer.addEventListener('change', function () {
      var actions = app.querySelector('.public-explorer-actions');
      var selected = explorer.selectedOptions[0];
      actions.hidden = !explorer.value;
      if (explorer.value) {
        actions.querySelector('[data-explorer-classification]').setAttribute('href', selected.dataset.classification);
        actions.querySelector('[data-explorer-graph]').setAttribute('href', selected.dataset.graph);
      }
    });
    finishResultsLoader(page !== 'getting-started' && !view.error);
    if (page === 'getting-started' && document.querySelector('.public-nav').getClientRects().length) {
      document.querySelector('.nav a.active').scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    window.scrollTo(0, keepScroll);
    if (page === 'getting-started' && parts[1]) {
      var target = document.getElementById('guide-' + parts[1]);
      if (target && target.closest('.getting-started')) {
        target.scrollIntoView();
        target.focus({ preventScroll: true });
      }
    }
    lastPath = pathKey;
    if (navigationFocusPending) {
      navigationFocusPending = false;
      var heading = document.querySelector('main h1, main h2');
      if (heading) { heading.setAttribute('tabindex', '-1'); heading.focus({ preventScroll: true }); }
    }
    showCompetitionWelcome();
    if (window.NRAnalytics) window.NRAnalytics.page(h.parts, YEAR);
  }
  function showLoadError(err) {
    ST.error = err;
    finishResultsLoader(false);
    if (parseHash().parts[0] === 'getting-started') { render(); return; }
    var kind = err && err.kind, title = kind === 'empty' ? 'Results coming soon' : kind === 'setup' ? 'Site not connected yet' : 'Results are temporarily unavailable';
    var help = kind === 'empty' ? 'No results have been published yet. Please check back later.' : kind === 'setup' ? 'The site administrator still needs to connect the results database.' : 'Please check your connection and try again in a few minutes.';
    app.innerHTML = '<main id="main"><div class="card empty"><h2>' + title + '</h2><p>' + help + '</p><p class="small muted">' + esc(err && err.message) + '</p><p><a href="#/getting-started">Getting started in NR Rally</a></p></div></main>';
  }
  function notFound() { return { error: true, title: 'Not found', html: '<div class="card empty"><h2>Page not found</h2><p><a href="' + sh('') + '">Back to the home page</a></p></div>' }; }

  /* ---------- home */
  function viewHome(q) {
    return homeView(competition);
  }
  function homeView(mode) {
    var model = window.NRPublicModel.home(D, mode, ST.site);
    var explorer = window.NRPublicComponents.resultsExplorer(window.NRPublicModel.calendar(D, mode), mode);
    return window.NRPublicComponents.home(model, eventCards(mode), explorer);
  }
  function viewRsHome() {
    return homeView('rs');
  }
  function eventLinks(ev, list) {
    return window.NRPublicComponents.sourceLinks(window.NRPublicModel.eventLinks(ev, list));
  }
  function eventCards(mode) {
    return window.NRPublicComponents.calendar(window.NRPublicModel.calendar(D, mode || 'all'), Date.now());
  }

  /* ---------- standings */
  function viewStandings(role, q) {
    return window.NRPublicComponents.standings(window.NRPublicModel.standings(D, 'nr', role, q));
  }

  /* ---------- rounds list */
  function viewRsStandings(role, q) {
    return window.NRPublicComponents.standings(window.NRPublicModel.standings(D, 'rs', role, q));
  }
  function viewRsGraph(id, q, tab) {
    return viewResult('rs', id, tab || 'graph', q);
  }
  function rsGraphModel(result, event) {
    return window.NRPublicModel.resultGraph(D, 'rs', result.id);
  }
  function viewRallyeSport(resultId, q) {
    if (resultId) {
      return viewResult('rs', resultId, 'classification', q);
    }
    return window.NRPublicComponents.rallyeSportTables(D);
  }
  function viewRounds(q) {
    return window.NRPublicComponents.rounds(window.NRPublicModel.calendar(D, competition), Date.now());
  }

  /* ---------- round */
  var METRICS = window.NRPublicModel.resultMetrics;
  var graph = window.NRPublicGraph.create({
    app: app, engine: E, components: window.NRPublicComponents, palette: PALETTE,
    setQuery: setQuery, pushMount: function (fn) { mounts.push(fn); }
  });
  var roundGraph = graph.roundGraph, responsive = graph.responsive;
  graph.listen();

  function viewRound(id, tab, q) {
    return viewResult('nr', id, tab, q);
  }
  function viewResult(mode, id, tab, query, eventRoute) {
    var q = query || {}, display = eventRoute ? window.NRPublicModel.eventResult(D, id, tab, q) :
      window.NRPublicModel.result(D, mode, id, tab, q);
    if (!display) return notFound();
    var html = '', graph = display.graph;
    if (display.published) {
      if (display.tab === 'classification') html = window.NRPublicComponents.resultClassification(display);
      else {
        if (!graph.entries.some(function (entry) { return entry.times.some(function (time) { return time != null; }); }))
          html += '<div class="callout warn"><div><b>No stage timing is published for this result.</b><p>Stage-time graphs and comparisons are unavailable. Any published official final positions and totals remain available; missing times are not inferred.</p></div></div>';
        if (q.m === 'spos' && !graph.entries.some(function (entry) { return entry.stagePos.some(function (pos) { return pos != null; }); }))
          html += '<div class="callout warn"><div>No official stage positions are published for this result. This metric is unavailable; ranks are not inferred from times.</div></div>';
        html += display.tab === 'stages' ? roundStageTimes(graph) : roundGraph(graph, q);
      }
    }
    return window.NRPublicComponents.resultShell(display, html, Date.now());
  }

  function roundStageTimes(r) {
    return window.NRPublicComponents.stageTable(r);
  }

  /* ---------- crews */
  function directoryView(mode) {
    var display = window.NRPublicModel.directory(D, mode, ST.profiles);
    if (display.rows.length) mounts.push(mountCrewSearch);
    return window.NRPublicComponents.directory(display);
  }
  function personView(mode, id) {
    var prof = ST.profiles[id], models = seasonList().map(function (year) { return ST.models[year]; }).filter(Boolean);
    var display = window.NRPublicModel.profile(models, mode, id, prof);
    if (!display) return notFound();
    var role = display.roles.length === 2 ? 'Driver & co-driver' : display.roles.length ?
      display.roles[0] === 'driver' ? 'Driver' : 'Co-driver' : 'Competitor';
    var head = profileHeader(prof, display.name, role, display.seasons.map(function (season) { return season.year; }));
    var charts = display.seasons.map(function (season) {
      return season.charts.map(function (chart) {
        return responsive(function (width) { return pointsSvg(chart.model, chart.row, width, chart.classOnly); }) +
          '<div class="legend-row">' + (chart.classOnly ?
            '<span>Championship points · – unavailable / no scored result</span>' :
            '<span>Overall points</span><span>Class points</span>') + '</div>';
      });
    });
    return window.NRPublicComponents.profile(display, head, charts);
  }
  function sourcesView(mode) {
    return window.NRPublicComponents.sources(window.NRPublicModel.sources(D, mode));
  }
  function viewCrews() { return directoryView('nr'); }

  /* ---------- person (all seasons) */
  function rsAppearances(model, id, includeUnresolved) {
    return window.NRPublicModel.rsAppearances(model, id, includeUnresolved);
  }
  function rsRoundsStarted(model, id, role) {
    return window.NRPublicModel.rsRoundsStarted(model, id, role);
  }
  function mountCrewSearch() {
    var inp = document.getElementById('crewSearch');
    inp.addEventListener('input', function () {
      var value = inp.value.trim().toLowerCase();
      Array.prototype.forEach.call(document.querySelectorAll('#crewTable tbody tr'), function (row) {
        row.hidden = !!value && row.getAttribute('data-s').indexOf(value) < 0;
      });
    });
  }
  function viewRsCrews() { return directoryView('rs'); }
  function viewRsPerson(id) { return personView('rs', id); }
  function viewPerson(id) { return personView('nr', id); }
  function profileHeader(prof, name, roleTxt, years) {
    var photo;
    if (prof && /^db:/.test(prof.photo || '')) {
      var pid = prof.photo.slice(3);
      if (ST.photos[pid]) photo = ST.photos[pid];
      else mounts.push(function () {
        loadPhoto(pid).then(function (b64) {
          var ph = document.getElementById('pPhotoPh'); if (!b64 || !ph) return;
          var img = document.createElement('img'); img.className = 'avatar'; img.alt = name; img.src = 'data:image/jpeg;base64,' + b64; ph.replaceWith(img);
        });
      });
    }
    return window.NRPublicComponents.profileHeader(prof, name, roleTxt, years, photo);
  }
  function rsPersonRoundPoints(model, id, role, cls) {
    return window.NRPublicModel.rsPersonRoundPoints(model, id, role, cls);
  }
  function pointsSvg(model, row, W, classOnly) {
    return window.NRPublicComponents.profilePointsSvg(model, row, W, classOnly);
  }

  /* ---------- about the data (per season) */
  function viewRsSources() { return sourcesView('rs'); }
  function viewAbout() { return sourcesView('nr'); }

  /* ---------- info */
  var socialIcon = window.NRPublicComponents.socialIcon, socialLabel = window.NRPublicComponents.socialLabel;
  function siteChannels() { return window.NRPublicComponents.siteChannels(ST.site); }
  function viewInfo() {
    return window.NRPublicComponents.information(window.NRPublicModel.information(D, competition, ST.site,
      (ST.displayMetadata || {})[YEAR]), siteChannels());
  }

  /* ------------------------------------------------------------------ boot */
  document.addEventListener('keydown', function (event) {
    var button = document.getElementById('navigationToggle');
    if (event.key === 'Escape' && button && button.getAttribute('aria-expanded') === 'true') {
      event.preventDefault(); setNavigation(false, true);
    }
  });
  function closeOutsideNavigation(event) {
    var button = document.getElementById('navigationToggle'), nav = document.getElementById('publicNav');
    if (button && nav && !button.contains(event.target) && !nav.contains(event.target)) setNavigation(false);
  }
  document.addEventListener('click', closeOutsideNavigation);
  document.addEventListener('focusin', function (event) {
    navigationLastFocus = event.target;
    closeOutsideNavigation(event);
  });
  var compactNavigation = window.matchMedia('(max-width: 1200px)');
  compactNavigation.addEventListener('change', function () {
    var button = document.getElementById('navigationToggle'), nav = document.getElementById('publicNav');
    if (!button || !nav) return;
    // CSS can hide and blur the focused control before this callback runs.
    var focus = document.activeElement === document.body ? navigationLastFocus : document.activeElement;
    var inside = focus && nav.contains(focus), onButton = focus === button;
    setNavigation(false);
    if (compactNavigation.matches && inside) button.focus();
    else if (!compactNavigation.matches && onButton) (nav.querySelector('.active') || nav.querySelector('a')).focus();
  });
  window.addEventListener('hashchange', function () {
    var exit = document.querySelector('.results-loader.is-fading');
    if (exit) exit.remove();
    render();
  });
  render();
  loadSiteAndPeople().then(function (res) {
    ST.site = res[0]; ST.people = res[1];
    ST.peopleIndex = E.peopleIndex(ST.people);
    ((ST.people && ST.people.people) || []).forEach(function (p) { ST.profiles[p.id] = p; });
    render();
  }).catch(showLoadError);
})();
