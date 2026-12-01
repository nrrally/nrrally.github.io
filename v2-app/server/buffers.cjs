'use strict';

const { effectiveScope } = require('./linked-rounds.cjs');

function validateScratch(input, state) {
  if (!input || typeof input !== 'object' ||
      typeof input.clientId !== 'string' || !/^[a-zA-Z0-9._:-]{1,160}$/.test(input.clientId) ||
      typeof input.programmeId !== 'string' || !/^[a-zA-Z0-9._:-]{1,160}$/.test(input.programmeId) ||
      !Number.isSafeInteger(input.baseRevision) || input.baseRevision < 0 ||
      !Number.isSafeInteger(input.sequence) || input.sequence < 1 ||
      typeof input.reason !== 'string' || input.reason.length > 1000 ||
      input.requiresReview !== undefined && typeof input.requiresReview !== 'boolean' ||
      !Array.isArray(input.changes) || input.changes.length > 10000) {
    throw new Error('Invalid unfinished timing buffer.');
  }
  const programme = state.programmes.find(value => value.id === input.programmeId);
  if (!programme) throw new Error('The timing buffer refers to a missing programme.');
  const entries = new Set(state.entries.filter(value => value.programmeId === programme.id).map(value => value.id));
  const runs = new Set(programme.runs.map(value => value.id)), seen = new Set();
  return input.changes.map(change => {
    if (!change || !entries.has(change.entryId) || !runs.has(change.runId) ||
        typeof change.value !== 'string' || change.value.length > 80 ||
        change.baseValue !== undefined && (typeof change.baseValue !== 'string' || change.baseValue.length > 80) ||
        change.baseContext !== undefined && (typeof change.baseContext !== 'string' || change.baseContext.length > 100000)) {
      throw new Error('An unfinished timing cell is invalid or no longer exists.');
    }
    const cell = `${change.entryId}\0${change.runId}`;
    if (seen.has(cell)) throw new Error('An unfinished timing buffer contains a duplicate cell.');
    seen.add(cell);
    return { entryId: change.entryId, runId: change.runId, value: change.value,
      ...(change.baseValue === undefined ? {} : { baseValue: change.baseValue }),
      ...(change.baseContext === undefined ? {} : { baseContext: change.baseContext }) };
  });
}

function validateFormScratch(input) {
  if (!input || typeof input !== 'object' ||
      typeof input.clientId !== 'string' || !/^[a-zA-Z0-9._:-]{1,160}$/.test(input.clientId) ||
      typeof input.formKey !== 'string' || !/^[a-zA-Z0-9._:-]{1,512}$/.test(input.formKey) ||
      typeof input.baseDigest !== 'string' || !/^[a-f0-9]{64}$/.test(input.baseDigest) ||
      !Number.isSafeInteger(input.baseRevision) || input.baseRevision < 0 ||
      !Number.isSafeInteger(input.sequence) || input.sequence < 1 ||
      input.requiresReview !== undefined && typeof input.requiresReview !== 'boolean' ||
      !Array.isArray(input.fields) || input.fields.length > 2000 || JSON.stringify(input.fields).length > 2 * 1024 * 1024) {
    throw new Error('Invalid unfinished form buffer.');
  }
  return input.fields.map(field => {
    if (!field || typeof field.name !== 'string' || !field.name || field.name.length > 512 ||
        typeof field.type !== 'string' || !/^[a-z0-9-]{1,40}$/.test(field.type) ||
        typeof field.value !== 'string' || field.value.length > 250000 ||
        field.checked !== undefined && typeof field.checked !== 'boolean') {
      throw new Error('An unfinished form field is invalid.');
    }
    return { name: field.name, type: field.type, value: field.value,
      ...(field.checked === undefined ? {} : { checked: field.checked }) };
  });
}

function checkScratchTargets(buffers, before, after) {
  for (const buffer of buffers) {
    const oldProgramme = before.programmes.find(value => value.id === buffer.programmeId);
    const newProgramme = after.programmes.find(value => value.id === buffer.programmeId);
    if (buffer.changes.length &&
        JSON.stringify(oldProgramme?.linkedTiming || null) !== JSON.stringify(newProgramme?.linkedTiming || null)) {
      throw new Error('Finish or deliberately discard the RS unfinished timing buffer before linking or changing mappings.');
    }
    const oldEffective = oldProgramme && effectiveScope(before, buffer.programmeId).programme;
    const newEffective = newProgramme && effectiveScope(after, buffer.programmeId).programme;
    for (const change of buffer.changes) {
      const oldRun = oldEffective && oldEffective.runs.find(value => value.id === change.runId);
      const newRun = newEffective && newEffective.runs.find(value => value.id === change.runId);
      const oldEntry = before.entries.find(value => value.id === change.entryId && value.programmeId === buffer.programmeId);
      const newEntry = after.entries.find(value => value.id === change.entryId && value.programmeId === buffer.programmeId);
      if (oldEntry && !newEntry || oldRun && (!newRun || !oldRun.retired && newRun.retired)) {
        throw new Error('A saved unfinished timing buffer refers to an entry or stage this change would remove or retire. Finish or deliberately discard that buffer first.');
      }
    }
  }
}

module.exports = { validateScratch, validateFormScratch, checkScratchTargets };
