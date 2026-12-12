const CONTEXT_PREFIX = 'improvemess-habits-share:v1';

/**
 * Prefix that app versions before the rename to Improvemess Habits sealed
 * with. Payloads sealed by them stay readable through the `legacy*` methods
 * until every client has moved on (see improvemess/habits-share-server#6).
 */
const LEGACY_CONTEXT_PREFIX = 'uhabits-share:v1';

/**
 * Builds the AAD (additional authenticated data) that `ShareCipherService`
 * binds a ciphertext to, matching the app's `ShareContext`: it ties a
 * payload to one share and one purpose (its metadata, or one entry's date),
 * so the server cannot move a payload to another share or date undetected.
 */
export class ShareContextService {
  public static createInstance(): ShareContextService {
    return new ShareContextService();
  }

  public metadataAad(shareId: string): Buffer {
    return Buffer.from(`${CONTEXT_PREFIX}:meta:${shareId}`, 'utf8');
  }

  public entryAad(shareId: string, date: string): Buffer {
    return Buffer.from(`${CONTEXT_PREFIX}:entry:${shareId}:${date}`, 'utf8');
  }

  /**
   * The AAD of a sealed share-key grant: it binds the grant to one share, one key revision and one
   * recipient device (its canonical 60-digit fingerprint), so an old grant cannot be replayed after
   * a rotation and the server cannot relabel it.
   */
  public grantAad(shareId: string, keyRevision: number, recipientFingerprint: string): Buffer {
    return Buffer.from(
      `${CONTEXT_PREFIX}:grant:${shareId}:${keyRevision}:${recipientFingerprint}`,
      'utf8',
    );
  }

  /** The AAD of a sealed write request. */
  public writeAad(shareId: string, keyRevision: number, requestId: string): Buffer {
    return Buffer.from(`${CONTEXT_PREFIX}:write:${shareId}:${keyRevision}:${requestId}`, 'utf8');
  }

  /** The AAD of the sealed acknowledgement of a write request. */
  public writeAckAad(shareId: string, keyRevision: number, requestId: string): Buffer {
    return Buffer.from(
      `${CONTEXT_PREFIX}:write-ack:${shareId}:${keyRevision}:${requestId}`,
      'utf8',
    );
  }

  /** @deprecated Only for payloads sealed before the rename; removed once no client seals with it. */
  public legacyMetadataAad(shareId: string): Buffer {
    return Buffer.from(`${LEGACY_CONTEXT_PREFIX}:meta:${shareId}`, 'utf8');
  }

  /** @deprecated Only for payloads sealed before the rename; removed once no client seals with it. */
  public legacyEntryAad(shareId: string, date: string): Buffer {
    return Buffer.from(`${LEGACY_CONTEXT_PREFIX}:entry:${shareId}:${date}`, 'utf8');
  }
}
