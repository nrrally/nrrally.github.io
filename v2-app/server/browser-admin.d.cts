export interface WorkingSource {
  revision: number;
  actor: string;
  documents: Record<string, unknown>;
}
export interface AdminHost {
  contract: string;
  read(contract: string): WorkingSource;
  stage(input: { source: WorkingSource; documents: Record<string, unknown>; changedPaths: string[]; reason?: string }, contract: string): number;
  close(unfinished: boolean, publishReview: boolean): void;
  handoff(unfinished: boolean, programmeId: string): void;
  handoffSeason(unfinished: boolean, seasonId: string): void;
  openLegacy(unfinished: boolean, section: 'person' | 'competitors' | 'site' | 'history' | 'backups',
    sourceId?: string, selectedYear?: string): void;
}
export const ADMIN_HOST_CONTRACT: string;
export function createAdminTransport(host: AdminHost): {
  request(path: string, body: unknown): Promise<unknown>;
  hasUnfinished(): boolean;
};
