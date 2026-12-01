'use strict';

function archivedStartSources(state, programme) {
  const season = state.seasons.find(item => item.id === programme.seasonId);
  const league = String(season?.league || '').replace(/[^a-z0-9]/gi, '').toLowerCase();
  const view = season?.sourceEvidence?.classView;
  if (state.source?.kind !== 'offline-sports-snapshot' || season?.id !== 'season:nr:2026' ||
      season.year !== '2026' || !['nr', 'nationalrally', 'northernregions', 'northernregionsrally'].includes(league) ||
      view?.mode !== 'season-overall' || view.hasExtraStarts !== true) return null;
  const metadata = programme.sourceEvidence?.archivedMetadata;
  if (metadata === undefined) return [];
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return [null];
  if (!Object.prototype.hasOwnProperty.call(metadata, 'extraStarts')) return [];
  return Array.isArray(metadata.extraStarts) ? metadata.extraStarts : [null];
}

function canonicalPerson(state, personId) {
  const person = state.people.find(item => item.id === personId);
  return person?.mergedInto ? state.people.find(item => item.id === person.mergedInto && !item.mergedInto) : person;
}

function sourceRole(row, role) {
  return typeof row?.[role] === 'string' && Boolean(row[role].trim());
}

module.exports = { archivedStartSources, canonicalPerson, sourceRole };
