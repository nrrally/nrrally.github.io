'use strict';

const E = require('../../assets/engine.js');

function prepareWorksheetImport(worksheet, text) {
  if (!worksheet || worksheet.mode !== 'rs') throw new Error('Choose a private RallyeSport worksheet.');
  const parsed = E.parseSpreadsheet(text, { preserveClass: true });
  if (parsed.error) throw new Error(parsed.error);
  if (!parsed.entries.length || parsed.entries.length > 1000) throw new Error('Import between 1 and 1000 rows.');
  if (parsed.stages.length !== worksheet.stages.length ||
    parsed.stages.some((stage, index) => stage !== worksheet.stages[index].label))
    throw new Error('The spreadsheet stages must exactly match the worksheet stage labels and order. No times were moved.');
  const cars = new Set();
  const value = item => item == null ? '' : String(item);
  const entries = parsed.entries.map((entry, index) => {
    if (!entry.car || cars.has(entry.car)) throw new Error(`Row ${index + 1} needs a unique car number.`);
    cars.add(entry.car);
    return {
      car: entry.car, driver: entry.driver, codriver: entry.codriver, class: entry.class,
      vehicle: entry.vehicle, status: entry.status, pos: value(entry.pos), classPos: value(entry.classPos),
      times: entry.times.map(value), stagePos: entry.stagePos.map(value),
      penalty: value(entry.pen), total: value(entry.total)
    };
  });
  return { worksheet: { ...worksheet, entries }, warnings: parsed.warnings || [] };
}

module.exports = { prepareWorksheetImport };
