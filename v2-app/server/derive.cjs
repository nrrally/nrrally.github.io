'use strict';

const { calculateProgramme, calculateStandings } = require('./calculate.cjs');

function derive(state) {
  const programmes = Object.fromEntries(state.programmes.map(programme => [programme.id, calculateProgramme(state, programme.id)]));
  const standings = Object.fromEntries(state.seasons.map(season => [season.id, calculateStandings(state, season.id)]));
  return { programmes, standings };
}

function impact(before, after) {
  const first = derive(before), second = derive(after);
  const programmes = [];
  for (const [programmeId, result] of Object.entries(second.programmes)) {
    const old = first.programmes[programmeId];
    const oldRows = new Map((old && old.results || []).map(row => [row.entryId, row]));
    const changes = result.results.filter(row => JSON.stringify(oldRows.get(row.entryId)) !== JSON.stringify(row))
      .map(row => ({ entryId: row.entryId, before: oldRows.get(row.entryId) || null, after: row }));
    if (!old || changes.length || old.finality !== result.finality) {
      programmes.push({ programmeId, finalityBefore: old ? old.finality : null, finalityAfter: result.finality, changes });
    }
  }
  const standings = Object.keys(second.standings)
    .filter(seasonId => JSON.stringify(first.standings[seasonId]) !== JSON.stringify(second.standings[seasonId]))
    .map(seasonId => ({ seasonId, before: first.standings[seasonId] || null, after: second.standings[seasonId] }));
  return { programmes, standings };
}

module.exports = { derive, impact };
