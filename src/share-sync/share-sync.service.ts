import {
  ShareIdentityService,
  type IdentityRegistration,
  type ShareIdentity,
} from '../friend-grant/index.js';
import {
  FriendApiError,
  GrantRedeemError,
  InviteRedeemError,
  ShareAccessError,
  ShareNotFoundError,
  ShareSyncError,
  type FriendApiErrorCode,
  type ShareAccessFailureReason,
  type GrantRedeemFailureReason,
  type InviteFailureReason,
} from './share-sync.errors.js';
import { FriendApiMapper } from './share-sync.friend.mapper.js';
import { ShareSnapshotMapper } from './share-sync.mapper.js';
import type {
  AcceptedFriendRequest,
  CreatedFriendCode,
  FriendCodeOptions,
  FriendRequest,
  FriendRequestDirection,
  Friendship,
  FriendshipSummary,
  IdentityChallenge,
  IdentitySession,
  InboxItem,
  ReaderCredentials,
  RedeemedGrant,
  RegisteredIdentity,
  ResolvedFriendCode,
  SentFriendRequest,
  ShareSnapshot,
} from './share-sync.types.js';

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

const REDEEM_REASON_BY_CODE: Partial<Record<string, GrantRedeemFailureReason>> = {
  grant_not_found: 'unknown',
  grant_already_redeemed: 'already-redeemed',
  grant_expired: 'expired',
  friendship_ended: 'friendship-ended',
  share_ended: 'share-ended',
  key_rotated: 'key-rotated',
};

const ACCESS_REASON_BY_CODE: Partial<Record<string, ShareAccessFailureReason>> = {
  access_revoked: 'access-revoked',
  reader_expired: 'reader-expired',
  key_rotated: 'stale-key',
};

async function errorCodeOf(response: Response): Promise<FriendApiErrorCode | undefined> {
  const body = (await response.json().catch(() => undefined)) as { code?: unknown } | undefined;
  return typeof body?.code === 'string' ? (body.code as FriendApiErrorCode) : undefined;
}

type RequestOptions = {
  sessionToken?: string;
  body?: unknown;
};

/**
 * Talks to one habits-server instance: redeems invites, reads shares and, for link-less sharing,
 * registers an identity, signs in, handles friend codes, requests and friendships and reads the
 * grants inbox. Never sees or needs a share key or a private key. The calls that take a
 * `sessionToken` need the `it_...` token of `signIn(OrFail)`.
 */
export class ShareSyncService {
  public static createInstance(
    fetchImpl: FetchLike = fetch,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    identityService: ShareIdentityService = ShareIdentityService.createInstance(),
  ): ShareSyncService {
    return new ShareSyncService(fetchImpl, timeoutMs, identityService);
  }

  constructor(
    private readonly fetchImpl: FetchLike = fetch,
    private readonly timeoutMs: number = DEFAULT_TIMEOUT_MS,
    private readonly identityService: ShareIdentityService = ShareIdentityService.createInstance(),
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
      const code = await errorCodeOf(response);
      const reason = code === undefined ? undefined : ACCESS_REASON_BY_CODE[code];
      if (reason !== undefined) throw new ShareAccessError(reason, response.status);
      throw new ShareSyncError(`Reading share failed with status ${response.status}`);
    }
    return ShareSnapshotMapper.fromApiResponse(await response.json());
  }

  /** `POST /api/v1/identities`: registers a device identity (see `ShareIdentityService.signRegistration`). */
  public async registerIdentity(
    serverBaseUrl: string,
    registration: IdentityRegistration,
    options: { name?: string; deviceToken?: string } = {},
  ): Promise<RegisteredIdentity | undefined> {
    return this.attempt(() => this.registerIdentityOrFail(serverBaseUrl, registration, options));
  }

  public async registerIdentityOrFail(
    serverBaseUrl: string,
    registration: IdentityRegistration,
    options: { name?: string; deviceToken?: string } = {},
  ): Promise<RegisteredIdentity> {
    const response = await this.call('POST', serverBaseUrl, '/identities', {
      body: { ...registration, ...options },
    });
    return FriendApiMapper.registeredIdentity(await response.json());
  }

  /** `POST /api/v1/identities/challenges`. Single use and valid for about two minutes. */
  public async createChallenge(
    serverBaseUrl: string,
    identityId: string,
  ): Promise<IdentityChallenge | undefined> {
    return this.attempt(() => this.createChallengeOrFail(serverBaseUrl, identityId));
  }

  public async createChallengeOrFail(
    serverBaseUrl: string,
    identityId: string,
  ): Promise<IdentityChallenge> {
    const response = await this.call('POST', serverBaseUrl, '/identities/challenges', {
      body: { identityId },
    });
    return FriendApiMapper.challenge(await response.json());
  }

  /** `POST /api/v1/identities/sessions` with a signed challenge. */
  public async createSession(
    serverBaseUrl: string,
    identityId: string,
    challengeId: string,
    signature: string,
  ): Promise<IdentitySession | undefined> {
    return this.attempt(() =>
      this.createSessionOrFail(serverBaseUrl, identityId, challengeId, signature),
    );
  }

  public async createSessionOrFail(
    serverBaseUrl: string,
    identityId: string,
    challengeId: string,
    signature: string,
  ): Promise<IdentitySession> {
    const response = await this.call('POST', serverBaseUrl, '/identities/sessions', {
      body: { identityId, challengeId, signature },
    });
    return FriendApiMapper.session(await response.json());
  }

  /** Requests a challenge, signs it with the identity and returns the session (valid ~15 minutes). */
  public async signIn(
    serverBaseUrl: string,
    identityId: string,
    identity: ShareIdentity,
  ): Promise<IdentitySession | undefined> {
    return this.attempt(() => this.signInOrFail(serverBaseUrl, identityId, identity));
  }

  public async signInOrFail(
    serverBaseUrl: string,
    identityId: string,
    identity: ShareIdentity,
  ): Promise<IdentitySession> {
    const challenge = await this.createChallengeOrFail(serverBaseUrl, identityId);
    const signature = this.identityService.signChallengeOrFail(identity, {
      serverBaseUrl,
      identityId,
      challengeId: challenge.challengeId,
      nonce: challenge.nonce,
    });
    return this.createSessionOrFail(serverBaseUrl, identityId, challenge.challengeId, signature);
  }

  /** `POST /api/v1/friend-codes`: a single-use code that lets one identity ask for friendship. */
  public async createFriendCode(
    serverBaseUrl: string,
    sessionToken: string,
    options: FriendCodeOptions = {},
  ): Promise<CreatedFriendCode | undefined> {
    return this.attempt(() => this.createFriendCodeOrFail(serverBaseUrl, sessionToken, options));
  }

  public async createFriendCodeOrFail(
    serverBaseUrl: string,
    sessionToken: string,
    options: FriendCodeOptions = {},
  ): Promise<CreatedFriendCode> {
    const response = await this.call('POST', serverBaseUrl, '/friend-codes', {
      sessionToken,
      body: options,
    });
    return FriendApiMapper.createdFriendCode(await response.json());
  }

  /** `GET /api/v1/friend-codes/{code}`: the issuer's public keys. Compare their fingerprint with the link's. */
  public async resolveFriendCode(
    serverBaseUrl: string,
    code: string,
  ): Promise<ResolvedFriendCode | undefined> {
    return this.attempt(() => this.resolveFriendCodeOrFail(serverBaseUrl, code));
  }

  public async resolveFriendCodeOrFail(
    serverBaseUrl: string,
    code: string,
  ): Promise<ResolvedFriendCode> {
    const response = await this.call(
      'GET',
      serverBaseUrl,
      `/friend-codes/${encodeURIComponent(code)}`,
    );
    return FriendApiMapper.resolvedFriendCode(await response.json());
  }

  /** `POST /api/v1/friend-codes/{code}/requests`: asks the issuer for friendship (consumes the code). */
  public async sendFriendRequest(
    serverBaseUrl: string,
    sessionToken: string,
    code: string,
    displayName?: string,
  ): Promise<SentFriendRequest | undefined> {
    return this.attempt(() =>
      this.sendFriendRequestOrFail(serverBaseUrl, sessionToken, code, displayName),
    );
  }

  public async sendFriendRequestOrFail(
    serverBaseUrl: string,
    sessionToken: string,
    code: string,
    displayName?: string,
  ): Promise<SentFriendRequest> {
    const response = await this.call(
      'POST',
      serverBaseUrl,
      `/friend-codes/${encodeURIComponent(code)}/requests`,
      { sessionToken, body: displayName === undefined ? {} : { displayName } },
    );
    return FriendApiMapper.sentFriendRequest(await response.json());
  }

  /** `GET /api/v1/friend-requests?direction=...` */
  public async listFriendRequests(
    serverBaseUrl: string,
    sessionToken: string,
    direction: FriendRequestDirection = 'incoming',
  ): Promise<FriendRequest[] | undefined> {
    return this.attempt(() =>
      this.listFriendRequestsOrFail(serverBaseUrl, sessionToken, direction),
    );
  }

  public async listFriendRequestsOrFail(
    serverBaseUrl: string,
    sessionToken: string,
    direction: FriendRequestDirection = 'incoming',
  ): Promise<FriendRequest[]> {
    const response = await this.call(
      'GET',
      serverBaseUrl,
      `/friend-requests?direction=${direction}`,
      { sessionToken },
    );
    return FriendApiMapper.friendRequests(await response.json());
  }

  /** Issuer side, after comparing the requester's fingerprint: creates the friendship. */
  public async acceptFriendRequest(
    serverBaseUrl: string,
    sessionToken: string,
    requestId: string,
  ): Promise<AcceptedFriendRequest | undefined> {
    return this.attempt(() =>
      this.acceptFriendRequestOrFail(serverBaseUrl, sessionToken, requestId),
    );
  }

  public async acceptFriendRequestOrFail(
    serverBaseUrl: string,
    sessionToken: string,
    requestId: string,
  ): Promise<AcceptedFriendRequest> {
    const response = await this.call(
      'POST',
      serverBaseUrl,
      `/friend-requests/${encodeURIComponent(requestId)}/accept`,
      { sessionToken },
    );
    return FriendApiMapper.acceptedFriendRequest(await response.json());
  }

  /** Issuer side: declines a request. Returns whether the server accepted it. */
  public async declineFriendRequest(
    serverBaseUrl: string,
    sessionToken: string,
    requestId: string,
  ): Promise<boolean> {
    return this.succeeded(() =>
      this.declineFriendRequestOrFail(serverBaseUrl, sessionToken, requestId),
    );
  }

  public async declineFriendRequestOrFail(
    serverBaseUrl: string,
    sessionToken: string,
    requestId: string,
  ): Promise<void> {
    await this.call(
      'POST',
      serverBaseUrl,
      `/friend-requests/${encodeURIComponent(requestId)}/decline`,
      { sessionToken },
    );
  }

  /** Requester side: cancels a pending request. Returns whether the server accepted it. */
  public async cancelFriendRequest(
    serverBaseUrl: string,
    sessionToken: string,
    requestId: string,
  ): Promise<boolean> {
    return this.succeeded(() =>
      this.cancelFriendRequestOrFail(serverBaseUrl, sessionToken, requestId),
    );
  }

  public async cancelFriendRequestOrFail(
    serverBaseUrl: string,
    sessionToken: string,
    requestId: string,
  ): Promise<void> {
    await this.call('DELETE', serverBaseUrl, `/friend-requests/${encodeURIComponent(requestId)}`, {
      sessionToken,
    });
  }

  /** `GET /api/v1/friendships`, ended ones included. */
  public async listFriendships(
    serverBaseUrl: string,
    sessionToken: string,
  ): Promise<FriendshipSummary[] | undefined> {
    return this.attempt(() => this.listFriendshipsOrFail(serverBaseUrl, sessionToken));
  }

  public async listFriendshipsOrFail(
    serverBaseUrl: string,
    sessionToken: string,
  ): Promise<FriendshipSummary[]> {
    const response = await this.call('GET', serverBaseUrl, '/friendships', { sessionToken });
    return FriendApiMapper.friendshipSummaries(await response.json());
  }

  /**
   * `GET /api/v1/friendships/{id}`: the peer person and its devices. Check them with
   * `ShareIdentityService.verifyPeerDevices` against the pinned root before trusting any.
   */
  public async getFriendship(
    serverBaseUrl: string,
    sessionToken: string,
    friendshipId: string,
  ): Promise<Friendship | undefined> {
    return this.attempt(() => this.getFriendshipOrFail(serverBaseUrl, sessionToken, friendshipId));
  }

  public async getFriendshipOrFail(
    serverBaseUrl: string,
    sessionToken: string,
    friendshipId: string,
  ): Promise<Friendship> {
    const response = await this.call(
      'GET',
      serverBaseUrl,
      `/friendships/${encodeURIComponent(friendshipId)}`,
      { sessionToken },
    );
    return FriendApiMapper.friendship(await response.json());
  }

  /** `DELETE /api/v1/friendships/{id}`: removes a friend; revokes everything between the two. */
  public async removeFriendship(
    serverBaseUrl: string,
    sessionToken: string,
    friendshipId: string,
  ): Promise<boolean> {
    return this.succeeded(() =>
      this.removeFriendshipOrFail(serverBaseUrl, sessionToken, friendshipId),
    );
  }

  public async removeFriendshipOrFail(
    serverBaseUrl: string,
    sessionToken: string,
    friendshipId: string,
  ): Promise<void> {
    await this.call('DELETE', serverBaseUrl, `/friendships/${encodeURIComponent(friendshipId)}`, {
      sessionToken,
    });
  }

  /** `DELETE /api/v1/identities/{id}`: removes a device (deregisters it before its keys are dropped). */
  public async deleteIdentity(
    serverBaseUrl: string,
    sessionToken: string,
    identityId: string,
  ): Promise<boolean> {
    return this.succeeded(() => this.deleteIdentityOrFail(serverBaseUrl, sessionToken, identityId));
  }

  public async deleteIdentityOrFail(
    serverBaseUrl: string,
    sessionToken: string,
    identityId: string,
  ): Promise<void> {
    await this.call('DELETE', serverBaseUrl, `/identities/${encodeURIComponent(identityId)}`, {
      sessionToken,
    });
  }

  /** `GET /api/v1/inbox`: the grants waiting for the signed-in identity, oldest first (at most 200). */
  public async listInbox(
    serverBaseUrl: string,
    sessionToken: string,
  ): Promise<InboxItem[] | undefined> {
    return this.attempt(() => this.listInboxOrFail(serverBaseUrl, sessionToken));
  }

  public async listInboxOrFail(serverBaseUrl: string, sessionToken: string): Promise<InboxItem[]> {
    const response = await this.call('GET', serverBaseUrl, '/inbox', { sessionToken });
    return FriendApiMapper.inbox(await response.json());
  }

  /**
   * `POST /api/v1/inbox/{grantId}/redeem`: single use, returns the reader token once. Only call it
   * after the sender signature verified and the grant unsealed (`FriendGrantService.openGrantOrFail`),
   * and store the result before treating the share as added. Throws a {@link GrantRedeemError}
   * for the failures a UI can explain.
   */
  public async redeemGrant(
    serverBaseUrl: string,
    sessionToken: string,
    grantId: string,
    displayName?: string,
  ): Promise<RedeemedGrant | undefined> {
    return this.attempt(() =>
      this.redeemGrantOrFail(serverBaseUrl, sessionToken, grantId, displayName),
    );
  }

  public async redeemGrantOrFail(
    serverBaseUrl: string,
    sessionToken: string,
    grantId: string,
    displayName?: string,
  ): Promise<RedeemedGrant> {
    const response = await this.call(
      'POST',
      serverBaseUrl,
      `/inbox/${encodeURIComponent(grantId)}/redeem`,
      { sessionToken, body: displayName === undefined ? {} : { displayName } },
      true,
    );
    return FriendApiMapper.redeemedGrant(await response.json());
  }

  /** `DELETE /api/v1/inbox/{grantId}`: discards a grant, e.g. one that could not be verified. */
  public async discardGrant(
    serverBaseUrl: string,
    sessionToken: string,
    grantId: string,
  ): Promise<boolean> {
    return this.succeeded(() => this.discardGrantOrFail(serverBaseUrl, sessionToken, grantId));
  }

  public async discardGrantOrFail(
    serverBaseUrl: string,
    sessionToken: string,
    grantId: string,
  ): Promise<void> {
    await this.call('DELETE', serverBaseUrl, `/inbox/${encodeURIComponent(grantId)}`, {
      sessionToken,
    });
  }

  private async attempt<T>(operation: () => Promise<T>): Promise<T | undefined> {
    try {
      return await operation();
    } catch {
      return undefined;
    }
  }

  private async succeeded(operation: () => Promise<void>): Promise<boolean> {
    try {
      await operation();
      return true;
    } catch {
      return false;
    }
  }

  /**
   * One call of the friends API. Only GETs are retried after a network error: a POST may have
   * been delivered, and challenges, redemptions and friend codes are single use.
   */
  private async call(
    method: 'GET' | 'POST' | 'DELETE',
    serverBaseUrl: string,
    path: string,
    options: RequestOptions = {},
    isRedeem = false,
  ): Promise<Response> {
    const url = `${withoutTrailingSlash(serverBaseUrl)}/api/v1${path}`;
    const headers: Record<string, string> = {};
    if (options.sessionToken !== undefined)
      headers.authorization = `Bearer ${options.sessionToken}`;
    if (options.body !== undefined) headers['content-type'] = 'application/json';
    const init: RequestInit = {
      method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    };
    const response =
      method === 'GET' ? await this.fetchWithTimeout(url, init) : await this.fetchOnce(url, init);
    if (response.ok) return response;
    const code = await errorCodeOf(response);
    const redeemReason = isRedeem && code !== undefined ? REDEEM_REASON_BY_CODE[code] : undefined;
    if (redeemReason !== undefined) throw new GrantRedeemError(redeemReason, response.status);
    throw new FriendApiError(code, response.status);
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
