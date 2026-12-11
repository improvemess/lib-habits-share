import { describe, expect, test, vi } from 'vitest';
import {
  InviteRedeemError,
  ShareAccessError,
  ShareNotFoundError,
  ShareSyncError,
} from './share-sync.errors.js';
import { ShareSyncService } from './share-sync.service.js';
import { mockFetch, mockJsonResponse, mockShareSnapshot } from './share-sync.mocks.js';

describe('ShareSyncService', () => {
  describe('redeemInviteOrFail', () => {
    test('returns the reader credentials on success', async () => {
      const fetchImpl = mockFetch(mockJsonResponse({ shareId: 'share-1', readerToken: 'rt_abc' }));
      const service = ShareSyncService.createInstance(fetchImpl);

      const credentials = await service.redeemInviteOrFail('https://example.com', 'code-1', 'Anna');

      expect(credentials).toEqual({ shareId: 'share-1', readerToken: 'rt_abc' });
      expect(fetchImpl).toHaveBeenCalledWith(
        'https://example.com/api/v1/invites/code-1/redeem',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    test('throws when the server rejects the code', async () => {
      const fetchImpl = mockFetch(mockJsonResponse({ error: 'Invite expired' }, 410));
      const service = ShareSyncService.createInstance(fetchImpl);

      await expect(service.redeemInviteOrFail('https://example.com', 'code-1')).rejects.toThrow(
        ShareSyncError,
      );
      expect(await service.redeemInvite('https://example.com', 'code-1')).toBeUndefined();
    });

    test.each([
      [404, 'invite_not_found', 'invalid'],
      [410, 'invite_already_redeemed', 'already-redeemed'],
      [410, 'invite_expired', 'expired'],
      [410, 'share_ended', 'share-ended'],
    ])('maps %i %s to the reason %s', async (status, code, reason) => {
      const fetchImpl = mockFetch(mockJsonResponse({ error: 'x', code }, status));
      const service = ShareSyncService.createInstance(fetchImpl);

      const error = await service.redeemInviteOrFail('https://example.com', 'c').catch((e) => e);

      expect(error).toBeInstanceOf(InviteRedeemError);
      expect(error).toBeInstanceOf(ShareSyncError);
      expect(error).toMatchObject({ reason, status });
    });

    test('treats a 404 from an older server without a code as invalid', async () => {
      const fetchImpl = mockFetch(mockJsonResponse({ error: 'Invite not found' }, 404));
      const service = ShareSyncService.createInstance(fetchImpl);

      await expect(service.redeemInviteOrFail('https://example.com', 'c')).rejects.toMatchObject({
        reason: 'invalid',
      });
    });

    test('keeps a generic error for unknown codes and unreadable bodies', async () => {
      const unknown = mockFetch(mockJsonResponse({ code: 'weird' }, 410));
      const unreadable = mockFetch(() => new Response('<html>', { status: 502 }));

      for (const fetchImpl of [unknown, unreadable]) {
        const error = await ShareSyncService.createInstance(fetchImpl)
          .redeemInviteOrFail('https://example.com', 'c')
          .catch((e) => e);
        expect(error).toBeInstanceOf(ShareSyncError);
        expect(error).not.toBeInstanceOf(InviteRedeemError);
      }
    });

    test('throws when the response is missing required fields', async () => {
      const fetchImpl = mockFetch(mockJsonResponse({}));
      const service = ShareSyncService.createInstance(fetchImpl);

      await expect(service.redeemInviteOrFail('https://example.com', 'code-1')).rejects.toThrow(
        ShareSyncError,
      );
    });
  });

  describe('getShareOrFail', () => {
    test('returns the parsed snapshot on success', async () => {
      const fetchImpl = mockFetch(mockJsonResponse(mockShareSnapshot));
      const service = ShareSyncService.createInstance(fetchImpl);

      const snapshot = await service.getShareOrFail('https://example.com', 'share-1', 'rt_abc', 3);

      expect(snapshot).toEqual(mockShareSnapshot);
      expect(fetchImpl).toHaveBeenCalledWith(
        'https://example.com/api/v1/shares/share-1?since=3',
        expect.objectContaining({ headers: { authorization: 'Bearer rt_abc' } }),
      );
    });

    test('throws ShareNotFoundError on 404, and getShare resolves to undefined', async () => {
      const fetchImpl = mockFetch(mockJsonResponse({ error: 'Share not found' }, 404));
      const service = ShareSyncService.createInstance(fetchImpl);

      await expect(
        service.getShareOrFail('https://example.com', 'share-1', 'rt_abc'),
      ).rejects.toThrow(ShareNotFoundError);
      expect(await service.getShare('https://example.com', 'share-1', 'rt_abc')).toBeUndefined();
    });

    test('throws ShareSyncError on another non-2xx status', async () => {
      const fetchImpl = mockFetch(mockJsonResponse({ error: 'Share has ended' }, 410));
      const service = ShareSyncService.createInstance(fetchImpl);

      await expect(
        service.getShareOrFail('https://example.com', 'share-1', 'rt_abc'),
      ).rejects.toThrow(ShareSyncError);
    });

    test.each([
      [401, 'access_revoked', 'access-revoked'],
      [401, 'reader_expired', 'reader-expired'],
      [409, 'key_rotated', 'stale-key'],
    ])('maps %i %s to a ShareAccessError with reason %s', async (status, code, reason) => {
      const fetchImpl = mockFetch(mockJsonResponse({ error: 'x', code }, status));
      const service = ShareSyncService.createInstance(fetchImpl);

      const error = await service
        .getShareOrFail('https://example.com', 'share-1', 'rt_abc')
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ShareAccessError);
      expect(error).toBeInstanceOf(ShareSyncError);
      expect(error).toMatchObject({ reason, status });
      expect((error as Error).message).not.toContain('rt_abc');
    });

    test('reports the key revision of the share when the server sends one', async () => {
      const fetchImpl = mockFetch(mockJsonResponse({ ...mockShareSnapshot, keyRevision: 2 }));
      const service = ShareSyncService.createInstance(fetchImpl);

      const snapshot = await service.getShareOrFail('https://example.com', 's', 'rt_abc');

      expect(snapshot.keyRevision).toBe(2);
    });

    test('rejects an invalid key revision', async () => {
      const fetchImpl = mockFetch(mockJsonResponse({ ...mockShareSnapshot, keyRevision: 'x' }));
      const service = ShareSyncService.createInstance(fetchImpl);

      await expect(service.getShareOrFail('https://example.com', 's', 'rt_abc')).rejects.toThrow(
        ShareSyncError,
      );
    });

    test('retries once on a network failure before giving up', async () => {
      const fetchImpl = vi
        .fn()
        .mockRejectedValueOnce(new Error('ECONNRESET'))
        .mockResolvedValueOnce(mockJsonResponse(mockShareSnapshot)());
      const service = ShareSyncService.createInstance(fetchImpl);

      const snapshot = await service.getShareOrFail('https://example.com', 'share-1', 'rt_abc');

      expect(snapshot).toEqual(mockShareSnapshot);
      expect(fetchImpl).toHaveBeenCalledTimes(2);
    });

    test('fails after two consecutive network failures', async () => {
      const fetchImpl = vi.fn().mockRejectedValue(new Error('ECONNRESET'));
      const service = ShareSyncService.createInstance(fetchImpl);

      await expect(
        service.getShareOrFail('https://example.com', 'share-1', 'rt_abc'),
      ).rejects.toThrow(ShareSyncError);
      expect(fetchImpl).toHaveBeenCalledTimes(2);
    });
  });
});
