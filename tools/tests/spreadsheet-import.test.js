'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../../assets/engine.js');

const header = 'Pos,Car,Driver,Co-driver,Class,Vehicle,SS1,SS1 Pos,Pen,Total,Status\n';

test('spreadsheet import preserves quoted commas, quotes and empty penalties', () => {
  const parsed = E.parseSpreadsheet(header +
    '1,12,"Test, Alex","Blake ""B"" Example",OPEN,"Car, model",1:02.5,1,,1:02.5,Classified\n');
  assert.equal(parsed.error, undefined);
  assert.equal(parsed.entries[0].driver, 'Test, Alex');
  assert.equal(parsed.entries[0].codriver, 'Blake "B" Example');
  assert.equal(parsed.entries[0].vehicle, 'Car, model');
  assert.equal(parsed.entries[0].pen, null);
  assert.equal(parsed.entries[0].status, 'classified');
});

test('spreadsheet import rejects unknown or inconsistent statuses instead of classifying them', () => {
  for (const row of [
    '1,12,Alex,Blake,OPEN,Car,1:02.5,1,,1:02.5,DSQ',
    'DSQ,12,Alex,Blake,OPEN,Car,1:02.5,1,,1:02.5,',
    '1,12,Alex,Blake,OPEN,Car,1:02.5,1,,1:02.5,DNF',
    ',12,Alex,Blake,OPEN,Car,1:02.5,1,,1:02.5,'
  ]) assert.match(E.parseSpreadsheet(header + row).error, /status and position/);
  const valid = E.parseSpreadsheet(header +
    'DNF,12,Alex,Blake,OPEN,Car,1:02.5,1,,,DNF\n');
  assert.equal(valid.entries[0].status, 'DNF');
});

test('spreadsheet import rejects malformed or ambiguous structure and positions', () => {
  for (const row of [
    '1,12,"Alex,Blake,OPEN,Car,1:02.5,1,,1:02.5,Classified',
    '1,12,Alex,Blake,OPEN,Car,1:02.5,1,,1:02.5,Classified,extra',
    '1,12,Alex,Blake,OPEN,Car,1:02.5,1',
    '1,12,Alex,Blake,OPEN,Car,1:02.5,first,,1:02.5,Classified'
  ]) assert.ok(E.parseSpreadsheet(header + row).error);
  assert.ok(E.parseSpreadsheet('Pos,Car,Car,Driver,Class,SS1,Total\n1,12,13,Alex,OPEN,1:02.5,1:02.5').error);
  assert.ok(E.parseSpreadsheet('Pos,Car,Driver,Class,SS1 Pos,SS2,Total\n1,12,Alex,OPEN,1,1:02.5,1:02.5').error);
});

test('PDF text importer refuses disqualified entries rather than marking them DNF', () => {
  const text = 'Fictional classification\nPos DRIVER / CO-DRIVER Stg PEN TOTAL Diff 1st SS1\n' +
    'DSQ 12 Alex / Blake NR1 Car 1 1:02.5 1 00:01:02.5';
  assert.match(E.parseClassificationText(text).error, /DSQ or NC/);
});

test('spreadsheet import handles semicolon and tab separators with quoted fields', () => {
  for (const sep of [';', '\t']) {
    const text = ['Pos','Car','Driver','Class','SS1','Total'].join(sep) + '\n' +
      ['1','12','"Test, Alex"','OPEN','1:02.5','1:02.5'].join(sep);
    const result = E.parseSpreadsheet(text);
    assert.equal(result.error, undefined);
    assert.equal(result.entries[0].driver, 'Test, Alex');
  }
});

test('RS intake keeps explicit class and class position without normalizing', () => {
  const parsed = E.parseSpreadsheet('Pos,Car,Driver,Class,Class Pos,SS1,Total\n1,12,Alex,"Club 2",2,1:02.5,1:02.5',
    { preserveClass: true });
  assert.equal(parsed.entries[0].class, 'Club 2');
  assert.equal(parsed.entries[0].classPos, 2);
});
