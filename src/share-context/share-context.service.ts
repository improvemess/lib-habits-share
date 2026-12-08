const CONTEXT_PREFIX = 'uhabits-share:v1';

/**
 * Builds the AAD (additional authenticated data) that `ShareCipherService`
 * binds a ciphertext to, matching uhabits-core's `ShareContext`: it ties a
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
}
