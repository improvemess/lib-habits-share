import {
  InviteRedeemError,
  ShareNotFoundError,
  ShareSyncError,
  type InviteFailureReason,
} from './share-sync.errors.js';
import { ShareSnapshotMapper } from './share-sync.mapper.js';
import type { ReaderCredentials, ShareSnapshot } from './share-sync.types.js';

export type FetchLike = typeof fetch;

const DEFAULT_TIMEOUT_MS = 5000;

function withoutTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

const REASON_BY_CODE: Record<string, InviteFailureReason> = {
  invite_not_found: 'invalid',
  invite_already_redeemed: 'already-redeemed',
  invite_expired: 'expired',
  share_ended: 'share-ended',
};

/**
 * Maps a failed redeem response to a typed error. Uses the machine-readable `code` of
 * habits-server; older servers without it are told apart by status and message only as far
 * as possible (404 is invalid, other 410s stay a generic {@link ShareSyncError}).
 */
async function redeemErrorFrom(response: Response): Promise<ShareSyncError> {
  const body = (await response.json().catch(() => undefined)) as { code?: unknown } | undefined;
  const code = typeof body?.code === 'string' ? body.code : undefined;
  const reason = code === undefined ? undefined : REASON_BY_CODE[code];
  if (reason !== undefined) return new InviteRedeemError(reason, response.status);
  if (response.status === 404) return new InviteRedeemError('invalid', response.status);
  return new ShareSyncError(`Invite redemption failed with status ${response.status}`);
}

/** Talks to one habits-server instance: redeems invites, reads shares. Never sees or needs the share key. */
export class ShareSyncService {
  public static createInstance(
    fetchImpl: FetchLike = fetch,
    timeoutMs = DEFAULT_TIMEOUT_MS,
  ): ShareSyncService {
    return new ShareSyncService(fetchImpl, timeoutMs);
  }

  constructor(
    private readonly fetchImpl: FetchLike = fetch,
    private readonly timeoutMs: number = DEFAULT_TIMEOUT_MS,
  ) {}

  public async redeemInvite(
    serverBaseUrl: string,
    code: string,
    displayName?: string,
  ): Promise<ReaderCredentials | undefined> {
    try {
      return await this.redeemInviteOrFail(serverBaseUrl, code, displayName);
    } catch {
      return undefined;
    }
  }

  public async redeemInviteOrFail(
    serverBaseUrl: string,
    code: string,
    displayName?: string,
  ): Promise<ReaderCredentials> {
    const url = `${withoutTrailingSlash(serverBaseUrl)}/api/v1/invites/${encodeURIComponent(code)}/redeem`;
    const body = displayName !== undefined ? { displayName } : {};
    const response = await this.fetchWithTimeout(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      throw await redeemErrorFrom(response);
    }
    const payload = (await response.json()) as Record<string, unknown>;
    if (typeof payload.shareId !== 'string' || typeof payload.readerToken !== 'string') {
      throw new ShareSyncError('Invite redemption response is missing "shareId" or "readerToken"');
    }
    return { shareId: payload.shareId, readerToken: payload.readerToken };
  }

  public async getShare(
    serverBaseUrl: string,
    shareId: string,
    readerToken: string,
    since?: number,
  ): Promise<ShareSnapshot | undefined> {
    try {
      return await this.getShareOrFail(serverBaseUrl, shareId, readerToken, since);
    } catch {
      return undefined;
    }
  }

  public async getShareOrFail(
    serverBaseUrl: string,
    shareId: string,
    readerToken: string,
    since?: number,
  ): Promise<ShareSnapshot> {
    const query = since !== undefined ? `?since=${since}` : '';
    const url = `${withoutTrailingSlash(serverBaseUrl)}/api/v1/shares/${encodeURIComponent(shareId)}${query}`;
    const response = await this.fetchWithTimeout(url, {
      headers: { authorization: `Bearer ${readerToken}` },
    });
    if (response.status === 404) {
      throw new ShareNotFoundError(shareId);
    }
    if (!response.ok) {
      throw new ShareSyncError(`Reading share failed with status ${response.status}`);
    }
    return ShareSnapshotMapper.fromApiResponse(await response.json());
  }

  private async fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
    try {
      return await this.fetchOnce(url, init);
    } catch {
      return await this.fetchOnce(url, init);
    }
  }

  private async fetchOnce(url: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      return await this.fetchImpl(url, { ...init, signal: controller.signal });
    } catch (cause) {
      throw new ShareSyncError(`Could not reach ${url}`, cause);
    } finally {
      clearTimeout(timeout);
    }
  }
}
