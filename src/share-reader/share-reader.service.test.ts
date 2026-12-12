import { describe, expect, test } from 'vitest';
import { mock } from 'vitest-mock-extended';
import { ShareCipherService } from '../crypto/index.js';
import { HabitEntryMapper, HabitMetadataMapper } from '../habit-payload/index.js';
import { ShareContextService } from '../share-context/index.js';
import type { ShareSyncService } from '../share-sync/index.js';
import { ShareReaderService } from './share-reader.service.js';
import { mockShareCredentials } from './share-reader.mocks.js';

function sealedSnapshot(legacy = false): { meta: string; entryData: string } {
  const cipher = ShareCipherService.createInstance();
  const context = ShareContextService.createInstance();
  const meta = cipher.sealText(
    mockShareCredentials.key,
    HabitMetadataMapper.toJson({
      name: 'Laufen',
      description: '',
      category: '',
      color: 3,
      frequencyNumerator: 1,
      frequencyDenominator: 1,
      frequencyUnit: undefined,
      intervalMode: 0,
      type: 'YES_NO',
      kind: 'YES_NO',
      unit: '',
      target: undefined,
      targetType: undefined,
      targetUpper: undefined,
      historyStart: '2026-11-24',
      negativeSince: undefined,
      calendarPeriod: false,
      countDays: false,
      recordOnly: false,
      pauses: [],
    }),
    legacy
      ? context.legacyMetadataAad(mockShareCredentials.shareId)
      : context.metadataAad(mockShareCredentials.shareId),
  );
  const entryData = cipher.sealText(
    mockShareCredentials.key,
    HabitEntryMapper.toJson({ state: 'YES', value: undefined }),
    legacy
      ? context.legacyEntryAad(mockShareCredentials.shareId, '2026-11-24')
      : context.entryAad(mockShareCredentials.shareId, '2026-11-24'),
  );
  return { meta, entryData };
}

describe('ShareReaderService', () => {
  test('decrypts metadata and entries using the matching AAD for each', async () => {
    const { meta, entryData } = sealedSnapshot();
    const syncService = mock<ShareSyncService>();
    syncService.getShareOrFail.mockResolvedValue({
      status: 'active',
      revision: 5,
      meta,
      entries: [
        {
          date: '2026-11-24',
          data: entryData,
          updatedAt: '2026-11-24T10:00:00.000Z',
          deviceId: 'device-1',
        },
      ],
    });
    const service = ShareReaderService.createInstance(
      ShareCipherService.createInstance(),
      ShareContextService.createInstance(),
      syncService,
    );

    const result = await service.readShareOrFail(mockShareCredentials, 3);

    expect(result.status).toBe('active');
    expect(result.revision).toBe(5);
    expect(result.metadata?.name).toBe('Laufen');
    expect(result.entries).toEqual([
      {
        state: 'YES',
        value: undefined,
        date: '2026-11-24',
        updatedAt: '2026-11-24T10:00:00.000Z',
        deviceId: 'device-1',
      },
    ]);
    expect(syncService.getShareOrFail).toHaveBeenCalledWith(
      mockShareCredentials.serverBaseUrl,
      mockShareCredentials.shareId,
      mockShareCredentials.readerToken,
      3,
    );
  });

  test('still decrypts payloads sealed with the legacy AAD', async () => {
    const { meta, entryData } = sealedSnapshot(true);
    const syncService = mock<ShareSyncService>();
    syncService.getShareOrFail.mockResolvedValue({
      status: 'active',
      revision: 2,
      meta,
      entries: [
        {
          date: '2026-11-24',
          data: entryData,
          updatedAt: '2026-11-24T10:00:00.000Z',
          deviceId: 'device-1',
        },
      ],
    });
    const service = ShareReaderService.createInstance(
      ShareCipherService.createInstance(),
      ShareContextService.createInstance(),
      syncService,
    );

    const result = await service.readShareOrFail(mockShareCredentials);

    expect(result.metadata?.name).toBe('Laufen');
    expect(result.entries[0]?.state).toBe('YES');
  });

  test('returns undefined metadata once the share has ended', async () => {
    const syncService = mock<ShareSyncService>();
    syncService.getShareOrFail.mockResolvedValue({
      status: 'ended',
      revision: 9,
      meta: undefined,
      entries: [],
    });
    const service = ShareReaderService.createInstance(
      ShareCipherService.createInstance(),
      ShareContextService.createInstance(),
      syncService,
    );

    const result = await service.readShareOrFail(mockShareCredentials);

    expect(result.status).toBe('ended');
    expect(result.metadata).toBeUndefined();
  });

  test('readShare returns undefined instead of throwing when the key is wrong', async () => {
    const { meta, entryData } = sealedSnapshot();
    const syncService = mock<ShareSyncService>();
    syncService.getShareOrFail.mockResolvedValue({
      status: 'active',
      revision: 1,
      meta,
      entries: [
        {
          date: '2026-11-24',
          data: entryData,
          updatedAt: '2026-11-24T10:00:00.000Z',
          deviceId: 'device-1',
        },
      ],
    });
    const service = ShareReaderService.createInstance(
      ShareCipherService.createInstance(),
      ShareContextService.createInstance(),
      syncService,
    );
    const wrongCredentials = { ...mockShareCredentials, key: Buffer.alloc(32, 9) };

    await expect(service.readShareOrFail(wrongCredentials)).rejects.toThrow();
    expect(await service.readShare(wrongCredentials)).toBeUndefined();
  });
});
