import {
  EmojiVerificationService,
  SasError,
  type SasIssuerOutcome,
  type SasRequesterRecord,
  type SasRevealOptions,
} from '../emoji-verification/index.js';
import {
  ShareIdentityService,
  type IdentityRegistration,
  type ShareIdentity,
} from '../friend-grant/index.js';
import type { SealedWriteRequest } from '../write-request/index.js';
import {
  FriendApiError,
  GrantRedeemError,
  ShareAccessError,
  ShareNotFoundError,
  ShareSyncError,
  WriteSubmitError,
  type FriendApiErrorCode,
  type ShareAccessFailureReason,
  type GrantRedeemFailureReason,
  type WriteSubmitFailureReason,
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
  RedeemedGrant,
  RegisteredIdentity,
  ResolvedFriendCode,
  SentFriendRequest,
  SentWriteRequest,
  ShareSnapshot,
  VerifiableFriendCode,
  VerifiableFriendCodeOptions,
} from './share-sync.types.js';

export type FetchLike = typeof fetch;

const DEFAULT_TIMEOUT_MS = 5000;

function withoutTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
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

const SUBMIT_REASON_BY_CODE: Partial<Record<string, WriteSubmitFailureReason>> = {
  write_not_allowed: 'not-allowed',
  key_rotated: 'key-rotated',
  request_id_conflict: 'request-id-conflict',
  signature_invalid: 'signature-invalid',
  share_ended: 'share-ended',
  rate_limited: 'rate-limited',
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
 * Talks to one habits-server instance: reads shares, submits sealed write requests and, for
 * link-less sharing,
 * registers an identity, signs in, handles friend codes, requests and friendships and reads the
 * grants inbox. Never sees or needs a share key or a private key. The calls that take a
 * `sessionToken` need the `it_...` token of `signIn(OrFail)`.
 */
export class ShareSyncService {
  public static createInstance(
    fetchImpl: FetchLike = fetch,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    identityService: ShareIdentityService = ShareIdentityService.createInstance(),
    emojiService: EmojiVerificationService = EmojiVerificationService.createInstance(
      identityService,
    ),
  ): ShareSyncService {
    return new ShareSyncService(fetchImpl, timeoutMs, identityService, emojiService);
  }

  constructor(
    private readonly fetchImpl: FetchLike = fetch,
    private readonly timeoutMs: number = DEFAULT_TIMEOUT_MS,
    private readonly identityService: ShareIdentityService = ShareIdentityService.createInstance(),
    private readonly emojiService: EmojiVerificationService = EmojiVerificationService.createInstance(
      identityService,
    ),
  ) {}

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

  /**
   * Issuer: like `createFriendCode`, with a commitment to a fresh value for the emoji
   * verification. Persist `sas` before showing the code.
   */
  public async createVerifiableFriendCode(
    serverBaseUrl: string,
    sessionToken: string,
    options: VerifiableFriendCodeOptions,
  ): Promise<VerifiableFriendCode | undefined> {
    return this.attempt(() =>
      this.createVerifiableFriendCodeOrFail(serverBaseUrl, sessionToken, options),
    );
  }

  public async createVerifiableFriendCodeOrFail(
    serverBaseUrl: string,
    sessionToken: string,
    options: VerifiableFriendCodeOptions,
  ): Promise<VerifiableFriendCode> {
    const { issuerFingerprint, ...codeOptions } = options;
    const draft = this.emojiService.createIssuerDraftOrFail(serverBaseUrl, issuerFingerprint);
    const friendCode = await this.createFriendCodeOrFail(serverBaseUrl, sessionToken, {
      ...codeOptions,
      sasCommitment: draft.commitment,
    });
    const echoed = friendCode.sasCommitment === draft.commitment;
    return {
      friendCode,
      sas: echoed
        ? { ...draft, code: friendCode.code, expiresAt: friendCode.expiresAt }
        : undefined,
    };
  }

  /**
   * Issuer: call it for an incoming request before offering to accept or decline. It locks the
   * commitment to this request through `options.lockStore`, reveals the own value
   * (`POST /api/v1/friend-requests/{requestId}/reveal`) and returns the emojis, or `digits` with
   * the reason. Safe to repeat, also after accepting. Throws a {@link SasError}
   * (`sas_conflict`, `sas_reflection`): show no emojis and do not offer to accept.
   */
  public async revealFriendRequest(
    serverBaseUrl: string,
    sessionToken: string,
    request: FriendRequest,
    options: SasRevealOptions,
  ): Promise<SasIssuerOutcome | undefined> {
    return this.attempt(() =>
      this.revealFriendRequestOrFail(serverBaseUrl, sessionToken, request, options),
    );
  }

  public async revealFriendRequestOrFail(
    serverBaseUrl: string,
    sessionToken: string,
    request: FriendRequest,
    options: SasRevealOptions,
  ): Promise<SasIssuerOutcome> {
    return this.emojiService.revealToRequesterOrFail(
      serverBaseUrl,
      request,
      options,
      async (sasNonce) => {
        try {
          await this.call(
            'POST',
            serverBaseUrl,
            `/friend-requests/${encodeURIComponent(request.requestId)}/reveal`,
            { sessionToken, body: { sasNonce } },
          );
        } catch (error) {
          if (error instanceof FriendApiError && error.code === 'sas_already_revealed') {
            throw new SasError('sas_conflict');
          }
          throw error;
        }
      },
    );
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
    sasNonce?: string,
  ): Promise<SentFriendRequest | undefined> {
    return this.attempt(() =>
      this.sendFriendRequestOrFail(serverBaseUrl, sessionToken, code, displayName, sasNonce),
    );
  }

  public async sendFriendRequestOrFail(
    serverBaseUrl: string,
    sessionToken: string,
    code: string,
    displayName?: string,
    sasNonce?: string,
  ): Promise<SentFriendRequest> {
    const response = await this.call(
      'POST',
      serverBaseUrl,
      `/friend-codes/${encodeURIComponent(code)}/requests`,
      { sessionToken, body: { displayName, sasNonce } },
    );
    return FriendApiMapper.sentFriendRequest(await response.json());
  }

  /**
   * Requester in emoji mode: sends the request of a persisted record
   * (`EmojiVerificationService.prepareRequest`) and checks the echo. If the server did not keep the
   * values or shows other keys, the request is cancelled and a `sas_downgraded` {@link SasError}
   * is thrown. Repeating it with the same record is only for network errors.
   */
  public async sendVerifiableFriendRequest(
    sessionToken: string,
    record: SasRequesterRecord,
    displayName?: string,
  ): Promise<SentFriendRequest | undefined> {
    return this.attempt(() =>
      this.sendVerifiableFriendRequestOrFail(sessionToken, record, displayName),
    );
  }

  public async sendVerifiableFriendRequestOrFail(
    sessionToken: string,
    record: SasRequesterRecord,
    displayName?: string,
  ): Promise<SentFriendRequest> {
    const sent = await this.sendFriendRequestOrFail(
      record.serverBaseUrl,
      sessionToken,
      record.code,
      displayName,
      record.requesterNonce,
    );
    if (
      sent.sas?.commitment !== record.commitment ||
      sent.sas.requesterNonce !== record.requesterNonce ||
      sent.issuer.x25519PublicKey !== record.issuer.x25519PublicKey ||
      sent.issuer.ed25519PublicKey !== record.issuer.ed25519PublicKey
    ) {
      await this.cancelFriendRequest(record.serverBaseUrl, sessionToken, sent.requestId);
      throw new SasError('sas_downgraded');
    }
    return sent;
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

  /** `GET /.well-known/improvemess-habits-server`: the optional features, e.g. `writes-v1`. */
  public async getServerFeatures(serverBaseUrl: string): Promise<string[] | undefined> {
    return this.attempt(() => this.getServerFeaturesOrFail(serverBaseUrl));
  }

  public async getServerFeaturesOrFail(serverBaseUrl: string): Promise<string[]> {
    const url = `${withoutTrailingSlash(serverBaseUrl)}/.well-known/improvemess-habits-server`;
    const response = await this.fetchWithTimeout(url, {});
    if (!response.ok) {
      throw new ShareSyncError(`Server discovery failed with status ${response.status}`);
    }
    return FriendApiMapper.serverFeatures(await response.json());
  }

  /**
   * `POST /api/v1/shares/{shareId}/write-requests` with a request sealed by
   * `WriteRequestService`. Repeating a `requestId` returns the stored request and changes nothing.
   * Use `WriteClientService` to seal, submit and verify in one call.
   *
   * @throws WriteSubmitError if the server refuses the request.
   */
  public async submitWriteRequestOrFail(
    serverBaseUrl: string,
    sessionToken: string,
    shareId: string,
    request: SealedWriteRequest,
  ): Promise<SentWriteRequest> {
    try {
      const response = await this.call(
        'POST',
        serverBaseUrl,
        `/shares/${encodeURIComponent(shareId)}/write-requests`,
        { sessionToken, body: request },
      );
      return FriendApiMapper.sentWriteRequest(await response.json());
    } catch (error) {
      if (!(error instanceof FriendApiError)) throw error;
      const reason = error.code === undefined ? undefined : SUBMIT_REASON_BY_CODE[error.code];
      if (reason === undefined) throw error;
      throw new WriteSubmitError(reason, error.status);
    }
  }

  public async submitWriteRequest(
    serverBaseUrl: string,
    sessionToken: string,
    shareId: string,
    request: SealedWriteRequest,
  ): Promise<SentWriteRequest | undefined> {
    return this.attempt(() =>
      this.submitWriteRequestOrFail(serverBaseUrl, sessionToken, shareId, request),
    );
  }

  /** `GET /api/v1/shares/{shareId}/write-requests`: the own requests, answers not yet verified. */
  public async listWriteRequests(
    serverBaseUrl: string,
    sessionToken: string,
    shareId: string,
  ): Promise<SentWriteRequest[] | undefined> {
    return this.attempt(() => this.listWriteRequestsOrFail(serverBaseUrl, sessionToken, shareId));
  }

  public async listWriteRequestsOrFail(
    serverBaseUrl: string,
    sessionToken: string,
    shareId: string,
  ): Promise<SentWriteRequest[]> {
    const response = await this.call(
      'GET',
      serverBaseUrl,
      `/shares/${encodeURIComponent(shareId)}/write-requests`,
      { sessionToken },
    );
    return FriendApiMapper.sentWriteRequests(await response.json());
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
