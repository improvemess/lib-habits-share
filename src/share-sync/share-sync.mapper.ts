import { ShareSyncError } from './share-sync.errors.js';
import type {
  ShareEntrySnapshot,
  SharePermission,
  ShareSnapshot,
  ShareStatus,
} from './share-sync.types.js';

const STATUSES: readonly ShareStatus[] = ['active', 'inactive', 'ended'];

function parsePermissions(raw: unknown): SharePermission[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) throw new ShareSyncError('Share response has invalid "permissions"');
  return (raw as unknown[]).filter((item) => item === 'read' || item === 'write');
}

function parseEntry(raw: unknown): ShareEntrySnapshot {
  if (typeof raw !== 'object' || raw === null) {
    throw new ShareSyncError('Share entry is not an object');
  }
  const entry = raw as Record<string, unknown>;
  if (
    typeof entry.date !== 'string' ||
    typeof entry.data !== 'string' ||
    typeof entry.updatedAt !== 'string' ||
    typeof entry.deviceId !== 'string'
  ) {
    throw new ShareSyncError('Share entry is missing a required field');
  }
  return {
    date: entry.date,
    data: entry.data,
    updatedAt: entry.updatedAt,
    deviceId: entry.deviceId,
  };
}

/** Validates and maps the JSON body of `GET /api/v1/shares/{id}` to a `ShareSnapshot`. */
export class ShareSnapshotMapper {
  public static fromApiResponse(raw: unknown): ShareSnapshot {
    if (typeof raw !== 'object' || raw === null) {
      throw new ShareSyncError('Share response is not an object');
    }
    const body = raw as Record<string, unknown>;
    if (typeof body.status !== 'string' || !STATUSES.includes(body.status as ShareStatus)) {
      throw new ShareSyncError(
        `Share response has an unknown status: ${JSON.stringify(body.status)}`,
      );
    }
    if (typeof body.revision !== 'number') {
      throw new ShareSyncError('Share response is missing "revision"');
    }
    if (body.keyRevision !== undefined && typeof body.keyRevision !== 'number') {
      throw new ShareSyncError('Share response has an invalid "keyRevision"');
    }
    if (body.meta !== null && typeof body.meta !== 'string') {
      throw new ShareSyncError('Share response has an invalid "meta"');
    }
    if (!Array.isArray(body.entries)) {
      throw new ShareSyncError('Share response is missing "entries"');
    }

    return {
      status: body.status as ShareStatus,
      meta: typeof body.meta === 'string' ? body.meta : undefined,
      revision: body.revision,
      keyRevision: body.keyRevision,
      permissions: parsePermissions(body.permissions),
      entries: body.entries.map(parseEntry),
    };
  }
}
