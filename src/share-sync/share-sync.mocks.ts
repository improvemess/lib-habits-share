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
