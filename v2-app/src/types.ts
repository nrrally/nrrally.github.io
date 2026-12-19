export interface Run {
  id: string;
  label: string;
  included: boolean;
  status: 'planned' | 'run' | 'cancelled' | 'neutralized';
  retired?: boolean;
  sourceEvidence?: { originalStageId?: string; originalIndex?: number };
}

export interface Season {
  id: string;
  name: string;
  league: string;
  year: string;
  classes: string[];
  privatePreparation?: boolean;
  workingSeasonExists?: boolean;
  workingCatalogueOnly?: boolean;
  sourceEvidence?: Record<string, unknown>;
  standingsPolicy?: {
    minStarts: number;
    tiePolicy: 'shared' | 'unresolved';
    aggregation: 'sum-all';
    classAggregation: 'per-event-class' | 'unknown';
    startStatuses: EntryStatus[];
  } | null;
}

export interface Event {
  worksheetTargets?: Array<{ id: string; label: string; programmeId?: string }>;
  entryEvidence?: {
    mode: 'nr' | 'rs';
    rounds: Array<{ id: string; label: string }>;
    list: { eventId: string; complete: boolean; roundIds?: string[];
      source: Record<string, string>; entries: Array<Record<string, string | string[]>> } | null;
  };
  id: string;
  seasonId: string;
  name: string;
  date: string;
  venue: string;
  status?: string;
  notes?: string;
  documents?: DocumentLink[];
  sourceId?: string;
  privatePreparation?: boolean;
  sourceEvidence?: Record<string, unknown>;
  sourceArchives?: Array<{ id: string; league: 'NR' | 'RS'; record: Record<string, unknown> }>;
  sourceRosters?: Array<{ id?: string; entries: Array<Record<string, unknown>>; requiresReview?: boolean }>;
  rosterAssociations?: Array<{ rosterId: string; rowIndex: number; entryId: string; reason: string; at: string; actor: string }>;
}

export interface Programme {
  id: string;
  seasonId: string;
  eventId: string;
  name: string;
  date?: string;
  venue?: string;
  runs: Run[];
  startList?: string[];
  policyId: string | null;
  multiplier: string | null;
  countsForChampionship: boolean | null;
  privatePreparation?: boolean;
  nrSnapshot?: { roundId: string | null; stages: Record<string, string> };
  manualTimingLinked?: boolean;
  linkedTiming?: {
    masterProgrammeId: string;
    runs: Array<{ targetRunId: string; masterRunId: string }>;
    entries: Array<{ targetEntryId: string; masterEntryId: string }>;
  };
  copiedSettingsNeedReview?: boolean;
  sourceEvidence?: Record<string, unknown>;
  staleAdjustments?: Array<Record<string, unknown>>;
  adjustmentArchive?: Array<Record<string, unknown>>;
  historicalStarts?: Array<{
    sourceIndex: number;
    driver: HistoricalStartDecision;
    codriver: HistoricalStartDecision;
  }>;
}

export interface HistoricalStartDecision {
  mode: 'credit' | 'none' | 'unknown';
  personId: string | null;
}

export interface Person {
  id: string;
  name: string;
  aliases: string[];
  sourceId?: string;
  bio?: string;
  mergedInto?: string;
  photoDataUrl?: string | null;
  archivedProfile?: Record<string, unknown>;
  privateNumbers?: { msaNumber: string; rsNumbers: string[] };
  privateNumbersIssue?: string;
  adminDetails?: {
    msaNumber?: string;
    rsNumber?: string;
    defaults?: Partial<Record<'NR' | 'RS', { car?: string; vehicleId?: string | null; vehicleLabel?: string }>>;
  };
}

export interface Vehicle {
  id: string;
  name: string;
  notes?: string;
  privatePreparation?: boolean;
}

export interface Policy {
  kind?: 'simple-v1';
  privatePreparation?: boolean;
  id: string;
  seasonId: string;
  name: string;
  classScale: string[] | null;
  classScales?: Record<string, string[] | null>;
  classTail: string | null;
  overallScale: string[] | null;
  overallTail: string | null;
  classPopulation: 'all' | 'eligible-role';
  overallPopulation: 'all' | 'eligible-role';
  classOnly: string[];
  tiePolicy: 'shared' | 'unresolved';
  rounding: { phase: 'none' | 'components' | 'total'; mode?: 'half-up' | 'truncate'; places?: number };
  dnfPoints: string | null;
  excludedPoints: string | null;
  evidence: string;
}

export type EntryStatus = 'active' | 'classified' | 'DNF' | 'DNS' | 'DSQ' | 'withdrawn' | 'TEST' | 'unknown';
export type Eligibility = 'eligible' | 'ineligible' | 'unknown';
export type CreditMode = 'crew' | 'different' | 'none' | 'unknown';

export interface TimingCell {
  source: string | null;
  value: string | null;
  corrections: Array<{ value: string | null; reason: string; at: string; actor: string }>;
}

export interface Penalty {
  id: string;
  value: string;
  scope: 'event' | 'stage';
  runId: string | null;
  reason: string;
  active: boolean;
}

export interface Entry {
  id: string;
  programmeId: string;
  car: string;
  driverId: string | null;
  driverLabel: string;
  codriverId: string | null;
  codriverLabel: string;
  driverCreditMode: CreditMode;
  driverCreditId: string | null;
  codriverCreditMode: CreditMode;
  codriverCreditId: string | null;
  className: string;
  driverScoringClass: string;
  codriverScoringClass: string;
  vehicleId: string | null;
  vehicleLabel: string;
  status: EntryStatus;
  driverEligibility: Eligibility;
  codriverEligibility: Eligibility;
  cells: Record<string, TimingCell>;
  penalties: Penalty[];
  sourceEvidence: {
    total?: string | null;
    overallPosition?: number | null;
    classPosition?: number | null;
    reportedPenalty?: string | null;
    driverIdentityResolved?: boolean;
    codriverIdentityResolved?: boolean;
    [key: string]: unknown;
  };
}

export interface DocumentLink { title: string; url: string; date?: string; kind?: string }
export interface PreparationWorksheetRow {
  car: string; driver: string; codriver: string; class: string; vehicle: string;
  status: 'unreviewed' | 'classified' | 'DNF' | 'DNS';
  pos: string; classPos: string; times: string[]; stagePos: string[];
  penalty: string; total: string;
}
export interface PreparationWorksheet {
  programmeId: string; year: number; mode: 'nr' | 'rs'; targetId: string; resultId: string;
  title: string; status: string; sourceFile: string; sourceUrl: string; sourceDescription: string;
  stages: Array<{ id: string; label: string }>; entries: PreparationWorksheetRow[];
}
export interface HistoryItem { id: string; at: string; actor: string; description: string }
export interface FormField { name: string; type: string; value: string; checked?: boolean }
export interface FormBuffer {
  clientId: string; formKey: string; baseDigest: string; baseRevision: number; sequence: number;
  fields: FormField[]; updatedAt: string; requiresReview?: boolean;
}
export interface LocalState {
  source: {
    kind: string;
    description: string;
    revision?: number;
    readTime?: string;
    activeRally?: { enabled: boolean; name: string; url: string; activationId: string } | null;
    siteBasics?: { siteName: string; tagline: string; intro: string; email: string; contactNote: string };
    siteLinks?: { social: Record<string, unknown>[]; document: Record<string, unknown>[] };
    importReport?: { unresolvedRoles: number; unmatchedRosterRows: number };
    preparationWorksheets?: PreparationWorksheet[];
    preparationTargets?: Array<{ programmeId: string; year: number; mode: 'nr' | 'rs';
      targets: Array<{ id: string; label: string }> }>;
    classAssignments?: Array<{ entryId: string; className: string; stale: boolean }>;
    unmatchedClassAssignments?: Array<{ year: number; mode: 'nr' | 'rs'; resultId: string;
      car: string; className: string }>;
    unmatchedAdjustments?: Array<{ year: number; mode: 'nr' | 'rs'; resultId: string; car: string;
      driver: string; codriver: string; adjustments: Array<Record<string, unknown>> }>;
    unmatchedAdjustmentArchive?: Array<Record<string, unknown>>;
  };
  seasons: Season[];
  events: Event[];
  programmes: Programme[];
  people: Person[];
  vehicles: Vehicle[];
  policies: Policy[];
  entries: Entry[];
  site: { notice: string; documents: DocumentLink[]; guideEdition: string; analytics: string };
  history: HistoryItem[];
}

export interface Award { class: string | null; overall: string | null; total: string | null; reason: string }
export interface Result {
  entryId: string;
  total: string | null;
  overallRank: number | null;
  classRank: number | null;
  ties: boolean;
  issues: string[];
  points: { driver: Award; codriver: Award };
  sourceComparison: Record<string, 'matches' | 'differs' | 'not-calculated'>;
  sourceResolutions: Record<string, { reason: string; at: string }>;
}

export interface ProgrammeResult {
  programmeId: string;
  finality: 'provisional' | 'confirmed' | 'amended';
  digest: string;
  includedRunIds: string[];
  results: Result[];
}

export interface Standing {
  personId: string;
  name: string;
  total: string | null;
  provisionalTotal: string;
  pending: boolean;
  rank: number | null;
  provisionalRank: number;
  starts: number | null;
  eligibility: 'eligible' | 'ineligible' | 'unknown';
  classes: string[];
  rounds: Array<{ programmeId: string; points: string | null; reason: string }>;
}

export interface Standings {
  upcomingProgrammeIds: string[];
  unresolvedEmptyProgrammeIds: string[];
  driver: Standing[];
  codriver: Standing[];
  unresolvedCredits: { driver: number; codriver: number };
  unresolvedAwards: { driver: number; codriver: number };
  unresolvedClasses: { driver: number; codriver: number };
  historicalStartsPending: { driver: number; codriver: number };
  historicalNonScoring: Record<'driver' | 'codriver', Array<{
    personId: string; name: string; rounds: Array<{ programmeId: string; points: string }>;
  }>>;
  classStandings: { driver: Record<string, Standing[]>; codriver: Record<string, Standing[]> };
  classViewBasis: 'season-overall' | 'per-event-class';
  unresolvedSeasonClasses: { driver: number; codriver: number };
  historicalExtraStartsUnrepresented: boolean;
}

export interface Snapshot {
  revision: number;
  durability: string;
  state: LocalState;
  derived: { programmes: Record<string, ProgrammeResult>; standings: Record<string, Standings> };
}

export interface PublicScope {
  mode: 'nr' | 'rs';
  seasonId: string;
  programmeId: string;
  seasonName: string;
  year: string;
  programmeName: string;
  eventName: string;
  date: string;
  venue: string;
  linkedTiming: boolean;
}

export interface PublicPreviewIndex {
  revision: number;
  held: number;
  seasons: Array<{ id: string; mode: 'nr' | 'rs'; name: string; year: string; programmes: PublicScope[] }>;
}

export type PublicPreviewPage =
  | { revision: number; kind: 'classification'; scope: PublicScope; html: string }
  | { revision: number; kind: 'profile'; scope: PublicScope; personId: string; name: string; bio: string; html: string }
  | { revision: number; kind: 'standings'; scope: PublicScope; classViewBasis: string; historicalExtraStartsUnrepresented: boolean;
      upcoming: Array<{ name: string }>;
      unresolvedEmptyRounds: number;
      tables: Record<'driver' | 'codriver', { overall: PublicStanding[]; classes: Record<string, PublicStanding[]>;
        unresolvedCredits: number; unresolvedAwards: number; unresolvedClasses: number;
        historicalStartsPending: number; historicalNonScoring: Array<{ name: string; results: number; href: string | null }>;
        heldNonScoring: number; ambiguous: boolean }> }
  | { revision: number; kind: 'graph'; scope: PublicScope; labels: string[];
      metrics: Array<{ id: string; label: string; kind: string; final: boolean; help: string }>;
      series: PublicSeries[]; heldEntries: number };

export interface PublicStanding {
  name: string; rank: number | null; total: string | null; pending: boolean;
  starts: number | null; eligibility: string; classes: string[]; href: string | null;
}
export interface PublicSeries {
  key: string; car: string; driver: string; codriver: string; cls: string;
  pos: Array<number | null>; gap: Array<number | null>; cpos: Array<number | null>;
  cgap: Array<number | null>; loss: Array<number | null>; spos: Array<number | null>;
}

export interface Command extends Record<string, unknown> { type: string }
export interface Operation { operationId: string; expectedRevision: number; command: Command }
export interface Impact {
  programmes: Array<{
    programmeId: string;
    finalityBefore: string | null;
    finalityAfter: string;
    changes: Array<{ entryId: string; before: Result | null; after: Result }>;
  }>;
  standings: Array<{ seasonId: string; before: Standings | null; after: Standings }>;
}
export interface ScoringTransitionSnapshot {
  status?: string; reason?: string;
  rounds: Array<{ id: string; entries: Array<{ car: string; className: string; points: string | number | null }> }>;
  drivers: Array<{ id: string; name: string; total: string | number | null; rank: number | null }>;
  codrivers: Array<{ id: string; name: string; total: string | number | null; rank: number | null }>;
}
export interface Preview {
  classificationReview?: { result: string; before: string; after: string }[];
  revision: number; description: string; changed: boolean; impact: Impact;
  scoringTransition?: { before: ScoringTransitionSnapshot | null; after: ScoringTransitionSnapshot;
    policy: { overallScale: string[]; classScale: string[]; classScales: Record<string, string[]> } | null;
    pointsUnconfigured: boolean };
}
export interface Receipt { operationId: string; revision: number; description: string; replayed?: boolean }
export interface SaveIntent { operation: Operation; backup?: unknown; preparedAt: string; receipt: Receipt | null }
export interface TimingChange {
  entryId: string;
  runId: string;
  value: string;
  baseValue?: string;
  baseContext?: string;
}
export interface TimingBuffer {
  clientId: string;
  programmeId: string;
  baseRevision: number;
  sequence: number;
  reason: string;
  requiresReview?: boolean;
  changes: TimingChange[];
  updatedAt: string;
}

export interface AppContext {
  integrated?: boolean;
  snapshot: Snapshot;
  season: Season | null;
  programme: Programme | null;
  entries: Entry[];
  busy: boolean;
  propose: (command: Command, onSaved?: (snapshot: Snapshot) => void | Promise<void>) => Promise<void>;
  refresh: () => Promise<void>;
  notify: (message: string, level?: 'info' | 'success' | 'error') => void;
  openProgramme: (programmeId: string, page?: string) => void;
  openSeason: (seasonId: string) => void;
  restore: (backup: unknown, onSaved?: (snapshot: Snapshot) => void | Promise<void>) => Promise<void>;
}
