const CONTEXT_PREFIX = 'improvemess-habits-share:v1';

/** The fields both signature messages are built from, `serverBaseUrl` already normalized. */
export type WriteSignatureFields = {
  serverBaseUrl: string;
  shareId: string;
  keyRevision: number;
  signerFingerprint: string;
  peerFingerprint: string;
  requestId: string;
  payload: string;
};

function message(label: string, fields: WriteSignatureFields): Buffer | undefined {
  const parts = [
    `${CONTEXT_PREFIX}:${label}`,
    fields.serverBaseUrl,
    fields.shareId,
    String(fields.keyRevision),
    fields.signerFingerprint,
    fields.peerFingerprint,
    fields.requestId,
    fields.payload,
  ];
  // A line break inside a field would shift the field boundaries of the signed message.
  if (parts.some((part) => part.includes('\n'))) return undefined;
  return Buffer.from(parts.join('\n'), 'utf8');
}

/** Signed by the sending device; the peer is the owner's person (its root). */
export function writeSignatureMessage(fields: WriteSignatureFields): Buffer | undefined {
  return message('write-sig', fields);
}

/** Signed by the owner's answering device; the peer is the device that sent the request. */
export function writeAckSignatureMessage(fields: WriteSignatureFields): Buffer | undefined {
  return message('write-ack-sig', fields);
}
