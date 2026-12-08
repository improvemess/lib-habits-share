import { describe, expect, test, vi } from 'vitest';
import { ShareNotFoundError, ShareSyncError } from './share-sync.errors.js';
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
