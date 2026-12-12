import { describe, expect, test, vi } from 'vitest';
import { ShareCipherService } from '../crypto/index.js';
import { FriendGrantService, ShareIdentityService } from '../friend-grant/index.js';
import { ShareContextService } from '../share-context/index.js';
import { ShareReaderService } from '../share-reader/index.js';
import { FriendApiError, GrantRedeemError, ShareSyncError } from './share-sync.errors.js';
import {
  mockFriendshipBody,
  mockInboxItemBody,
  mockJsonResponse,
  mockPeerBody,
} from './share-sync.mocks.js';
import { ShareSyncService, type FetchLike } from './share-sync.service.js';

const SERVER = 'https://habits.example.com/habits';
const SESSION = 'it_session';

type Call = { method: string; url: string; headers: Record<string, string>; body: unknown };

function recordingFetch(routes: Record<string, () => Response>): {
  fetchImpl: FetchLike;
  calls: Call[];
} {
  const calls: Call[] = [];
  const fetchImpl = vi.fn((input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    calls.push({
      method,
      url,
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    });
    const key = `${method} ${url.replace(`${SERVER}/api/v1`, '')}`;
    const route = routes[key];
    return Promise.resolve(route === undefined ? new Response('{}', { status: 599 }) : route());
  }) as unknown as FetchLike;
  return { fetchImpl, calls };
}

function errorBody(code: string, status: number): () => Response {
  return mockJsonResponse({ error: 'x', code }, status);
}

describe('friends API of ShareSyncService', () => {
  test('registers an identity with the signed proof and optional fields', async () => {
    const { fetchImpl, calls } = recordingFetch({
      'POST /identities': mockJsonResponse(
        { identityId: 'i', personId: 'p', fingerprint: 'f', ownerId: null, createdAt: 't' },
        201,
      ),
    });
    const service = ShareSyncService.createInstance(fetchImpl);

    const identity = await service.registerIdentityOrFail(
      `${SERVER}/`,
      { x25519PublicKey: 'x', ed25519PublicKey: 'e', signature: 's' },
      { name: 'Pixel' },
    );

    expect(identity.identityId).toBe('i');
    expect(calls[0]).toMatchObject({
      method: 'POST',
      url: `${SERVER}/api/v1/identities`,
      body: { x25519PublicKey: 'x', ed25519PublicKey: 'e', signature: 's', name: 'Pixel' },
    });
    expect(
      await service.registerIdentity(SERVER, {
        x25519PublicKey: 'x',
        ed25519PublicKey: 'e',
        signature: 's',
      }),
    ).toBeDefined();
  });

  test('signs in: challenge, signature over the server URL and identity, session', async () => {
    const identities = ShareIdentityService.createInstance();
    const identity = identities.generateIdentity();
    const { fetchImpl, calls } = recordingFetch({
      'POST /identities/challenges': mockJsonResponse(
        { challengeId: 'c-1', nonce: 'n-1', expiresAt: 't' },
        201,
      ),
      'POST /identities/sessions': mockJsonResponse(
        { sessionToken: 'it_abc', expiresAt: 't' },
        201,
      ),
    });
    const service = ShareSyncService.createInstance(fetchImpl);

    const session = await service.signInOrFail(SERVER, 'identity-1', identity);

    expect(session.sessionToken).toBe('it_abc');
    const sent = calls[1]?.body as { identityId: string; challengeId: string; signature: string };
    expect(sent).toMatchObject({ identityId: 'identity-1', challengeId: 'c-1' });
    expect(
      identities.verifyChallenge(
        identity.ed25519.publicKey,
        { serverBaseUrl: SERVER, identityId: 'identity-1', challengeId: 'c-1', nonce: 'n-1' },
        sent.signature,
      ),
    ).toBe(true);
    expect(await service.signIn(SERVER, 'identity-1', identity)).toEqual(session);
  });

  test('does not retry POSTs after a network error (challenges are single use)', async () => {
    const fetchImpl = vi.fn(() => Promise.reject(new Error('down'))) as unknown as FetchLike;
    const service = ShareSyncService.createInstance(fetchImpl);

    await expect(service.createChallengeOrFail(SERVER, 'i')).rejects.toThrow(ShareSyncError);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(await service.createChallenge(SERVER, 'i')).toBeUndefined();
  });

  test('creates a friend code with the session token and the options', async () => {
    const { fetchImpl, calls } = recordingFetch({
      'POST /friend-codes': mockJsonResponse(
        { codeId: 'id', code: 'c', url: 'u', fingerprint: 'f', expiresAt: 't' },
        201,
      ),
    });
    const service = ShareSyncService.createInstance(fetchImpl);

    const code = await service.createFriendCodeOrFail(SERVER, SESSION, { ttlHours: 48 });

    expect(code.code).toBe('c');
    expect(calls[0]?.headers.authorization).toBe(`Bearer ${SESSION}`);
    expect(calls[0]?.body).toEqual({ ttlHours: 48 });
    expect(await service.createFriendCode(SERVER, SESSION)).toBeDefined();
  });

  test('resolves a friend code without authentication and encodes it', async () => {
    const { fetchImpl, calls } = recordingFetch({
      'GET /friend-codes/a%2Fb': mockJsonResponse({ issuer: mockPeerBody, expiresAt: 't' }),
    });
    const service = ShareSyncService.createInstance(fetchImpl);

    const resolved = await service.resolveFriendCodeOrFail(SERVER, 'a/b');

    expect(resolved.issuer.x25519PublicKey).toBe(mockPeerBody.x25519PublicKey);
    expect(calls[0]?.headers.authorization).toBeUndefined();
    expect(await service.resolveFriendCode(SERVER, 'a/b')).toBeDefined();
  });

  test('sends a friend request with an optional display name', async () => {
    const { fetchImpl, calls } = recordingFetch({
      'POST /friend-codes/code1/requests': mockJsonResponse(
        { requestId: 'r', state: 'pending', issuer: mockPeerBody, expiresAt: 't' },
        201,
      ),
    });
    const service = ShareSyncService.createInstance(fetchImpl);

    await service.sendFriendRequestOrFail(SERVER, SESSION, 'code1', 'Bob');
    await service.sendFriendRequestOrFail(SERVER, SESSION, 'code1');

    expect(calls[0]?.body).toEqual({ displayName: 'Bob' });
    expect(calls[1]?.body).toEqual({});
    expect(await service.sendFriendRequest(SERVER, SESSION, 'code1')).toBeDefined();
  });

  test('lists requests by direction and accepts, declines and cancels them', async () => {
    const { fetchImpl, calls } = recordingFetch({
      'GET /friend-requests?direction=incoming': mockJsonResponse({ requests: [] }),
      'GET /friend-requests?direction=outgoing': mockJsonResponse({ requests: [] }),
      'POST /friend-requests/r1/accept': mockJsonResponse({
        friendshipId: 'f',
        peer: mockPeerBody,
      }),
      'POST /friend-requests/r1/decline': () => new Response(null, { status: 204 }),
      'DELETE /friend-requests/r1': () => new Response(null, { status: 204 }),
    });
    const service = ShareSyncService.createInstance(fetchImpl);

    expect(await service.listFriendRequestsOrFail(SERVER, SESSION)).toEqual([]);
    expect(await service.listFriendRequests(SERVER, SESSION, 'outgoing')).toEqual([]);
    expect((await service.acceptFriendRequestOrFail(SERVER, SESSION, 'r1')).friendshipId).toBe('f');
    expect(await service.acceptFriendRequest(SERVER, SESSION, 'r1')).toBeDefined();
    expect(await service.declineFriendRequest(SERVER, SESSION, 'r1')).toBe(true);
    expect(await service.cancelFriendRequest(SERVER, SESSION, 'r1')).toBe(true);
    expect(calls.every((call) => call.headers.authorization === `Bearer ${SESSION}`)).toBe(true);
  });

  test('base variants of void operations return false on failure', async () => {
    const { fetchImpl } = recordingFetch({
      'POST /friend-requests/r1/decline': errorBody('friend_request_not_pending', 409),
      'DELETE /friend-requests/r1': errorBody('friend_request_not_found', 404),
      'DELETE /friendships/f1': errorBody('friendship_not_found', 404),
      'DELETE /identities/i1': errorBody('identity_not_found', 404),
      'DELETE /inbox/g1': errorBody('grant_not_found', 404),
    });
    const service = ShareSyncService.createInstance(fetchImpl);

    expect(await service.declineFriendRequest(SERVER, SESSION, 'r1')).toBe(false);
    expect(await service.cancelFriendRequest(SERVER, SESSION, 'r1')).toBe(false);
    expect(await service.removeFriendship(SERVER, SESSION, 'f1')).toBe(false);
    expect(await service.deleteIdentity(SERVER, SESSION, 'i1')).toBe(false);
    expect(await service.discardGrant(SERVER, SESSION, 'g1')).toBe(false);
    await expect(service.discardGrantOrFail(SERVER, SESSION, 'g1')).rejects.toMatchObject({
      code: 'grant_not_found',
      status: 404,
    });
  });

  test('lists and reads friendships, and removes one', async () => {
    const { fetchImpl } = recordingFetch({
      'GET /friendships': mockJsonResponse({ friendships: [] }),
      'GET /friendships/f1': mockJsonResponse(mockFriendshipBody),
      'DELETE /friendships/f1': () => new Response(null, { status: 204 }),
      'DELETE /identities/i1': () => new Response(null, { status: 204 }),
    });
    const service = ShareSyncService.createInstance(fetchImpl);

    expect(await service.listFriendshipsOrFail(SERVER, SESSION)).toEqual([]);
    expect(await service.listFriendships(SERVER, SESSION)).toEqual([]);
    expect((await service.getFriendshipOrFail(SERVER, SESSION, 'f1')).peer.devices).toHaveLength(1);
    expect(await service.getFriendship(SERVER, SESSION, 'f1')).toBeDefined();
    expect(await service.removeFriendship(SERVER, SESSION, 'f1')).toBe(true);
    expect(await service.deleteIdentity(SERVER, SESSION, 'i1')).toBe(true);
  });

  test('lists the inbox and discards a grant', async () => {
    const { fetchImpl } = recordingFetch({
      'GET /inbox': mockJsonResponse({ items: [mockInboxItemBody] }),
      'DELETE /inbox/grant-1': () => new Response(null, { status: 204 }),
    });
    const service = ShareSyncService.createInstance(fetchImpl);

    expect(await service.listInboxOrFail(SERVER, SESSION)).toEqual([mockInboxItemBody]);
    expect(await service.listInbox(SERVER, SESSION)).toHaveLength(1);
    expect(await service.discardGrant(SERVER, SESSION, 'grant-1')).toBe(true);
  });

  test('maps invalid responses to a ShareSyncError', async () => {
    const { fetchImpl } = recordingFetch({ 'GET /inbox': mockJsonResponse({ items: 'x' }) });
    const service = ShareSyncService.createInstance(fetchImpl);

    await expect(service.listInboxOrFail(SERVER, SESSION)).rejects.toThrow(ShareSyncError);
    expect(await service.listInbox(SERVER, SESSION)).toBeUndefined();
  });

  test('keeps the code and status of other failures in a FriendApiError without secrets', async () => {
    const { fetchImpl } = recordingFetch({
      'GET /inbox': errorBody('session_expired', 401),
      'GET /friendships': () => new Response('<html>', { status: 502 }),
    });
    const service = ShareSyncService.createInstance(fetchImpl);

    const expired = await service.listInboxOrFail(SERVER, 'it_SECRET').catch((e: unknown) => e);
    const plain = await service.listFriendshipsOrFail(SERVER, 'it_SECRET').catch((e: unknown) => e);

    expect(expired).toBeInstanceOf(FriendApiError);
    expect(expired).toMatchObject({ code: 'session_expired', status: 401 });
    expect((expired as Error).message).not.toContain('it_SECRET');
    expect(plain).toMatchObject({ code: undefined, status: 502 });
  });

  describe('redeemGrant', () => {
    test('returns the reader token and key revision', async () => {
      const { fetchImpl, calls } = recordingFetch({
        'POST /inbox/grant-1/redeem': mockJsonResponse(
          { shareId: 's', readerId: 'r', readerToken: 'rt_x', keyRevision: 2, status: 'active' },
          201,
        ),
      });
      const service = ShareSyncService.createInstance(fetchImpl);

      const redeemed = await service.redeemGrantOrFail(SERVER, SESSION, 'grant-1', 'Bob');

      expect(redeemed).toEqual({
        shareId: 's',
        readerId: 'r',
        readerToken: 'rt_x',
        keyRevision: 2,
      });
      expect(calls[0]?.body).toEqual({ displayName: 'Bob' });
      expect(await service.redeemGrant(SERVER, SESSION, 'grant-1')).toBeDefined();
    });

    test.each([
      [404, 'grant_not_found', 'unknown'],
      [410, 'grant_already_redeemed', 'already-redeemed'],
      [410, 'grant_expired', 'expired'],
      [410, 'friendship_ended', 'friendship-ended'],
      [410, 'share_ended', 'share-ended'],
      [409, 'key_rotated', 'key-rotated'],
    ])('maps %i %s to the reason %s', async (status, code, reason) => {
      const { fetchImpl } = recordingFetch({ 'POST /inbox/g/redeem': errorBody(code, status) });
      const service = ShareSyncService.createInstance(fetchImpl);

      const error = await service.redeemGrantOrFail(SERVER, SESSION, 'g').catch((e: unknown) => e);

      expect(error).toBeInstanceOf(GrantRedeemError);
      expect(error).toBeInstanceOf(ShareSyncError);
      expect(error).toMatchObject({ reason, status });
      expect(await service.redeemGrant(SERVER, SESSION, 'g')).toBeUndefined();
    });

    test('other failures stay a FriendApiError', async () => {
      const { fetchImpl } = recordingFetch({
        'POST /inbox/g/redeem': errorBody('session_expired', 401),
      });
      const service = ShareSyncService.createInstance(fetchImpl);

      await expect(service.redeemGrantOrFail(SERVER, SESSION, 'g')).rejects.toBeInstanceOf(
        FriendApiError,
      );
    });
  });

  test('end to end: seal, sign, fetch the inbox, verify, unseal, redeem and read the share', async () => {
    const identities = ShareIdentityService.createInstance();
    const grants = FriendGrantService.createInstance();
    const cipher = ShareCipherService.createInstance();
    const context = ShareContextService.createInstance();
    const sharer = identities.generateIdentity();
    const recipient = identities.generateIdentity();
    const shareId = '9f8e7d6c-5b4a-4f3e-a2d1-c0b9a8f7e6d5';
    const shareKey = Buffer.alloc(32, 9);
    const recipientKeys = {
      x25519PublicKey: recipient.x25519.publicKey,
      ed25519PublicKey: recipient.ed25519.publicKey,
    };
    const grant = grants.wrapShareKeyOrFail({
      shareKey,
      shareId,
      keyRevision: 1,
      recipient: recipientKeys,
    });
    const signature = grants.signGrantOrFail({
      sender: sharer,
      serverBaseUrl: SERVER,
      shareId,
      keyRevision: 1,
      recipientFingerprint: identities.fingerprintOf(recipient),
      grant,
    });
    const meta = cipher.sealText(
      shareKey,
      JSON.stringify({
        v: 1,
        name: 'Running',
        color: 1,
        freqNum: 1,
        freqDen: 1,
        type: 'YES_NO',
        historyStart: '2026-01-01',
      }),
      context.metadataAad(shareId),
    );
    const { fetchImpl } = recordingFetch({
      'GET /inbox': mockJsonResponse({
        items: [
          { ...mockInboxItemBody, shareId, keyRevision: 1, grant, senderSignature: signature },
        ],
      }),
      'POST /inbox/grant-1/redeem': mockJsonResponse(
        { shareId, readerId: 'r', readerToken: 'rt_x', keyRevision: 1, status: 'active' },
        201,
      ),
      [`GET /shares/${shareId}`]: mockJsonResponse({
        status: 'active',
        meta,
        revision: 1,
        entries: [],
      }),
    });
    const sync = ShareSyncService.createInstance(fetchImpl);

    const [item] = await sync.listInboxOrFail(SERVER, SESSION);
    if (item === undefined) throw new Error('no inbox item');
    const key = grants.openGrantOrFail({
      item,
      serverBaseUrl: SERVER,
      sender: {
        x25519PublicKey: sharer.x25519.publicKey,
        ed25519PublicKey: sharer.ed25519.publicKey,
      },
      recipient,
    });
    const redeemed = await sync.redeemGrantOrFail(SERVER, SESSION, item.grantId);
    const share = await ShareReaderService.createInstance(cipher, context, sync).readShareOrFail({
      shareId,
      serverBaseUrl: SERVER,
      readerToken: redeemed.readerToken,
      key,
    });

    expect(share.metadata?.name).toBe('Running');
  });
});

describe('write requests of ShareSyncService', () => {
  test('returns the features of the server, none for one without the field', async () => {
    const withFeatures = ShareSyncService.createInstance(
      vi.fn(() => Promise.resolve(mockJsonResponse({ features: ['writes-v1'] })())),
    );
    const without = ShareSyncService.createInstance(
      vi.fn(() => Promise.resolve(mockJsonResponse({ apiVersions: ['v1'] })())),
    );
    const failing = ShareSyncService.createInstance(
      vi.fn(() => Promise.resolve(new Response('', { status: 500 }))),
    );

    expect(await withFeatures.getServerFeatures(SERVER)).toEqual(['writes-v1']);
    expect(await without.getServerFeatures(SERVER)).toEqual([]);
    await expect(failing.getServerFeaturesOrFail(SERVER)).rejects.toThrow(ShareSyncError);
  });

  test('keeps other errors of a submit as FriendApiError', async () => {
    const { fetchImpl } = recordingFetch({
      'POST /shares/s/write-requests': errorBody('session_expired', 401),
    });
    const service = ShareSyncService.createInstance(fetchImpl);
    const request = { requestId: 'r', keyRevision: 1, payload: 'v1.a', signature: 'sig' };

    await expect(service.submitWriteRequestOrFail(SERVER, SESSION, 's', request)).rejects.toThrow(
      FriendApiError,
    );
    expect(await service.submitWriteRequest(SERVER, SESSION, 's', request)).toBeUndefined();
    expect(await service.listWriteRequests(SERVER, SESSION, 's')).toBeUndefined();
  });
});
