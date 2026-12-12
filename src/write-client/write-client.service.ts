import { ShareIdentityService, type PeerDevice } from '../friend-grant/index.js';
import {
  ShareSyncService,
  UnsupportedServerError,
  type SentWriteRequest,
} from '../share-sync/index.js';
import {
  WriteContentInvalidError,
  WriteRequestMapper,
  WriteRequestService,
  type WriteRequest,
} from '../write-request/index.js';
import { OwnerKeyChangedError } from './write-client.errors.js';
import type {
  ListWritesInput,
  SubmitWriteInput,
  SubmittedWrite,
  WriteTarget,
} from './write-client.types.js';

const WRITES_FEATURE = 'writes-v1';
const LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * The sender side of write requests: submits them and reports their status, counting only
 * answers of the pinned owner. Stores nothing.
 */
export class WriteClientService {
  public static createInstance(
    syncService: ShareSyncService = ShareSyncService.createInstance(),
    writeService: WriteRequestService = WriteRequestService.createInstance(),
    identityService: ShareIdentityService = ShareIdentityService.createInstance(),
    now: () => Date = (): Date => new Date(),
  ): WriteClientService {
    return new WriteClientService(syncService, writeService, identityService, now);
  }

  constructor(
    private readonly syncService: ShareSyncService,
    private readonly writeService: WriteRequestService,
    private readonly identityService: ShareIdentityService,
    private readonly now: () => Date,
  ) {}

  public async submit(input: SubmitWriteInput): Promise<SubmittedWrite | undefined> {
    try {
      return await this.submitOrFail(input);
    } catch {
      return undefined;
    }
  }

  /**
   * Seals, signs and submits a write. The result is normally `pending`: the owner's device applies
   * it later. Repeating the call with the same `requestId` is safe and returns the stored request
   * with its current status, even if the other fields differ.
   *
   * @throws WriteContentInvalidError if the fields do not fit the kind of the habit.
   * @throws UnsupportedServerError if the server does not relay write requests.
   * @throws OwnerKeyChangedError if the friend's keys do not match the pinned root.
   * @throws WriteSubmitError if the server refuses the request.
   */
  public async submitOrFail(input: SubmitWriteInput): Promise<SubmittedWrite> {
    const request = this.buildRequestOrFail(input);
    const ownerDevices = await this.ownerDevicesOrFail(input);
    const sealed = this.writeService.sealRequestOrFail({
      serverBaseUrl: input.serverBaseUrl,
      shareKey: input.shareKey,
      sender: input.identity,
      ownerRoot: input.ownerRoot,
      kind: input.kind,
      request,
    });
    const stored = await this.syncService.submitWriteRequestOrFail(
      input.serverBaseUrl,
      input.sessionToken,
      input.shareId,
      sealed,
    );
    return this.toSubmittedWrite(input, ownerDevices, stored);
  }

  public async list(input: ListWritesInput): Promise<SubmittedWrite[] | undefined> {
    try {
      return await this.listOrFail(input);
    } catch {
      return undefined;
    }
  }

  /**
   * The own requests of the share, oldest first. A request that was never answered and is gone
   * from the list was not applied as far as the sender knows.
   *
   * @throws UnsupportedServerError if the server does not relay write requests.
   * @throws OwnerKeyChangedError if the friend's keys do not match the pinned root.
   */
  public async listOrFail(input: ListWritesInput): Promise<SubmittedWrite[]> {
    const ownerDevices = await this.ownerDevicesOrFail(input);
    const stored = await this.syncService.listWriteRequestsOrFail(
      input.serverBaseUrl,
      input.sessionToken,
      input.shareId,
    );
    const undone = new Set(input.undoneRequestIds);
    return stored.map((item) => {
      const write = this.toSubmittedWrite(input, ownerDevices, item);
      return undone.has(write.requestId)
        ? { ...write, status: 'undone', reason: undefined, appliedValue: undefined }
        : write;
    });
  }

  private buildRequestOrFail(input: SubmitWriteInput): WriteRequest {
    const createdAt = this.now();
    const request: WriteRequest = {
      requestId: input.requestId,
      shareId: input.shareId,
      keyRevision: input.keyRevision,
      date: input.date,
      op: input.op,
      state: input.state,
      value: input.value,
      timeOfDay: input.timeOfDay,
      createdAt: createdAt.toISOString(),
      expiresAt: new Date(createdAt.getTime() + LIFETIME_MS).toISOString(),
    };
    try {
      WriteRequestMapper.fromJsonOrFail(WriteRequestMapper.toJson(request), input.kind);
    } catch {
      throw new WriteContentInvalidError();
    }
    return request;
  }

  private async ownerDevicesOrFail(target: WriteTarget): Promise<PeerDevice[]> {
    const features = await this.syncService.getServerFeaturesOrFail(target.serverBaseUrl);
    if (!features.includes(WRITES_FEATURE)) throw new UnsupportedServerError(WRITES_FEATURE);
    const { peer } = await this.syncService.getFriendshipOrFail(
      target.serverBaseUrl,
      target.sessionToken,
      target.friendshipId,
    );
    const verified = this.identityService.verifyPeerDevices(
      target.serverBaseUrl,
      target.ownerRoot,
      peer.devices,
    );
    if (verified.length === 0) throw new OwnerKeyChangedError();
    return peer.devices;
  }

  private toSubmittedWrite(
    target: WriteTarget,
    ownerDevices: PeerDevice[],
    item: SentWriteRequest,
  ): SubmittedWrite {
    const { serverBaseUrl, shareId, shareKey, ownerRoot, identity } = target;
    const answer =
      item.ack === null
        ? undefined
        : this.writeService.openAck({
            serverBaseUrl,
            shareKey,
            shareId,
            requestId: item.requestId,
            sender: identity,
            ownerRoot,
            ownerDevices,
            ack: item.ack,
          });
    return {
      requestId: item.requestId,
      writeRequestId: item.writeRequestId,
      createdAt: item.createdAt,
      status: answer?.status ?? 'pending',
      reason: answer?.reason,
      appliedValue: answer?.appliedValue,
      answeredAt: answer === undefined ? undefined : item.ack?.ackedAt,
      unverifiedAnswer: item.ack !== null && answer === undefined,
      request: this.writeService.openOwnRequest({
        serverBaseUrl,
        shareKey,
        sender: identity,
        ownerRoot,
        item: { ...item, shareId },
      }),
    };
  }
}
