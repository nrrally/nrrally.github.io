import type { PreparationWorksheet } from '../src/types';

export function prepareWorksheetImport(worksheet: PreparationWorksheet, text: string): {
  worksheet: PreparationWorksheet;
  warnings: string[];
};
