'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const AI = require('../../assets/ai-import.js');
const F = require('../../tools/tests/ai-fixtures.js');

test('static public entry preserves notices, disclosures and sanitized analytics', {
  skip: !(process.env.NRR_PLAYWRIGHT_PATH && process.env.NRR_BROWSER_PATH),
  timeout: 60000
}, async t => {
  const f = F.revisedRallyeSport(true), raw = F.payload('results', 2026).rounds[0];
  raw.entries[0].driver = 'Synthetic driver 1';
  raw.entries[0].scoredClass = 'TEST';
  const id = 'G-' + 'A'.repeat(10);
  const documents = { site: structuredClone(f.docs['data/site.json']), people: f.people,
    season_2026: { season: AI.projectPublic(f.season, f.people), rounds: { R1: raw } } };
  const future = structuredClone(f.season);
  future.year = 2027;
  delete future.rallyesport.eligibilityPolicy;
  delete future.rallyesport.starterMinimumReview;
  delete future.rallyesport.membershipReview;
  future.rallyesport.results = [future.rallyesport.results[1]];
  future.rounds[0].results = true;
  documents.site.seasons.push({ year: 2027, label: 'Synthetic 2027' });
  documents.season_2027 = { season: AI.projectPublic(future, f.people), rounds: { R1: structuredClone(raw) } };
  documents.site.analytics = { enabled: true, measurementId: id };
  documents.site.social = [
    { network: 'website', label: 'Synthetic site', url: 'https://example.com' },
    { network: 'website', label: 'Unsafe link', url: 'javascript:alert(1)' }
  ];
  documents.site.activeRally = { enabled: true, name: 'Synthetic Rally',
    url: 'https://nrcsa.co.za/events/test', activationId: 'synthetic-activation-1' };
  const candidate = path.resolve(__dirname, '../..');
  const shell = (...parts) => fs.readFileSync(path.join(candidate, ...parts), 'utf8').replace(/\r\n/g, '\n');
  const versions = [['index.html'], ['legacy.html'], ['admin', 'index.html'], ['disclaimer.html'], ['privacy.html']]
    .map(parts => [...shell(...parts).matchAll(/[?&]v=([^"'& ]+)/g)].map(match => match[1]));
  assert.ok(versions.every(values => values.length && values.every(value => value === versions[0][0])));
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://localhost'), pathname = url.pathname;
    const file = pathname === '/' || pathname === '/index.html' ? path.join(candidate, 'index.html') :
      pathname === '/legacy.html' ? path.join(candidate, 'legacy.html') :
      pathname.startsWith('/assets/public-v2/') ? path.join(candidate, 'assets', 'public-v2', path.basename(pathname)) :
        pathname.startsWith('/assets/') ? path.join(candidate, 'assets', path.basename(pathname)) : '';
    if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      response.writeHead(404); return response.end();
    }
    const type = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html',
      '.png': 'image/png' }[path.extname(file)] || 'application/octet-stream';
    response.writeHead(200, { 'content-type': type });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await require(process.env.NRR_PLAYWRIGHT_PATH).chromium.launch({
    executablePath: process.env.NRR_BROWSER_PATH, headless: true
  });
  t.after(async () => { await browser.close(); await new Promise(resolve => server.close(resolve)); });
  const errors = [], unexpected = [], tracker = [];
  async function intercept(context, databaseUnavailable = false, delaySite = false) {
    await context.route('**/*', async route => {
      const request = route.request(), url = request.url(), parsed = new URL(url);
      if (parsed.origin === origin && parsed.pathname === '/assets/firebase-config.js')
        return route.fulfill({ contentType: 'text/javascript', body: 'window.NR_FIREBASE={projectId:"nr-synthetic"};' });
      if (parsed.origin === origin) return route.continue();
      if (url.startsWith('https://firestore.googleapis.com/')) {
        assert.equal(request.method(), 'GET');
        assert.ok(url.includes('/projects/nr-synthetic/') && url.includes('/documents/public/'));
        if (delaySite && parsed.pathname.endsWith('/site')) await new Promise(resolve => setTimeout(resolve, 750));
        if (databaseUnavailable)
          return route.fulfill({ status: 503, headers: { 'Access-Control-Allow-Origin': '*' },
            contentType: 'application/json', body: '{}' });
        const value = documents[parsed.pathname.split('/').pop()];
        return route.fulfill({ status: value ? 200 : 404, headers: { 'Access-Control-Allow-Origin': '*' },
          contentType: 'application/json',
          body: JSON.stringify(value ? { fields: { json: { stringValue: JSON.stringify(value) } } } : {}) });
      }
      if (url.startsWith('https://www.googletagmanager.com/gtag/js?')) {
        tracker.push(url);
        assert.equal(parsed.searchParams.get('id'), id);
        return route.fulfill({ contentType: 'text/javascript',
          body: 'window.syntheticPreinit=window.dataLayer.map(item=>Array.from(item));' });
      }
      unexpected.push(url); return route.abort();
    });
  }
  const cold = await browser.newContext();
  await intercept(cold, false, true);
  await cold.addInitScript(() => {
    window.syntheticLoadErrors = [];
    new MutationObserver(() => {
      document.querySelectorAll('.notice-error').forEach(element =>
        window.syntheticLoadErrors.push(element.textContent));
    }).observe(document, { childList: true, subtree: true, characterData: true });
  });
  for (const address of ['/', '/#/?competition=rs']) {
    const coldPage = await cold.newPage();
    coldPage.on('pageerror', error => errors.push(error.message));
    await coldPage.goto(origin + address);
    await coldPage.getByText('Loading published data…', { exact: true }).waitFor({ state: 'attached' });
    assert.equal(await coldPage.locator('#root').isVisible(), false,
      'The initial site shell must not appear below the loader');
    assert.deepEqual(await coldPage.evaluate(() => window.syntheticLoadErrors), []);
    await coldPage.locator('.public-components .hero').waitFor();
    assert.deepEqual(await coldPage.evaluate(() => window.syntheticLoadErrors), []);
    await coldPage.close();
  }
  await cold.close();
  const context = await browser.newContext();
  await intercept(context);
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto(`${origin}/index.html?scoutTheme=dark#/2026/round/R1/classification?competition=nr&private=example`);
  await page.getByRole('dialog').getByRole('button', { name: 'View past results' }).click();
  await page.getByRole('region', { name: 'Classification table' }).waitFor();
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const separated = await page.locator('.result-crew-role').first().evaluate(role => {
      const name = role.children[0].getBoundingClientRect();
      const status = role.children[1].getBoundingClientRect();
      return status.left - name.right >= 4 || status.top - name.bottom >= 1;
    });
    assert.ok(separated, `Crew and scoring labels overlap at ${width}px`);
    const classSeparated = await page.locator('.result-class').first().evaluate(cell => {
      const badge = cell.querySelector('.cls').getBoundingClientRect();
      const note = cell.querySelector('.result-printed-class').getBoundingClientRect();
      return note.top >= badge.bottom - 1;
    });
    assert.ok(classSeparated, `Printed-class note runs into the class at ${width}px`);
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(`${origin}/index.html#/2026/?competition=nr`);
  await page.locator('.public-components .champ').waitFor();
  const homepageLayout = await page.evaluate(() => {
    const nav = document.querySelector('.public-preview-controls');
    const grid = document.querySelector('.public-components .grid-3');
    const heroStats = document.querySelector('.public-components .hero-stats');
    const hero = document.querySelector('.public-components .hero');
    const champion = document.querySelector('.public-components .champ');
    return {
      navDirection: getComputedStyle(nav).flexDirection,
      navHeight: nav.getBoundingClientRect().height,
      gridDisplay: getComputedStyle(grid).display,
      gridColumns: getComputedStyle(grid).gridTemplateColumns.split(' ').length,
      statsDisplay: getComputedStyle(heroStats).display,
      heroBorder: getComputedStyle(hero).borderLeftWidth,
      championBackground: getComputedStyle(champion).backgroundColor,
      championLink: getComputedStyle(champion.querySelector('a')).color
    };
  });
  assert.equal(homepageLayout.navDirection, 'row');
  assert.ok(homepageLayout.navHeight < 200, 'Desktop navigation should not occupy most of the viewport');
  assert.equal(homepageLayout.gridDisplay, 'grid');
  assert.ok(homepageLayout.gridColumns > 1, 'Championship cards should use desktop columns');
  assert.equal(homepageLayout.statsDisplay, 'flex');
  assert.notEqual(homepageLayout.heroBorder, '0px');
  assert.notEqual(homepageLayout.championBackground, homepageLayout.championLink);
  await page.goto(`${origin}/index.html?scoutTheme=dark#/2026/round/R1/classification?competition=nr&private=example`);
  await page.getByRole('region', { name: 'Classification table' }).waitFor();
  const nav = page.getByRole('navigation', { name: 'Public navigation' });
  assert.equal(await page.locator('#competitionBtn').getAttribute('aria-checked'), 'false');
  assert.equal(await nav.getByRole('link', { name: 'Rounds & graphs', exact: true }).getAttribute('aria-current'), 'page');
  assert.equal(await nav.getByRole('link', { name: 'Rounds & graphs', exact: true }).getAttribute('href'),
    '#/2026/rounds?competition=nr');
  assert.equal(await page.locator('main nav[aria-label="Public navigation"]').count(), 0);
  const address = page.url();
  await page.getByRole('link', { name: 'Skip to content' }).focus();
  await page.keyboard.press('Enter');
  assert.equal(page.url(), address);
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'main');
  await page.waitForFunction(() => window.syntheticPreinit && window.dataLayer.some(item => item[0] === 'event'));
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  assert.equal(await page.locator('.rally-reminder').count(), 1);
  assert.equal(await page.locator('footer').getByRole('link', { name: 'Privacy & analytics', exact: true }).getAttribute('href'), '/privacy.html');
  assert.equal(await page.locator('footer').getByRole('link', { name: 'Synthetic site' }).getAttribute('href'), 'https://example.com');
  assert.equal(await page.locator('footer').getByRole('link', { name: 'Unsafe link' }).count(), 0);
  assert.equal(await page.getByRole('link', { name: 'Admin sign-in', exact: true }).getAttribute('href'), '/admin/');
  assert.equal(await page.getByRole('link', { name: 'Classic site', exact: true }).count(), 0);
  const preinit = await page.evaluate(() => window.syntheticPreinit);
  assert.ok(preinit.some(item => item[0] === 'set' && item[1].send_page_view === false));
  assert.ok(preinit.some(item => item[0] === 'config' && item[2].send_page_view === false));
  const events = await page.evaluate(() => window.dataLayer.filter(item => item[0] === 'event').map(item => item[2]));
  assert.ok(events.some(item => item.page_location === origin + '/#/round/classification'));
  assert.ok(events.every(item => !JSON.stringify(item).includes('private=example')));
  await page.getByRole('button', { name: 'Switch light or dark theme' }).click();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
  assert.equal(await page.evaluate(() => localStorage.getItem('nr-theme')), 'light');
  for (const [route, label] of [
    ['rounds?competition=nr', 'Rounds & stage graphs'],
    ['rallyesport?competition=rs', 'RallyeSport tables'],
    ['info?competition=rs', 'About the championship'],
    ['person/synthetic-driver-1?competition=rs', 'Synthetic driver 1']
  ]) {
    await page.goto(`${origin}/index.html#/2026/${route}`);
    await page.getByRole('heading', { name: label, exact: true }).first().waitFor();
  }
  await page.locator('.public-components .chart').first().waitFor();
  await page.evaluate(() => { window.syntheticProfileChart = document.querySelector('.public-components .chart'); });
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForFunction(() => {
      const chart = document.querySelector('.public-components .chart');
      const svg = chart?.querySelector('svg');
      return svg && Math.abs(svg.viewBox.baseVal.width - Math.max(300, Math.round(chart.clientWidth))) <= 1;
    });
    assert.equal(await page.evaluate(() => window.syntheticProfileChart === document.querySelector('.public-components .chart')), true);
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(`${origin}/index.html#/2026/rallyesport/rs-r2-classification/graph?cars=1,2`);
  await page.locator('.graph-layout svg').first().waitFor();
  assert.equal(await page.locator('.car-btn[aria-pressed="true"]').count(), 2);
  const classicPalette = require('../../assets/public-graph.js').palette;
  assert.ok(await page.locator(`.graph-layout svg [stroke="${classicPalette[0]}"]`).count() > 0);
  for (const metric of ['gap', 'cpos', 'cgap', 'loss', 'spos', 'pos']) {
    await page.locator(`[data-metric="${metric}"]`).click();
    await page.locator(`[data-metric="${metric}"].on`).waitFor();
    await page.locator('.graph-layout svg').first().waitFor();
  }
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll('.car-btn[aria-pressed="true"]').length === 0);
  assert.equal(await page.locator('.car-btn[aria-pressed="true"]').count(), 0);
  await page.locator('.car-btn').first().click();
  await page.waitForFunction(() => document.querySelectorAll('.car-btn[aria-pressed="true"]').length === 1);
  assert.equal(await page.locator('.car-btn[aria-pressed="true"]').count(), 1);
  await page.goto(`${origin}/index.html#/2026/rounds?competition=nr`);
  await page.getByRole('heading', { name: 'Rounds & stage graphs' }).waitFor();
  await page.getByLabel('Published competition').click();
  await page.getByRole('dialog').getByRole('heading', { name: 'Welcome to RallyeSport' }).waitFor();
  await page.getByRole('dialog').getByRole('button', { name: 'Continue' }).click();
  await page.reload();
  await page.getByRole('heading', { name: 'Rounds & stage graphs' }).waitFor();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
  assert.equal(await page.getByLabel('Published competition').getAttribute('aria-checked'), 'true');
  await page.locator('footer').getByRole('link', { name: 'RallyeSport', exact: true }).click();
  await page.getByRole('heading', { name: 'RallyeSport tables', exact: true }).waitFor();
  await page.goto(`${origin}/index.html#/2027/round/R1/classification?competition=nr`);
  await page.getByRole('region', { name: 'Classification table' }).waitFor();
  await page.getByText('Points unavailable', { exact: true }).first().waitFor();
  assert.match(await page.locator('main').innerText(), /Championship points are unavailable until a points profile is configured/);
  assert.match(await page.getByRole('region', { name: 'Classification table' }).innerText(), /Synthetic driver 1/);
  await page.goto(`${origin}/index.html#/2027/standings?competition=nr`);
  await page.getByText(/Championship points are unavailable until a points profile is configured/).first().waitFor();
  const legacyPage = await context.newPage();
  legacyPage.on('pageerror', error => errors.push(error.message));
  await legacyPage.goto(`${origin}/legacy.html#/2027/round/R1/classification?competition=nr`);
  await legacyPage.getByRole('dialog').getByRole('button', { name: 'View past results' }).click();
  await legacyPage.getByRole('region', { name: 'Classification table' }).waitFor({ timeout: 10000 })
    .catch(async error => { throw new Error(`${error.message}\nLegacy page: ${await legacyPage.locator('body').innerText()}\nErrors: ${errors.join('; ')}`); });
  await legacyPage.getByText('Points unavailable', { exact: true }).first().waitFor();
  assert.match(await legacyPage.getByRole('region', { name: 'Classification table' }).innerText(), /Synthetic driver 1/);
  await legacyPage.goto(`${origin}/legacy.html#/2027/standings?competition=nr`);
  await legacyPage.getByText(/Championship points are unavailable until a points profile is configured/).first().waitFor();
  await legacyPage.close();
  await page.goto(`${origin}/index.html#/2027/rallyesport/rs-r2-classification/classification?competition=rs`);
  await page.getByRole('region', { name: 'Classification table' }).waitFor();
  const futureResult = await page.locator('main').innerText();
  assert.match(futureResult, /Championship status unavailable/i);
  assert.match(futureResult, /Championship round count unavailable/);
  assert.doesNotMatch(futureResult, /RS0 · Non-Scoring|15 starters|no separate overall points/i);
  await page.goto(`${origin}/index.html#/2027/crews?competition=rs`);
  await page.getByRole('region', { name: 'Crews table' }).waitFor();
  const futureCrew = page.locator('tr').filter({ has: page.getByRole('link', { name: 'Synthetic driver 1', exact: true }) });
  assert.match(await futureCrew.innerText(), /championship status unavailable/i);
  assert.doesNotMatch(await futureCrew.innerText(), /0 championship rounds/i);
  await page.goto(`${origin}/index.html#/2099/standings?competition=rs`);
  await page.getByText('This season is not listed as published.').waitFor();
  assert.equal(await page.getByText('Loading published data…').count(), 0);
  const renamed = documents.people.people.find(person => person.id === 'synthetic-driver-1');
  renamed.aliases.push(renamed.name);
  renamed.name = 'Updated synthetic profile';
  await page.goto(`${origin}/index.html#/2026/crews?competition=rs`);
  await page.reload();
  await page.getByRole('region', { name: 'Crews table' }).waitFor();
  assert.match(await page.getByRole('region', { name: 'Crews table' }).innerText(), /Updated synthetic profile/);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const theme of ['light', 'dark']) {
    await page.evaluate(value => localStorage.setItem('nr-theme', value), theme);
    await page.reload();
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const competition of ['nr', 'rs']) {
        await page.goto(`${origin}/index.html#/2026/?competition=${competition}`);
        const responsiveNav = page.locator('#publicNav');
        if (width <= 1200) await page.getByRole('button', { name: 'Main menu' }).click();
        await responsiveNav.getByRole('link', { name: 'Rounds & graphs', exact: true }).focus();
        await page.keyboard.press('Enter');
        await page.getByRole('heading', { name: 'Rounds & stage graphs' }).waitFor();
        assert.equal(await responsiveNav.locator('a').filter({ hasText: 'Rounds & graphs' })
          .getAttribute('aria-current'), 'page');
        assert.equal(await page.getByLabel('Published competition').getAttribute('aria-checked'), String(competition === 'rs'));
        assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
          `Public ${competition} navigation overflows at ${width}px in ${theme} theme`);
      }
    }
  }
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto(`${origin}/index.html#/2026/rounds?competition=nr`);
  const menu = page.getByRole('button', { name: 'Main menu' });
  await page.getByRole('heading', { name: 'Rounds & stage graphs' }).waitFor();
  await menu.click();
  await page.locator('#publicNav').getByRole('link', { name: 'Home', exact: true }).focus();
  await page.keyboard.press('Escape');
  assert.equal(await menu.getAttribute('aria-expanded'), 'false');
  assert.equal(await menu.evaluate(element => element === document.activeElement), true);
  await menu.click();
  await page.getByRole('heading', { name: 'Rounds & stage graphs' }).click();
  assert.equal(await menu.getAttribute('aria-expanded'), 'false');
  const seasons = documents.site.seasons;
  documents.site.seasons = seasons.filter(item => item.year === 2026);
  await page.goto(`${origin}/index.html#/2026/?competition=nr`);
  await page.reload();
  await page.locator('.season-pill').waitFor();
  assert.equal(await page.locator('.season-pill').innerText(), '2026');
  assert.equal(await page.getByLabel('Published season').count(), 0);
  documents.site.seasons = seasons;
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(`${origin}/index.html#/getting-started/crew?competition=nr`);
  await page.reload();
  await page.getByLabel('Published season').waitFor();
  await page.waitForFunction(() => document.activeElement?.id === 'guide-crew');
  raw.entries.forEach(entry => {
    entry.times = entry.times.map(() => null);
    entry.stagePos = entry.stagePos.map(() => null);
  });
  await page.goto(`${origin}/index.html#/2026/round/R1/stages?competition=nr&m=spos`);
  await page.reload();
  await page.getByText('No stage timing is published for this result.').waitFor();
  await page.getByText(/No official stage positions are published/).waitFor();
  const optedOut = await browser.newContext();
  await optedOut.addInitScript(() => localStorage.setItem('nr-analytics-choice', 'off'));
  await intercept(optedOut);
  const offPage = await optedOut.newPage();
  offPage.on('pageerror', error => errors.push(error.message));
  const before = tracker.length;
  await offPage.goto(`${origin}/index.html#/2026/rounds?competition=nr`);
  await offPage.getByRole('dialog').getByRole('button', { name: 'View past results' }).click();
  await offPage.getByRole('heading', { name: 'Rounds & stage graphs' }).waitFor();
  assert.equal(tracker.length, before);
  const offline = await browser.newContext();
  await intercept(offline, true);
  const offlinePage = await offline.newPage();
  offlinePage.on('pageerror', error => errors.push(error.message));
  await offlinePage.goto(`${origin}/index.html#/2026/rounds?competition=nr`);
  await offlinePage.getByRole('link', { name: 'Getting started in NR Rally' }).waitFor();
  assert.equal(await offlinePage.locator('#results-loader').count(), 0);
  await offlinePage.getByRole('link', { name: 'Getting started in NR Rally' }).click();
  await offlinePage.locator('.getting-started').waitFor();
  assert.match(await offlinePage.locator('.getting-started').innerText(), /2026/);
  const slow = await browser.newContext({ reducedMotion: 'no-preference' });
  await intercept(slow, false, true);
  const slowPage = await slow.newPage();
  slowPage.on('pageerror', error => errors.push(error.message));
  await slowPage.goto(`${origin}/index.html#/2026/rounds?competition=nr`);
  await slowPage.locator('#results-loader p[role="status"]').waitFor();
  assert.equal(await slowPage.locator('#root').isVisible(), false);
  const loadingScene = await slowPage.locator('#results-loader svg').boundingBox();
  await slowPage.locator('#results-loader.is-fading').waitFor();
  assert.equal(await slowPage.locator('#root').isVisible(), true);
  const readyLayout = await slowPage.evaluate(() => ({
    rootTop: document.querySelector('#root').getBoundingClientRect().top,
    reminderBottom: document.querySelector('.rally-reminder')?.getBoundingClientRect().bottom || 0,
    sceneTop: document.querySelector('#results-loader svg').getBoundingClientRect().top
  }));
  assert.ok(Math.abs(readyLayout.rootTop - readyLayout.reminderBottom) < 1,
    `Ready page must follow only the active-rally reminder, not the loader: ${JSON.stringify(readyLayout)}`);
  assert.ok(loadingScene && Math.abs(loadingScene.y - readyLayout.sceneTop) < 1,
    'The loader scene must not move when the ready page is revealed');
  await slowPage.getByRole('dialog').getByRole('button', { name: 'View past results' }).click();
  await slowPage.getByRole('heading', { name: 'Rounds & stage graphs' }).waitFor();
  assert.equal(await slowPage.locator('#results-loader').getAttribute('aria-hidden'), 'true');
  assert.equal(await slowPage.locator('#results-loader').evaluate(element => getComputedStyle(element).pointerEvents), 'none');
  const beforeFade = await slowPage.locator('#results-loader svg').boundingBox();
  await new Promise(resolve => setTimeout(resolve, 400));
  const afterFade = await slowPage.locator('#results-loader svg').boundingBox();
  assert.ok(beforeFade && afterFade && Math.abs(beforeFade.x - afterFade.x) < 1 &&
    Math.abs(beforeFade.y - afterFade.y) < 1);
  const opacity = await slowPage.locator('#results-loader').evaluate(element => Number(getComputedStyle(element).opacity));
  assert.ok(opacity > 0 && opacity < 1, `Expected a visible crossfade, got opacity ${opacity}`);
  assert.equal(await slowPage.locator('.results-loader-wheel').first()
    .evaluate(element => getComputedStyle(element).animationPlayState), 'paused');
  await slowPage.locator('#results-loader').waitFor({ state: 'detached' });
  await slowPage.getByRole('link', { name: 'Crews', exact: true }).click();
  await slowPage.getByRole('region', { name: 'Crews table' }).waitFor();
  assert.equal(await slowPage.locator('#results-loader').count(), 0);
  const reduced = await browser.newContext({ reducedMotion: 'reduce' });
  await intercept(reduced);
  const reducedPage = await reduced.newPage();
  reducedPage.on('pageerror', error => errors.push(error.message));
  await reducedPage.goto(`${origin}/index.html#/2026/rounds?competition=nr`);
  await reducedPage.getByRole('dialog').getByRole('button', { name: 'View past results' }).click();
  await reducedPage.getByRole('heading', { name: 'Rounds & stage graphs' }).waitFor();
  assert.equal(await reducedPage.locator('#results-loader').count(), 0);
  await slow.close();
  await reduced.close();
  assert.deepEqual(unexpected, []);
  assert.deepEqual(errors, []);
});
