export interface PublicRoute {
  mode: 'nr' | 'rs';
  seasonId: string;
  programmeId: string;
  kind: 'classification' | 'profile' | 'standings' | 'graph';
  personId?: string;
}

export function publicRoute(mode: 'nr' | 'rs', seasonId: string, programmeId: string, personId?: string, kind?: 'standings' | 'graph'): string {
  const base = `#/preview/${mode}/${encodeURIComponent(seasonId)}/${encodeURIComponent(programmeId)}`;
  return personId ? `${base}/person/${encodeURIComponent(personId)}` : `${base}/${kind || 'classification'}`;
}

export function parsePublicRoute(hash: string): PublicRoute | null {
  const match = /^#\/preview\/(nr|rs)\/([^/]+)\/([^/]+)\/(classification|standings|graph|person(?:\/[^/]+))$/.exec(hash);
  if (!match) return null;
  try {
    const seasonId = decodeURIComponent(match[2]);
    const programmeId = decodeURIComponent(match[3]);
    const personId = match[4].startsWith('person/') ? decodeURIComponent(match[4].slice(7)) : undefined;
    if (![seasonId, programmeId, ...(personId === undefined ? [] : [personId])]
      .every(value => /^[a-zA-Z0-9._:-]{1,160}$/.test(value))) return null;
    const kind = personId ? 'profile' : match[4] === 'standings' ? 'standings' : match[4] === 'graph' ? 'graph' : 'classification';
    return { mode: match[1] === 'nr' ? 'nr' : 'rs', seasonId, programmeId, personId, kind };
  } catch (error) {
    if (error instanceof URIError) return null;
    throw error;
  }
}
