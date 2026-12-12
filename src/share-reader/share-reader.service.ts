import { ShareCipherService } from '../crypto/index.js';
import { HabitEntryMapper, HabitMetadataMapper } from '../habit-payload/index.js';
import { ShareContextService } from '../share-context/index.js';
import { ShareSyncService } from '../share-sync/index.js';
import type { DatedHabitEntry, ShareCredentials, SharedHabit } from './share-reader.types.js';

/**
 * The main entry point for consumers: fetches a share's current ciphertext
 * from its habits-server and decrypts it locally. The share key never
 * leaves this process. Payloads sealed with the legacy AAD of app versions
 * before the rename to Improvemess Habits are still accepted.
 */
export class ShareReaderService {
  public static createInstance(
    cryptoService: ShareCipherService = ShareCipherService.createInstance(),
    contextService: ShareContextService = ShareContextService.createInstance(),
    syncService: ShareSyncService = ShareSyncService.createInstance(),
  ): ShareReaderService {
    return new ShareReaderService(cryptoService, contextService, syncService);
  }

  constructor(
    private readonly cryptoService: ShareCipherService,
    private readonly contextService: ShareContextService,
    private readonly syncService: ShareSyncService,
  ) {}

  public async readShare(
    credentials: ShareCredentials,
    since?: number,
  ): Promise<SharedHabit | undefined> {
    try {
      return await this.readShareOrFail(credentials, since);
    } catch {
      return undefined;
    }
  }

  public async readShareOrFail(
    credentials: ShareCredentials,
    since?: number,
  ): Promise<SharedHabit> {
    const snapshot = await this.syncService.getShareOrFail(
      credentials.serverBaseUrl,
      credentials.shareId,
      credentials.readerToken,
      since,
    );

    const metadata =
      snapshot.meta === undefined
        ? undefined
        : HabitMetadataMapper.fromJsonOrFail(
            this.cryptoService.openTextWithAnyOrFail(credentials.key, snapshot.meta, [
              this.contextService.metadataAad(credentials.shareId),
              this.contextService.legacyMetadataAad(credentials.shareId),
            ]),
          );

    const entries: DatedHabitEntry[] = snapshot.entries.map((entry) => {
      const plaintext = this.cryptoService.openTextWithAnyOrFail(credentials.key, entry.data, [
        this.contextService.entryAad(credentials.shareId, entry.date),
        this.contextService.legacyEntryAad(credentials.shareId, entry.date),
      ]);
      const parsedEntry = HabitEntryMapper.fromJsonOrFail(plaintext);
      return {
        ...parsedEntry,
        date: entry.date,
        updatedAt: entry.updatedAt,
        deviceId: entry.deviceId,
      };
    });

    return {
      status: snapshot.status,
      revision: snapshot.revision,
      keyRevision: snapshot.keyRevision,
      permissions: snapshot.permissions,
      metadata,
      entries,
    };
  }
}
