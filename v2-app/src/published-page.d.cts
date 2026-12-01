export interface PublishedContext {
  site: { siteName?: string; currentSeason?: number; seasons?: Array<{ year: number; label?: string }>;
    social?: Array<{ network?: string; label?: string; url?: string }> };
  people: { people?: PublishedPerson[] };
}
export interface PublishedPerson { id: string; name: string; photo?: string }
export interface PublishedSeason { year: number; championship?: string }
export interface PublishedReader {
  context(): Promise<PublishedContext>;
  season(year: number, people: object): Promise<PublishedSeason>;
  photo(id: string): Promise<string | null>;
}
export type PublishedRoute =
  | { kind: 'home' | 'crews' | 'about' | 'info' | 'rs-tables' }
  | { kind: 'guide'; section: string }
  | { kind: 'rounds' }
  | { kind: 'standings'; role: 'driver' | 'codriver' }
  | { kind: 'person'; id: string }
  | { kind: 'result' | 'rs-event'; id: string; tab: 'graph' | 'classification' | 'stages' };
export interface PublishedGraph {
  render(data: object, query: Record<string, string>): string;
  beginProfile(): void;
  responsive(draw: (width: number) => string): string;
  mount(): void;
  destroy(): void;
}
export function reader(projectId: string, fetch: typeof globalThis.fetch,
  sitePromise?: Promise<PublishedContext['site'] | null>): PublishedReader;
export function page(season: PublishedSeason, mode: 'nr' | 'rs', route: PublishedRoute,
  query: Record<string, string>, site?: PublishedContext['site'], graph?: PublishedGraph,
  people?: PublishedContext['people']): { title: string; html: string };
export function profile(models: PublishedSeason[], mode: 'nr' | 'rs', id: string,
  person: PublishedPerson | null, photo: string | null, graph: PublishedGraph): { title: string; html: string };
export function graphSession(setQuery: (patch: Record<string, string>) => void,
  container: () => HTMLElement | null): PublishedGraph;
export function activeNotice(site: PublishedContext['site']): { destroy(): void };
export function socialIcon(network: string): string;
export function navigationPath(season: PublishedSeason, route: PublishedRoute | null, mode: 'nr' | 'rs',
  yearChanged: boolean, modeChanged: boolean): string;
