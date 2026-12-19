import type { FormBuffer, FormField, Operation, Preview, ProgrammeResult, PublicPreviewIndex, PublicPreviewPage, Receipt, SaveIntent, Snapshot, TimingBuffer, TimingChange } from './types';
import type { PublicRoute } from './public-route';

export class LocalApiError extends Error {
  code: string;
  constructor(message: string, code: string) {
    super(message);
    this.name = 'LocalApiError';
    this.code = code;
  }
}

let capability = '';
type SyntheticTransport = (path: string, body: unknown) => Promise<unknown>;
let syntheticTransport: SyntheticTransport | null = null;
let adminTransport: SyntheticTransport | null = null;

export function installAdminTransport(transport: SyntheticTransport): void {
  if (capability || syntheticTransport || adminTransport) throw new Error('The session is already configured.');
  adminTransport = transport;
}

export function installSyntheticTransport(transport: SyntheticTransport): void {
  if (capability || syntheticTransport || adminTransport) throw new Error('The local session is already configured.');
  syntheticTransport = transport;
}

function assertLocalOrigin(): void {
  if (window.location.protocol !== 'http:' || window.location.hostname !== '127.0.0.1' || !window.location.port) {
    throw new Error('This prototype must be opened through its local-only launcher.');
  }
}

async function request<T>(path: string, body?: unknown, bootstrap = false): Promise<T> {
  if (!path.startsWith('/api/')) throw new Error('Only local prototype endpoints are allowed.');
  const transport = adminTransport || syntheticTransport;
  if (transport) {
    try { return await transport(path, body) as T; }
    catch (error) {
      if (error instanceof LocalApiError) throw error;
      const code = error && typeof error === 'object' && 'code' in error && typeof error.code === 'string' ?
        error.code : 'synthetic_error';
      const message = error && typeof error === 'object' && 'message' in error &&
        typeof error.message === 'string' ? error.message : 'The local operation failed.';
      throw new LocalApiError(message, code);
    }
  }
  assertLocalOrigin();
  const headers: Record<string, string> = {};
  if (!bootstrap) {
    if (!capability) throw new Error('The local session is not initialized.');
    headers['X-NRRally-Capability'] = capability;
  }
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers, credentials: 'same-origin', cache: 'no-store',
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const value: unknown = await response.json();
  if (!response.ok) {
    const error = value && typeof value === 'object' ? value as Record<string, unknown> : {};
    throw new LocalApiError(typeof error.error === 'string' ? error.error : 'The local operation failed.',
      typeof error.code === 'string' ? error.code : 'http_error');
  }
  return value as T;
}

export async function connectLocalSession(): Promise<void> {
  const session = await request<{ capability: string }>('/api/bootstrap', undefined, true);
  if (typeof session.capability !== 'string' || !session.capability) throw new Error('The local session capability is missing.');
  capability = session.capability;
}

export async function connect(): Promise<Snapshot> {
  await connectLocalSession();
  return readState();
}

export const readState = () => request<Snapshot>('/api/state');
export const simplePointsPreview = (expectedRevision: number, programmeId: string, policyId: string) =>
  request<{ revision: number; result: ProgrammeResult; classes: Record<string, string> }>(
    '/api/simple-points-preview', { expectedRevision, programmeId, policyId });
export const syntheticPdfCatalog = () => request<{ revision: string; authorization: string; publication: string;
  choices: Array<{ mode: 'nr' | 'rs'; id: string; name: string }> }>('/api/synthetic-published-pdf/catalog');
export const syntheticPublishedPdf = (input: { mode: 'nr' | 'rs'; id: string; revision: string; authorization: string; publication: string; includeNumbers: boolean }) =>
  request<{ pdf: string; revision: string }>('/api/synthetic-published-pdf/export', input);
export const readSyntheticBrowserPdfItem = (item: 'authorization' | 'revision' | 'publicPeople' | 'publicSeason' | 'protectedPeople' | 'protectedNumbers') =>
  request<unknown>(`/api/synthetic-browser-pdf/read?item=${encodeURIComponent(item)}`);
export const readPublicPreviewIndex = () => request<PublicPreviewIndex>('/api/draft-public/index');
export function readPublicPreview(route: PublicRoute): Promise<PublicPreviewPage> {
  const query = new URLSearchParams({ mode: route.mode, seasonId: route.seasonId, programmeId: route.programmeId });
  if (route.personId) query.set('personId', route.personId);
  return request<PublicPreviewPage>(`/api/draft-public/${route.kind === 'profile' ? 'person' : route.kind}?${query}`);
}
export const readScope = () => request<{ seasonId: string; programmeId: string }>('/api/scope');
let scopeQueue: Promise<unknown> = Promise.resolve();
export function saveScope(seasonId: string, programmeId: string): Promise<{ saved: boolean }> {
  const save = () => request<{ saved: boolean }>('/api/scope', { seasonId, programmeId });
  const current = scopeQueue.then(save, save);
  scopeQueue = current;
  return current;
}
export const preview = (operation: Operation) => request<Preview>('/api/preview', operation);
export const commit = (operation: Operation) => request<{ receipt: Receipt }>('/api/commit', operation);
export const receipt = (id: string) => request<{ status: 'committed' | 'not-seen'; receipt: Receipt | null }>(
  `/api/receipt/${encodeURIComponent(id)}`
);
export const listIntents = () => request<{ intents: SaveIntent[] }>('/api/intents');
export const prepareIntent = (operation: Operation, backup?: unknown) =>
  request<{ prepared: boolean }>('/api/intents', { operation, ...(backup === undefined ? {} : { backup }) });
export const resolveIntent = (operationId: string, action: 'acknowledge' | 'discard') =>
  request<{ cleared: boolean }>('/api/intents/resolve', { operationId, action });
export const exportBackup = () => request<Record<string, unknown>>('/api/backup');
export const readMigration = () => request<{ report: null | {
  revision: number; added: Array<unknown>;
  pending: { timingBuffers: number; formBuffers: number; operations: number };
  conflicts: Array<{ collection?: string; id?: string; field?: string; reason: string }>;
} }>('/api/migration');
export const inspectBackup = (backup: unknown) => request<{
  sourceRevision: number; receiptLineageAvailable: boolean;
  seasons: number; events: number; programmes: number; entries: number; people: number; history: number;
  timingBuffers: Array<{ programmeId: string; baseRevision: number; updatedAt: string; cells: number }>;
  formBuffers: Array<{ formKey: string; baseRevision: number; updatedAt: string; fields: number }>;
}>('/api/backup/inspect', { backup });
export const importBackupBuffer = (backup: unknown, index: number, clientId: string) =>
  request<{ saved: boolean; programmeId: string }>('/api/backup/import-buffer', { backup, index, clientId });
export const importBackupForm = (backup: unknown, index: number, clientId: string) =>
  request<{ saved: boolean }>('/api/backup/import-form', { backup, index, clientId });
export const restoreBackup = (operation: Operation, backup: unknown) =>
  request<{ receipt: Receipt }>('/api/commit', { ...operation, backup });
export const listBuffers = () => request<{ buffers: TimingBuffer[] }>('/api/scratch');
export const listFormBuffers = () => request<{ buffers: FormBuffer[] }>('/api/form-buffers');
export const saveFormBuffer = (buffer: {
  clientId: string; formKey: string; baseDigest: string; baseRevision: number; sequence: number; fields: FormField[];
}) => request<{ saved: boolean; reason?: string }>('/api/form-buffers', buffer);
export const discardFormBuffer = (buffer: Pick<FormBuffer, 'clientId' | 'formKey' | 'sequence'>) =>
  request<{ discarded: boolean }>('/api/form-buffers/discard', buffer);
export const saveBuffer = (buffer: {
  clientId: string; programmeId: string; baseRevision: number; sequence: number; reason: string; changes: TimingChange[];
  requiresReview?: boolean;
}) => request<{ saved: boolean; reason?: string; baseRevision?: number; currentRevision?: number }>('/api/scratch', buffer);

export async function executeVerified(operation: Operation, backup?: unknown): Promise<Receipt> {
  try {
    const outcome = backup === undefined ? await commit(operation) : await restoreBackup(operation, backup);
    return outcome.receipt;
  } catch (error) {
    if (error instanceof LocalApiError && error.code !== 'save_outcome_uncertain') throw error;
    let result: Awaited<ReturnType<typeof receipt>>;
    try { result = await receipt(operation.operationId); }
    catch {
      throw new LocalApiError('Save outcome cannot be read back. Stop changes and inspect the local draft before retrying.',
        'readback_incomplete');
    }
    if (result.status === 'committed' && result.receipt) return result.receipt;
    throw new LocalApiError('The save has not been observed. Retry this exact operation; do not make a different edit yet.',
      'not_seen');
  }
}
