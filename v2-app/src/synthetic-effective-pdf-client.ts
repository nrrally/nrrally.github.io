type Choice = { mode: 'nr' | 'rs'; programmeId: string };
export type Catalog = {
  revision: string;
  authorization: string;
  publication: string;
  choices: Choice[];
};
type Reader = {
  kind: string;
  readAuthorization(): Promise<unknown>;
  readRevision(): Promise<unknown>;
  readDocument(id: 'effectivePublication'): Promise<unknown>;
};
type EffectivePdf = {
  kind: string;
  catalog(reader: Reader): Promise<Catalog>;
  generate(reader: Reader, selection: Catalog & Choice & { includeNumbers: false },
    dependencies: Record<string, unknown>): Promise<{ bytes: ArrayBuffer; completePublication: false }>;
};
declare global {
  interface Window {
    NRRSyntheticEffectivePdf?: EffectivePdf;
    NRRSyntheticEffectivePdfReader?: Reader;
  }
}

function fixture() {
  const pdf = window.NRRSyntheticEffectivePdf, reader = window.NRRSyntheticEffectivePdfReader;
  if (window.location.protocol !== 'http:' ||
      !['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname) ||
      !pdf || !reader || reader.kind !== pdf.kind) {
    throw new Error('The fictional incomplete PDF fixture is unavailable.');
  }
  return { pdf, reader };
}

export function available(): boolean {
  const pdf = window.NRRSyntheticEffectivePdf, reader = window.NRRSyntheticEffectivePdfReader;
  return window.location.protocol === 'http:' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname) &&
    !!pdf && !!reader && reader.kind === pdf.kind;
}

export function catalog(): Promise<Catalog> {
  const { pdf, reader } = fixture();
  return pdf.catalog(reader);
}

export function generate(current: Catalog, choice: Choice) {
  const { pdf, reader } = fixture();
  return pdf.generate(reader, { ...current, ...choice, includeNumbers: false }, {
    engine: window.NREngine, pdf: window.NRClassificationPDF, render: window.NRRSyntheticIsolatedPdf?.render
  });
}
