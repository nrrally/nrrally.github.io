export function competition(league: string): 'NR' | 'RS' | null {
  const key = league.replace(/[^a-z0-9]/gi, '').toLowerCase();
  if (['nr', 'nationalrally', 'northernregions', 'northernregionsrally'].includes(key)) return 'NR';
  if (['rs', 'rallyesport'].includes(key)) return 'RS';
  return null;
}

export function competitionLabel(league: string): string {
  return competition(league) === 'NR' ? 'Northern Regions Rally' : league;
}
