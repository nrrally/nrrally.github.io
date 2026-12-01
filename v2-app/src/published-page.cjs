'use strict';

const engine = require('../../assets/engine.js');
const published = require('../../assets/published-data.js');
const model = require('../../assets/public-model.js');
const components = require('../../assets/public-components.js');
const publicGraph = require('../../assets/public-graph.js');
const rallyNotice = require('../../assets/rally-notice.js');

function activeNotice(site) {
  return rallyNotice.create({ engine, sitePromise: Promise.resolve(site) });
}

function navigationPath(season, route, mode, yearChanged, modeChanged) {
  if (!route || route.kind === 'home') return '';
  if (['rounds', 'crews', 'about', 'info'].includes(route.kind)) return '/' + route.kind;
  if (route.kind === 'standings') return '/standings' + (route.role === 'codriver' ? '/codrivers' : '');
  if (route.kind === 'guide') return '/getting-started' + (route.section ? '/' + route.section : '');
  if (yearChanged) return '';
  if (route.kind === 'person') return '/person/' + encodeURIComponent(route.id);
  if (!modeChanged) {
    if (route.kind === 'rs-tables') return '/rallyesport';
    const type = route.kind === 'rs-event' ? 'rallyesport-event' : mode === 'nr' ? 'round' : 'rallyesport';
    return '/' + type + '/' + encodeURIComponent(route.id) + '/' + route.tab;
  }
  if (route.kind !== 'result') return '/rounds';
  const rs = season.rallyesport.results;
  if (mode === 'nr') {
    const round = season.rounds.find(item => item.id === route.id);
    if (!round) return '/rounds';
    const matches = rs.filter(item => item.nrRoundId === round.id);
    return matches.length === 1 ? '/rallyesport/' + encodeURIComponent(matches[0].id) + '/' + route.tab : '/rounds';
  }
  const result = rs.find(item => item.id === route.id);
  return result && season.rounds.some(item => item.id === result.nrRoundId) ?
    '/round/' + encodeURIComponent(result.nrRoundId) + '/' + route.tab : '/rounds';
}

function graphSession(setQuery, container) {
  const mounts = [];
  let mountedRoot = null;
  const base = ['--cp-accent', '--cp-link', '--cp-success', '--cp-warning', '--cp-danger'];
  const palette = [100, 75, 50, 25].flatMap(weight => base.map(color =>
    weight === 100 ? `var(${color})` : `color-mix(in srgb, var(${color}) ${weight}%, var(--cp-text))`));
  const graph = publicGraph.create({
    app: { querySelectorAll: selector => container()?.querySelectorAll(selector) || [] },
    engine, components, palette, setQuery, pushMount: fn => mounts.push(fn)
  });
  return {
    render(data, query) { mounts.length = 0; mountedRoot = null; graph.reset(); return graph.roundGraph(data, query); },
    mount() {
      const root = container();
      if (root && root !== mountedRoot) { mounts.forEach(fn => fn()); mountedRoot = root; }
      graph.listen();
    },
    destroy() { graph.destroy(); }
  };
}

function reader(projectId, fetch, sitePromise) {
  const source = published.create({ projectId, engine, fetch, sitePromise });
  return Object.assign(source, {
    async photo(id) {
      if (!projectId) throw new Error('This site is not connected to its results database.');
      const url = 'https://firestore.googleapis.com/v1/projects/' + encodeURIComponent(projectId) +
        '/databases/(default)/documents/photos/' + encodeURIComponent(id);
      const response = await fetch(url, { cache: 'no-store' });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error('The published photo could not be loaded.');
      const doc = await response.json();
      if (!doc.fields || !doc.fields.b64 || typeof doc.fields.b64.stringValue !== 'string')
        throw new Error('The published photo is invalid.');
      return doc.fields.b64.stringValue;
    }
  });
}

function profile(models, mode, id, person, photo, width) {
  const display = model.profile(models, mode, id, person);
  if (!display) throw new Error('This published profile is not available.');
  const role = display.roles.length === 2 ? 'Driver & co-driver' : display.roles.length ?
    display.roles[0] === 'driver' ? 'Driver' : 'Co-driver' : 'Competitor';
  const header = components.profileHeader(person, display.name, role,
    display.seasons.map(season => season.year), photo);
  const charts = display.seasons.map(season => season.charts.map(chart =>
    '<div class="chart"><div class="svgwrap">' +
      components.profilePointsSvg(chart.model, chart.row, width, chart.classOnly) + '</div></div>' +
      '<div class="legend-row">' + (chart.classOnly ?
        '<span>Championship points · – unavailable / no scored result</span>' :
        '<span>Overall points</span><span>Class points</span>') + '</div>'));
  return components.profile(display, header, charts);
}

function page(season, mode, route, query, site, graph, people) {
  if (!['nr', 'rs'].includes(mode)) throw new Error('Unsupported competition.');
  if (route.kind === 'home') {
    const calendar = model.calendar(season, mode);
    return components.home(model.home(season, mode, site), components.calendar(calendar),
      components.resultsExplorer(calendar, mode));
  }
  if (route.kind === 'crews') {
    const profiles = Object.fromEntries((people?.people || []).map(person => [person.id, person]));
    return components.directory(model.directory(season, mode, profiles));
  }
  if (route.kind === 'about') return components.sources(model.sources(season, mode));
  if (route.kind === 'info') {
    const rules = season.raw && season.raw.rallyesport && season.raw.rallyesport.ruleset;
    const metadata = rules ? { ruleset: { title: rules.title, sourceUrl: rules.sourceUrl,
      issueDate: rules.issueDate, version: rules.version } } : null;
    return components.information(model.information(season, mode, site, metadata), components.siteChannels(site));
  }
  if (route.kind === 'rounds') return components.rounds(model.calendar(season, mode));
  if (route.kind === 'rs-tables') {
    if (mode !== 'rs') throw new Error('RallyeSport tables require the RS competition.');
    return components.rallyeSportTables(season);
  }
  if (route.kind === 'standings')
    return components.standings(model.standings(season, mode, route.role, query));
  const display = route.kind === 'rs-event' ?
    model.eventResult(season, route.id, route.tab, query) :
    model.result(season, mode, route.id, route.tab, query);
  if (!display) throw new Error('This published result is not available.');
  let content = route.tab === 'classification' ? components.resultClassification(display) : '';
  if (route.tab !== 'classification' && display.published && display.graph) {
    if (!display.graph.entries.some(entry => entry.times.some(time => time != null)))
      content += '<div class="callout warn"><div><b>No stage timing is published for this result.</b><p>Stage-time graphs and comparisons are unavailable. Any published official final positions and totals remain available; missing times are not inferred.</p></div></div>';
    if (query.m === 'spos' && !display.graph.entries.some(entry => entry.stagePos.some(pos => pos != null)))
      content += '<div class="callout warn"><div>No official stage positions are published for this result. This metric is unavailable; ranks are not inferred from times.</div></div>';
    if (route.tab === 'stages') content += components.stageTable(display.graph);
    else {
      if (!graph) throw new Error('The published graph is unavailable.');
      content += graph.render(display.graph, query);
    }
  }
  return components.resultShell(display, content);
}

module.exports = { reader, page, profile, graphSession, activeNotice, navigationPath };
