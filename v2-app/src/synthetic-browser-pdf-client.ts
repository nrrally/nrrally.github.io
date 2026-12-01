import { readSyntheticBrowserPdfItem } from './api';

type Choice = { mode: 'nr' | 'rs'; id: string; name: string };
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
  readDocument(id: 'publicPeople' | 'publicSeason' | 'protectedPeople' | 'protectedNumbers'): Promise<unknown>;
};
type BrowserPdf = {
  catalog(reader: Reader): Promise<Catalog>;
  generate(reader: Reader, selection: Choice & Catalog & { includeNumbers: boolean },
    dependencies: Record<string, unknown>): Promise<{ bytes: ArrayBuffer; revision: string }>;
};
declare global {
  interface Window {
    NRRSyntheticBrowserPdf?: BrowserPdf;
    NREngine?: unknown;
    NRPublicModel?: unknown;
    NRMembershipIdentifiers?: unknown;
    NRClassificationPDF?: unknown;
    NRRSyntheticIsolatedPdf?: { render(data: unknown, logo: string): Promise<ArrayBuffer> };
  }
}

const reader: Reader = {
  kind: 'nrrally-synthetic-published-fixture',
  readAuthorization: () => readSyntheticBrowserPdfItem('authorization'),
  readRevision: () => readSyntheticBrowserPdfItem('revision'),
  readDocument: id => readSyntheticBrowserPdfItem(id)
};

function renderer(): BrowserPdf {
  if (!window.NRRSyntheticBrowserPdf) throw new Error('No browser synthetic PDF fixture is configured.');
  return window.NRRSyntheticBrowserPdf;
}

export function catalog(): Promise<Catalog> {
  return renderer().catalog(reader);
}

export function generate(current: Catalog, choice: Choice, includeNumbers: boolean): Promise<{ bytes: ArrayBuffer; revision: string }> {
  return renderer().generate(reader, { ...current, ...choice, includeNumbers }, {
    engine: window.NREngine, publicModel: window.NRPublicModel, membership: window.NRMembershipIdentifiers,
    pdf: window.NRClassificationPDF, render: window.NRRSyntheticIsolatedPdf?.render
  });
}
