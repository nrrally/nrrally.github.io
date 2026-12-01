import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import '../../assets/getting-started.js';
import { activeNotice, graphSession, navigationPath, page, profile, reader } from './published-page.cjs';
import type { PublishedContext, PublishedRoute, PublishedSeason } from './published-page.cjs';
import { Notice } from './ui';

declare global {
  interface Window {
    NR_FIREBASE?: { projectId?: string };
    NRGettingStarted: { view(): { title: string; html: string } };
    NRRallyNotice?: { sitePromise: Promise<PublishedContext['site'] | null> };
    NRAnalytics?: { page(parts: string[], year: number | undefined, routeHash?: string): void };
    NRDisplay?: { setCompetition(value: 'nr' | 'rs'): void; toggleTheme(): void;
      welcome(infoHref: string, automatic: boolean): void };
  }
}

function routeFor(hash: string, rootRoutes: boolean): { year: number | null; mode: 'nr' | 'rs'; route: PublishedRoute | null;
  query: Record<string, string>; legacyHash: string; analyticsParts: string[] } {
  const source = (rootRoutes ? hash.replace(/^#/, '') : hash.replace(/^#\/published/, '')) || '/';
  const split = source.indexOf('?'), path = split < 0 ? source : source.slice(0, split);
  const params = new URLSearchParams(split < 0 ? '' : source.slice(split + 1));
  const query = Object.fromEntries(params.entries());
  const parts = path.split('/').filter(Boolean);
  const year = parts[0] && /^\d{4}$/.test(parts[0]) ? Number(parts.shift()) : null;
  let saved: 'nr' | 'rs' = 'nr';
  if (rootRoutes) {
    try { saved = localStorage.getItem('nr-competition') === 'rs' ? 'rs' : 'nr'; }
    catch (error) { console.warn('Display preferences could not be read; URL preferences remain available.', error); }
    const explicit = new URLSearchParams(location.search).get('competition');
    if (explicit === 'nr' || explicit === 'rs') saved = explicit;
  }
  let mode: 'nr' | 'rs' = query.competition === 'nr' ? 'nr' : query.competition === 'rs' ||
    [query.leaders, query.classes, query.results].includes('rs') ? 'rs' : saved;
  if (parts[0] === 'round') mode = 'nr';
  if (parts[0] === 'rallyesport' || parts[0] === 'rallyesport-event') mode = 'rs';
  let route: PublishedRoute | null = null;
  if (!parts.length) route = { kind: 'home' };
  else if (parts.length === 1 && parts[0] === 'rounds') route = { kind: 'rounds' };
  else if (parts.length === 1 && parts[0] === 'crews') route = { kind: 'crews' };
  else if (parts.length === 1 && parts[0] === 'about') route = { kind: 'about' };
  else if (parts.length === 1 && parts[0] === 'info') route = { kind: 'info' };
  else if (parts.length === 1 && parts[0] === 'rallyesport') route = { kind: 'rs-tables' };
  else if (parts.length === 2 && parts[0] === 'person') {
    try {
      const id = decodeURIComponent(parts[1]);
      if (id) route = { kind: 'person', id };
    } catch { route = null; }
  }
  else if (parts[0] === 'getting-started' && parts.length <= 2 &&
    (!parts[1] || /^[a-z-]+$/.test(parts[1]))) route = { kind: 'guide', section: parts[1] || '' };
  else if (parts[0] === 'standings' && parts.length <= 2 &&
    (!parts[1] || parts[1] === 'codrivers'))
    route = { kind: 'standings', role: parts[1] === 'codrivers' ? 'codriver' : 'driver' };
  else if ((parts.length === 2 || parts.length === 3) &&
    ['round', 'rallyesport', 'rallyesport-event'].includes(parts[0]) &&
    (!parts[2] || ['graph', 'classification', 'stages'].includes(parts[2]))) {
    try {
      const id = decodeURIComponent(parts[1]);
      const tab = parts[2] === 'classification' || parts[2] === 'stages' ? parts[2] : 'graph';
      if (id) route = { kind: parts[0] === 'rallyesport-event' ? 'rs-event' : 'result', id, tab };
    } catch { route = null; }
  }
  return { year, mode, route, query, legacyHash: '#' + source, analyticsParts: parts };
}

function localLinks(html: string, year: number | undefined, mode: 'nr' | 'rs', rootRoutes: boolean): string {
  const template = document.createElement('template');
  template.innerHTML = html;
  const localHash = (href: string) => {
    let path = href.slice(1);
    if (year && !/^\/\d{4}(\/|$)/.test(path)) path = `/${year}${path}`;
    if (!/[?&]competition=/.test(path)) path += (path.includes('?') ? '&' : '?') + 'competition=' + mode;
    return '#' + (rootRoutes ? '' : '/published') + path;
  };
  template.content.querySelectorAll<HTMLAnchorElement>('a[href^="#/"]').forEach(link => {
    const href = link.getAttribute('href');
    if (href) link.setAttribute('href', localHash(href));
  });
  template.content.querySelectorAll<HTMLOptionElement>('option[data-classification][data-graph]').forEach(option => {
    for (const key of ['classification', 'graph'] as const) {
      const href = option.dataset[key];
      if (href?.startsWith('#/')) option.dataset[key] = localHash(href);
    }
  });
  template.content.querySelectorAll<HTMLAnchorElement>('a[href="disclaimer.html"], a[href="privacy.html"]')
    .forEach(link => link.setAttribute('href', '/' + link.getAttribute('href')));
  return template.innerHTML;
}

function finishInitialLoader(fade: boolean) {
  const loader = document.getElementById('results-loader');
  if (!loader || loader.classList.contains('is-fading')) return;
  if (fade && window.matchMedia('(prefers-reduced-motion: no-preference)').matches) {
    loader.setAttribute('aria-hidden', 'true');
    loader.classList.add('is-fading');
    const timer = window.setTimeout(remove, 1500);
    function remove() {
      window.clearTimeout(timer);
      loader?.remove();
    }
    loader.addEventListener('animationend', event => {
      if (event.animationName === 'loader-scene-out') remove();
    }, { once: true });
  } else loader.remove();
}

function readError(value: unknown, fallback: string): { message: string; kind: 'empty' | 'down' } {
  return {
    message: value instanceof Error ? value.message : fallback,
    kind: value instanceof Error && 'kind' in value && value.kind === 'empty' ? 'empty' : 'down'
  };
}

export default function PublishedPublic({ hash, rootRoutes = false }: { hash: string; rootRoutes?: boolean }) {
  const parsed = useMemo(() => routeFor(hash, rootRoutes), [hash, rootRoutes]);
  const [context, setContext] = useState<PublishedContext | null>(null);
  const [loaded, setLoaded] = useState<{ year: number; season: PublishedSeason } | null>(null);
  const [error, setError] = useState<ReturnType<typeof readError> | null>(null);
  const [profileData, setProfileData] = useState<{
    key: string; seasons: PublishedSeason[]; photo: string | null;
  } | null>(null);
  const source = useMemo(() => reader(window.NR_FIREBASE?.projectId || '', (...args) => fetch(...args),
    rootRoutes ? window.NRRallyNotice?.sitePromise : undefined), [rootRoutes]);
  const graph = useMemo(() => graphSession(patch => {
    const split = hash.indexOf('?'), path = split < 0 ? hash : hash.slice(0, split);
    const params = new URLSearchParams(split < 0 ? '' : hash.slice(split + 1));
    Object.entries(patch).forEach(([key, value]) => params.set(key, value));
    window.location.hash = path + '?' + params.toString();
  }, () => document.querySelector<HTMLElement>('.public-preview .public-components')), [hash]);
  const isGuide = parsed.route?.kind === 'guide';
  useEffect(() => {
    if (!rootRoutes) return;
    document.documentElement.setAttribute('data-competition', parsed.mode);
    if (window.NRDisplay) {
      window.NRDisplay.setCompetition(parsed.mode);
      return;
    }
    try { localStorage.setItem('nr-competition', parsed.mode); }
    catch (error) { console.warn('Competition preference could not be saved; the URL retains this choice.', error); }
  }, [rootRoutes, parsed.mode]);
  useEffect(() => {
    if (!context || (isGuide && !rootRoutes) || (rootRoutes && window.NRRallyNotice)) return;
    const notice = activeNotice(context.site);
    return () => notice.destroy();
  }, [context, isGuide, rootRoutes]);
  useEffect(() => {
    if ((isGuide && !rootRoutes) || context) return;
    let active = true;
    void source.context().then(value => { if (active) setContext(value); },
      value => { if (active) setError(readError(value, 'Published data is unavailable.')); });
    return () => { active = false; };
  }, [source, isGuide, rootRoutes, context]);
  const years = [...new Set((context?.site.seasons || []).map(item => Number(item.year))
    .filter(year => Number.isInteger(year) && year >= 1000 && year <= 9999))].sort((a, b) => b - a);
  const year = parsed.year || (years.includes(Number(context?.site.currentSeason)) ?
    Number(context?.site.currentSeason) : years[0]);
  useEffect(() => {
    if (isGuide || !context || !year || !years.includes(year)) return;
    let active = true;
    setLoaded(null); setError(null);
    void source.season(year, context.people).then(season => { if (active) setLoaded({ year, season }); },
      value => { if (active) setError(readError(value, 'This published season is unavailable.')); });
    return () => { active = false; };
  }, [context, source, year, years.join(','), isGuide]);
  const personId = parsed.route?.kind === 'person' ? parsed.route.id : '';
  const person = context?.people.people?.find(item => item.id === personId) || null;
  const profileKey = personId + ':' + years.join(',');
  useEffect(() => {
    if (!personId || !context || !loaded || !years.length) return;
    let active = true;
    setError(null);
    void Promise.all([
      Promise.all(years.map(value => loaded.year === value ? Promise.resolve(loaded.season) :
        source.season(value, context.people))),
      person?.photo?.startsWith('db:') ? source.photo(person.photo.slice(3)) : Promise.resolve(null)
    ]).then(([seasons, photo]) => {
      if (active) setProfileData({ key: profileKey, seasons, photo });
    }, value => {
      if (active) setError(readError(value, 'This published profile is unavailable.'));
    });
    return () => { active = false; };
  }, [personId, profileKey, context, loaded, source, person]);
  let html = '', title = '';
  if (isGuide) {
    const guide = window.NRGettingStarted.view();
    html = localLinks(guide.html, year, parsed.mode, rootRoutes); title = guide.title;
  } else if (loaded?.year === year && parsed.route && parsed.route.kind !== 'person') {
    try {
      const result = page(loaded.season, parsed.mode, parsed.route, parsed.query, context?.site, graph, context?.people);
      html = localLinks(result.html, year, parsed.mode, rootRoutes); title = result.title;
    } catch (value) {
      title = value instanceof Error ? value.message : 'This published view is unavailable.';
    }
  } else if (parsed.route?.kind === 'person' && profileData?.key === profileKey) {
    try {
      const result = profile(profileData.seasons, parsed.mode, parsed.route.id, person, profileData.photo,
        Math.max(300, Math.min(960, window.innerWidth - 80)));
      html = localLinks(result.html, year, parsed.mode, rootRoutes); title = result.title;
    } catch (value) {
      title = value instanceof Error ? value.message : 'This published profile is unavailable.';
    }
  }
  const loaderSettled = Boolean(html || error || title || !parsed.route ||
    context && (!years.length || parsed.year && !years.includes(parsed.year)));
  useLayoutEffect(() => {
    if (rootRoutes && loaderSettled) finishInitialLoader(Boolean(html) && !isGuide && !error);
  }, [rootRoutes, loaderSettled, html, isGuide, error]);
  useEffect(() => {
    if (!rootRoutes) return;
    const changed = () => document.querySelector('.results-loader.is-fading')?.remove();
    window.addEventListener('hashchange', changed);
    return () => window.removeEventListener('hashchange', changed);
  }, [rootRoutes]);
  useEffect(() => {
    if (parsed.route?.kind !== 'guide' || !parsed.route.section) return;
    const frame = requestAnimationFrame(() => {
      const element = document.getElementById('guide-' + (parsed.route?.kind === 'guide' ? parsed.route.section : ''));
      if (element) { element.scrollIntoView(); element.focus({ preventScroll: true }); }
    });
    return () => cancelAnimationFrame(frame);
  }, [hash, parsed]);
  useEffect(() => {
    if (!rootRoutes || !html || !title) return;
    document.title = title + ' — ' + (context?.site.siteName || 'Northern Regions Rally') +
      (isGuide || !year ? '' : ' ' + year);
  }, [rootRoutes, html, title, year, isGuide, context]);
  useLayoutEffect(() => {
    if (!rootRoutes || (parsed.route && !context && !error && !parsed.year)) return;
    window.NRAnalytics?.page(parsed.route ? parsed.analyticsParts : ['__excluded__'], year, hash);
  }, [rootRoutes, hash, year, context, error, parsed]);
  useLayoutEffect(() => {
    if (!html || (parsed.route?.kind !== 'result' && parsed.route?.kind !== 'rs-event') ||
      parsed.route.tab !== 'graph') return;
    graph.mount();
    return () => graph.destroy();
  }, [graph, html, parsed.route]);
  useLayoutEffect(() => {
    if (!html) return;
    const root = document.querySelector<HTMLElement>('.public-preview .public-components');
    const select = root?.querySelector<HTMLSelectElement>('#publicExplorerRound');
    const actions = root?.querySelector<HTMLElement>('.public-explorer-actions');
    const classification = actions?.querySelector<HTMLAnchorElement>('[data-explorer-classification]');
    const graphLink = actions?.querySelector<HTMLAnchorElement>('[data-explorer-graph]');
    if (!select || !actions || !classification || !graphLink) return;
    const update = () => {
      actions.hidden = !select.value;
      if (select.value) {
        classification.href = select.selectedOptions[0].dataset.classification || '#';
        graphLink.href = select.selectedOptions[0].dataset.graph || '#';
      }
    };
    select.addEventListener('change', update);
    return () => select.removeEventListener('change', update);
  }, [html]);
  function navigate(nextYear: number, mode: 'nr' | 'rs', path: string) {
    window.location.hash = `#${rootRoutes ? '' : '/published'}/${nextYear}${path}?competition=${mode}`;
  }
  function changeContext(nextYear: number, mode: 'nr' | 'rs') {
    const path = loaded && loaded.year === year ?
      navigationPath(loaded.season, parsed.route, parsed.mode, nextYear !== year, mode !== parsed.mode) :
      parsed.route?.kind === 'guide' ? '/getting-started' + (parsed.route.section ? '/' + parsed.route.section : '') : '';
    navigate(nextYear, mode, path);
  }
  return <div className="public-preview">
    <a className="skip-link" href="#main" onClick={event => {
      event.preventDefault();
      document.getElementById('main')?.focus();
    }}>Skip to content</a>
    <header className="public-preview-header">{rootRoutes ?
      <a className="public-brand" href="#/" aria-label="Northern Regions Rally home">
        <img src="/assets/official-logo.jpg" alt="" width="90" height="48" />
        <strong>{context?.site.siteName || 'Northern Regions Rally'}</strong>
      </a> : <div><strong>NRRally · published-data rehearsal</strong>
        <span>INTEGRATION PREVIEW · EXISTING SITE REMAINS AUTHORITATIVE</span></div>}
      {!rootRoutes && <a href={'/' + parsed.legacyHash}>Open this address on the public site</a>}</header>
      {year && years.includes(year) && <nav className="public-preview-controls" aria-label="Public navigation">
        <label>Season <select aria-label="Published season" value={year}
          onChange={event => changeContext(Number(event.target.value), parsed.mode)}>
          {years.map(value => <option key={value} value={value}>{value}</option>)}
        </select></label>
        <label>Competition <select id="competitionBtn" aria-label="Published competition" value={parsed.mode}
          onChange={event => {
            const mode = event.target.value === 'rs' ? 'rs' : 'nr';
            changeContext(year, mode);
            if (rootRoutes && mode === 'rs' && parsed.mode !== mode)
              window.NRDisplay?.welcome(`#/${year}/info?competition=rs`, true);
          }}>
          <option value="nr">Northern Regions Rally</option><option value="rs">RallyeSport</option>
        </select></label>
        {rootRoutes && window.NRDisplay && <button className="button" type="button"
          onClick={() => window.NRDisplay?.toggleTheme()} aria-label="Switch light or dark theme">Theme</button>}
        <button className="button" type="button" aria-current={parsed.route?.kind === 'home' ? 'page' : undefined} onClick={() => navigate(year, parsed.mode, '')}>Home</button>
        <button className="button" type="button" aria-current={parsed.route && ['rounds', 'result', 'rs-event'].includes(parsed.route.kind) ? 'page' : undefined} onClick={() => navigate(year, parsed.mode, '/rounds')}>Rounds</button>
        <button className="button" type="button" aria-current={parsed.route?.kind === 'standings' ? 'page' : undefined} onClick={() => navigate(year, parsed.mode, '/standings')}>Standings</button>
        {parsed.mode === 'rs' && <button className="button" type="button"
          aria-current={parsed.route?.kind === 'rs-tables' ? 'page' : undefined}
          onClick={() => navigate(year, 'rs', '/rallyesport')}>RallyeSport tables</button>}
        <button className="button" type="button" aria-current={parsed.route && ['crews', 'person'].includes(parsed.route.kind) ? 'page' : undefined} onClick={() => navigate(year, parsed.mode, '/crews')}>Crews</button>
        <button className="button" type="button" aria-current={parsed.route?.kind === 'guide' ? 'page' : undefined} onClick={() => navigate(year, parsed.mode, '/getting-started')}>Getting started</button>
        <button className="button" type="button" aria-current={parsed.route?.kind === 'about' ? 'page' : undefined} onClick={() => navigate(year, parsed.mode, '/about')}>Sources</button>
        <button className="button" type="button" aria-current={parsed.route?.kind === 'info' ? 'page' : undefined} onClick={() => navigate(year, parsed.mode, '/info')}>Info</button>
      </nav>}
    <main id="main" className="public-preview-main" tabIndex={-1}>
      {!rootRoutes && <Notice kind="warning">This unpublished integration reads public documents only. Some views and
        site features remain on the existing site; this is not the finished public v2.</Notice>}
      {error && !isGuide && <Notice kind="error">
        <h1>{error.kind === 'empty' ? 'Results coming soon' : 'Results are temporarily unavailable'}</h1>
        <p>{error.message}</p>
        <a href={`#${rootRoutes ? '' : '/published'}/getting-started?competition=${parsed.mode}`}>
          Getting started in NR Rally
        </a>
      </Notice>}
      {context && !years.length && <Notice kind="error">No published seasons are listed.</Notice>}
      {context && parsed.year && !years.includes(parsed.year) &&
        <Notice kind="error">This season is not listed as published.</Notice>}
      {!parsed.route && <Notice kind="warning">{rootRoutes ? 'This page is not available.' : 'This view is not integrated in the rehearsal.'}
        {!rootRoutes && <a href={'/' + parsed.legacyHash}> Open it on the public site.</a>}</Notice>}
      {parsed.route && !isGuide && !error && (!context || (year && years.includes(year))) && (!loaded || loaded.year !== year ||
        (parsed.route.kind === 'person' && profileData?.key !== profileKey)) && <p>Loading published data…</p>}
      {title && !html && <Notice kind="error">{title}</Notice>}
      {html && <section className="public-components" aria-label={title} onInput={event => {
        const target = event.target;
        if (!(target instanceof HTMLInputElement) || target.id !== 'crewSearch') return;
        const value = target.value.trim().toLowerCase();
        event.currentTarget.querySelectorAll<HTMLElement>('#crewTable tbody tr').forEach(row => {
          row.hidden = !(row.dataset.s || '').includes(value);
        });
      }} dangerouslySetInnerHTML={{ __html: html }} />}
    </main>
  </div>;
}
