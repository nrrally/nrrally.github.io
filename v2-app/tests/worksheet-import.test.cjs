'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { prepareWorksheetImport } = require('../server/worksheet-import.cjs');

const sheet = {
  programmeId: 'rs', year: 2027, mode: 'rs', targetId: 'event', resultId: 'result',
  title: 'Official', status: 'Provisional classification', sourceFile: 'results.csv',
  sourceUrl: '', sourceDescription: 'Official source',
  stages: [{ id: 's1', label: 'SS1' }, { id: 's2', label: 'SS2' }], entries: []
};
const text = 'Pos,Car,Driver,Co-driver,Class,Class Pos,Vehicle,SS1,SS2,Pen,Total,Status\n' +
  '1,12,"Test, Alex",Blake,"Club 2",1,Car,1:02.5,2:00.0,0:03.0,3:05.5,Classified\n' +
  'DNF,13,Cory,Dee,Club 2,,Car,1:03.0,,,,DNF\n';

test('reviewed worksheet intake preserves source rows, statuses and explicit classes', () => {
  const imported = prepareWorksheetImport(sheet, text);
  assert.equal(imported.worksheet.entries[0].driver, 'Test, Alex');
  assert.equal(imported.worksheet.entries[0].class, 'Club 2');
  assert.equal(imported.worksheet.entries[0].classPos, '1');
  assert.equal(imported.worksheet.entries[0].penalty, '0:03.0');
  assert.equal(imported.worksheet.entries[1].status, 'DNF');
  assert.deepEqual(imported.worksheet.entries[1].times, ['1:03.0', '']);
  assert.equal(imported.worksheet.sourceDescription, 'Official source');
  assert.deepEqual(sheet.entries, []);
});

test('worksheet intake refuses stage mismatch, unsupported status and duplicate cars', () => {
  assert.throws(() => prepareWorksheetImport({ ...sheet, stages: [...sheet.stages].reverse() }, text), /exactly match/);
  assert.throws(() => prepareWorksheetImport(sheet, text.replace('Classified', 'DSQ')), /status/);
  assert.throws(() => prepareWorksheetImport(sheet, text.replace('DNF,13', 'DNF,12')), /unique car/);
});
