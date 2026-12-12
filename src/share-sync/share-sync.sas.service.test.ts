import { describe, expect, test, vi } from 'vitest';
import {
  mockEmojiService,
  mockIssuerKeys,
  mockLockStore,
  mockRequesterKeys,
  sasVectors,
} from '../emoji-verification/emoji-verification.mocks.js';
import type { SasRequesterRecord } from '../emoji-verification/index.js';
import { ShareIdentityService } from '../friend-grant/index.js';
import { mockJsonResponse, mockPeerBody, mockRoutedFetch } from './share-sync.mocks.js';
import { ShareSyncService, type FetchLike } from './share-sync.service.js';
import type { FriendRequest } from './share-sync.types.js';

const SERVER = sasVectors.server;
const SESSION = 'it_session';

function serviceWith(fetchImpl: FetchLike, value = sasVectors.issuerNonce): ShareSyncService {
  return ShareSyncService.createInstance(
    fetchImpl,
    1000,
    ShareIdentityService.createInstance(),
    mockEmojiService(value),
  );
}

const createdBody = {
  codeId: 'id',
  code: sasVectors.code,
  url: `${SERVER}/friend/${sasVectors.code}`,
  fingerprint: sasVectors.issuerFingerprint,
  expiresAt: '2026-12-02T10:00:00.000Z',
};

const request: FriendRequest = {
  requestId: 'r1',
  direction: 'incoming',
  state: 'pending',
  peer: { ...mockRequesterKeys, identityId: 'i', fingerprint: 'claim', displayName: 'Bob' },
  createdAt: 't',
  expiresAt: 't',
  sas: {
    commitment: sasVectors.commitment,
    requesterNonce: sasVectors.requesterNonce,
    issuerNonce: undefined,
  },
};

describe('createVerifiableFriendCode', () => {
  const options = { issuerFingerprint: sasVectors.issuerFingerprint, displayName: 'AI' };

  test('sends the commitment and returns the record to persist if it is echoed', async () => {
    const { fetchImpl, calls } = mockRoutedFetch(SERVER, {
      'POST /friend-codes': mockJsonResponse(
        { ...createdBody, sasCommitment: sasVectors.commitment },
        201,
      ),
    });

    const created = await serviceWith(fetchImpl).createVerifiableFriendCode(
      SERVER,
      SESSION,
      options,
    );

    expect(calls[0]?.body).toEqual({ displayName: 'AI', sasCommitment: sasVectors.commitment });
    expect(created?.sas).toEqual({
      serverBaseUrl: SERVER,
      issuerFingerprint: sasVectors.issuerFingerprint,
      issuerNonce: sasVectors.issuerNonce,
      commitment: sasVectors.commitment,
      code: sasVectors.code,
      expiresAt: createdBody.expiresAt,
    });
  });

  test.each([undefined, null])('returns no record without an echo (%s)', async (echo) => {
    const { fetchImpl } = mockRoutedFetch(SERVER, {
      'POST /friend-codes': mockJsonResponse({ ...createdBody, sasCommitment: echo }, 201),
    });

    const created = await serviceWith(fetchImpl).createVerifiableFriendCodeOrFail(
      SERVER,
      SESSION,
      options,
    );

    expect(created.sas).toBeUndefined();
    expect(created.friendCode.code).toBe(sasVectors.code);
  });
});

describe('revealFriendRequest', () => {
  const options = () => ({ ownFingerprints: [], lockStore: mockLockStore() });

  test('posts the own value and returns the emojis', async () => {
    const { fetchImpl, calls } = mockRoutedFetch(SERVER, {
      'POST /friend-requests/r1/reveal': () => new Response(null, { status: 204 }),
    });

    const outcome = await serviceWith(fetchImpl).revealFriendRequest(
      SERVER,
      SESSION,
      request,
      options(),
    );

    expect(calls[0]?.body).toEqual({ sasNonce: sasVectors.issuerNonce });
    expect(outcome).toMatchObject({ status: 'emojis', indices: sasVectors.indices });
  });

  test.each([
    { code: 'sas_already_revealed', expected: { code: 'sas_conflict' } },
    { code: 'friend_request_not_pending', expected: { code: 'friend_request_not_pending' } },
  ])('reports $code', async ({ code, expected }) => {
    const { fetchImpl } = mockRoutedFetch(SERVER, {
      'POST /friend-requests/r1/reveal': mockJsonResponse({ code }, 409),
    });

    const attempt = serviceWith(fetchImpl).revealFriendRequestOrFail(
      SERVER,
      SESSION,
      request,
      options(),
    );

    await expect(attempt).rejects.toMatchObject(expected);
  });
});

describe('sendVerifiableFriendRequest', () => {
  const record: SasRequesterRecord = {
    serverBaseUrl: SERVER,
    code: sasVectors.code,
    commitment: sasVectors.commitment,
    requesterNonce: sasVectors.requesterNonce,
    issuer: { ...mockIssuerKeys, fingerprint: sasVectors.issuerFingerprint },
  };
  const issuer = { ...mockPeerBody, ...mockIssuerKeys };
  const echo = {
    commitment: sasVectors.commitment,
    requesterNonce: sasVectors.requesterNonce,
    issuerNonce: null,
  };
  const sentBody = { requestId: 'r1', state: 'pending', issuer, expiresAt: 't', sas: echo };
  const path = `POST /friend-codes/${sasVectors.code}/requests`;

  test('sends the value and accepts a matching echo', async () => {
    const { fetchImpl, calls } = mockRoutedFetch(SERVER, {
      [path]: mockJsonResponse(sentBody, 201),
    });

    const sent = await serviceWith(fetchImpl).sendVerifiableFriendRequest(SESSION, record, 'Bob');

    expect(calls[0]?.body).toEqual({ displayName: 'Bob', sasNonce: sasVectors.requesterNonce });
    expect(sent?.sas?.issuerNonce).toBeUndefined();
  });

  test.each([
    { name: 'no echo', body: { ...sentBody, sas: null } },
    { name: 'another value', body: { ...sentBody, sas: { ...echo, requesterNonce: 'x' } } },
    { name: 'other keys', body: { ...sentBody, issuer: { ...issuer, ...mockRequesterKeys } } },
  ])('cancels the request on $name', async ({ body }) => {
    const cancel = vi.fn(() => new Response(null, { status: 204 }));
    const { fetchImpl } = mockRoutedFetch(SERVER, {
      [path]: mockJsonResponse(body, 201),
      'DELETE /friend-requests/r1': cancel,
    });

    const attempt = serviceWith(fetchImpl).sendVerifiableFriendRequestOrFail(SESSION, record);

    await expect(attempt).rejects.toMatchObject({ code: 'sas_downgraded' });
    expect(cancel).toHaveBeenCalledOnce();
  });
});

describe('sas fields of the friends API', () => {
  test('maps the commitment of a resolved code and the sas of listed requests', async () => {
    const { fetchImpl } = mockRoutedFetch(SERVER, {
      [`GET /friend-codes/${sasVectors.code}`]: mockJsonResponse({
        issuer: mockPeerBody,
        expiresAt: 't',
        sasCommitment: sasVectors.commitment,
      }),
      'GET /friend-requests?direction=incoming': mockJsonResponse({
        requests: [{ ...request, sas: { ...request.sas, requesterNonce: null } }],
      }),
    });
    const service = serviceWith(fetchImpl);

    const resolved = await service.resolveFriendCodeOrFail(SERVER, sasVectors.code);
    const requests = await service.listFriendRequestsOrFail(SERVER, SESSION);

    expect(resolved.sasCommitment).toBe(sasVectors.commitment);
    expect(requests[0]?.sas).toEqual({
      commitment: sasVectors.commitment,
      requesterNonce: undefined,
      issuerNonce: undefined,
    });
  });
});
