import { describe, expect, test } from 'vitest';
import { ShareSyncError } from './share-sync.errors.js';
import { FriendApiMapper } from './share-sync.friend.mapper.js';
import { mockFriendshipBody, mockInboxItemBody, mockPeerBody } from './share-sync.mocks.js';

describe('FriendApiMapper', () => {
  test('maps an identity registration and treats a null owner as undefined', () => {
    expect(
      FriendApiMapper.registeredIdentity({
        identityId: 'i',
        personId: 'p',
        fingerprint: 'f',
        ownerId: null,
        createdAt: 't',
      }),
    ).toEqual({
      identityId: 'i',
      personId: 'p',
      fingerprint: 'f',
      ownerId: undefined,
      createdAt: 't',
    });
  });

  test('maps challenge, session and created friend code', () => {
    expect(FriendApiMapper.challenge({ challengeId: 'c', nonce: 'n', expiresAt: 't' })).toEqual({
      challengeId: 'c',
      nonce: 'n',
      expiresAt: 't',
    });
    expect(FriendApiMapper.session({ sessionToken: 'it_x', expiresAt: 't' })).toEqual({
      sessionToken: 'it_x',
      expiresAt: 't',
    });
    expect(
      FriendApiMapper.createdFriendCode({
        codeId: 'id',
        code: 'c',
        url: 'u',
        fingerprint: 'f',
        expiresAt: 't',
      }),
    ).toMatchObject({ code: 'c', url: 'u' });
  });

  test('maps resolved codes, sent requests and request lists', () => {
    expect(
      FriendApiMapper.resolvedFriendCode({ issuer: mockPeerBody, expiresAt: 't' }).issuer,
    ).toEqual(mockPeerBody);
    expect(
      FriendApiMapper.sentFriendRequest({
        requestId: 'r',
        state: 'pending',
        issuer: mockPeerBody,
        expiresAt: 't',
      }).state,
    ).toBe('pending');
    expect(
      FriendApiMapper.friendRequests({
        requests: [
          {
            requestId: 'r',
            direction: 'incoming',
            state: 'pending',
            peer: { ...mockPeerBody, displayName: undefined },
            createdAt: 'a',
            expiresAt: 'b',
          },
        ],
      })[0]?.peer.displayName,
    ).toBeUndefined();
    expect(
      FriendApiMapper.acceptedFriendRequest({ friendshipId: 'f', peer: mockPeerBody }).friendshipId,
    ).toBe('f');
  });

  test('maps friendship lists, with and without an ended reason', () => {
    const summaries = FriendApiMapper.friendshipSummaries({
      friendships: [
        {
          friendshipId: 'a',
          state: 'ended',
          endedReason: 'identity_expired',
          peer: { personId: 'p', displayName: 'Bob', fingerprint: 'f' },
          createdAt: 'c',
          endedAt: 'e',
        },
        {
          friendshipId: 'b',
          state: 'active',
          endedReason: null,
          peer: { personId: 'p', fingerprint: 'f' },
          createdAt: 'c',
          endedAt: null,
        },
      ],
    });

    expect(summaries[0]).toMatchObject({ endedReason: 'identity_expired', endedAt: 'e' });
    expect(summaries[1]).toMatchObject({ endedReason: undefined, endedAt: undefined });
  });

  test('maps a friendship with its devices and endorsements', () => {
    const friendship = FriendApiMapper.friendship({
      ...mockFriendshipBody,
      peer: {
        ...mockFriendshipBody.peer,
        devices: [
          ...mockFriendshipBody.peer.devices,
          {
            ...mockFriendshipBody.peer.devices[0],
            identityId: 'd2',
            endorsement: { endorserIdentityId: 'root', signature: 's' },
          },
        ],
      },
    });

    expect(friendship.peer.devices).toHaveLength(2);
    expect(friendship.peer.devices[0]?.endorsement).toBeNull();
    expect(friendship.peer.devices[1]?.endorsement).toEqual({
      endorserIdentityId: 'root',
      signature: 's',
    });
  });

  test('maps inbox items and a redeemed grant', () => {
    expect(FriendApiMapper.inbox({ items: [mockInboxItemBody] })).toEqual([mockInboxItemBody]);
    expect(
      FriendApiMapper.redeemedGrant({
        shareId: 's',
        readerId: 'r',
        readerToken: 'rt_x',
        keyRevision: 2,
        status: 'active',
      }),
    ).toEqual({ shareId: 's', readerId: 'r', readerToken: 'rt_x', keyRevision: 2 });
  });

  test.each([
    ['a non-object', () => FriendApiMapper.session('nope')],
    ['an array', () => FriendApiMapper.session([])],
    ['a missing field', () => FriendApiMapper.session({ sessionToken: 'it_x' })],
    ['a wrong type', () => FriendApiMapper.registeredIdentity({ ownerId: 5 })],
    ['a missing list', () => FriendApiMapper.inbox({})],
    [
      'a non-integer revision',
      () => FriendApiMapper.inbox({ items: [{ ...mockInboxItemBody, keyRevision: 'x' }] }),
    ],
    [
      'an unknown state',
      () =>
        FriendApiMapper.sentFriendRequest({
          requestId: 'r',
          state: 'weird',
          issuer: mockPeerBody,
          expiresAt: 't',
        }),
    ],
    ['a missing peer', () => FriendApiMapper.acceptedFriendRequest({ friendshipId: 'f' })],
  ])('throws a ShareSyncError for %s', (_name, map) => {
    expect(map).toThrow(ShareSyncError);
  });

  test('an invalid-payload error does not echo values', () => {
    expect(() => FriendApiMapper.session({ sessionToken: 'it_SECRET', expiresAt: 5 })).toThrow(
      /missing "expiresAt"/,
    );
  });
});
