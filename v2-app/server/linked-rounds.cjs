'use strict';

function effectiveScope(state, programmeId) {
  const programme = state.programmes.find(item => item.id === programmeId);
  if (!programme) throw new Error('Programme not found.');
  const entries = state.entries.filter(item => item.programmeId === programmeId);
  if (!programme.linkedTiming) return { programme, entries };
  const master = state.programmes.find(item => item.id === programme.linkedTiming.masterProgrammeId);
  if (!master) throw new Error('Linked NR programme is missing.');
  const stageMap = new Map(programme.linkedTiming.runs.map(item => [item.targetRunId, item.masterRunId]));
  const entryMap = new Map(programme.linkedTiming.entries.map(item => [item.targetEntryId, item.masterEntryId]));
  const masterEntries = new Map(state.entries.filter(item => item.programmeId === master.id).map(item => [item.id, item]));
  const runs = programme.runs.map(run => {
    const shared = master.runs.find(item => item.id === stageMap.get(run.id));
    if (!shared) throw new Error('Linked stage mapping is incomplete.');
    return { ...run, included: shared.included, status: shared.status, retired: shared.retired };
  }).sort((a, b) => master.runs.findIndex(run => run.id === stageMap.get(a.id)) -
    master.runs.findIndex(run => run.id === stageMap.get(b.id)));
  const projected = entries.map(entry => {
    const source = masterEntries.get(entryMap.get(entry.id));
    if (!source) throw new Error('Linked crew mapping is incomplete.');
    const cells = {};
    for (const [targetRunId, masterRunId] of stageMap) {
      if (source.cells[masterRunId] && !(programme.manualTimingLinked && entry.status === 'DNS'))
        cells[targetRunId] = source.cells[masterRunId];
    }
    return { ...entry, cells };
  });
  const epochs = master.timingEpochs || { runs: {}, cells: {} };
  const linkedMasterRevision = JSON.stringify({
    runs: programme.linkedTiming.runs.map(item => [item.masterRunId, epochs.runs[item.masterRunId] || 0]),
    cells: programme.linkedTiming.entries.flatMap(entry => programme.linkedTiming.runs.map(run =>
      [entry.masterEntryId, run.masterRunId, epochs.cells[JSON.stringify([entry.masterEntryId, run.masterRunId])] || 0]))
  });
  return { programme: { ...programme, runs, linkedMasterRevision }, entries: projected };
}

module.exports = { effectiveScope };
