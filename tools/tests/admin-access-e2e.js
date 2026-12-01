/* Synthetic-only browser regression. All non-local traffic is intercepted. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const E = require('../../assets/engine.js');
const AI = require('../../assets/ai-import.js');
const MI = require('../../assets/membership-identifiers.js');
const fixtures = require('./ai-fixtures.js').docs();
fixtures['data/site.json'].analytics = { enabled: true, measurementId: 'G-' + 'A'.repeat(10) };
const workingSeason = fixtures['data/seasons/2026/season.json'];
const workingPeople = fixtures['data/people.json'];
workingSeason.rounds[0].results = true;
workingPeople.people.push(
  { id: 'blake-example', name: 'Blake Example', aliases: [], bio: '', photo: '', links: {} },
  { id: 'blake-duplicate', name: 'Blake Duplicated', aliases: [], bio: '', photo: '', links: {} },
  { id: 'casey-match', name: 'Casey Match', aliases: [], bio: '', photo: '', links: {} },
  { id: 'drew-match', name: 'Drew Match', aliases: [], bio: '', photo: '', links: {} },
  { id: 'row-test', name: 'Test Entrant', aliases: [], bio: '', photo: '', links: {} }
);
const nrRound = { id: 'R1', title: 'Synthetic NR classification', status: 'Final Official Classification',
  stages: ['SS1', 'SS2'], source: { file: 'nr.pdf', url: 'https://example.com/nr.pdf' }, notes: [], entries: [
    { car: '1', driver: 'Alex Test', codriver: 'Blake Example', class: 'OPEN', status: 'classified', pos: 1,
      times: ['01:10.0', null], stagePos: [null, null], total: '02:30.0', pen: null },
    { car: '3', driver: 'Casey Match', codriver: 'Drew Match', class: 'OPEN', status: 'classified', pos: 2,
      times: ['02:00.0', '03:00.0'], stagePos: [null, null], total: '05:00.0', pen: null }
  ] };
workingSeason.rallyesport = {
  ruleset: { code: 'clubman-sprint-2026-v1', year: 2026,
    title: '2026 MSA RallyeSport Association Club Standing Supplementary Regulations — Rallysprint',
    version: 1, issueDate: '2026-07-09',
    sourceUrl: 'https://www.motorsport.co.za/wp-content/uploads/2026/07/2026-MSA-RallyeSport-Association-SSRs-V1.pdf' },
  events: [{ id: 'synthetic-rs-event', name: 'Synthetic RS event', dates: 'Synthetic date',
    rulesetConfirmed: true, rulesetEvidence: 'Synthetic event applicability', countsForChampionship: true,
    championshipEvidence: 'Synthetic championship status', doublePoints: false }],
  starterMinimumReview: { minimum: 6, reviewed: true, evidence: 'Synthetic user-reported review; no written amendment supplied.' },
  membershipReview: {
    sourceDate: '2026-11-09', reviewed: true, evidence: 'Synthetic reviewed membership roster.',
    people: Object.fromEntries(workingPeople.people.map(person => [person.id, { status: 'eligible', basis: 'membership-sheet' }]))
  },
  nonScoringPeople: ['blake-duplicate'],
  results: [{ id: 'synthetic-rs-result', eventId: 'synthetic-rs-event', title: 'Synthetic official classification',
    status: 'Final classification', nrRoundId: 'R1',
    source: { file: 'Synthetic attached source title', description: 'Synthetic official final classification' },
    notes: [], stages: [{ id: 'ss1', label: 'SS1', nrStage: 'SS1' }, { id: 'ss2', label: 'SS2', nrStage: 'SS2' }],
    entries: [
      { car: '1', driver: 'Alex Test', codriver: 'Blake Example', class: 'RS2', status: 'classified', pos: 1, classPos: 1,
        total: '02:30.0', penalty: null, times: ['01:11.0', null], stagePos: [1, null], invited: false },
      { car: '3', driver: 'Casey Match', codriver: 'Drew Match', class: '2WD<SVG ONLOAD="WINDOW.RSXSS=1">', status: 'classified', pos: 2, classPos: 2,
        total: '05:00.0', penalty: null, times: [null, null], stagePos: [null, null], invited: false },
      { car: '99', driver: 'Test Entrant', codriver: '', class: 'TEST', status: 'TEST', pos: null, classPos: null,
        total: null, penalty: null, times: [null, null], stagePos: [null, null], invited: false }
    ] }]
};
if (process.env.NRR_MANUAL_RS_ONLY === '1' || process.env.NRR_WORKSHEET_ONLY === '1') {
  workingSeason.rallyesport.events.push({ id: 'synthetic-manual', name: 'Synthetic manual event',
    dates: '', countsForChampionship: false });
}
if (process.env.NRR_WORKSHEET_ONLY === '1') {
  workingSeason.rounds.push({ id: 'R2', eventId: workingSeason.events[0].id, day: 'Synthetic', date: '', results: false });
  const prep = { version: 1, events: [], programmes: [], entries: [] };
  for (const mode of ['nr', 'rs']) {
    const seasonId = `season:${mode}:2026`, programmeId = `programme-${mode}`;
    prep.events.push({ id: `event-${mode}`, seasonId, name: `Synthetic ${mode} plan`, date: '', venue: '' });
    prep.programmes.push({ id: programmeId, seasonId, eventId: `event-${mode}`, name: `Synthetic ${mode} programme`,
      runs: [{ id: 'run-1', label: 'SS1', included: true }], startList: [] });
    prep.entries.push({ id: `entry-${mode}`, programmeId, car: '91', driverId: null, driverLabel: 'Alex Test',
      codriverId: null, codriverLabel: '', className: mode === 'nr' ? 'OPEN' : 'RS2', vehicleId: null, vehicleLabel: '' });
  }
  fixtures[AI.preparationPath] = prep;
  prep.worksheets = [
    AI.preparationWorksheet(fixtures, 'programme-nr', 2026, 'nr', 'R2', 'R2'),
    AI.preparationWorksheet(fixtures, 'programme-rs', 2026, 'rs', 'synthetic-manual', 'synthetic-worksheet-result')
  ];
}
const repo = path.resolve(__dirname, '..', '..');
const prefix = 'projects/nr-synthetic/databases/(default)/documents/';
const docs = new Map(), writes = [], external = [], errors = [];
const field = value => ({ stringValue: JSON.stringify(value) });
function put(key, fields) { docs.set(key, { name: prefix + key, fields, updateTime: '2027-01-01T00:00:00Z' }); }
put('docs/site', { json: field(fixtures['data/site.json']) });
put('docs/people', { json: field(fixtures['data/people.json']) });
put('docs/season_2026', { json: field(fixtures['data/seasons/2026/season.json']) });
const privateNumbers = { format: MI.numbersFormat, version: 1,
  people: { 'alex-test': { msaNumber: '00001', rsNumbers: ['00002'] } } };
put('docs/membership_numbers', { json: field(privateNumbers) });
put('docs/round_2026_R1', { json: field(nrRound) });
if (fixtures[AI.preparationPath]) put('docs/v2_preparation', { json: field(fixtures[AI.preparationPath]) });
put('public/site', { json: field(fixtures['data/site.json']) });
put('public/people', { json: field(fixtures['data/people.json']) });
put('public/season_2026', { json: field({ season: AI.projectPublic(workingSeason, workingPeople), rounds: { R1: nrRound } }) });
const historicalSeason = JSON.parse(JSON.stringify(workingSeason));
delete historicalSeason.rallyesport;
put('history/rs-overwrite-1', { group: { stringValue: 'rs-overwrite-1' }, at: { stringValue: '2026-12-01T00:00:00Z' },
  by: { stringValue: 'Synthetic User' }, message: { stringValue: 'Older NR season update' },
  path: { stringValue: 'data/seasons/2026/season.json' }, kind: { stringValue: 'update' },
  before: { stringValue: JSON.stringify(historicalSeason) }, after: { stringValue: JSON.stringify(workingSeason) } });
put('history/membership-import-1', { group: { stringValue: 'membership-import-1' }, at: { stringValue: '2026-12-02T00:00:00Z' },
  by: { stringValue: 'Synthetic User' }, message: { stringValue: 'Synthetic private number import' },
  path: { stringValue: 'data/membership-numbers.json' }, kind: { stringValue: 'create' },
  before: { stringValue: null }, after: { stringValue: JSON.stringify(privateNumbers) } });
put('config/admins', { emails: { arrayValue: { values: [{ stringValue: 'admin@example.com' }] } } });
put('config/revision', { n: { integerValue: '1' } });

async function main() {
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const server = http.createServer((req, res) => {
    const file = path.resolve(repo, '.' + new URL(req.url, 'http://localhost').pathname);
    if (!file.startsWith(repo + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
    const type = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml' }[path.extname(file)];
    res.writeHead(200, { 'Content-Type': type || 'application/octet-stream' }); fs.createReadStream(file).pipe(res);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH });
  let release, waiting, block = false, denyAdmins = false, removeAdmin = false, rejectRsWarning = false;
  try {
    const ctx = await browser.newContext();
    await ctx.addInitScript(() => {
      let current = sessionStorage.getItem('synthetic-user') || '', listener = () => {};
      function user() { return current ? { email: current, name: 'Synthetic User', photo: '' } : null; }
      window.testAuth = {
        select: email => { window.testEmail = email; },
        change: email => { current = email; if (email) sessionStorage.setItem('synthetic-user', email); else sessionStorage.removeItem('synthetic-user'); listener(user()); },
        fail: value => { window.testFailure = value; }
      };
      window.NR_TEST_AUTH = {
        ready: () => Promise.resolve(), user,
        observe: fn => { listener = fn; fn(user()); },
        signIn: () => window.testFailure ? Promise.reject(new Error('Synthetic sign-in failure')) :
          (window.testAuth.change(window.testEmail || 'admin@example.com'), Promise.resolve(user())),
        signOut: () => { window.testAuth.change(''); return Promise.resolve(); },
        token: () => window.testTokenFailure ? Promise.reject(new Error('Synthetic token failure')) : Promise.resolve(current ? 'fake:' + current : null)
      };
    });
    await ctx.route('**/*', async route => {
      const req = route.request(), url = req.url();
      if (url === base + '/assets/firebase-config.js') return route.fulfill({ contentType: 'text/javascript', body: 'window.NR_FIREBASE={projectId:"nr-synthetic",apiKey:"fake",authDomain:"nr-synthetic.firebaseapp.com"};' });
      if (url.startsWith(base + '/')) return route.continue();
      if (!url.startsWith('https://firestore.googleapis.com/')) { external.push(url); return route.abort(); }
      const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      const rel = new URL(url).pathname.split('/documents')[1], key = rel.slice(1);
      const authorized = req.headers().authorization === 'Bearer fake:admin@example.com';
      let status = 200, body;
      if (req.method() !== 'GET') {
        writes.push({ rel, body: req.postData() }); body = { writeResults: [] };
      } else if ((!key.startsWith('public/') && !authorized) || (key === 'config/admins' && denyAdmins)) {
        status = 403; body = { error: { status: 'PERMISSION_DENIED' } };
      } else {
        if (block && key === 'public/site') {
          block = false; waiting(); await new Promise(resolve => { release = resolve; });
        }
        if (key === 'config/admins' && removeAdmin) body = { fields: { emails: { arrayValue: { values: [] } } } };
        else if (!key.includes('/')) body = { documents: [...docs.entries()].filter(([k]) => k.startsWith(key + '/')).map(([, d]) => d) };
        else if (docs.has(key)) body = docs.get(key);
        else { status = 404; body = {}; }
      }
      await route.fulfill({ status, headers, contentType: 'application/json', body: JSON.stringify(body) });
    });
    const page = await ctx.newPage(), dialogs = [], dialogWaiters = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('dialog', async d => {
      dialogs.push(d.message());
      if (dialogWaiters.length) dialogWaiters.shift()(d.message());
      if (d.type() === 'prompt' && /private source and identity reconciliation/.test(d.message())) await d.accept('Synthetic source and identities checked');
      else if (rejectRsWarning && /RallyeSport data/.test(d.message())) await d.dismiss();
      else await d.accept();
    });
    const signin = () => page.locator('#signInBtn').waitFor();
    const admin = () => page.locator('.adm-main').waitFor();
    const nextDialogMessage = () => new Promise(resolve => dialogWaiters.push(resolve));
    const absent = async () => {
      await signin();
      assert.equal(await page.locator('meta[name="robots"]').getAttribute('content'), 'noindex, nofollow');
      assert.equal(await page.locator('link[rel="icon"][type="image/png"]').getAttribute('href'), '../assets/nr-logo-favicon.png');
      assert.equal(await page.locator('#demoBtn, .adm-main, .demo-bar, .adm-nav').count(), 0);
      assert.ok(await page.locator('.site-disclosure').isVisible());
    };
    if (process.env.NRR_V2_SMOKE_ONLY === '1') {
      await page.goto(base + '/admin/index.html#/');
      await signin(); await page.click('#signInBtn'); await admin();
      await page.locator('#openV2Btn').click();
      const workspace = page.frameLocator('#adminV2Frame');
      await workspace.getByRole('heading', { name: 'A calmer rally day starts here.' }).waitFor();
      assert.match(await workspace.getByLabel('Season').locator('option:checked').innerText(), /Northern Regions Rally/);
      await workspace.getByRole('button', { name: 'Results & standings', exact: true }).click();
      await workspace.getByRole('heading', { name: 'Results & standings' }).waitFor();
      assert.equal(await workspace.getByRole('heading', { name: /synthetic.*PDF|incomplete effective PDF/i }).count(), 0);
      await workspace.getByRole('button', { name: 'Entries & timing', exact: true }).click();
      await workspace.getByRole('button', { name: '1 Alex Test', exact: true }).click();
      await workspace.getByRole('heading', { name: 'Assign class to car 1' }).waitFor();
      await workspace.getByLabel('Assigned class').fill('CLUB-B');
      await workspace.getByRole('button', { name: 'Review class draft' }).click();
      await workspace.getByRole('button', { name: 'Stage reviewed changes' }).click();
      await workspace.getByRole('button', { name: 'Return to existing admin' }).click();
      await page.locator('#adminV2Frame').waitFor({ state: 'detached' });
      assert.deepEqual(writes, []);
      assert.deepEqual(external, []);
      assert.deepEqual(errors, []);
      console.log('V2 admin class assignment staged with synthetic data; no provider writes.');
      return;
    }
    if (process.env.NRR_WORKSHEET_ONLY === '1') {
      await page.goto(base + '/admin/index.html#/results/R2');
      await signin(); await page.click('#signInBtn'); await admin();
      await page.evaluate(() => { location.hash = '#/results/R2'; });
      await page.waitForFunction(() => document.querySelector('main')?.getAttribute('data-admin-route') === '#/results/R2');
      const sheet = page.locator('#preparationWorksheet');
      await sheet.waitFor();
      await sheet.getByLabel('Worksheet classification title').fill('Synthetic NR classification');
      await sheet.getByLabel('Worksheet classification status').fill('Provisional classification');
      await sheet.getByLabel('Status 1').selectOption('classified');
      await sheet.getByLabel('Overall position 1').fill('1');
      await sheet.getByLabel('SS1 time 1').fill('1:02.0');
      await sheet.getByLabel('Total 1').fill('1:02.0');
      await page.evaluate(() => { location.hash = '#/'; });
      await page.waitForFunction(() => document.querySelector('main')?.getAttribute('data-admin-route') === '#/');
      const firstDownload = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Download a backup', exact: true }).click();
      const saved = JSON.parse(fs.readFileSync(await (await firstDownload).path(), 'utf8')).docs;
      assert.equal(saved[AI.preparationPath].worksheets[0].entries[0].total, '1:02.0');
      assert.equal(saved['data/seasons/2026/rounds/R2.json'], undefined);
      put('docs/v2_preparation', { json: field(saved[AI.preparationPath]) });
      await page.goto(base + '/admin/index.html#/results/R2');
      await admin(); await page.locator('#preparationWorksheet').waitFor();
      assert.equal(await page.locator('#preparationWorksheet').getByLabel('Total 1').inputValue(), '1:02.0');
      await page.locator('#stagePreparationWorksheet').click();
      await page.getByText('Private results worksheet retained').waitFor();
      await page.evaluate(() => { location.hash = '#/rallyesport/events/synthetic-manual'; });
      await page.waitForFunction(() => document.querySelector('main')?.getAttribute('data-admin-route') === '#/rallyesport/events/synthetic-manual');
      const rs = page.locator('#preparationWorksheet');
      await rs.getByLabel('Worksheet classification title').fill('Synthetic RS classification');
      await rs.getByLabel('Worksheet classification status').fill('Provisional classification');
      await rs.getByLabel('Status 1').selectOption('classified');
      await rs.getByLabel('Overall position 1').fill('1');
      await rs.getByLabel('Class position 1').fill('1');
      await rs.getByLabel('SS1 time 1').fill('1:02.0');
      await rs.getByLabel('Total 1').fill('1:02.0');
      await page.locator('#stagePreparationWorksheet').click();
      await page.getByText('Private results worksheet retained').waitFor();
      await page.evaluate(() => { location.hash = '#/'; });
      await page.waitForFunction(() => document.querySelector('main')?.getAttribute('data-admin-route') === '#/');
      const finalDownload = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Download a backup', exact: true }).click();
      const staged = JSON.parse(fs.readFileSync(await (await finalDownload).path(), 'utf8')).docs;
      assert.equal(staged['data/seasons/2026/rounds/R2.json'].entries[0].status, 'classified');
      const result = staged['data/seasons/2026/season.json'].rallyesport.results.find(item => item.eventId === 'synthetic-manual');
      assert.equal(result.entries[0].total, '1:02.0');
      assert.equal(result.source.manualEntry, true);
      assert.equal(staged[AI.preparationPath].worksheets.length, 2);
      assert.deepEqual(writes, []);
      assert.deepEqual(external, []);
      assert.deepEqual(errors, []);
      console.log('Private NR and RS worksheet browser handoffs passed using synthetic data; no writes.');
      return;
    }
    if (process.env.NRR_MANUAL_RS_ONLY === '1') {
      const visitManual = async hash => {
        await page.evaluate(value => { location.hash = value; }, hash);
        await page.waitForFunction(value => document.querySelector('main')?.getAttribute('data-admin-route') === value, hash);
      };
      await page.goto(base + '/admin/index.html#/rallyesport/events/synthetic-manual');
      await signin(); await page.click('#signInBtn'); await admin();
      await visitManual('#/rallyesport/events/synthetic-manual');
      await page.locator('#rsAddClassification').click();
      assert.equal(await page.getByLabel('Classification title').inputValue(), '');
      assert.equal(await page.getByLabel('Printed finality/status').inputValue(), '');
      assert.equal(await page.getByLabel('Source file/title').inputValue(), '');
      assert.equal(await page.getByLabel('Official source URL').inputValue(), '');
      await page.getByLabel('Classification title').fill('Synthetic manual classification');
      await page.getByLabel('Printed finality/status').fill('Provisional classification');
      await visitManual('#/rallyesport/events/synthetic-manual/stages');
      await page.getByRole('button', { name: '+ Add selected RS stage' }).click();
      await visitManual('#/rallyesport/events/synthetic-manual/rows');
      await page.getByRole('button', { name: '+ Add classification row' }).click();
      assert.equal(await page.getByLabel('Printed RS category').inputValue(), '');
      assert.equal(await page.getByLabel('Printed RS status').inputValue(), 'unreviewed');
      await page.getByLabel('Car', { exact: true }).fill('301');
      await page.getByLabel('Driver profile name', { exact: true }).fill('Alex Test');
      await page.getByLabel('Printed RS category').fill('RS2');
      await page.getByLabel('Printed RS status').fill('classified');
      await page.getByLabel('Printed RS status').press('Tab');
      await page.getByLabel('Official overall position').fill('1');
      await page.getByLabel('Official overall position').press('Tab');
      await page.getByLabel('Official class position').fill('1');
      await page.getByLabel('Official total').fill('1:02.0');
      await page.getByLabel('Stage times in selected-stage order').fill('1:02.0');
      await visitManual('#/rallyesport/events/synthetic-manual/source');
      await page.locator('#rsClassOrderConfirm').click();
      const reviewStatus = await page.locator('#rsClassOrderStatus').innerText();
      const notice = await page.locator('#toasts').count() ? await page.locator('#toasts').innerText() : '';
      assert.equal(reviewStatus, 'Reviewed snapshot matches.', notice);
      await visitManual('#/');
      const downloadEvent = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Download a backup', exact: true }).click();
      const backup = JSON.parse(fs.readFileSync(await (await downloadEvent).path(), 'utf8')).docs;
      const result = backup['data/seasons/2026/season.json'].rallyesport.results.find(item =>
        item.eventId === 'synthetic-manual');
      assert.equal(result.source.manualEntry, true);
      assert.equal(result.source.file, '');
      assert.equal(result.source.url, '');
      assert.equal(E.rallyeSportClassOrder(result).status, 'ready');
      assert.equal(result.entries[0].class, 'RS2');
      assert.equal(result.entries[0].status, 'classified');
      const publicSite = JSON.parse(docs.get('public/site').fields.json.stringValue);
      publicSite.analytics.enabled = false;
      put('public/site', { json: field(publicSite) });
      put('public/season_2026', { json: field({
        season: AI.projectPublic(backup['data/seasons/2026/season.json'], backup['data/people.json']),
        rounds: { R1: nrRound }
      }) });
      const publicPage = await ctx.newPage();
      publicPage.on('pageerror', e => errors.push(e.message));
      await publicPage.goto(base + '/index.html#/2026/rallyesport/' + encodeURIComponent(result.id) + '/classification?competition=rs');
      await publicPage.locator('.result-source-notes summary').click();
      await publicPage.getByText('Classification entered manually; no source reference supplied.', { exact: true }).waitFor();
      await publicPage.close();
      assert.deepEqual(writes, []);
      assert.deepEqual(external, []);
      assert.deepEqual(errors, []);
      console.log('Manual RS admin and public browser checks passed using synthetic data; no writes.');
      return;
    }
    for (const hash of ['', '#/site', '#/publish', '#/history', '#/demo', '#/competitors', '#/logic/rs/rs-members', '#/rallyesport/events']) {
      await page.goto(base + '/admin/index.html' + hash); await absent();
      await page.reload(); await absent();
    }
    await page.evaluate(() => { window.testAuth.fail(true); });
    await page.click('#signInBtn'); await page.getByText('Synthetic sign-in failure').waitFor(); await absent();
    await page.evaluate(() => { window.testAuth.fail(false); window.testAuth.select('stranger@example.com'); });
    await page.click('#signInBtn'); await page.getByText(/this account can.t open the admin/).waitFor(); await absent();
    await page.reload(); await page.getByText(/this account can.t open the admin/).waitFor(); await absent();
    await page.getByRole('button', { name: 'Use a different Google account' }).click(); await absent();
    await page.evaluate(() => window.testAuth.select('admin@example.com'));
    await page.click('#signInBtn'); await admin();
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      assert.deepEqual(await page.locator('.brand-mark').evaluate(async img => { await img.decode(); return [img.getAttribute('src'), img.naturalWidth, img.naturalHeight]; }),
        ['../assets/official-logo.jpg', 270, 143]);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      if (width <= 390) assert.equal(await page.locator('.adm-top .brand').evaluate(el =>
        el.getBoundingClientRect().bottom <= el.parentElement.querySelector('.chg').getBoundingClientRect().top + 1), true);
    }
    const visit = async hash => {
      await page.evaluate(value => { location.hash = value; }, hash);
      await page.waitForFunction(value => location.hash === value && document.querySelector('main')?.getAttribute('data-admin-route') === value, hash);
      await page.locator('.adm-nav a.on').waitFor();
    };
    const catalogue = require('../../assets/admin-logic.js');
    const captureDir = process.env.ADMIN_LOGIC_SCREENSHOT_DIR;
    if (captureDir) fs.mkdirSync(captureDir, { recursive: true });
    const capture = async name => {
      if (captureDir) {
        await page.evaluate(() => scrollTo(0, 0));
        await page.screenshot({ path: path.join(captureDir, name + '.png'), fullPage: true, style: '.toasts { visibility: hidden; }' });
      }
    };
    async function draftBackup() {
      await visit('#/');
      const event = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Download a backup', exact: true }).click();
      const download = await event;
      return JSON.parse(fs.readFileSync(await download.path(), 'utf8')).docs;
    }
    await visit('#/history');
    await page.getByText('Older NR season update').waitFor();
    const membershipUndo = page.locator('tr').filter({ hasText: 'Synthetic private number import' });
    await membershipUndo.getByRole('button', { name: 'Undo' }).click();
    await page.waitForFunction(() => location.hash === '#/publish');
    assert.equal((await draftBackup())['data/membership-numbers.json'], undefined,
      'undo restores the exact recorded absence of a newly created private sidecar');
    await page.reload(); await admin();
    await visit('#/competitor/casey-match');
    await page.getByLabel('MSA number').fill('00123');
    await page.getByLabel('RS numbers').fill('00456');
    await page.getByLabel('RS numbers').press('Tab');
    assert.equal(await page.getByLabel('MSA number').inputValue(), '00123');
    assert.equal(await page.getByLabel('RS numbers').inputValue(), '00456');
    const importBackup = await draftBackup();
    assert.equal(importBackup['data/membership-numbers.json'].people['casey-match'].msaNumber, '00123');
    assert.equal(importBackup['data/membership-numbers.json'].people['alex-test'].msaNumber, '00001');
    assert.match(await page.locator('main').innerText(), /this backup includes admin-only MSA\/RS numbers/i);
    assert.doesNotMatch(JSON.stringify(docs.get('public/people')), /00123|00456|00001|00002/);
    await visit('#/publish');
    await page.getByText('This publication/backup contains admin-only MSA/RS numbers', { exact: false }).waitFor();
    assert.equal(writes.length, 0, 'editing private fields does not publish');
    const originalDraft = await draftBackup();
    for (const scheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.evaluate(theme => document.documentElement.setAttribute('data-theme', theme), scheme);
      for (const width of [320, 390, 768, 1440]) {
        await page.setViewportSize({ width, height: 1000 });
        await visit('#/logic/nr/nr-finality');
        assert.equal(await page.locator('#logicTopicTitle').innerText(), 'NR source finality is not MSA confirmation');
        assert.equal(await page.locator('#logicTopicTitle').evaluate(el => el === document.activeElement), true);
        const evidence = page.locator('.logic-evidence').first();
        await evidence.locator('summary').focus();
        await page.keyboard.press('Enter');
        assert.equal(await evidence.getAttribute('open'), '');
        assert.match(await evidence.locator('a').first().getAttribute('href'), new RegExp('/blob/' + catalogue.baseline + '/.*#L\\d+-L\\d+'));
        assert.match(await evidence.innerText(), /audited immutable revision/);
        await page.keyboard.press('Enter');
        await capture('explorer-nr-' + width + '-' + scheme);
        await visit('#/logic/rs/rs-roles');
        await capture('explorer-rs-' + width + '-' + scheme);
        await page.locator('#logicSearch').fill('co-driver');
        assert.ok(await page.locator('[data-logic-topic]:visible').count() > 0);
        assert.match(await page.locator('#logicSearchStatus').innerText(), /across both competitions/);
        await page.locator('#logicSearch').fill('no such decision here');
        assert.equal(await page.locator('[data-logic-topic]:visible').count(), 0);
        assert.match(await page.locator('#logicSearchStatus').innerText(), /^0 topics/);
        await page.locator('#logicSearch').fill('');
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        await visit('#/logic/nr/nr-national-entry');
        assert.match(await page.locator('.logic-topic').innerText(), /classified or DNF/);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        await visit('#/logic/rs/rs-class-display');
        assert.match(await page.locator('.logic-topic').innerText(), /retains any printed class position/);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      }
    }
    for (const topic of catalogue.topics) {
      await visit('#/logic/' + topic.group + '/' + topic.id);
      assert.equal(await page.locator('#logicTopicTitle').innerText(), topic.title);
      assert.equal(await page.locator('.logic-flow > li').count(), topic.nodes.length);
      assert.equal(await page.locator('.logic-explorer [data-k], .logic-explorer [data-act]').count(), 0);
    }
    await visit('#/logic/rs/rs-roles');
    await page.locator('.logic-branch a').first().click();
    await page.waitForFunction(() => document.querySelector('main')?.getAttribute('data-admin-route') === '#/logic/rs/rs-points');
    assert.match(await page.locator('#logicTopicTitle').innerText(), /zero and unavailable/);
    await page.goBack();
    await page.waitForFunction(() => document.querySelector('main')?.getAttribute('data-admin-route') === '#/logic/rs/rs-roles');
    assert.match(await page.locator('#logicTopicTitle').innerText(), /score independently/);
    await page.getByRole('link', { name: 'RallyeSport', exact: true }).first().click();
    await page.locator('.rs-work-nav').waitFor();
    assert.deepEqual(await draftBackup(), originalDraft, 'browsing every rule and RS landing preserves the entire working dataset');
    for (const route of ['#/results/R1', '#/rallyesport/events/synthetic-rs-event/source']) {
      await visit(route);
      await page.getByLabel('Private confirmation evidence').fill('Synthetic explicit final confirmation');
      await page.getByRole('button', { name: 'Confirm current finality' }).click();
      await page.getByText('Current-finality review matches this snapshot.').waitFor();
      const backup = await draftBackup();
      const record = route.startsWith('#/results/') ? backup['data/seasons/2026/rounds/R1.json'] :
        backup['data/seasons/2026/season.json'].rallyesport.results[0];
      assert.equal(record.currentFinalityReview.confirmedFinal, true);
      assert.equal(record.currentFinalityReview.evidence, 'Synthetic explicit final confirmation');
      await visit(route);
      await page.getByRole('button', { name: 'Remove current-finality review' }).click();
    }
    assert.deepEqual(await draftBackup(), originalDraft, 'reversible finality reviews do not mutate source or scoring data');
    for (const scheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.evaluate(theme => document.documentElement.setAttribute('data-theme', theme), scheme);
      for (const width of [320, 390, 768, 1440]) {
        await page.setViewportSize({ width, height: 1000 });
        for (const route of ['setup', 'eligibility', 'checks', 'events/synthetic-rs-event/event', 'events/synthetic-rs-event/source',
          'events/synthetic-rs-event/stages', 'events/synthetic-rs-event/rows', 'events/synthetic-rs-event/preview']) {
          await visit('#/rallyesport/' + route);
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, route + ' fits ' + width);
          assert.equal(await page.locator('.form-grid .form-grid').count(), 0, 'no nested misaligned grids');
          assert.equal(await page.locator('.rs-pane').evaluateAll(panes => panes.every(pane => !!pane.closest('article.rs-editor'))), true);
          if (route.startsWith('events/')) {
            assert.equal(await page.locator('#rsEventSwitch').inputValue(), 'synthetic-rs-event');
            assert.equal(await page.locator('.rs-event-list').count(), 0, 'selected editor does not repeat the season event cards');
          }
          if (route.endsWith('/rows')) {
            const disclosure = page.locator('.rs-crew-row').first();
            await disclosure.locator('summary').focus(); await page.keyboard.press('Enter');
            assert.equal(await disclosure.evaluate(el => el.open), true);
            await page.getByLabel('Invitation status').first().focus();
            await page.getByLabel('Invitation status').first().selectOption('true');
            assert.equal(await disclosure.evaluate(el => el.open), true, 'rerender preserves expanded rows');
            assert.equal(await page.getByLabel('Invitation status').first().evaluate(el => el === document.activeElement), true, 'select focus survives rerender');
            await page.getByLabel('Invitation status').first().selectOption('false');
            if ([390, 1440].includes(width)) await capture('rs-editor-' + width + '-' + scheme);
            await disclosure.locator('summary').focus(); await page.keyboard.press('Enter');
          }
          if (route === 'eligibility') {
            await page.locator('#rsMemberSearch').fill('alex');
            assert.equal(await page.locator('.rs-member:visible').count(), 1);
            await page.locator('#rsMemberSearch').fill('');
          }
        }
      }
    }
    assert.deepEqual(await draftBackup(), originalDraft, 'task navigation and reversible synthetic controls preserve the dataset');
    assert.equal(writes.length, 0);
    const rsEvent = '#/rallyesport/events/synthetic-rs-event/';
    const openRows = async () => {
      await visit(rsEvent + 'rows');
      await page.locator('.rs-pane:not([hidden]) h4').waitFor();
      await page.locator('.rs-crew-row').evaluateAll(rows => rows.forEach(row => { row.open = true; }));
    };
    await visit('#/rallyesport/setup');
    await page.getByText('Ruleset evidence').waitFor();
    const starterThreshold = page.getByLabel('Threshold used for RS event points');
    const starterEvidence = page.getByLabel('Six-starter review evidence');
    const membershipStatus = page.getByLabel('Membership eligibility for Alex Test');
    const membershipBasis = page.getByLabel('Decision basis for Alex Test');
    const membershipEvidence = page.getByLabel('Private override provenance for Alex Test');
    assert.equal(await starterThreshold.inputValue(), 'six');
    assert.match(await starterEvidence.inputValue(), /Synthetic user-reported review/);
    await visit('#/rallyesport/eligibility');
    assert.equal(await membershipStatus.inputValue(), 'eligible');
    assert.equal(await membershipBasis.inputValue(), 'membership-sheet');
    assert.equal(await membershipEvidence.isDisabled(), true);
    await membershipBasis.selectOption('user-confirmed');
    assert.equal(await membershipEvidence.isDisabled(), false);
    await membershipEvidence.fill('Synthetic separate user-confirmed provenance.');
    assert.equal(await membershipEvidence.inputValue(), 'Synthetic separate user-confirmed provenance.');
    await membershipStatus.selectOption('missing-license');
    assert.equal(await membershipStatus.inputValue(), 'missing-license');
    await membershipStatus.selectOption('eligible');
    await membershipBasis.selectOption('membership-sheet');
    assert.equal(await membershipEvidence.inputValue(), '');
    assert.equal(await membershipEvidence.isDisabled(), true,
      'changing away from a user-confirmed override clears and disables its private per-person evidence');
    await visit('#/rallyesport/setup');
    await starterThreshold.selectOption('ssr-v1');
    assert.equal(await starterEvidence.isDisabled(), true, 'evidence control is disabled for the SSR baseline');
    await starterThreshold.selectOption('six');
    assert.equal(await starterEvidence.isDisabled(), false, 'evidence control is enabled for the six-starter review');
    await starterEvidence.fill('Synthetic user-reported review; no written amendment supplied.');
    await visit(rsEvent + 'source');
    assert.equal(await page.getByLabel('Source file/title').inputValue(), 'Synthetic attached source title');
    assert.equal(await page.getByLabel('Official source URL').inputValue(), '');
    assert.equal(await page.getByLabel('Source description').inputValue(), 'Synthetic official final classification');
    const unsafeCategoryLabel = 'Scoring class for printed 2WD<SVG ONLOAD="WINDOW.RSXSS=1">';
    await page.getByLabel(unsafeCategoryLabel).selectOption('RS2');
    assert.equal(await page.locator('svg[onload]').count(), 0, 'printed categories render as text, not executable markup');
    await page.getByLabel('Scoring-class mapping evidence').fill('Synthetic event-specific mapping evidence');
    await openRows();
    assert.equal(await page.getByLabel('Printed RS category').nth(2).inputValue(), 'TEST');
    assert.equal(await page.getByLabel('Printed RS status').nth(2).inputValue(), 'TEST');
    await page.getByLabel('Printed vehicle/model (optional)').first().fill('Synthetic RS source model');
    assert.equal(await page.getByLabel('Printed RS category').nth(1).inputValue(), '2WD<SVG ONLOAD="WINDOW.RSXSS=1">');
    const stageTimes = page.locator('input[placeholder^="e.g. 01:23.45"]');
    await stageTimes.nth(0).fill('01:11.0');
    await visit(rsEvent + 'stages');
    await page.getByRole('button', { name: 'Review and copy mapped NR stage times' }).click();
    await page.getByText(/stage times and provenance must align/).waitFor();
    assert.equal(await stageTimes.nth(0).inputValue(), '01:11.0');
    await openRows();
    await stageTimes.nth(0).fill('01:11.0, ');
    await visit(rsEvent + 'stages');
    await page.getByRole('button', { name: 'Review and copy mapped NR stage times' }).click();
    await page.getByText(/Copied 2 reviewed blank RS stage value/).waitFor();
    const review = dialogs[dialogs.length - 1];
    assert.match(review, /New blank RS times to copy: 2/);
    assert.match(review, /Conflicting existing RS times \(left unchanged\): 1/);
    assert.match(review, /Missing mapped NR observations \(left unchanged\): 1/);
    assert.match(review, /Unmatched RS-only\/unresolved crews \(preserved\): 1/);
    assert.match(await stageTimes.nth(0).inputValue(), /^01:11\.0, $/);
    assert.equal(await stageTimes.nth(1).inputValue(), '02:00.0, 03:00.0');
    assert.equal(await stageTimes.nth(2).inputValue(), ', ');
    assert.equal(await page.getByLabel('Printed vehicle/model (optional)').first().inputValue(), 'Synthetic RS source model');
    await page.evaluate(() => location.hash = '#/competitor/blake-example');
    await page.getByLabel('Duplicate profile').selectOption('blake-duplicate');
    await page.getByRole('button', { name: 'Merge', exact: true }).click();
    assert.match(dialogs[dialogs.length - 1], /Merge Blake Duplicated into Blake Example/);
    await visit('#/rallyesport/eligibility');
    assert.equal(await page.getByRole('checkbox', { name: /Blake Example — Manual RS scoring exclusion/ }).isChecked(), true);
    assert.equal(await page.getByRole('checkbox', { name: /Blake Duplicated — Manual RS scoring exclusion/ }).count(), 0);
    assert.equal(await page.getByLabel('Membership eligibility for Blake Example').inputValue(), 'eligible');
    assert.equal(await page.getByLabel('Membership eligibility for Blake Duplicated').count(), 0,
      'profile merges move the reviewed membership decision to the surviving stable ID');

    const backupWithoutRs = JSON.parse(JSON.stringify(workingSeason));
    delete backupWithoutRs.rallyesport;
    const oldBackup = { format: 'nr-rally-backup', version: 1, exportedAt: '2026-01-01T00:00:00Z',
      docs: { 'data/site.json': fixtures['data/site.json'], 'data/people.json': workingPeople,
        'data/seasons/2026/season.json': backupWithoutRs }, photos: {} };
    const backupWithoutSeason = { format: 'nr-rally-backup', version: 1, exportedAt: '2025-01-01T00:00:00Z',
      docs: { 'data/site.json': fixtures['data/site.json'], 'data/people.json': workingPeople }, photos: {} };
    await page.evaluate(() => location.hash = '#/');
    await page.getByText('Backups', { exact: true }).waitFor();
    rejectRsWarning = true;
    const oldBackupPrompt = nextDialogMessage(), oldBackupRsWarning = nextDialogMessage();
    await page.locator('label.file-btn').filter({ hasText: 'Restore from a backup' }).locator('input[type=file]')
      .setInputFiles({ name: 'synthetic-pre-rs-backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(oldBackup)) });
    assert.match(await oldBackupPrompt, /Replace the working copy with the backup/);
    assert.match(await oldBackupRsWarning, /source and stage-time evidence.*Non-Scoring RS Member decisions/);
    await visit('#/rallyesport/eligibility');
    assert.equal(await page.getByRole('checkbox', { name: /Blake Example — Manual RS scoring exclusion/ }).isChecked(), true);
    await openRows();
    assert.equal(await stageTimes.nth(0).inputValue(), '01:11.0, ');
    await page.evaluate(() => location.hash = '#/');
    await page.getByText('Backups', { exact: true }).waitFor();
    const deleteSeasonPrompt = nextDialogMessage(), deleteSeasonRsWarning = nextDialogMessage();
    await page.locator('label.file-btn').filter({ hasText: 'Restore from a backup' }).locator('input[type=file]')
      .setInputFiles({ name: 'synthetic-season-deletion-backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backupWithoutSeason)) });
    assert.match(await deleteSeasonPrompt, /Replace the working copy with the backup/);
    assert.match(await deleteSeasonRsWarning, /delete RallyeSport data/);
    rejectRsWarning = false;
    await page.evaluate(() => location.hash = '#/history');
    await page.getByText('Older NR season update').waitFor();
    rejectRsWarning = true;
    const undoUnpublishedPrompt = nextDialogMessage(), undoRsWarning = nextDialogMessage();
    await page.locator('tr').filter({ hasText: 'Older NR season update' })
      .getByRole('button', { name: 'Undo' }).click();
    assert.match(await undoUnpublishedPrompt, /unpublished changes.*Undoing this change/);
    assert.match(await undoRsWarning, /History undo will replace or delete RallyeSport data/);
    rejectRsWarning = false;
    await visit('#/rallyesport/eligibility');
    assert.equal(await page.getByRole('checkbox', { name: /Blake Example — Manual RS scoring exclusion/ }).isChecked(), true);
    await page.reload(); await admin();
    assert.ok(await page.locator('#demoBtn').isVisible());
    await page.click('#demoBtn'); await page.locator('.demo-bar').waitFor();
    assert.match(await page.locator('.demo-bar').innerText(), /Simulation.*nothing is ever saved/);
    await visit('#/events');
    let eventCard = page.locator('.card').filter({ has: page.getByRole('heading', { name: 'Synthetic Event', exact: true }) }).first();
    await eventCard.getByLabel('Noticeboard (Sportity)').fill('https://webapp.sportity.com/event/synthetic');
    await eventCard.getByRole('button', { name: 'Add national entry review' }).click();
    eventCard = page.locator('.card').filter({ has: page.getByRole('heading', { name: 'Synthetic Event', exact: true }) }).first();
    await eventCard.locator('.entry-editor summary').filter({ hasText: 'National entry review' }).click();
    await eventCard.getByLabel('Sportity entry-list PDF URL').fill('https://app-cdn.sportity.com/synthetic.pdf');
    await eventCard.getByLabel('Entry-list PDF SHA-256').fill('a'.repeat(64));
    await eventCard.getByRole('button', { name: '+ Add national crew' }).click();
    await eventCard.locator('.entry-editor summary').filter({ hasText: 'National entry review' }).click();
    await eventCard.getByLabel('National entry car').fill('1');
    await eventCard.getByLabel(/^Driver identity/).selectOption('alex-test');
    await eventCard.getByLabel(/^Co-driver identity/).selectOption('blake-example');
    await eventCard.getByLabel('National entry class').selectOption('NRC3');
    await eventCard.getByRole('button', { name: 'Review current source and classifications' }).click();
    await eventCard.locator('.entry-editor summary').filter({ hasText: 'National entry review' }).click();
    await eventCard.getByText('Review matches the current source and classifications.').waitFor();
    await eventCard.getByLabel('Entry-list PDF SHA-256').fill('b'.repeat(64));
    await visit('#/site'); await visit('#/events');
    eventCard = page.locator('.card').filter({ has: page.getByRole('heading', { name: 'Synthetic Event', exact: true }) }).first();
    await eventCard.locator('.entry-editor summary').filter({ hasText: 'National entry review' }).click();
    await eventCard.getByText('Review is missing or stale; publication is blocked.').waitFor();
    await eventCard.getByRole('button', { name: 'Remove review' }).click();
    await eventCard.getByLabel('Noticeboard (Sportity)').fill('');
    await visit('#/rallyesport/setup');
    await page.locator('details.card').first().locator('summary').click();
    await page.getByText(/Demo data is a public projection/).waitFor();
    await page.evaluate(() => location.hash = '#/publish');
    await page.getByText('Nothing to publish').waitFor();
    await page.evaluate(() => location.hash = '#/');
    await page.locator('#nsYear').fill('2027');
    await page.getByLabel('Copy settings from').selectOption('2026');
    await page.getByRole('button', { name: 'Create season' }).click();
    await page.waitForFunction(() => document.querySelector('#yearSel')?.value === '2027');
    assert.equal(await page.locator('#yearSel').inputValue(), '2027');
    await page.evaluate(() => location.hash = '#/season');
    await page.getByRole('button', { name: 'Open the public site on 2027' }).waitFor();
    await visit('#/rallyesport/setup');
    await page.getByText('No scoring rules are configured for 2027. Do not copy the 2026 profile into another year without applicable regulations.').waitFor();
    await visit('#/rallyesport/events');
    await page.getByText('No RS events are recorded for this season. Adding an RS event does not require adding an NR event.').waitFor();
    assert.equal(await page.getByText('Synthetic RS event', { exact: true }).count(), 0,
      'the real admin rollover does not copy prior-year RS events or classifications');
    await page.locator('#yearSel').selectOption('2026');
    await page.getByText('Synthetic RS event', { exact: true }).waitFor();
    assert.equal(writes.length, 0, 'the rollover rehearsal remains an unpublished demo');
    await visit('#/rallyesport/eligibility');
    await page.locator('details.card').first().locator('summary').click();
    await page.getByText(/Demo data is a public projection/).waitFor();
    await page.getByLabel('Review state').selectOption('true');
    await page.getByLabel('Private source provenance').fill('Synthetic demo-only review evidence; no real roster is available.');
    await page.evaluate(() => location.hash = '#/site'); await page.locator('#activeRallyEnabled').waitFor();
    assert.equal(await page.locator('#addAdminBtn').count(), 0);
    assert.ok(await page.isChecked('#analyticsEnabled'));
    assert.equal(await page.locator('script[src*="googletagmanager"]').count(), 0);
    await page.uncheck('#analyticsEnabled');
    await page.evaluate(() => location.hash = '#/history'); await page.getByText('The history is kept in the database. Sign in to see it.').waitFor();
    await page.evaluate(() => location.hash = '#/site'); await page.locator('#activeRallyEnabled').waitFor();
    await page.getByText('Tagline', { exact: true }).locator('..').locator('input').fill('Synthetic practice change');
    await page.evaluate(() => location.hash = '#/publish'); await page.locator('#pubGo').waitFor();
    assert.equal(await page.locator('#pubGo').isDisabled(), false,
      'synthetic demo review inputs allow validation without treating the public projection as private eligibility evidence');
    await page.click('#pubGo'); await page.getByText(/Demo:.*would have been saved/).waitFor();
    assert.equal(writes.length, 0);
    assert.equal(JSON.parse(docs.get('public/site').fields.json.stringValue).analytics.enabled, true);
    await visit('#/rallyesport/setup');
    await page.getByText('Ruleset evidence').waitFor();
    await page.getByRole('button', { name: /verified 2026 SSR V1/ }).click();
    await visit('#/rallyesport/events');
    await page.getByRole('button', { name: '+ Add RS event' }).click();
    const newRsEvent = page.locator('article').filter({ hasText: 'New RallyeSport event' });
    await newRsEvent.getByLabel('RS event name').waitFor();
    assert.ok(await page.getByText('No NR event association', { exact: true }).count());
    await newRsEvent.getByLabel('Reviewed event starter count (optional)').waitFor();
    await newRsEvent.getByRole('button', { name: '+ Add classification' }).click();
    await newRsEvent.getByLabel('Source file/title').waitFor();
    const newEventPath = page.url().split('#')[1].replace(/\/source$/, '');
    await visit('#' + newEventPath + '/stages');
    assert.equal(await newRsEvent.getByRole('button', { name: '+ Add selected RS stage' }).count(), 1, await page.locator('main').innerText());
    await newRsEvent.getByRole('button', { name: '+ Add selected RS stage' }).click();
    await visit('#' + newEventPath + '/rows');
    await newRsEvent.getByRole('button', { name: '+ Add classification row' }).waitFor();
    await newRsEvent.getByRole('button', { name: '+ Add classification row' }).click();
    await visit('#' + newEventPath + '/source');
    await newRsEvent.getByLabel('Source file/title').waitFor();
    assert.ok(await newRsEvent.getByLabel('Source description').count());
    assert.ok(await newRsEvent.getByLabel('Printed RS category').count());
    assert.ok(await newRsEvent.getByLabel('Printed RS status').count());
    assert.ok(await newRsEvent.locator('.fld').filter({ hasText: 'Printed RS status' }).count());
    assert.ok(await newRsEvent.getByLabel('Separate scoring-finality review').count());
    const finalityReview = newRsEvent.getByLabel('Separate scoring-finality review');
    const finalityEvidence = newRsEvent.getByLabel('Finality-review evidence');
    assert.equal(await finalityEvidence.isDisabled(), true,
      'finality evidence cannot be edited unless the separate review is selected');
    await finalityReview.selectOption('user-confirmed');
    assert.equal(await finalityEvidence.isDisabled(), false);
    await finalityEvidence.fill('Synthetic user-confirmed classification finality.');
    await finalityReview.selectOption('');
    assert.equal(await finalityEvidence.isDisabled(), true,
      'deselecting the review disables its evidence field');
    await finalityEvidence.evaluate(el => {
      el.disabled = false;
      el.value = 'Synthetic text must not reactivate finality.';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.evaluate(() => location.hash = '#/publish');
    await page.locator('#pubGo').waitFor();
    await visit('#' + newEventPath + '/source');
    await newRsEvent.getByLabel('Finality-review evidence').waitFor();
    assert.equal(await finalityReview.inputValue(), '',
      'editing evidence after deselection does not recreate a scoring-finality review');
    assert.equal(await finalityEvidence.isDisabled(), true);
    await visit('#' + newEventPath + '/rows');
    await newRsEvent.getByLabel('Reviewed driver identity (optional)').selectOption('alex-test');
    await newRsEvent.getByLabel('Reviewed co-driver identity (optional)').selectOption('blake-example');
    await newRsEvent.getByLabel('Identity-review evidence').fill('Synthetic reviewed driver and co-driver roles; printed names remain unchanged.');
    await newRsEvent.getByLabel('Row notes').fill('Synthetic unpublished draft survives event switching.');
    await page.locator('#rsEventSwitch').selectOption('synthetic-rs-event');
    await page.waitForFunction(() => document.querySelector('main')?.getAttribute('data-admin-route') === '#/rallyesport/events/synthetic-rs-event/rows');
    await page.locator('#rsEventSwitch').selectOption(newEventPath.split('/').pop());
    await page.waitForFunction(value => document.querySelector('main')?.getAttribute('data-admin-route') === '#' + value + '/rows', newEventPath);
    assert.equal(await newRsEvent.getByLabel('Reviewed driver identity (optional)').inputValue(), 'alex-test');
    assert.equal(await newRsEvent.getByLabel('Row notes').inputValue(), 'Synthetic unpublished draft survives event switching.');
    assert.ok(await page.locator('.fld').filter({ hasText: 'Invitation status' }).count());
    await visit('#/rallyesport/eligibility');
    assert.ok(await page.getByText(/Manual RS scoring exclusion/).count());
    await page.click('#leaveDemoBtn'); await page.locator('.demo-bar').waitFor({ state: 'detached' }); await admin();
    assert.equal(await page.locator('.demo-bar').count(), 0);
    await page.evaluate(() => location.hash = '#/site'); await page.locator('#activeRallyEnabled').waitFor();
    assert.notEqual(await page.getByText('Tagline', { exact: true }).locator('..').locator('input').inputValue(), 'Synthetic practice change');
    assert.ok(await page.isChecked('#analyticsEnabled'));
    assert.equal(await page.locator('script[src*="googletagmanager"]').count(), 0);
    await page.click('#demoBtn'); await page.locator('.demo-bar').waitFor();
    await page.reload(); await admin(); assert.equal(await page.locator('.demo-bar').count(), 0);
    await page.click('#demoBtn'); await page.locator('.demo-bar').waitFor();
    await page.click('#signOutBtn'); await absent();
    await page.reload(); await absent();
    await page.evaluate(() => window.testAuth.select('admin@example.com'));
    await page.click('#signInBtn'); await admin();
    denyAdmins = true;
    await page.click('#demoBtn'); await page.getByText(/database refused/i).first().waitFor(); await absent();
    denyAdmins = false;
    await page.click('#signInBtn'); await admin();
    removeAdmin = true;
    await page.click('#demoBtn'); await page.getByText(/this account can.t open the admin/).waitFor(); await absent();
    removeAdmin = false;
    await page.click('#signInBtn'); await admin();
    const started = new Promise(resolve => { waiting = resolve; }); block = true;
    await page.click('#demoBtn'); await started;
    await page.evaluate(() => window.testAuth.change(''));
    await absent(); release();
    await page.waitForTimeout(200); await absent();
    await page.evaluate(() => window.testAuth.select('admin@example.com'));
    await page.click('#signInBtn'); await admin();
    await page.click('#demoBtn'); await page.locator('.demo-bar').waitFor();
    await page.evaluate(() => window.testAuth.change('stranger@example.com')); await absent();
    await page.getByRole('button', { name: 'Sign in with Google' }).click();
    await admin();
    await page.evaluate(() => { window.testTokenFailure = true; });
    await page.click('#demoBtn'); await page.getByText(/Synthetic token failure/).first().waitFor(); await absent();
    assert.equal(writes.length, 0); assert.deepEqual(external, []); assert.deepEqual(errors, []);
    await ctx.close();
    console.log('Admin access E2E passed: access gates, all ' + catalogue.topics.length + ' logic topics, responsive light/dark RS tasks, keyboard/focus, unchanged drafts, editing/reuse/restore/merge/simulation, refresh, sign-out and delayed-load race; no writes.');
  } finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
}
module.exports = { fixtures, nrRound };
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1; });
