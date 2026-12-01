/* Synthetic published documents only. */
const assert = require('node:assert/strict');
const { test } = require('node:test');
const E = require('../../assets/engine.js');
const AI = require('../../assets/ai-import.js');
const P = require('../../assets/public-model.js');
const C = require('../../assets/public-components.js');
const published = require('../../assets/published-data.js');
const F = require('./ai-fixtures.js');

function reader(documents, requests) {
  return published.create({
    projectId: 'synthetic-project', engine: E,
    fetch: async (url, options) => {
      requests.push({ url, options });
      const id = url.split('/').pop(), value = documents[id];
      return value === undefined ? { status: 404, ok: false } : {
        status: 200, ok: true, json: async () => ({ fields: { json: { stringValue: JSON.stringify(value) } } })
      };
    }
  });
}

test('published reader uses existing NR and RS models for each requested year', async () => {
  const f = F.revisedRallyeSport(true), requests = [];
  const season2026 = AI.projectPublic(f.season, f.people);
  const season2027 = F.season(2027);
  const documents = {
    site: f.docs['data/site.json'], people: f.people,
    season_2026: { season: season2026, rounds: {} },
    season_2027: { season: season2027, rounds: {} }
  };
  const source = reader(documents, requests), context = await source.context();
  for (const year of [2026, 2027]) {
    const model = await source.season(year, context.people);
    const expected = E.buildSeason({ season: documents['season_' + year].season,
      rounds: {}, people: f.people, publicProjection: true });
    expected.year = year;
    for (const mode of ['nr', 'rs']) {
      assert.deepEqual(P.home(model, mode, context.site), P.home(expected, mode, context.site));
      assert.deepEqual(P.standings(model, mode, 'driver', {}), P.standings(expected, mode, 'driver', {}));
    }
  }
  assert.deepEqual(requests.map(item => item.url.split('/').pop()), ['site', 'people', 'season_2026', 'season_2027']);
  assert.ok(requests.every(item => item.url.includes('/documents/public/') && item.options.cache === 'no-store'));
});

test('missing, malformed and mismatched published seasons fail without guessing data', async () => {
  const requests = [], source = reader({ site: {}, people: { people: [] },
    season_2027: { season: F.season(2026), rounds: {} } }, requests);
  await assert.rejects(source.season(2027, { people: [] }), /does not match/);
  await assert.rejects(source.season(2028, { people: [] }), /hasn't been published/);
  await assert.rejects(source.season('../private', { people: [] }), /invalid/);
  assert.equal(requests.length, 2);
  const malformed = published.create({ projectId: 'synthetic-project', engine: E,
    fetch: async () => ({ ok: true, status: 200, json: async () => ({ fields: {} }) }) });
  await assert.rejects(malformed.context(), /published data is invalid/);
});

test('public explorer lists only published rounds and escapes source names', () => {
  const calendar = { events: [{ rounds: [
    { published: true, label: 'R1', event: '<fictional>', state: 'Provisional classification',
      classificationHref: '#/2026/round/R1/classification?competition=nr',
      href: '#/2026/round/R1?competition=nr' },
    { published: false, label: 'R2', event: 'Unpublished', state: 'Not published',
      classificationHref: null, href: '#/2026/round/R2?competition=nr' }
  ] }] };
  const html = C.resultsExplorer(calendar, 'nr');
  assert.match(html, /&lt;fictional&gt;/);
  assert.match(html, /Provisional classification/);
  assert.doesNotMatch(html, /Unpublished/);
  assert.equal(C.resultsExplorer({ events: [] }, 'nr'), '');
});

test('duplicate RS classifications for one event remain unsupported', () => {
  const f = F.revisedRallyeSport(true);
  const source = F.copy(f.season);
  source.rallyesport.results.push({ ...F.copy(source.rallyesport.results[0]),
    id: 'fictional-second', title: 'Second classification' });
  assert.ok(E.validateRallyeSport(source.rallyesport, source, {}, f.people)
    .some(issue => issue.level === 'error' && /duplicates the event classification/.test(issue.msg)));
});
