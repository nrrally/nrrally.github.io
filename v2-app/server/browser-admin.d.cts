export interface WorkingSource {
  revision: number;
  actor: string;
  selectedYear?: number;
  documents: Record<string, unknown>;
}
export interface PublicationReview {
  revision: number;
  actor: string;
  changes: Array<{ label: string; kind: string; binary: boolean; diff: Array<{ t: string; s: string }> }>;
  errors: string[];
  warnings: string[];
  people: Array<{ name: string; similar: string }>;
  unresolvedEntries: string[];
  privateOnly: boolean;
  hasPrivateNumbers: boolean;
  message: string;
  messageLocked: boolean;
  outcomeUncertain: boolean;
}
export interface PublicationHistoryEntry {
  id: string;
  at: string;
  by: string;
  message: string;
  labels: string[];
  undoable: boolean;
}
export interface PublishedPdfChoice {
  id: string;
  name: string;
  status: string;
  available: boolean;
}
export interface PublicationActions {
  review(): PublicationReview;
  save(revision: number, message: string): Promise<{ files: number; privateOnly: boolean }>;
  download(): Promise<void>;
  discard(revision: number): Promise<void>;
  restore(revision: number, file: File): Promise<boolean>;
  pdfSeasons(): number[];
  pdfChoices(year: number, mode: 'nr' | 'rs'): Promise<PublishedPdfChoice[]>;
  downloadPdf(year: number, mode: 'nr' | 'rs', id: string): Promise<string>;
  history(): Promise<PublicationHistoryEntry[]>;
  undo(revision: number, id: string): Promise<boolean>;
}
export interface AdminHost {
  contract: string;
  read(contract: string): WorkingSource;
  stage(input: { source: WorkingSource; documents: Record<string, unknown>; changedPaths: string[]; reason?: string }, contract: string): number;
  close(unfinished: boolean): void;
  signOut(unfinished: boolean): Promise<void>;
  publicationReview(contract: string): PublicationReview;
  publishReviewed(revision: number, message: string, contract: string): ReturnType<PublicationActions['save']>;
  downloadWorkingBackup(contract: string): Promise<void>;
  discardReviewed(revision: number, contract: string): Promise<void>;
  stageBackupRestore(revision: number, file: File, contract: string): Promise<boolean>;
  needsSetup(contract: string): boolean;
  pdfSeasons(contract: string): number[];
  publishedPdfChoices(year: number, mode: 'nr' | 'rs', contract: string): ReturnType<PublicationActions['pdfChoices']>;
  downloadPublishedPdf(year: number, mode: 'nr' | 'rs', id: string, contract: string): Promise<string>;
  openImportTool(selectedYear: number, contract: string): Promise<boolean>;
  openIdentityTool(selectedYear: number, sourceId: string, contract: string): Promise<boolean>;
  openSettingsTool(selectedYear: number, area: 'site' | 'season', contract: string): Promise<boolean>;
  openResultsImport(selectedYear: number, contract: string): Promise<boolean>;
  publicationHistory(contract: string): ReturnType<PublicationActions['history']>;
  stagePublicationUndo(revision: number, id: string, contract: string): Promise<boolean>;
  handoff(unfinished: boolean, programmeId: string): void;
  handoffSeason(unfinished: boolean, seasonId: string): void;
  openLegacy(unfinished: boolean, section: 'person' | 'competitors' | 'site' | 'history' | 'backups',
    sourceId?: string, selectedYear?: string): void;
}
export const ADMIN_HOST_CONTRACT: string;
export function createAdminTransport(host: AdminHost): {
  request(path: string, body: unknown): Promise<unknown>;
  hasPendingReview(): boolean;
  hasUnfinished(): boolean;
};
