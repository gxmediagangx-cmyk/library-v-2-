export type SyncEntityType = 'subject' | 'unit' | 'lesson' | 'book' | 'page' | 'sheet';

export type SyncOp = 'upsert' | 'delete';

export interface SyncOutboxEntry {
  key: string;
  ownerId: string;
  entity: SyncEntityType;
  entityId: string;
  op: SyncOp;
  bookId?: string;
  pageNumber?: number;
  updatedAt: number;
  attempts: number;
}

const UPSERT_ORDER: Record<SyncEntityType, number> = {
  subject: 1,
  unit: 2,
  lesson: 3,
  book: 4,
  page: 5,
  sheet: 6,
};

const DELETE_ORDER: Record<SyncEntityType, number> = {
  sheet: 1,
  page: 2,
  book: 3,
  lesson: 4,
  unit: 5,
  subject: 6,
};

export function makeOutboxKey(
  ownerId: string,
  entity: SyncEntityType,
  entityId: string
): string {
  return `${ownerId}:${entity}:${entityId}`;
}

export function createOutboxEntry(params: {
  ownerId: string;
  entity: SyncEntityType;
  entityId: string;
  op: SyncOp;
  bookId?: string;
  pageNumber?: number;
  updatedAt?: number;
}): SyncOutboxEntry {
  const updatedAt =
    typeof params.updatedAt === 'number' && Number.isFinite(params.updatedAt)
      ? params.updatedAt
      : Date.now();
  return {
    key: makeOutboxKey(params.ownerId, params.entity, params.entityId),
    ownerId: params.ownerId,
    entity: params.entity,
    entityId: params.entityId,
    op: params.op,
    ...(params.bookId ? { bookId: params.bookId } : {}),
    ...(typeof params.pageNumber === 'number' && Number.isFinite(params.pageNumber)
      ? { pageNumber: Math.max(1, Math.floor(params.pageNumber)) }
      : {}),
    updatedAt,
    attempts: 0,
  };
}

/**
 * Coalesces a new mutation against an existing queued entry for the same owner/entity/id.
 * Newer timestamps always win; a newer upsert clears a previous delete tombstone and vice versa.
 */
export function coalesceOutboxEntry(
  existing: SyncOutboxEntry | undefined,
  incoming: SyncOutboxEntry
): SyncOutboxEntry {
  if (!existing) return { ...incoming, attempts: 0 };
  if (incoming.updatedAt >= existing.updatedAt) {
    return { ...incoming, attempts: 0 };
  }
  return existing;
}

/**
 * Filters out remote records that have a pending local delete tombstone so deleted
 * items never resurrect while offline or before the delete finishes syncing.
 */
export function applyOutboxTombstones<T extends { id: string }>(
  remoteItems: ReadonlyArray<T>,
  entity: SyncEntityType,
  outboxEntries: ReadonlyArray<SyncOutboxEntry>
): T[] {
  const tombstones = new Set<string>();
  for (const entry of outboxEntries) {
    if (entry.entity === entity && entry.op === 'delete') {
      tombstones.add(entry.entityId);
    }
  }
  if (tombstones.size === 0) return [...remoteItems];
  return remoteItems.filter((item) => !tombstones.has(item.id));
}

export function getTombstoneIdSet(
  entity: SyncEntityType,
  outboxEntries: ReadonlyArray<SyncOutboxEntry>
): Set<string> {
  const set = new Set<string>();
  for (const entry of outboxEntries) {
    if (entry.entity === entity && entry.op === 'delete') {
      set.add(entry.entityId);
    }
  }
  return set;
}

/**
 * Orders outbox entries safely for cloud replay:
 * - Upserts run top-down (subject -> unit -> lesson -> book -> page -> sheet)
 * - Deletes run bottom-up (sheet -> page -> book -> lesson -> unit -> subject)
 * - Within the same entity/op, oldest updatedAt runs first
 */
export function sortOutboxForReplay(
  entries: ReadonlyArray<SyncOutboxEntry>
): SyncOutboxEntry[] {
  return [...entries].sort((a, b) => {
    if (a.op !== b.op) {
      return a.op === 'upsert' ? -1 : 1;
    }
    const rankMap = a.op === 'upsert' ? UPSERT_ORDER : DELETE_ORDER;
    const rankDiff = rankMap[a.entity] - rankMap[b.entity];
    if (rankDiff !== 0) return rankDiff;
    return a.updatedAt - b.updatedAt;
  });
}

export function canAttemptCloudSync(): boolean {
  if (typeof navigator === 'undefined') return true;
  return navigator.onLine !== false;
}
