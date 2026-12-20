/* Synthetic-only browser regression. All non-local traffic is intercepted. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const E = require('../../assets/engine.js');
const AI = require('../../assets/ai-import.js');
const MI = require('../../assets/membership-identifiers.js');
const pdfOnly = process.env.NRR_V2_PDF_ONLY === '1';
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
if (process.env.NRR_V2_SMOKE_ONLY === '1') {
  const { site, season } = AI.createEmptySeason(fixtures, 2027, 2026, false);
  season.events.push({ id: 'existing-rally', name: 'Existing synthetic 2027 rally', short: 'Synthetic',
    venue: '', dates: '', surface: '', links: { entryList: 'https://example.test/entries' } });
  season.rounds.push({ id: 'R1', eventId: 'existing-rally', day: '', date: '', results: false });
  put('docs/site', { json: field(site) });
  put('docs/season_2027', { json: field(season) });
}
if (process.env.NRR_V2_RS_ONLY === '1' || pdfOnly) {
  const { site, season } = AI.createEmptySeason(fixtures, 2027, 2026, false);
  season.events.push({ id: 'existing-rally', name: 'Fictional 2027 NR rally', venue: '', dates: '', links: {} });
  season.rounds.push({ id: 'R1', eventId: 'existing-rally', day: '', date: '', results: true });
  season.rallyesport.events.push({ id: 'rs-2027', name: 'Fictional 2027 RS rally', dates: '' });
  const result = JSON.parse(JSON.stringify(workingSeason.rallyesport.results[0]));
  result.eventId = 'rs-2027';
  result.entries = result.entries.filter(entry => entry.car === '1');
  result.stages.forEach(stage => { delete stage.nrStage; });
  Object.assign(result.entries[0], { times: ['1:00.00', '2:00.00'], stagePos: [1, 1],
    total: '3:00.00', penalty: '0:00.00' });
  if (process.env.NRR_V2_RS_CANCEL === '1') {
    result.entries.push({ ...JSON.parse(JSON.stringify(result.entries[0])), car: '3',
      driver: 'Casey Match', codriver: 'Drew Match', pos: 2, classPos: 2,
      times: ['2:00.00', '3:00.00'], stagePos: [2, 2], total: '5:00.00' });
  }
  result.source = { manualEntry: true, file: 'fictional.pdf' };
  result.status = 'Provisional classification';
  delete result.nrRoundId;
  const futureRound = JSON.parse(JSON.stringify(nrRound));
  if (process.env.NRR_V2_RS_LINKED === '1') {
    futureRound.status = 'Provisional classification';
    futureRound.entries[0].times[1] = '2:00.0';
    futureRound.entries[0].total = '3:10.0';
    futureRound.entries.forEach(entry => { entry.stages = 2; });
  }
  if (process.env.NRR_V2_RS_SNAPSHOT === '1') {
    futureRound.entries[0].times[1] = '2:00.00';
    futureRound.entries[0].total = '3:10.0';
    result.entries[0].times[1] = null;
    result.entries[0].stagePos[1] = null;
  }
  season.rallyesport.results.push(result);
  if (process.env.NRR_V2_RS_LINKED === '1') {
    season.rallyesport.events.push({ id: 'rs-snapshot', name: 'Fictional independent RS snapshot', dates: '' });
    const snapshot = JSON.parse(JSON.stringify(result));
    Object.assign(snapshot, { id: 'rs-snapshot-result', eventId: 'rs-snapshot', nrRoundId: 'R1' });
    snapshot.stages[0].nrStage = 'SS1';
    season.rallyesport.results.push(snapshot);
  }
  put('docs/site', { json: field(site) });
  put('docs/season_2027', { json: field(season) });
  put('docs/round_2027_R1', { json: field(futureRound) });
  if (pdfOnly) {
    season.rounds.push({ id: 'R2', eventId: 'existing-rally', day: 'Day 2', date: '', results: false });
    put('public/season_2027', { json: field({ season: AI.projectPublic(season, workingPeople), rounds: { R1: futureRound } }) });
    futureRound.entries[0].times[0] = '09:59.0';
    put('docs/round_2027_R1', { json: field(futureRound) });
  }
}
const bootstrapBackup = process.env.NRR_V2_BOOTSTRAP_ONLY === '1' ? (() => {
  const { site, season } = AI.createEmptySeason(fixtures, 2027, 2026, true);
  site.seasons = site.seasons.filter(item => item.year === 2027);
  return { format: 'nr-rally-backup', version: 1, docs: {
    'data/site.json': site, 'data/people.json': { people: [] }, 'data/seasons/2027/season.json': season
  } };
})() : null;
if (bootstrapBackup) for (const key of docs.keys()) if (key !== 'config/admins') docs.delete(key);

async function main() {
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const walkthrough = process.env.NRR_V2_SMOKE_ONLY === '1' && process.env.NRR_V2_WALKTHROUGH === '1';
  const interactive = walkthrough && process.env.NRR_V2_INTERACTIVE === '1';
  const server = http.createServer((req, res) => {
    const requestPath = new URL(req.url, 'http://localhost').pathname;
    if (requestPath === '/assets/firebase-config.js') {
      res.writeHead(200, { 'Content-Type': 'text/javascript' });
      res.end('window.NR_FIREBASE={projectId:"nr-synthetic",apiKey:"fake",authDomain:"nr-synthetic.firebaseapp.com"};');
      return;
    }
    const file = path.resolve(repo, '.' + (requestPath === '/admin/' ? '/admin/index.html' : requestPath));
    if (!file.startsWith(repo + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
    const type = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml' }[path.extname(file)];
    const headers = { 'Content-Type': type || 'application/octet-stream' };
    if (requestPath.startsWith('/assets/vendor/')) headers['Access-Control-Allow-Origin'] = '*';
    res.writeHead(200, headers); fs.createReadStream(file).pipe(res);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH, headless: !interactive });
  let release, waiting, block = false, denyAdmins = false, removeAdmin = false, rejectRsWarning = false;
  try {
    let failWorkingRead = false, loseCommitResponse = false, failPdfList = false;
    const ctx = await browser.newContext({ serviceWorkers: 'block',
      ...(process.env.NRR_V2_MOBILE === '1' ? { viewport: { width: 390, height: 844 } } : {}) });
    await ctx.addInitScript(() => {
      if (window.parent !== window) return;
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
      if (url.startsWith(base + '/')) return route.continue();
      if (!url.startsWith('https://firestore.googleapis.com/v1/projects/nr-synthetic/')) { external.push(url); return route.abort(); }
      const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      const rel = new URL(url).pathname.split('/documents')[1], key = rel.slice(1);
      const authorized = req.headers().authorization === 'Bearer fake:admin@example.com';
      let status = 200, body;
      if (req.method() !== 'GET') {
        writes.push({ rel, body: req.postData() }); body = { writeResults: [] };
        if ((process.env.NRR_V2_SMOKE_ONLY === '1' || process.env.NRR_V2_RS_ONLY === '1' || bootstrapBackup) && rel === ':commit') {
          assert.ok(authorized);
          const batch = req.postDataJSON().writes;
          const currentDocument = write => docs.get((write.update?.name || write.delete).slice(prefix.length));
          if (batch.some(write => write.currentDocument &&
            (write.currentDocument.updateTime && write.currentDocument.updateTime !== currentDocument(write)?.updateTime ||
             write.currentDocument.exists !== undefined && write.currentDocument.exists !== Boolean(currentDocument(write))))) {
            return route.fulfill({ status: 409, headers, contentType: 'application/json',
              body: JSON.stringify({ error: { status: 'FAILED_PRECONDITION' } }) });
          }
          const updateTime = new Date(Date.UTC(2027, 0, 1, 0, 0, 0, writes.length)).toISOString();
          body = { writeResults: batch.map(write => {
            if (write.update) docs.set(write.update.name.slice(prefix.length), { ...write.update, updateTime });
            else docs.delete(write.delete.slice(prefix.length));
            return { updateTime };
          }) };
          if (loseCommitResponse) return route.abort('failed');
        }
      } else if ((!key.startsWith('public/') && !authorized) || (key === 'config/admins' && denyAdmins)) {
        status = 403; body = { error: { status: 'PERMISSION_DENIED' } };
      } else {
        if (failPdfList && key === 'public/season_2027') {
          failPdfList = false;
          return route.abort('failed');
        }
        if (failWorkingRead && key === 'docs') return route.abort('failed');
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
    if (process.env.NRR_V2_GUIDE_ONLY === '1') {
      await page.goto(base + '/assets/admin-v2/admin.html');
      await page.getByText('Open v2 from the signed-in admin.', { exact: false }).waitFor();
      assert.equal(await page.getByRole('heading', { name: 'Admin guide' }).count(), 0);
      for (const width of [320, 1440]) for (const colorScheme of ['light', 'dark']) {
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ colorScheme });
        await page.goto(base + '/admin/');
        await signin();
        assert.equal(await page.getByRole('button', { name: 'Admin guide', exact: true }).count(), 0);
        await page.locator('#signInBtn').click();
        const workspace = page.frameLocator('#adminV2Frame');
        const guide = workspace.getByRole('button', { name: 'Admin guide', exact: true });
        await guide.focus();
        await page.keyboard.press('Enter');
        await workspace.getByRole('heading', { name: 'Admin guide', exact: true }).waitFor();
        assert.equal(await workspace.locator('html').getAttribute('data-theme'), colorScheme);
        assert.equal(await workspace.locator('html').evaluate(node => node.scrollWidth <= node.clientWidth), true);
        const search = workspace.getByRole('searchbox', { name: 'Search the admin guide' });
        await search.fill('installed off-world equipment');
        await workspace.getByText('No matching topics.', { exact: false }).waitFor();
        await search.fill('every review gate');
        const topics = workspace.getByRole('navigation', { name: 'Guide topics' });
        const gate = topics.getByRole('button', { name: '2. Understand every review gate' });
        await gate.focus();
        await page.keyboard.press('Space');
        const target = workspace.getByRole('heading', { name: '2. Understand every review gate' });
        await workspace.locator('h2:focus').filter({ hasText: 'Understand every review gate' }).waitFor();
        assert.equal(await target.count(), 1);
        await workspace.getByText('Choose Stage reviewed changes only once', { exact: false }).waitFor();
        await workspace.getByRole('button', { name: 'Open Review & publish', exact: true }).click();
        await workspace.getByRole('heading', { name: 'Review & publish', exact: true }).waitFor();
        await workspace.getByText('There are no staged changes.', { exact: false }).waitFor();
        if (width === 1440) {
          for (const [topic, label, expected] of [
            ['3. Create and select a season and competition', 'Season & rallies', 'Season & rallies'],
            ['4. Competitors, identities, cars and vehicles', 'People & vehicles', 'People & vehicles'],
            ['6. Official entry lists, draft crews and participation', 'Entries & timing', 'Timing sheet'],
            ['8. Timing edits, penalties, cancellations and finality', 'Results & standings', 'Results & standings'],
            ['11. Publish, inspect the website and export PDFs', 'PDF exports', 'PDF exports'],
            ['12. Maintain site content and noticeboards', 'Content & recovery', 'Site text and contact']
          ]) {
            await guide.click();
            await topics.getByRole('button', { name: topic, exact: true }).click();
            await workspace.getByRole('button', { name: `Open ${label}`, exact: true }).click();
            await workspace.getByRole('heading', { name: expected, exact: true }).first().waitFor();
          }
        }
        await workspace.getByRole('button', { name: 'Sign out', exact: true }).click();
        await signin();
      }
      assert.deepEqual(writes, []);
      assert.deepEqual(external, []);
      assert.deepEqual(errors, []);
      console.log('Authenticated guide: keyboard, search, seven workspace destinations, mobile/desktop and both themes; no writes.');
      return;
    }
    if (pdfOnly) {
      await page.clock.setFixedTime(new Date('2027-01-05T10:00:00Z'));
      await page.goto(base + '/admin/');
      await signin(); await page.locator('#signInBtn').click();
      const workspace = page.frameLocator('#adminV2Frame');
      await workspace.getByRole('button', { name: 'PDF exports', exact: true }).click();
      const year = workspace.getByLabel('Export season', { exact: true });
      const competition = workspace.getByLabel('Competition', { exact: true });
      const result = workspace.getByLabel('Published event or round', { exact: true });
      const exportButton = scope => scope.getByRole('button', { name: 'Export Classification PDF', exact: true });
      async function download(scope, expected, sample) {
        const [file] = await Promise.all([page.waitForEvent('download'), exportButton(scope).click()]);
        assert.equal(file.suggestedFilename(), `classification-${expected}.pdf`);
        assert.equal(await file.failure(), null);
        assert.equal(fs.readFileSync(await file.path()).subarray(0, 5).toString(), '%PDF-');
        if (process.env.NRR_V2_PDF_DIR) await file.saveAs(path.join(process.env.NRR_V2_PDF_DIR, `${sample}.pdf`));
      }
      assert.equal(await competition.inputValue(), 'rs');
      await year.selectOption('2026');
      await result.selectOption('synthetic-rs-event');
      await workspace.getByText('Final classification', { exact: true }).waitFor();
      await workspace.getByText(/Authorized 2026 exports include/).waitFor();
      await download(workspace, 'synthetic-rs-result', 'v2-rs-2026');
      await competition.selectOption('nr');
      await result.selectOption('R1');
      await download(workspace, 'R1', 'v2-nr-2026');
      failPdfList = true;
      await year.selectOption('2027');
      await workspace.getByRole('alert').filter({ hasText: /couldn.t reach the database/i }).waitFor();
      await workspace.getByRole('button', { name: 'Retry', exact: true }).click();
      await result.selectOption('R2');
      await workspace.getByText('No published classification is available for this selection.').waitFor();
      assert.equal(await exportButton(workspace).isDisabled(), true);
      assert.equal(await workspace.getByText(/Authorized 2026 exports include/).count(), 0);
      await result.selectOption('R1');
      await download(workspace, 'R1', 'v2-nr-2027');
      await workspace.getByRole('button', { name: 'Refresh published results', exact: true }).click();
      await result.waitFor();
      await workspace.getByRole('button', { name: 'Content & recovery', exact: true }).click();
      await workspace.getByText('Classic admin fallback', { exact: true }).click();
      await workspace.getByRole('button', { name: 'Open classic fallback' }).click();
      await page.locator('#adminV2Frame').waitFor({ state: 'detached' });
      await page.evaluate(() => { location.hash = '#/pdf-exports'; });
      await page.getByRole('heading', { name: 'PDF exports', exact: true }).waitFor();
      const classicCompetition = page.locator('.adm-main').getByLabel('Competition');
      await classicCompetition.selectOption('rs');
      await download(page, 'synthetic-rs-result', 'classic-rs-2026');
      await classicCompetition.selectOption('nr');
      await download(page, 'R1', 'classic-nr-2026');
      assert.deepEqual(writes, []);
      assert.deepEqual(external, []);
      assert.deepEqual(errors, []);
      console.log('Packaged PDF exports downloaded real NR and RS files and exercised unavailable, retry and season switching.');
      return;
    }
    if (bootstrapBackup) {
      await page.goto(base + '/admin/');
      await page.locator('#signInBtn').click();
      const workspace = page.frameLocator('#adminV2Frame');
      await workspace.getByText('First-time setup:', { exact: false }).waitFor();
      await workspace.getByRole('button', { name: 'Admin guide', exact: true }).click();
      await workspace.getByRole('heading', { name: 'Admin guide', exact: true }).waitFor();
      await workspace.getByRole('button', { name: 'Open first-time setup review' }).click();
      await workspace.getByText('Restore a protected working backup', { exact: true }).click();
      await workspace.getByLabel('Working backup file', { exact: true }).setInputFiles({
        name: 'synthetic-bootstrap.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(bootstrapBackup))
      });
      await workspace.getByRole('button', { name: 'Review backup restore' }).click();
      const stagedBackup = workspace.getByText('Backup staged. Inspect the changes before publishing.');
      await stagedBackup.or(workspace.getByRole('alert')).first().waitFor();
      assert.equal(await stagedBackup.count(), 1, await workspace.getByRole('alert').allTextContents());
      assert.deepEqual(writes, []);
      assert.deepEqual(await workspace.getByRole('alert').allTextContents(), []);
      await workspace.getByRole('button', { name: 'Publish to the website' }).click();
      const openWorkspace = workspace.getByRole('button', { name: 'Open admin workspace' });
      await openWorkspace.or(workspace.getByRole('alert')).first().waitFor();
      assert.equal(await openWorkspace.count(), 1, await workspace.getByRole('alert').allTextContents());
      await openWorkspace.click();
      const setup = workspace.getByRole('button', { name: 'Season & rallies' });
      await setup.or(workspace.getByRole('alert')).first().waitFor();
      assert.equal(await setup.count(), 1, await workspace.getByRole('alert').allTextContents());
      const batch = JSON.parse(writes[0].body).writes;
      assert.equal(writes.length, 1);
      assert.ok(batch.some(write => write.update.name.endsWith('/config/revision') && write.currentDocument.exists === false));
      assert.ok(batch.some(write => write.update.name.endsWith('/public/site')));
      assert.deepEqual(errors, []);
      console.log('V2 initialized a fictional empty database in one reviewed publication.');
      return;
    }
    if (process.env.NRR_V2_RS_ONLY === '1') {
      await page.goto(base + '/admin/index.html');
      await signin(); await page.click('#signInBtn');
      const workspace = page.frameLocator('#adminV2Frame');
      if (await page.getByRole('button', { name: 'Open v2' }).isVisible()) await page.getByRole('button', { name: 'Open v2' }).click();
      await workspace.getByRole('heading', { name: 'A calmer rally day starts here.' }).waitFor().catch(async error => {
        throw new Error(`${error.message}\nFRAME: ${await workspace.locator('body').innerText().catch(() => 'no frame')}\n${errors.join('; ')}`);
      });
      if (process.env.NRR_V2_RS_CORRECT === '1' && process.env.NRR_V2_RS_LINKED !== '1') {
        const working = () => JSON.parse(docs.get('docs/season_2027').fields.json.stringValue);
        const before = working();
        await workspace.getByLabel('Season', { exact: true }).selectOption('season:rs:2027');
        await workspace.getByRole('button', { name: 'Season & rallies', exact: true }).click();
        await workspace.getByText('RS round and championship details', { exact: true }).click();
        await workspace.getByLabel('RS round number').fill('2');
        await workspace.getByLabel('Associated NR event').selectOption({ label: 'Fictional 2027 NR rally' });
        await workspace.getByLabel('Championship status').selectOption('false');
        await workspace.getByLabel('Championship evidence').fill('Fictional event bulletin');
        await workspace.getByRole('button', { name: 'Review RS round details' }).click();
        await workspace.getByRole('button', { name: 'Stage reviewed changes' }).click();
        await workspace.getByText('Correct a saved stage label', { exact: true }).click();
        await workspace.getByLabel('Stage to rename').selectOption({ label: 'SS1' });
        await workspace.getByLabel('Corrected stage label').fill('Stage A');
        await workspace.getByLabel('Reason for stage label correction').fill('Review fictional stage label');
        await workspace.getByRole('button', { name: 'Review stage label' }).click();
        await workspace.getByRole('button', { name: 'Stage reviewed changes' }).click();
        await workspace.getByRole('button', { name: 'Entries & timing', exact: true }).click();
        await workspace.getByRole('button', { name: '1 Alex Test', exact: true }).click();
        await workspace.getByText('Correct car, crew or vehicle', { exact: true }).click();
        await workspace.getByLabel('Corrected car number').fill('42');
        await workspace.getByLabel('Corrected driver').selectOption({ label: 'Casey Match' });
        await workspace.getByLabel('Corrected co-driver').selectOption({ label: 'Drew Match' });
        await workspace.getByLabel('Corrected vehicle').fill('Fictional corrected vehicle');
        await workspace.getByLabel('Reason for entry correction').fill('Review fictional entry correction');
        await workspace.getByRole('button', { name: 'Review entry correction' }).click();
        await workspace.getByRole('button', { name: 'Stage reviewed changes' }).click();
        assert.deepEqual(writes, [], 'Staging must not publish.');
        await workspace.getByRole('button', { name: 'Review & publish' }).click();
        await workspace.getByRole('button', { name: 'Publish to the website' }).click();
        await workspace.getByText(/^Published \d+ changes?\.$/).waitFor();
        const after = working(), event = after.rallyesport.events.find(item => item.id === 'rs-2027');
        assert.equal(event.roundNumber, 2);
        assert.equal(event.nrEventId, 'existing-rally');
        assert.equal(event.countsForChampionship, false);
        assert.equal(event.championshipEvidence, 'Fictional event bulletin');
        assert.equal(after.rallyesport.results[0].stages[0].label, 'Stage A');
        assert.equal(after.rallyesport.results[0].entries[0].car, '42');
        assert.equal(after.rallyesport.results[0].entries[0].driver, 'Casey Match');
        assert.deepEqual(after.rallyesport.results[0].entries[0].times, before.rallyesport.results[0].entries[0].times);
        const published = () => JSON.parse(docs.get('public/season_2027').fields.json.stringValue);
        assert.deepEqual(published().season, AI.projectPublic(after, workingPeople));
        const updates = JSON.parse(writes[0].body).writes.map(write => write.update).filter(Boolean);
        const history = updates.filter(update => update.name.includes('/history/'));
        assert.equal(history.length, 1);
        assert.deepEqual(JSON.parse(history[0].fields.before.stringValue), before);
        assert.deepEqual(JSON.parse(history[0].fields.after.stringValue), after);
        assert.ok(updates.some(update => update.name.endsWith('/config/revision')));
        await page.reload();
        await workspace.getByRole('heading', { name: 'A calmer rally day starts here.' }).waitFor();
        await workspace.getByLabel('Season', { exact: true }).selectOption('season:rs:2027');
        await workspace.getByRole('button', { name: 'Entries & timing', exact: true }).click();
        await workspace.getByRole('button', { name: '42 Casey Match', exact: true }).waitFor();
        await workspace.getByRole('button', { name: 'Review & publish' }).click();
        await workspace.getByRole('button', { name: 'Load History' }).click();
        await workspace.getByText('Review fictional entry correction', { exact: false }).click({ timeout: 5000 }).catch(async error => {
          throw new Error(`${error.message}\n${await workspace.locator('body').innerText()}`);
        });
        await workspace.getByRole('button', { name: 'Review undo' }).click();
        await workspace.getByText('Undo staged. Review the changes before saving.').waitFor();
        await workspace.getByRole('button', { name: 'Review & publish' }).click();
        await workspace.getByRole('button', { name: 'Publish to the website' }).click();
        await workspace.getByText(/^Published \d+ changes?\.$/).waitFor();
        assert.deepEqual(working(), before);
        assert.deepEqual(published().season, AI.projectPublic(before, workingPeople));
        assert.deepEqual(errors, []);
        console.log('Fictional RS event, stage and crew corrections survived reopening and exact History undo.');
        return;
      }
      if (process.env.NRR_V2_RS_LINKED === '1') {
        await workspace.getByLabel('Season', { exact: true }).selectOption('season:nr:2027');
        await workspace.getByRole('button', { name: 'Season & rallies', exact: true }).click();
        const workingRsResults = () => JSON.parse(docs.get('docs/season_2027').fields.json.stringValue).rallyesport.results;
        const independentSnapshot = workingRsResults()[1];
        assert.equal(await workspace.getByLabel('RS round to link').locator('option').count(), 2);
        await workspace.getByLabel('RS round to link').selectOption({ index: 1 });
        await workspace.getByLabel('RS SS1 uses NR stage').selectOption({ label: 'SS1' });
        await workspace.getByLabel('RS SS2 uses NR stage').selectOption({ label: 'SS2' });
        await workspace.getByLabel('RS car 1 Alex Test uses NR crew').selectOption({ label: '1 · Alex Test / Blake Example' });
        await workspace.getByLabel('I reviewed the NR master, RS target, mappings and timing differences.').check();
        await workspace.getByLabel('Reason for linking').fill('Review ongoing manual timing link');
        await workspace.getByRole('button', { name: 'Review link', exact: true }).click();
        await workspace.getByRole('button', { name: 'Stage reviewed changes' }).click();
        async function publishLinked() {
          await workspace.getByRole('button', { name: 'Review & publish' }).click();
          await workspace.getByRole('button', { name: 'Publish to the website' }).click({ timeout: 5000 }).catch(async error => {
            throw new Error(`${error.message}\n${await workspace.getByRole('alert').allTextContents()}\n${await workspace.getByLabel('History description').inputValue()}`);
          });
          const notice = workspace.getByText(/^Published \d+ changes?\.$/);
          await notice.or(workspace.getByRole('alert')).first().waitFor();
          assert.equal(await notice.count(), 1, (await workspace.getByRole('alert').allTextContents()).join('\n'));
        }
        await publishLinked();
        const workingRs = () => workingRsResults()[0];
        const workingNr = () => JSON.parse(docs.get('docs/round_2027_R1').fields.json.stringValue);
        assert.equal(workingRs().manualTimingLink.sourceEntries[0].times[0], '1:00.00');
        assert.equal(workingRs().entries[0].times[0], '01:10.0');
        assert.equal(workingRs().timingCalculation, undefined);
        const projected = JSON.parse(docs.get('public/season_2027').fields.json.stringValue);
        assert.equal(projected.season.rallyesport.results[0].manualTimingLink, undefined);
        const beforeCorrection = { nr: workingNr(), rs: workingRs() };
        await workspace.getByLabel('Season', { exact: true }).selectOption('season:rs:2027');
        await workspace.getByRole('button', { name: 'Entries & timing', exact: true }).click();
        await workspace.getByText('This RS round is view-only here for stage timing.', { exact: false }).waitFor();
        assert.equal(await workspace.getByRole('textbox', { name: '1 Alex Test SS2 time' }).count(), 0);
        await workspace.getByRole('button', { name: /Open NR master/ }).click();
        await workspace.getByRole('button', { name: 'Entries & timing', exact: true }).click();
        await workspace.getByRole('textbox', { name: '1 Alex Test SS2 time' }).fill('2:08.0');
        await workspace.getByLabel('Reason for corrections').fill('Review NR time with linked RS');
        await workspace.getByRole('button', { name: 'Review & save timing' }).click();
        await workspace.getByRole('button', { name: 'Stage reviewed changes' }).click();
        assert.equal(writes.length, 1, 'Staging a correction must not publish.');
        await publishLinked();
        assert.equal(workingNr().entries[0].times[1], '2:08.0');
        assert.equal(workingRs().entries[0].times[1], '2:08.0');
        assert.deepEqual(workingRsResults()[1], independentSnapshot);
        const updates = JSON.parse(writes[1].body).writes.map(write => write.update).filter(Boolean);
        const paths = updates.map(update => update.name);
        assert.ok(paths.some(name => name.endsWith('/docs/round_2027_R1')));
        assert.ok(paths.some(name => name.endsWith('/docs/season_2027')));
        assert.ok(paths.some(name => name.endsWith('/public/season_2027')));
        assert.ok(paths.some(name => name.endsWith('/config/revision')));
        const history = updates.filter(update => update.name.includes('/history/'));
        assert.equal(history.length, 2);
        assert.ok(history[0].fields.group.stringValue);
        assert.deepEqual(history[0].fields.group, history[1].fields.group);
        if (process.env.NRR_V2_RS_CORRECT === '1') {
          const workingPrep = () => JSON.parse(docs.get('docs/v2_preparation').fields.json.stringValue);
          const stage = () => workspace.getByRole('button', { name: 'Stage reviewed changes' }).click();
          const setup = () => workspace.getByRole('button', { name: 'Season & rallies', exact: true }).click();
          const timing = () => workspace.getByRole('button', { name: 'Entries & timing', exact: true }).click();
          const chooseAdjustment = () => workspace.getByLabel('RS entrant to adjust').selectOption({ label: '1 · Alex Test' });
          await setup();
          await workspace.getByText('RS status, class drafts and time adjustments', { exact: true }).click();
          await chooseAdjustment();
          await workspace.getByLabel('Scope', { exact: true }).selectOption('stage');
          await workspace.getByLabel('Stage (for stage scope)').selectOption({ label: 'SS2' });
          await workspace.getByLabel('Adjustment', { exact: true }).fill('0:05.01');
          await workspace.getByLabel('Reason / source').fill('Review original stage penalty');
          await workspace.getByRole('button', { name: 'Review adjustment' }).click();
          await stage();
          await chooseAdjustment();
          await workspace.getByLabel('Assigned class', { exact: true }).fill('CLUB-A');
          await workspace.getByRole('button', { name: 'Review class draft' }).click();
          await stage();
          await publishLinked();
          const before = { nr: workingNr(), rs: workingRs(), prep: workingPrep() };

          await timing();
          await workspace.getByRole('button', { name: '1 Alex Test', exact: true }).click();
          await workspace.getByText('Correct car, crew or vehicle', { exact: true }).click();
          await workspace.getByLabel('Corrected car number').fill('42');
          await workspace.getByLabel('Corrected driver').selectOption({ label: 'Test Entrant' });
          await workspace.getByLabel('Corrected co-driver').selectOption({ label: 'Blake Duplicated' });
          await workspace.getByLabel('Corrected vehicle').fill('Fictional corrected NR vehicle');
          await workspace.getByLabel('Reason for entry correction').fill('Correct fictional linked NR crew');
          await workspace.getByRole('button', { name: 'Review entry correction' }).click();
          await stage();
          await setup();
          await workspace.getByText('Correct a saved stage label', { exact: true }).click();
          await workspace.getByLabel('Stage to rename').selectOption({ label: 'SS2' });
          await workspace.getByLabel('Corrected stage label').fill('NR Stage B');
          await workspace.getByLabel('Reason for stage label correction').fill('Correct fictional linked NR stage');
          await workspace.getByRole('button', { name: 'Review stage label' }).click();
          await stage();

          await workspace.getByLabel('Season', { exact: true }).selectOption('season:rs:2027');
          await timing();
          await workspace.getByRole('button', { name: '1 · Test Entrant', exact: true }).click();
          await workspace.getByText('Correct car, crew or vehicle', { exact: true }).click();
          await workspace.getByLabel('Corrected car number').fill('47');
          await workspace.getByLabel('Corrected vehicle').fill('Fictional corrected RS vehicle');
          await workspace.getByLabel('Reason for entry correction').fill('Correct fictional linked RS car');
          await workspace.getByRole('button', { name: 'Review entry correction' }).click();
          await stage();
          await setup();
          await workspace.getByText('Correct a saved stage label', { exact: true }).click();
          await workspace.getByLabel('Stage to rename').selectOption({ label: 'SS2' });
          await workspace.getByLabel('Corrected stage label').fill('RS Stage B');
          await workspace.getByLabel('Reason for stage label correction').fill('Correct fictional linked RS stage');
          await workspace.getByRole('button', { name: 'Review stage label' }).click();
          await stage();
          assert.equal(writes.length, 3, 'A linked correction is not published during staging.');
          await publishLinked();
          const after = { nr: workingNr(), rs: workingRs(), prep: workingPrep() };
          assert.deepEqual(after.nr.timingSource, before.nr.timingSource);
          assert.deepEqual(after.nr.entries[0].times, before.nr.entries[0].times);
          assert.equal(after.nr.entries[0].car, '42');
          assert.equal(after.nr.entries[0].codriver, 'Blake Duplicated');
          assert.equal(after.nr.entries[0].vehicle, 'Fictional corrected NR vehicle');
          assert.deepEqual(after.rs.manualTimingLink.sourceEntries, before.rs.manualTimingLink.sourceEntries);
          assert.deepEqual(after.rs.manualTimingLink.sourceStages, before.rs.manualTimingLink.sourceStages);
          assert.deepEqual(after.rs.manualTimingLink.entries[0], { nrCar: '42', rsCar: '47' });
          assert.equal(after.rs.stages[1].label, 'RS Stage B');
          assert.equal(after.rs.stages[1].nrStage, 'NR Stage B');
          assert.equal(after.rs.entries[0].driver, 'Test Entrant');
          assert.equal(after.rs.entries[0].vehicle, 'Fictional corrected RS vehicle');
          assert.equal(after.rs.entries[0].penalty, before.rs.entries[0].penalty);
          assert.equal(after.rs.entries[0].total, before.rs.entries[0].total);
          const adjustment = prep => prep.adjustments.find(record => record.year === 2027);
          assert.equal(adjustment(after.prep).car, '47');
          assert.deepEqual(adjustment(after.prep).adjustments, adjustment(before.prep).adjustments);
          const assignment = after.prep.classAssignments.find(record => record.year === 2027);
          assert.equal(assignment.car, '47');
          assert.equal(assignment.className, 'CLUB-A');
          const publicYear = () => JSON.parse(docs.get('public/season_2027').fields.json.stringValue);
          assert.deepEqual(publicYear().rounds.R1, AI.projectPublic(after.nr));
          assert.equal(publicYear().season.rallyesport.results[0].manualTimingLink, undefined);
          assert.equal(publicYear().season.rallyesport.results[0].timingKeys, undefined);
          assert.equal(publicYear().season.rallyesport.results[0].entries[0].car, '47');
          assert.deepEqual(workingRsResults()[1], independentSnapshot);
          const publicPage = await ctx.newPage();
          publicPage.on('pageerror', error => errors.push(error.message));
          try {
            await publicPage.goto(`${base}/index.html#/2027/rallyesport/${after.rs.id}/classification?competition=rs`);
            await publicPage.getByRole('cell', { name: '47', exact: true }).waitFor();
            await publicPage.getByText('Test Entrant', { exact: true }).first().waitFor();
          } finally {
            await publicPage.close();
          }
          const grouped = JSON.parse(writes[3].body).writes.map(write => write.update).filter(update => update?.name.includes('/history/'));
          assert.equal(grouped.length, 3);
          assert.equal(new Set(grouped.map(item => item.fields.group.stringValue)).size, 1);
          await page.reload();
          await workspace.getByRole('heading', { name: 'A calmer rally day starts here.' }).waitFor();
          await workspace.getByLabel('Season', { exact: true }).selectOption('season:rs:2027');
          await timing();
          await workspace.getByRole('button', { name: '47 · Test Entrant', exact: true }).waitFor();
          await workspace.getByRole('columnheader', { name: 'RS Stage B', exact: true }).waitFor();
          await workspace.getByRole('button', { name: /Open NR master/ }).click();
          await workspace.getByText('RS status, class drafts and time adjustments', { exact: true }).click();
          await workspace.getByLabel('RS entrant to adjust').selectOption({ label: '47 · Test Entrant' });
          assert.equal(await workspace.getByLabel('Assigned class', { exact: true }).inputValue(), 'CLUB-A');
          await workspace.getByText(/RS Stage B · Review original stage penalty · included/).waitFor();
          assert.equal(await workspace.getByText('The source crew or class changed since this draft was saved.', { exact: false }).count(), 0);
          await workspace.getByRole('button', { name: 'Review & publish' }).click();
          await workspace.getByRole('button', { name: 'Load History' }).click();
          await workspace.getByText('Correct fictional linked RS stage', { exact: false }).click();
          await workspace.getByRole('button', { name: 'Review undo' }).click();
          await workspace.getByText('Undo staged. Review the changes before saving.').waitFor();
          await publishLinked();
          assert.deepEqual({ nr: workingNr(), rs: workingRs(), prep: workingPrep() }, before);
          assert.deepEqual(publicYear().rounds.R1, AI.projectPublic(before.nr));
          assert.deepEqual(workingRsResults()[1], independentSnapshot);
          assert.deepEqual(errors, []);
          console.log('Linked NR and RS crew/stage corrections retained source, penalty, class draft and independent snapshot through reviewed publication, reload and undo.');
          return;
        }
        await workspace.getByRole('button', { name: 'Load History' }).click();
        await workspace.getByText('Reviewed: Review NR time with linked RS', { exact: false }).click();
        await workspace.getByRole('button', { name: 'Review undo' }).click();
        await workspace.getByText('Undo staged. Review the changes before saving.').waitFor();
        assert.equal(writes.length, 2, 'Reviewing undo must not publish.');
        await publishLinked();
        assert.deepEqual({ nr: workingNr(), rs: workingRs() }, beforeCorrection);
        assert.deepEqual(workingRsResults()[1], independentSnapshot);
        await workspace.getByRole('button', { name: 'Season & rallies', exact: true }).click();
        await workspace.getByLabel('NR stage to cancel').selectOption({ label: 'SS2' });
        await workspace.getByLabel('Cancellation reason').fill('Review fictional linked cancellation');
        await workspace.getByRole('button', { name: 'Review stage cancellation' }).click();
        await workspace.getByRole('button', { name: 'Stage reviewed changes' }).click();
        await publishLinked();
        assert.deepEqual(workingRs().stages.map(stage => stage.label), ['SS1']);
        await workspace.getByRole('button', { name: 'Season & rallies', exact: true }).click();
        await workspace.getByText('Unlink this RS round', { exact: true }).click();
        await workspace.getByLabel('I reviewed and want to keep the current RS times.').check();
        await workspace.getByLabel('Reason for unlinking').fill('Keep the remaining RS stage independent');
        await workspace.getByRole('button', { name: 'Review unlink' }).click();
        await workspace.getByRole('button', { name: 'Stage reviewed changes' }).click();
        await publishLinked();
        assert.equal(workingRs().manualTimingLink, undefined);
        assert.deepEqual(workingRs().entries[0].times, ['01:10.0']);
        assert.deepEqual(workingRsResults()[1], independentSnapshot);
        console.log('Fictional linked RS timing synchronized, undid and safely unlinked after cancellation.');
        return;
      }
      const snapshotMode = process.env.NRR_V2_RS_SNAPSHOT === '1';
      const initialPublishes = snapshotMode ? 1 : 0;
      if (snapshotMode) {
        await workspace.getByLabel('Season', { exact: true }).selectOption('season:nr:2027');
        await workspace.getByRole('button', { name: 'Season & rallies', exact: true }).click();
        await workspace.getByLabel('Manual RS result').selectOption({ index: 1 });
        await workspace.getByLabel('Snapshot source for RS SS2').selectOption({ label: 'SS2' });
        await workspace.getByLabel('Copy matching NR values into blank RS times now.').check();
        await workspace.getByLabel('I reviewed the mapping and want RS timing to stay independent.').check();
        await workspace.getByLabel('Reason for snapshot change').fill('Review shared stage observation');
        await workspace.getByRole('button', { name: 'Review independent snapshot' }).click();
        await workspace.getByRole('heading', { name: /1 times copied/ }).waitFor();
        await workspace.getByRole('button', { name: 'Stage reviewed changes' }).click();
        assert.deepEqual(writes, [], 'Staging the snapshot must not publish.');
        await workspace.getByRole('button', { name: 'Review & publish' }).click();
        await workspace.getByRole('button', { name: 'Publish to the website' }).click();
        await workspace.getByText(/^Published \d+ changes?\.$/).waitFor();
        const copied = JSON.parse(docs.get('docs/season_2027').fields.json.stringValue).rallyesport.results[0];
        assert.equal(copied.nrRoundId, 'R1');
        assert.equal(copied.entries[0].times[1], '2:00.00');
        assert.equal(copied.entries[0].timeEvidence[1].kind, 'reviewed-nr-copy');
      }
      await workspace.getByLabel('Season', { exact: true }).selectOption('season:rs:2027');
      await workspace.getByRole('button', { name: 'Entries & timing', exact: true }).click();
      const time = workspace.getByRole('textbox', { name: '1 Alex Test SS2 time' });
      await time.fill('2:31.01');
      await workspace.getByLabel('Reason for corrections').fill('Fictional stage correction');
      await workspace.getByRole('button', { name: 'Review & save timing' }).click();
      await workspace.getByRole('button', { name: 'Stage reviewed changes' }).click();
      assert.equal(await time.inputValue(), '2:31.01', 'The reviewed RS time must be visible before the penalty.');
      const stagedRs = () => page.evaluate(() => {
        const host = window.NRV2AdminHost;
        return host.read(host.contract).documents['data/seasons/2027/season.json'].rallyesport.results[0].entries[0];
      });
      assert.equal((await stagedRs()).total, '3:31.01');
      await workspace.getByRole('button', { name: '1 Alex Test', exact: true }).click();
      await workspace.getByRole('heading', { name: 'Time adjustments' }).waitFor();
      await workspace.getByLabel('Adjustment', { exact: true }).fill('0:05.01');
      await workspace.getByLabel('Reason / source').fill('Fictional RS-only decision');
      await workspace.getByRole('button', { name: 'Review adjustment' }).click();
      const stagedAdjustment = workspace.getByRole('button', { name: 'Stage reviewed changes' });
      await stagedAdjustment.or(workspace.getByRole('alert')).first().waitFor();
      assert.equal(await stagedAdjustment.count(), 1, await workspace.getByRole('alert').allTextContents());
      await workspace.getByRole('button', { name: 'Stage reviewed changes' }).click();
      assert.equal((await stagedRs()).total, '3:36.02');
      if (process.env.NRR_V2_RS_CANCEL === '1') {
        await workspace.getByRole('button', { name: '3 Casey Match', exact: true }).click();
        await workspace.getByLabel('Adjustment', { exact: true }).fill('0:04');
        await workspace.getByLabel('Reason / source').fill('Second fictional event decision');
        await workspace.getByRole('button', { name: 'Review adjustment' }).click();
        await workspace.getByRole('button', { name: 'Stage reviewed changes' }).click();
      }
      await time.fill('2:32.01');
      await workspace.getByLabel('Reason for corrections').fill('Fictional later correction');
      await workspace.getByRole('button', { name: 'Review & save timing' }).click();
      await workspace.getByRole('button', { name: 'Stage reviewed changes' }).click();
      assert.equal((await stagedRs()).total, '3:37.02');
      assert.match(await workspace.getByRole('button', { name: '1 Alex Test', exact: true }).locator('..').innerText(),
        /RS2/);
      await workspace.getByRole('button', { name: 'Results & standings', exact: true }).click();
      await workspace.getByRole('heading', { name: 'Results & standings' }).waitFor();
      await workspace.getByRole('button', { name: 'Review & publish' }).click();
      assert.equal(writes.length, initialPublishes);
      await workspace.getByRole('button', { name: 'Publish to the website' }).click();
      const publishedRs = workspace.getByText(/^Published \d+ changes?\.$/);
      await publishedRs.or(workspace.getByRole('alert')).first().waitFor();
      assert.equal(await publishedRs.count(), 1, await workspace.getByRole('alert').allTextContents());
      const saved = JSON.parse(docs.get('docs/season_2027').fields.json.stringValue);
      assert.equal(saved.rallyesport.results[0].entries[0].total, '3:37.02');
      assert.equal(saved.rallyesport.results[0].entries[0].penalty, '0:05.01');
      assert.equal(JSON.parse(docs.get('docs/round_2027_R1').fields.json.stringValue).entries[0].total,
        snapshotMode ? '3:10.0' : nrRound.entries[0].total);
      assert.ok(JSON.parse(writes[initialPublishes].body).writes.some(write => write.update.name.endsWith('/public/season_2027')));
      if (process.env.NRR_V2_RS_CANCEL === '1') {
        const beforeCancel = JSON.parse(JSON.stringify(saved.rallyesport.results[0]));
        await workspace.getByRole('button', { name: 'Season & rallies', exact: true }).click();
        await workspace.getByLabel('RS stage to cancel').selectOption({ label: 'SS2' });
        await workspace.getByLabel('Cancellation reason').fill('Stage cancelled by fictional officials');
        await workspace.getByRole('button', { name: 'Review stage cancellation' }).click();
        await workspace.getByRole('button', { name: 'Stage reviewed changes' }).click();
        await workspace.getByRole('button', { name: 'Review & publish' }).click();
        await workspace.getByRole('button', { name: 'Publish to the website' }).click();
        await workspace.getByText(/^Published \d+ changes?\.$/).waitFor();
        const afterCancel = JSON.parse(docs.get('docs/season_2027').fields.json.stringValue).rallyesport.results[0];
        assert.deepEqual(afterCancel.stages.map(stage => stage.label), ['SS1']);
        assert.equal(afterCancel.entries[0].total, '1:05.01');
        assert.equal(afterCancel.entries[0].penalty, '0:05.01');
        assert.equal(afterCancel.entries[1].total, '2:04');
        assert.equal(afterCancel.entries[1].penalty, '0:04');
        assert.deepEqual(JSON.parse(docs.get('docs/round_2027_R1').fields.json.stringValue), nrRound);
        await workspace.getByRole('button', { name: 'Load History' }).click();
        await workspace.getByText('Reviewed: Stage cancelled by fictional officials', { exact: false }).click();
        await workspace.getByRole('button', { name: 'Review undo' }).click();
        await workspace.getByText('Undo staged. Review the changes before saving.').waitFor();
        await workspace.getByRole('button', { name: 'Publish to the website' }).click();
        await workspace.getByText(/^Published \d+ changes?\.$/).waitFor();
        const restored = JSON.parse(docs.get('docs/season_2027').fields.json.stringValue).rallyesport.results[0];
        assert.deepEqual(restored, beforeCancel);
        console.log('Fictional independent RS stage cancellation and undo preserved the event adjustment and NR result.');
        return;
      }
      if (snapshotMode) {
        assert.equal(saved.rallyesport.results[0].entries[0].timeEvidence[1], null);
        await workspace.getByRole('button', { name: 'Load History' }).click();
        await workspace.getByText('Reviewed: Fictional stage correction; Fictional RS-only decision; Fictional later correction', { exact: false }).click();
        await workspace.getByRole('button', { name: 'Review undo' }).click();
        await workspace.getByText('Undo staged. Review the changes before saving.').waitFor();
        const undo = await page.evaluate(() => {
          const host = window.NRV2AdminHost;
          return host.read(host.contract).documents;
        });
        const restored = undo['data/seasons/2027/season.json'].rallyesport.results[0].entries[0];
        assert.equal(restored.times[1], '2:00.00');
        assert.equal(restored.timeEvidence[1].kind, 'reviewed-nr-copy');
        assert.equal(undo['data/seasons/2027/rounds/R1.json'].entries[0].total, '3:10.0');
        assert.equal(writes.length, initialPublishes + 1, 'Reviewing undo must not publish.');
        await workspace.getByRole('button', { name: 'Discard staged changes' }).click();
        await workspace.getByRole('button', { name: 'Yes, discard changes' }).click();
        await workspace.getByText('Staged changes discarded.').waitFor();
      }
      await workspace.getByRole('button', { name: 'Results & standings', exact: true }).click();
      await workspace.getByText('Confirm current classification final', { exact: true }).click();
      await workspace.getByLabel('I confirm this exact classification is final.').check();
      await workspace.getByRole('button', { name: 'Review finality confirmation' }).click();
      await workspace.getByRole('button', { name: 'Stage reviewed changes' }).click();
      await workspace.getByRole('button', { name: 'Review & publish' }).click();
      await workspace.getByRole('button', { name: 'Publish to the website' }).click();
      await workspace.getByText(/^Published \d+ changes?\.$/).waitFor();
      const finality = JSON.parse(docs.get('docs/season_2027').fields.json.stringValue)
        .rallyesport.results[0].currentFinalityReview;
      assert.equal(finality.confirmedFinal, true);
      assert.equal(writes.length, initialPublishes + 2);
      await workspace.getByRole('button', { name: 'Entries & timing', exact: true }).click();
      await workspace.getByRole('button', { name: '1 Alex Test', exact: true }).click();
      await workspace.getByRole('heading', { name: 'Time adjustments' }).waitFor();
      assert.equal(await workspace.getByText('Saved adjustment details no longer match this classification.', { exact: false }).count(), 0);
      await workspace.getByRole('button', { name: 'Review exclusion' }).waitFor();
      await workspace.getByLabel('Season', { exact: true }).selectOption('season:nr:2027');
      await workspace.getByRole('button', { name: 'Season & rallies', exact: true }).click();
      await workspace.getByRole('heading', { name: 'Link an RS round to this NR master' }).waitFor();
      assert.equal(await workspace.getByLabel('RS round to link').locator('option').count(), snapshotMode ? 1 : 2,
        'An existing snapshot must not be converted to an ongoing link without explicitly removing its association.');
      console.log('Fictional 2027 RS timing and penalty published through v2 without modifying NR.');
      return;
    }
    if (process.env.NRR_V2_SMOKE_ONLY === '1') {
      await page.goto(base + '/admin/index.html');
      await signin(); await page.click('#signInBtn');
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
      assert.deepEqual(writes, []);
      await workspace.getByRole('button', { name: 'Review & publish' }).click();
      await workspace.getByRole('heading', { name: 'Review & publish' }).waitFor();
      await workspace.getByLabel('History description').fill('Synthetic class draft');
      await workspace.getByRole('button', { name: 'Save private changes' }).click();
      const savedNotice = workspace.getByText('Private changes saved to History. The public site is unchanged.');
      await savedNotice.or(workspace.getByRole('alert')).first().waitFor();
      assert.equal(await savedNotice.count(), 1, await workspace.getByRole('alert').allTextContents());
      await workspace.getByText('There are no staged changes.', { exact: false }).waitFor();
      assert.equal(writes.length, 1);
      assert.equal(writes[0].rel, ':commit');
      const batch = JSON.parse(writes[0].body).writes;
      assert.ok(batch.some(write => write.update.name.endsWith('/docs/v2_preparation')));
      assert.ok(batch.some(write => write.update.name.endsWith('/config/revision') && write.currentDocument.updateTime));
      assert.ok(batch.some(write => write.update.name.includes('/history/') &&
        write.update.fields.by.stringValue === 'admin@example.com' &&
        write.update.fields.message.stringValue === 'Synthetic class draft'));
      assert.ok(batch.every(write => !write.update.name.includes('/public/')));
      await workspace.getByRole('button', { name: 'Load History' }).click();
      const historyItem = workspace.getByText('Synthetic class draft', { exact: false });
      await historyItem.or(workspace.getByRole('alert')).first().waitFor();
      assert.equal(await historyItem.count(), 1, await workspace.getByRole('alert').allTextContents());
      await historyItem.click();
      await workspace.getByRole('button', { name: 'Review undo' }).click();
      await workspace.getByText('Undo staged. Review the changes before saving.').waitFor();
      assert.equal(writes.length, 1, 'Reviewing undo must not publish');
      await workspace.getByRole('button', { name: 'Discard staged changes' }).click();
      failWorkingRead = true;
      await workspace.getByRole('button', { name: 'Yes, discard changes' }).click();
      await workspace.getByText("Couldn't reach the database.", { exact: false }).waitFor();
      assert.equal(writes.length, 1, 'A failed discard must not write or clear the review');
      failWorkingRead = false;
      if (await workspace.getByRole('button', { name: 'Discard staged changes' }).isVisible())
        await workspace.getByRole('button', { name: 'Discard staged changes' }).click();
      await workspace.getByRole('button', { name: 'Yes, discard changes' }).click();
      await workspace.getByText('Staged changes discarded.').waitFor();
      await workspace.getByText('There are no staged changes.', { exact: false }).waitFor();
      const season = workspace.getByLabel('Season', { exact: true });
      await season.selectOption('season:nr:2027');
      await workspace.getByRole('button', { name: 'Season & rallies' }).click();
      await workspace.getByText('Rally links', { exact: true }).click();
      assert.equal(await workspace.getByLabel('Entry list link').inputValue(), 'https://example.test/entries');
      await workspace.getByLabel('Noticeboard (Sportity) link').fill('https://example.test/noticeboard');
      await workspace.getByRole('button', { name: 'Review rally details' }).click();
      await workspace.getByRole('button', { name: 'Stage reviewed changes' }).click();
      await workspace.getByRole('button', { name: 'Review & publish' }).click();
      await workspace.getByRole('button', { name: 'Publish to the website' }).click();
      await workspace.getByText('Published 1 change.').waitFor();
      const saved = JSON.parse(docs.get('docs/season_2027').fields.json.stringValue);
      assert.deepEqual(saved.events[0].links, { entryList: 'https://example.test/entries', noticeboard: 'https://example.test/noticeboard' });
      assert.deepEqual(saved.rounds, [{ id: 'R1', eventId: 'existing-rally', day: '', date: '', results: false }]);
      assert.ok(JSON.parse(writes[1].body).writes.some(write => write.update.name.endsWith('/public/season_2027')));
      if (walkthrough) {
        ctx.setDefaultTimeout(8000);
        const click = name => workspace.getByRole('button', { name, exact: true }).click({ timeout: 5000 }).catch(async error => {
          throw new Error(`${error.message}\n${await workspace.getByRole('alert').allTextContents()}`);
        });
        async function open(text) {
          const summary = workspace.locator('summary').filter({ hasText: text });
          if (!await summary.evaluate(element => element.parentElement.open)) await summary.click();
        }
        const input = label => workspace.getByLabel(label, { exact: true });
        async function stage() {
          await click('Stage reviewed changes');
          await workspace.locator('.dialog-backdrop').waitFor({ state: 'hidden', timeout: 5000 }).catch(async error => {
            throw new Error(`${error.message}\n${await workspace.getByRole('alert').allTextContents()}\n${await workspace.locator('.dialog-backdrop').innerText()}`);
          });
        }
        const setup = () => click('Season & rallies');
        const records = key => JSON.parse(docs.get(key).fields.json.stringValue);
        async function publish(reason) {
          await click('Review & publish');
          const description = input('History description');
          if (await description.isEditable()) await description.fill(reason);
          const recordedReason = await description.inputValue();
          await click('Publish to the website');
          const notice = workspace.getByText(/^Published \d+ changes?\.$/);
          await notice.or(workspace.getByRole('alert')).first().waitFor();
          assert.equal(await notice.count(), 1, (await workspace.getByRole('alert').allTextContents()).join('; '));
          return recordedReason;
        }
        await setup();
        await open('Plan another season');
        await input('Season name').fill('Fictional rehearsal season');
        await input('Year').fill('2028');
        await click('Review private season');
        await stage();
        await open('Create an empty working season for 2028');
        await input('Copy placeholder settings from').selectOption('2027');
        await workspace.getByLabel(/I understand these copied settings/).check();
        await click('Review empty working season');
        await stage();
        await season.selectOption('season:nr:2028');
        await click('People & vehicles');
        await open('Add a competitor');
        await input('Competitor name').fill('Fictional New Navigator');
        await click('Review new competitor');
        await stage();

        async function createResult(competition, name, car) {
          await season.selectOption(`season:${competition}:2028`);
          await setup();
          await open('Add a rally');
          await input('Rally name').fill(name);
          await click('Review new rally');
          await stage();
          await open(`Add a programme to ${name}`);
          await input('Programme name').fill(`${name} Day 1`);
          await workspace.locator('details[open]').filter({ hasText: `Add a programme to ${name}` })
            .getByLabel('Number of stages', { exact: true }).fill('2');
          await click('Review new programme');
          await stage();
          await input('Search driver').fill('Alex Test');
          await input('Select driver').selectOption({ index: 1 });
          await input('Search co-driver').fill('Fictional New Navigator');
          await input('Select co-driver').selectOption({ index: 1 });
          await input('Round car number').fill(car);
          await input('Round entered class').fill('OPEN');
          await click('Review adding this crew');
          await stage();
          await open('Create a working calendar target from this plan');
          if (competition === 'rs') await input('Championship event?').selectOption('yes');
          await click('Review calendar and worksheet');
          await stage();
          await workspace.getByRole('heading', { name: 'Private results worksheet' }).waitFor();
          if (competition === 'rs') {
            await open('Import a spreadsheet into this worksheet');
            await input('Classification spreadsheet').fill(
              'Pos,Car,Driver,Co-driver,Class,Class Pos,SS1,SS2,Pen,Total,Status\n' +
              `1,${car},"Alex Test","Fictional New Navigator",OPEN,1,1:02.50,1:03.00,0:02.00,2:07.50,Classified`);
            await click('Read spreadsheet');
            await workspace.getByLabel(/I compared every row/).check();
            await click('Review imported worksheet');
            await stage();
            assert.equal(await input('SS1 time 1').inputValue(), '1:02.50');
            assert.equal(await input('Penalty 1').inputValue(), '0:02.00');
          }
          await input('Classification title').fill(`${name} results`);
          await input('Classification status').fill('Provisional classification');
          assert.equal(await input('Driver 1').inputValue(), 'Alex Test');
          assert.equal(await input('Co-driver 1').inputValue(), 'Fictional New Navigator');
          assert.equal(await input('Car 1').inputValue(), car);
          assert.equal(await input('Class 1').inputValue(), 'OPEN');
          for (const [label, value] of Object.entries({
            'Overall position 1': '1', 'Class position 1': '1',
            'SS1 time 1': '1:02.50', 'SS2 time 1': '1:03.00', 'Penalty 1': '0:02.00', 'Total 1': '2:07.50'
          })) await input(label).fill(value);
          await input('Status 1').selectOption('classified');
          await click('Review worksheet changes');
          await stage();
          await workspace.getByLabel(/I reviewed the complete classification/).check();
          await click('Review classification');
          await stage();
          await season.selectOption(`season:${competition}:2028`);
          await setup();
        }
        await createResult('nr', 'Fictional NR rehearsal rally', '27');
        await open('Add a round to this rally');
        await input('Day label (optional)').fill('Day 2');
        await click('Review new round');
        await stage();
        await createResult('rs', 'Fictional RS rehearsal rally', '47');
        await publish('Fictional season, calendar and classifications');
        for (const mode of ['nr', 'rs']) {
          await season.selectOption(`season:${mode}:2028`);
          await setup();
          await open('Create a reviewed profile version');
          await input('Class points').fill(mode === 'nr' ? '15, 10' : '0');
          await input('Overall points').fill(mode === 'nr' ? '0' : '10, 8');
          await click('Review new points profile');
          await stage();
          await click('Review points and class changes');
          await stage();
        }
        await publish('Fictional new season and explicitly configured points');
        const before = records('docs/season_2028');
        assert.equal(before.rounds.length, 2);
        assert.equal(before.rounds[1].eventId, before.rounds[0].eventId);
        assert.deepEqual(before.simpleScoring.overallScale, ['0']);
        assert.deepEqual(before.rallyesport.simpleScoring.classScale, ['0']);
        const nrBefore = records('docs/round_2028_R1');
        const rsBefore = before.rallyesport.results[0];
        assert.deepEqual(nrBefore.entries[0].times, ['1:02.50', '1:03.00']);
        assert.equal(nrBefore.entries[0].pen, '0:02.00');
        assert.equal(rsBefore.entries[0].penalty, '0:02.00');
        assert.equal(rsBefore.entries[0].codriver, 'Fictional New Navigator');
        await season.selectOption('season:nr:2028');
        await setup();
        await input('RS round to link').selectOption({ index: 1 });
        await input('RS SS1 uses NR stage').selectOption({ label: 'SS1' });
        await input('RS SS2 uses NR stage').selectOption({ label: 'SS2' });
        await workspace.getByLabel(/RS car 47 Alex Test uses NR crew/).selectOption({ index: 1 });
        await workspace.getByLabel(/I reviewed the NR master, RS target/).check();
        await input('Reason for linking').fill('Rehearse the fictional NR master link');
        await click('Review link');
        await stage();
        const linkHistory = await publish('Fictional reviewed NR to RS link');
        assert.ok(records('docs/season_2028').rallyesport.results[0].manualTimingLink);
        await page.reload();
        await season.selectOption('season:nr:2028');
        await click('Results & standings');
        const standings = workspace.locator('section').filter({ has: workspace.getByRole('heading', { name: /^Season standings ·/ }) });
        await standings.getByRole('row', { name: /Alex Test/ }).getByRole('cell', { name: '15', exact: true }).waitFor();
        await season.selectOption('season:rs:2028');
        await standings.getByRole('row', { name: /Alex Test/ }).getByRole('cell', { name: '10', exact: true }).waitFor();
        await input('Crew role').selectOption('codriver');
        await standings.getByRole('row', { name: /Fictional New Navigator/ }).getByRole('cell', { name: '10', exact: true }).waitFor();
        await click('Review & publish');
        await click('Load History');
        await workspace.getByText(linkHistory, { exact: false }).first().click();
        await click('Review undo');
        await workspace.getByText('Undo staged. Review the changes before saving.').waitFor();
        await publish('Fictional undo of reviewed NR to RS link');
        assert.deepEqual(records('docs/season_2028'), before);
        assert.deepEqual(records('docs/round_2028_R1'), nrBefore);
        assert.deepEqual(records('docs/season_2027'), saved);
        assert.deepEqual(external, []);
        assert.deepEqual(errors, []);
        console.log('Packaged v2 rehearsal completed in the isolated fictional workspace.');
        if (interactive || process.env.NRR_V2_POST_WAIT_CHECK === '1') {
          const closed = interactive ? page.waitForEvent('close', { timeout: 0 }) : null;
          console.log('Fictional preview is idle; checking additional interactions.');
          await new Promise(resolve => setTimeout(resolve, 1000));
          const writeCount = writes.length;
          const mismatch = await page.evaluate(async () => {
            const host = window.NRV2AdminHost;
            const results = [];
            for (const action of [
              () => host.read('nrrally-v2-host-29'),
              () => host.stage({}, 'nrrally-v2-host-29'),
              () => host.publishReviewed(0, 'synthetic', 'nrrally-v2-host-29')
            ]) {
              try { await action(); results.push('accepted'); } catch (error) { results.push(error.message); }
            }
            return results;
          });
          assert.ok(mismatch.every(message => /versions do not match/.test(message)), mismatch.join('; '));
          assert.equal(writes.length, writeCount, 'A stale frame contract must not write.');
          const currentContract = await page.evaluate(() => window.NRV2AdminHost.contract);
          await page.evaluate(() => {
            window.NRV2AdminHost.contract = 'nrrally-v2-host-29';
            const frame = document.getElementById('adminV2Frame');
            frame.src = frame.src;
          });
          await workspace.getByText('The v2 workspace and admin versions do not match. Close old admin tabs and reload.').waitFor();
          assert.equal(writes.length, writeCount, 'A mismatched host must not write.');
          await page.evaluate(contract => {
            window.NRV2AdminHost.contract = contract;
            const frame = document.getElementById('adminV2Frame');
            frame.src = frame.src;
          }, currentContract);
          await workspace.getByRole('heading', { name: 'A calmer rally day starts here.' }).waitFor();
          await season.selectOption('season:nr:2027');
          while (writes.length < 11) {
            await setup();
            await open('Rally links');
            await input('Noticeboard (Sportity) link').fill(`https://example.test/preview-${writes.length + 1}`);
            await click('Review rally details');
            await stage();
            await publish('Fictional preview interaction');
            const revision = docs.get('config/revision').updateTime;
            assert.equal(new Date(revision).toISOString(), revision, 'Mock timestamps must be valid ISO UTC.');
          }
          const lastNoticeboard = records('docs/season_2027').events[0].links.noticeboard;
          await page.reload();
          await season.selectOption('season:nr:2027');
          await setup();
          await open('Rally links');
          assert.equal(await input('Noticeboard (Sportity) link').inputValue(), lastNoticeboard);
          assert.deepEqual(external, []);
          assert.deepEqual(errors, []);
          console.log('Post-idle UI publication beyond write 10, refresh and stale-contract guards passed; no external traffic.');
          if (!interactive) return;
          await setup();
          await page.evaluate(() => { document.title = 'NRRally v2 — fictional preview'; });
          console.log('Fictional preview is open in Edge. Close that window to end the session.');
          await closed;
        }
        return;
      }
      await workspace.getByRole('button', { name: 'Season & rallies' }).click();
      const start = workspace.getByRole('heading', { name: 'Enter results for this rally' }).locator('../..');
      await start.getByLabel('Number of stages').fill('2');
      await start.getByRole('button', { name: 'Review starting worksheet' }).click();
      await workspace.getByRole('button', { name: 'Stage reviewed changes' }).click();
      await workspace.getByRole('heading', { name: 'Private results worksheet' }).waitFor();
      await workspace.getByText('Target: NR · 2027 · R1. Stages: SS1, SS2').waitFor();
      await workspace.getByLabel('Classification title').fill('Fictional 2027 classification');
      await workspace.getByLabel('Classification status').fill('Provisional classification');
      await workspace.getByRole('button', { name: 'Review adding a row' }).click();
      await workspace.getByRole('button', { name: 'Stage reviewed changes' }).click();
      await workspace.getByLabel('Car 1', { exact: true }).fill('27');
      await workspace.getByLabel('Driver 1', { exact: true }).fill('Alex Test');
      await workspace.getByLabel('Co-driver 1', { exact: true }).fill('Blake Example');
      await workspace.getByLabel('Class 1', { exact: true }).fill('OPEN');
      await workspace.getByLabel('Status 1', { exact: true }).selectOption('classified');
      await workspace.getByLabel('Overall position 1', { exact: true }).fill('1');
      await workspace.getByLabel('SS1 time 1', { exact: true }).fill('1:02.5');
      await workspace.getByLabel('SS2 time 1', { exact: true }).fill('1:03');
      await workspace.getByLabel('Penalty 1', { exact: true }).fill('0:02');
      await workspace.getByLabel('Total 1', { exact: true }).fill('2:07.5');
      await workspace.getByRole('button', { name: 'Review worksheet changes' }).click();
      await workspace.getByRole('button', { name: 'Stage reviewed changes' }).click();
      await workspace.getByLabel('I reviewed the complete classification', { exact: false }).check();
      await workspace.getByRole('button', { name: 'Review classification', exact: true }).click();
      await workspace.getByRole('button', { name: 'Stage reviewed changes' }).click();
      assert.equal(writes.length, 2, 'The worksheet and classification must not write before publication');
      await workspace.getByRole('button', { name: 'Review & publish' }).click();
      await workspace.getByRole('button', { name: 'Publish to the website' }).click();
      await workspace.getByText('Published 3 changes.').waitFor();
      const liveRound = JSON.parse(docs.get('public/season_2027').fields.json.stringValue);
      assert.equal(liveRound.season.nrPointsUnconfigured, true);
      assert.deepEqual(liveRound.rounds.R1.entries[0].times, ['1:02.5', '1:03']);
      assert.equal(liveRound.rounds.R1.entries[0].pen, '0:02');
      assert.equal(liveRound.rounds.R1.entries[0].total, '2:07.5');
      await workspace.getByRole('button', { name: 'Season & rallies' }).click();
      await workspace.getByRole('button', { name: 'Resume worksheet: R1' }).click();
      await workspace.getByLabel('Car 1', { exact: true }).waitFor();
      assert.equal(await workspace.getByLabel('Car 1', { exact: true }).inputValue(), '27');
      await workspace.getByRole('button', { name: 'People & vehicles' }).click();
      await workspace.getByText('Add a competitor', { exact: true }).click();
      await workspace.getByLabel('Competitor name', { exact: true }).fill('Fictional New Codriver');
      await workspace.getByRole('button', { name: 'Review new competitor' }).click();
      await workspace.getByRole('button', { name: 'Stage reviewed changes' }).click();
      await workspace.getByRole('button', { name: 'Season & rallies' }).click();
      await workspace.getByText('Record official entries', { exact: true }).click();
      await workspace.getByLabel('Source title', { exact: true }).fill('Fictional 2027 entry list');
      await workspace.getByLabel('Source date', { exact: true }).fill('2027-01-01');
      await workspace.getByLabel('Public source URL', { exact: true }).fill('https://example.test/entries');
      await workspace.getByLabel('Coverage and exclusions', { exact: true }).fill('Event-only NR list');
      await workspace.getByRole('button', { name: 'Add crew', exact: true }).click();
      await workspace.getByLabel('Car number', { exact: true }).fill('77');
      await workspace.getByLabel('Driver as printed', { exact: true }).fill('Alex Test');
      await workspace.getByLabel('Co-driver as printed', { exact: true }).fill('Fictional New Codriver');
      await workspace.getByLabel('Entered class (not scoring)', { exact: true }).fill('OPEN');
      await workspace.getByLabel('NR participation and day evidence', { exact: true }).fill('Appears in the NR section');
      await workspace.getByLabel('Entry row locator', { exact: true }).fill('Row 1');
      await workspace.getByRole('button', { name: 'Review entry evidence', exact: true }).click();
      await workspace.getByRole('button', { name: 'Stage reviewed changes' }).click();
      await workspace.getByRole('button', { name: 'Review & publish' }).click();
      await workspace.getByRole('button', { name: 'Publish to the website' }).click();
      await workspace.getByText('Published 2 changes.').waitFor();
      const withEntries = JSON.parse(docs.get('public/season_2027').fields.json.stringValue);
      assert.deepEqual(withEntries.rounds, liveRound.rounds, 'Entry evidence must not change classifications');
      assert.equal(withEntries.season.entryLists[0].entries[0].codriver, 'Fictional New Codriver');
      assert.deepEqual(withEntries.season.entryLists[0].entries[0].roundIds, []);
      await workspace.getByRole('button', { name: 'Season & rallies' }).click();
      await workspace.getByText('Add a round to this rally', { exact: true }).click();
      await workspace.getByLabel('Day label (optional)', { exact: true }).fill('Day 2');
      await workspace.getByLabel('Calendar round date (optional)', { exact: true }).fill('2027-01-02');
      await workspace.getByRole('button', { name: 'Review new round', exact: true }).click();
      await workspace.getByRole('button', { name: 'Stage reviewed changes' }).click();
      await workspace.getByRole('button', { name: 'Review & publish' }).click();
      await workspace.getByRole('button', { name: 'Publish to the website' }).click();
      await workspace.getByText('Published 1 change.').waitFor();
      const withRound = JSON.parse(docs.get('public/season_2027').fields.json.stringValue);
      assert.deepEqual(withRound.rounds, withEntries.rounds);
      assert.deepEqual(withRound.season.entryLists, withEntries.season.entryLists);
      assert.deepEqual(withRound.season.rounds[1], { id: 'R2', eventId: 'existing-rally', day: 'Day 2', date: '2027-01-02', results: false });
      await page.reload();
      await season.selectOption('season:nr:2027');
      await workspace.getByRole('button', { name: 'Season & rallies' }).click();
      await workspace.getByText('Edit entry evidence (1 crews)', { exact: true }).click();
      assert.equal(await workspace.getByLabel('Co-driver as printed', { exact: true }).inputValue(), 'Fictional New Codriver');
      await workspace.getByRole('button', { name: 'Review & publish' }).click();
      await workspace.getByText('Published classification PDF', { exact: true }).click();
      const pdfChoice = workspace.getByLabel('Published event or round', { exact: true });
      await pdfChoice.waitFor();
      assert.equal(await pdfChoice.inputValue(), 'R1');
      const pdf = page.waitForEvent('download', { timeout: 10000 });
      await workspace.getByRole('button', { name: 'Export Classification PDF' }).click();
      const exported = await pdf.catch(async error => {
        throw new Error(`${error.message}: ${(await workspace.getByRole('alert').allTextContents()).join('; ')}`);
      });
      assert.match(exported.suggestedFilename(), /\.pdf$/);
      assert.equal(await exported.failure(), null);
      await workspace.getByRole('button', { name: 'Review & publish' }).click();
      const backupPaths = {
        site: 'data/site.json', people: 'data/people.json', membership_numbers: 'data/membership-numbers.json',
        v2_preparation: AI.preparationPath, season_2026: 'data/seasons/2026/season.json',
        season_2027: 'data/seasons/2027/season.json', round_2026_R1: 'data/seasons/2026/rounds/R1.json',
        round_2027_R1: 'data/seasons/2027/rounds/R1.json'
      };
      const backup = { format: 'nr-rally-backup', version: 1, docs: Object.fromEntries(
        Object.entries(backupPaths).map(([key, target]) => [target, JSON.parse(docs.get(`docs/${key}`).fields.json.stringValue)])
      ) };
      backup.docs['data/seasons/2027/season.json'].events[0].venue = 'Fictional backup venue';
      await workspace.getByText('Restore a protected working backup', { exact: true }).click();
      await workspace.getByLabel('Working backup file', { exact: true }).setInputFiles({
        name: 'synthetic-backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup))
      });
      const beforeRestore = writes.length;
      await workspace.getByRole('button', { name: 'Review backup restore' }).click();
      await workspace.getByText('Backup staged. Inspect the changes before publishing.').waitFor();
      assert.equal(writes.length, beforeRestore);
      await workspace.getByRole('button', { name: 'Discard staged changes', exact: true }).click();
      await workspace.getByRole('button', { name: 'Yes, discard changes', exact: true }).click();
      await workspace.getByText('Staged changes discarded.').waitFor();
      await workspace.getByRole('button', { name: 'People & vehicles' }).click();
      await workspace.getByRole('button', { name: 'Advanced identity review for Alex Test' }).click();
      await page.getByRole('heading', { name: 'Merge a duplicate into Alex Test' }).waitFor();
      await page.getByRole('button', { name: 'Return to v2 review' }).click();
      await workspace.getByRole('heading', { name: 'People & vehicles' }).waitFor();
      await workspace.getByRole('button', { name: 'Content & recovery' }).click();
      await workspace.getByRole('button', { name: 'Open document import' }).click();
      await page.getByRole('heading', { name: 'AI Import' }).waitFor();
      await page.locator('#aiSources').fill('Fictional supplementary regulations');
      await page.getByRole('button', { name: 'Generate prompt pack' }).click();
      await page.locator('#aiPrompt').waitFor();
      await page.getByRole('button', { name: 'Return to v2 review' }).click();
      await workspace.getByRole('button', { name: 'Open document import' }).waitFor();
      assert.equal(writes.length, beforeRestore);
      await workspace.getByRole('button', { name: 'Season & rallies' }).click();
      await workspace.getByText('Advanced season settings', { exact: true }).click();
      await workspace.getByRole('button', { name: 'Import NR classification' }).click();
      await page.getByRole('heading', { name: 'Classification import' }).waitFor();
      assert.equal(await page.locator('#impText').count(), 0);
      await page.locator('#v2ImportRound').selectOption('R2');
      await page.getByRole('button', { name: 'Spreadsheet (any sheet, including scans)' }).click();
      await page.locator('#impText').fill(E.spreadsheetTemplate(['SS1']) +
        '1,27,Alex Test,Blake Example,OPEN,Fictional car,1,1:02.5,1,,1:02.5,Classified');
      await page.locator('#impRead').click();
      await page.locator('#impApply').click();
      await page.getByRole('button', { name: 'Return to v2 review' }).click();
      await workspace.getByText('New: 2027 R2 results').waitFor();
      assert.equal(writes.length, beforeRestore);
      await workspace.getByRole('button', { name: 'Discard staged changes', exact: true }).click();
      await workspace.getByRole('button', { name: 'Yes, discard changes', exact: true }).click();
      await workspace.getByText('Staged changes discarded.').waitFor();
      await workspace.getByRole('button', { name: 'Season & rallies' }).click();
      await workspace.getByText('Rally links', { exact: true }).click();
      await workspace.getByLabel('Noticeboard (Sportity) link').fill('https://example.test/updated-noticeboard');
      await workspace.getByRole('button', { name: 'Review rally details' }).click();
      await workspace.getByRole('button', { name: 'Stage reviewed changes' }).click();
      await workspace.getByRole('button', { name: 'Review & publish' }).click();
      const lostMessage = await workspace.getByLabel('History description').inputValue();
      loseCommitResponse = true;
      const beforeLost = writes.length;
      await workspace.getByRole('button', { name: 'Publish to the website' }).click();
      await workspace.getByText('Saving is paused.', { exact: false }).waitFor();
      assert.equal(writes.length, beforeLost + 1);
      assert.equal(await workspace.getByRole('button', { name: 'Publish to the website' }).isDisabled(), true);
      assert.equal(await workspace.getByRole('button', { name: 'Discard staged changes' }).isDisabled(), true);
      await workspace.getByRole('button', { name: 'Load History' }).click();
      await workspace.getByText(lostMessage, { exact: false }).first().waitFor();
      assert.equal(JSON.parse(docs.get('docs/season_2027').fields.json.stringValue).events[0].links.noticeboard,
        'https://example.test/updated-noticeboard');
      assert.equal(writes.length, beforeLost + 1);
      await season.selectOption('season:nr:2026');
      await workspace.getByRole('button', { name: 'Entries & timing', exact: true }).click();
      await workspace.getByRole('button', { name: '1 Alex Test', exact: true }).waitFor();
      assert.deepEqual(external, []);
      assert.deepEqual(errors, []);
      console.log('V2 opened directly, saved a private draft, reviewed undo and published a fictional 2027 rally edit and classification in place.');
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
    const openClassic = async () => {
      if (await page.evaluate(() => Boolean(location.hash))) return;
      const workspace = page.frameLocator('#adminV2Frame');
      await workspace.getByRole('button', { name: 'Content & recovery' }).click();
      await workspace.getByText('Classic admin fallback', { exact: true }).click();
      await workspace.getByRole('button', { name: 'Open classic fallback' }).click();
      await page.locator('#adminV2Frame').waitFor({ state: 'detached' });
    };
    await openClassic();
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
    await page.click('#signInBtn'); await admin(); await openClassic();
    denyAdmins = true;
    await page.click('#demoBtn'); await page.getByText(/database refused/i).first().waitFor(); await absent();
    denyAdmins = false;
    await page.click('#signInBtn'); await admin(); await openClassic();
    removeAdmin = true;
    await page.click('#demoBtn'); await page.getByText(/this account can.t open the admin/).waitFor(); await absent();
    removeAdmin = false;
    await page.click('#signInBtn'); await admin(); await openClassic();
    const started = new Promise(resolve => { waiting = resolve; }); block = true;
    await page.click('#demoBtn'); await started;
    await page.evaluate(() => window.testAuth.change(''));
    await absent(); release();
    await page.waitForTimeout(200); await absent();
    await page.evaluate(() => window.testAuth.select('admin@example.com'));
    await page.click('#signInBtn'); await admin(); await openClassic();
    await page.click('#demoBtn'); await page.locator('.demo-bar').waitFor();
    await page.evaluate(() => window.testAuth.change('stranger@example.com')); await absent();
    await page.getByRole('button', { name: 'Sign in with Google' }).click();
    await admin(); await openClassic();
    await page.evaluate(() => { window.testTokenFailure = true; });
    await page.click('#demoBtn'); await page.getByText(/Synthetic token failure/).first().waitFor(); await absent();
    assert.equal(writes.length, 0); assert.deepEqual(external, []); assert.deepEqual(errors, []);
    await ctx.close();
    console.log('Admin access E2E passed: access gates, all ' + catalogue.topics.length + ' logic topics, responsive light/dark RS tasks, keyboard/focus, unchanged drafts, editing/reuse/restore/merge/simulation, refresh, sign-out and delayed-load race; no writes.');
  } finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
}
module.exports = { fixtures, nrRound };
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1; });
