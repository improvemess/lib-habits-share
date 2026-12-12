import { vi } from 'vitest';
import type { FetchLike } from './share-sync.service.js';
import type { ShareSnapshot } from './share-sync.types.js';

export const mockShareSnapshot: ShareSnapshot = {
  status: 'active',
  meta: 'v1.ZGVmZ2hpamtsbW5v',
  revision: 7,
  entries: [
    {
      date: '2026-11-24',
      data: 'v1.ZGVmZ2hpamtsbW5v',
      updatedAt: '2026-11-24T10:00:00.000Z',
      deviceId: 'device-1',
    },
  ],
};

export function mockJsonResponse(body: unknown, status = 200): () => Response {
  return () =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

export function mockFetch(makeResponse: (url: string) => Response): FetchLike {
  return vi.fn((input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input.toString();
    return Promise.resolve(makeResponse(url));
  }) as unknown as FetchLike;
}

const PEER = {
  identityId: 'c2a7e5d4-1b3f-4e6a-8d9c-0f1e2d3c4b5a',
  x25519PublicKey: '7qn3VPT_9tD83Iu6IatV4G3uIUHii4UwOgsHpWaNNQo',
  ed25519PublicKey: 'UwCE11NbwVtWxI6nto7a71HEj7-zrtEWdPrb8sX4bcY',
  fingerprint: '084723888308934708575006657291598409693060654272711481412300',
  displayName: 'Alice',
};

export const mockPeerBody = PEER;

export const mockInboxItemBody = {
  grantId: 'grant-1',
  friendshipId: 'friendship-1',
  shareId: '9f8e7d6c-5b4a-4f3e-a2d1-c0b9a8f7e6d5',
  keyRevision: 2,
  grant: 'g1.abc',
  senderIdentityId: 'sender-1',
  senderSignature: 'sig',
  createdAt: '2026-12-01T10:00:00.000Z',
  expiresAt: '2027-03-01T10:00:00.000Z',
};

export const mockFriendshipBody = {
  friendshipId: 'friendship-1',
  state: 'active',
  peer: {
    personId: PEER.identityId,
    displayName: 'Alice',
    devices: [
      {
        identityId: PEER.identityId,
        x25519PublicKey: PEER.x25519PublicKey,
        ed25519PublicKey: PEER.ed25519PublicKey,
        fingerprint: PEER.fingerprint,
        endorsement: null,
        state: 'active',
      },
    ],
  },
};

export type RecordedCall = { method: string; url: string; body: unknown };

/** Routes are keyed `METHOD /path` below `/api/v1`; anything else answers 599. */
export function mockRoutedFetch(
  serverBaseUrl: string,
  routes: Record<string, () => Response>,
): { fetchImpl: FetchLike; calls: RecordedCall[] } {
  const calls: RecordedCall[] = [];
  const fetchImpl = vi.fn((input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined;
    calls.push({ method, url, body });
    const path = url.replace(`${serverBaseUrl}/api/v1`, '');
    const route = new Map(Object.entries(routes)).get(`${method} ${path}`);
    return Promise.resolve(route === undefined ? new Response('{}', { status: 599 }) : route());
  }) as unknown as FetchLike;
  return { fetchImpl, calls };
}
