import { ShareCipherService } from '../crypto/index.js';
import {
  ShareIdentityService,
  type DevicePublicKeys,
  type PeerDevice,
  type ShareIdentity,
} from '../friend-grant/index.js';
import { ShareContextService } from '../share-context/index.js';
import { WriteContentInvalidError, WriteSignerUnverifiedError } from './write-request.errors.js';
import { WriteAckMapper, WriteRequestMapper } from './write-request.mapper.js';
import {
  writeAckSignatureMessage,
  writeSignatureMessage,
  type WriteSignatureFields,
} from './write-request.messages.js';
import type {
  OpenOwnWriteRequestInput,
  OpenWriteAckInput,
  OpenWriteRequestInput,
  SealedWriteAck,
  SealedWriteRequest,
  SealWriteAckInput,
  SealWriteRequestInput,
  VerifyWriteRequestInput,
  WriteAck,
  WriteRequest,
} from './write-request.types.js';

type MessageBuilder = (fields: WriteSignatureFields) => Buffer | undefined;

/**
 * Seals, signs, verifies and opens write requests and their acknowledgements (habits-server
 * `docs/link-less-sharing.md`, section 17). Every reader of a share has its key, so only the
 * signature of a device that chains to a pinned root says who wrote: both `open` methods check
 * that before they decrypt. Whether and how a request is applied is up to the owner's app.
 */
export class WriteRequestService {
  public static createInstance(
    cipher: ShareCipherService = ShareCipherService.createInstance(),
    contextService: ShareContextService = ShareContextService.createInstance(),
    identityService: ShareIdentityService = ShareIdentityService.createInstance(),
  ): WriteRequestService {
    return new WriteRequestService(cipher, contextService, identityService);
  }

  constructor(
    private readonly cipher: ShareCipherService,
    private readonly contextService: ShareContextService,
    private readonly identityService: ShareIdentityService,
  ) {}

  /** The sender side. `undefined` if the request breaks a rule or a key or URL is invalid. */
  public sealRequest(input: SealWriteRequestInput): SealedWriteRequest | undefined {
    try {
      return this.sealRequestOrFail(input);
    } catch {
      return undefined;
    }
  }

  /** @throws Error if the request breaks a rule or a key or URL is invalid. */
  public sealRequestOrFail(input: SealWriteRequestInput): SealedWriteRequest {
    const { requestId, shareId, keyRevision } = input.request;
    const plaintext = WriteRequestMapper.toJson(input.request);
    WriteRequestMapper.fromJsonOrFail(plaintext, input.kind);
    const payload = this.cipher.sealText(
      input.shareKey,
      plaintext,
      this.contextService.writeAad(shareId, keyRevision, requestId),
    );
    const signature = this.sign(input.sender, writeSignatureMessage, {
      serverBaseUrl: input.serverBaseUrl,
      shareId,
      keyRevision,
      signerFingerprint: this.identityService.fingerprintOf(input.sender),
      peerFingerprint: this.fingerprint(input.ownerRoot),
      requestId,
      payload,
    });
    return { requestId, keyRevision, payload, signature };
  }

  /**
   * The owner side, without the share key: whether a device that chains to the friend's pinned
   * root signed the request. A request that fails this is ignored.
   */
  public verifyRequest(input: VerifyWriteRequestInput): boolean {
    const { item } = input;
    const device = this.findVerifiedDevice(
      input.serverBaseUrl,
      input.senderRoot,
      input.senderDevices,
      item.senderIdentityId,
    );
    const ownerFingerprint = this.identityService.computeFingerprint(
      input.ownerRoot.x25519PublicKey,
      input.ownerRoot.ed25519PublicKey,
    );
    if (device === undefined || ownerFingerprint === undefined) return false;
    return this.verify(
      device,
      writeSignatureMessage,
      {
        serverBaseUrl: input.serverBaseUrl,
        shareId: item.shareId,
        keyRevision: item.keyRevision,
        signerFingerprint: device.fingerprint,
        peerFingerprint: ownerFingerprint,
        requestId: item.requestId,
        payload: item.payload,
      },
      item.signature,
    );
  }

  /** `undefined` if unverified or invalid; use {@link openRequestOrFail} to tell the two apart. */
  public openRequest(input: OpenWriteRequestInput): WriteRequest | undefined {
    try {
      return this.openRequestOrFail(input);
    } catch {
      return undefined;
    }
  }

  /**
   * @throws WriteSignerUnverifiedError ignore the request.
   * @throws WriteContentInvalidError answer it with `rejected`, reason `invalid`.
   */
  public openRequestOrFail(input: OpenWriteRequestInput): WriteRequest {
    if (!this.verifyRequest(input)) throw new WriteSignerUnverifiedError();
    const { shareId, keyRevision, requestId, payload } = input.item;
    let request: WriteRequest;
    try {
      const aad = this.contextService.writeAad(shareId, keyRevision, requestId);
      request = WriteRequestMapper.fromJsonOrFail(
        this.cipher.openTextOrFail(input.shareKey, payload, aad),
        input.kind,
      );
    } catch {
      throw new WriteContentInvalidError();
    }
    if (
      request.shareId !== shareId ||
      request.keyRevision !== keyRevision ||
      request.requestId !== requestId
    ) {
      throw new WriteContentInvalidError();
    }
    return request;
  }

  /** The sender side, for its own list. `undefined` if not signed by itself or not readable. */
  public openOwnRequest(input: OpenOwnWriteRequestInput): WriteRequest | undefined {
    try {
      return this.openOwnRequestOrFail(input);
    } catch {
      return undefined;
    }
  }

  /**
   * @throws WriteSignerUnverifiedError if the sender did not sign the item.
   * @throws WriteContentInvalidError if the payload does not open with this key.
   */
  public openOwnRequestOrFail(input: OpenOwnWriteRequestInput): WriteRequest {
    const { shareId, keyRevision, requestId, payload, signature } = input.item;
    const verified = this.verify(
      {
        x25519PublicKey: input.sender.x25519.publicKey,
        ed25519PublicKey: input.sender.ed25519.publicKey,
      },
      writeSignatureMessage,
      {
        serverBaseUrl: input.serverBaseUrl,
        shareId,
        keyRevision,
        signerFingerprint: this.identityService.fingerprintOf(input.sender),
        peerFingerprint: this.fingerprint(input.ownerRoot),
        requestId,
        payload,
      },
      signature,
    );
    if (!verified) throw new WriteSignerUnverifiedError();
    try {
      const aad = this.contextService.writeAad(shareId, keyRevision, requestId);
      return WriteRequestMapper.fromSignedJsonOrFail(
        this.cipher.openTextOrFail(input.shareKey, payload, aad),
      );
    } catch {
      throw new WriteContentInvalidError();
    }
  }

  /** The owner side. `undefined` if the acknowledgement breaks a rule or a key or URL is invalid. */
  public sealAck(input: SealWriteAckInput): SealedWriteAck | undefined {
    try {
      return this.sealAckOrFail(input);
    } catch {
      return undefined;
    }
  }

  /** @throws Error if the acknowledgement breaks a rule or a key or URL is invalid. */
  public sealAckOrFail(input: SealWriteAckInput): SealedWriteAck {
    const { shareId, keyRevision } = input;
    const { requestId } = input.ack;
    const plaintext = WriteAckMapper.toJson(input.ack);
    WriteAckMapper.fromJsonOrFail(plaintext);
    const payload = this.cipher.sealText(
      input.shareKey,
      plaintext,
      this.contextService.writeAckAad(shareId, keyRevision, requestId),
    );
    const signature = this.sign(input.owner, writeAckSignatureMessage, {
      serverBaseUrl: input.serverBaseUrl,
      shareId,
      keyRevision,
      signerFingerprint: this.identityService.fingerprintOf(input.owner),
      peerFingerprint: this.fingerprint(input.sender),
      requestId,
      payload,
    });
    return { keyRevision, payload, signature };
  }

  /** The sender side. `undefined` means: count it as no answer. */
  public openAck(input: OpenWriteAckInput): WriteAck | undefined {
    try {
      return this.openAckOrFail(input);
    } catch {
      return undefined;
    }
  }

  /**
   * Accepts an acknowledgement only if a device that chains to the owner's pinned root signed it
   * for the sender's own request. `undone` is final: once seen, the caller must never go back to
   * `applied`, because the server could present the earlier acknowledgement again.
   *
   * @throws WriteSignerUnverifiedError if the signer or the signature fails.
   * @throws WriteContentInvalidError if the payload does not open or breaks a rule.
   */
  public openAckOrFail(input: OpenWriteAckInput): WriteAck {
    const { ack, shareId, requestId } = input;
    const device = this.findVerifiedDevice(
      input.serverBaseUrl,
      input.ownerRoot,
      input.ownerDevices,
      ack.signerIdentityId,
    );
    const verified =
      device !== undefined &&
      this.verify(
        device,
        writeAckSignatureMessage,
        {
          serverBaseUrl: input.serverBaseUrl,
          shareId,
          keyRevision: ack.keyRevision,
          signerFingerprint: device.fingerprint,
          peerFingerprint: this.identityService.fingerprintOf(input.sender),
          requestId,
          payload: ack.payload,
        },
        ack.signature,
      );
    if (!verified) throw new WriteSignerUnverifiedError();
    let answer: WriteAck;
    try {
      const aad = this.contextService.writeAckAad(shareId, ack.keyRevision, requestId);
      answer = WriteAckMapper.fromJsonOrFail(
        this.cipher.openTextOrFail(input.shareKey, ack.payload, aad),
      );
    } catch {
      throw new WriteContentInvalidError();
    }
    if (answer.requestId !== requestId) throw new WriteContentInvalidError();
    return answer;
  }

  private findVerifiedDevice(
    serverBaseUrl: string,
    pinnedRoot: DevicePublicKeys,
    devices: PeerDevice[],
    identityId: string,
  ): PeerDevice | undefined {
    return this.identityService
      .verifyPeerDevices(serverBaseUrl, pinnedRoot, devices)
      .find((device) => device.identityId === identityId);
  }

  private fingerprint(keys: DevicePublicKeys): string {
    return this.identityService.computeFingerprintOrFail(
      keys.x25519PublicKey,
      keys.ed25519PublicKey,
    );
  }

  private sign(
    identity: ShareIdentity,
    build: MessageBuilder,
    fields: WriteSignatureFields,
  ): string {
    const message = build({
      ...fields,
      serverBaseUrl: this.identityService.normalizeServerBaseUrlOrFail(fields.serverBaseUrl),
    });
    if (message === undefined) throw new Error('A signed field must not contain a line break');
    return this.identityService.signWith(identity, message);
  }

  private verify(
    signer: DevicePublicKeys,
    build: MessageBuilder,
    fields: WriteSignatureFields,
    signature: string,
  ): boolean {
    const serverBaseUrl = this.identityService.normalizeServerBaseUrl(fields.serverBaseUrl);
    if (serverBaseUrl === undefined) return false;
    const message = build({ ...fields, serverBaseUrl });
    return (
      message !== undefined &&
      this.identityService.verifyWith(signer.ed25519PublicKey, message, signature)
    );
  }
}
