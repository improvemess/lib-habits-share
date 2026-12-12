import { beforeAll, describe, expect, test } from 'vitest';
import { ShareCipherService } from '../crypto/index.js';
import {
  ShareIdentityService,
  type PeerDevice,
  type ShareIdentity,
} from '../friend-grant/index.js';
import type { HabitKind } from '../habit-payload/index.js';
import { ShareContextService } from '../share-context/index.js';
import {
  loadLinkLessVectors,
  type LinkLessVectors,
} from '../test-vectors/link-less-sharing.mocks.js';
import { WriteContentInvalidError, WriteSignerUnverifiedError } from './write-request.errors.js';
import { writeAckSignatureMessage, writeSignatureMessage } from './write-request.messages.js';
import { WriteRequestService } from './write-request.service.js';
import type {
  OpenWriteAckInput,
  OpenWriteRequestInput,
  SealWriteRequestInput,
  WriteAck,
  WriteRequest,
} from './write-request.types.js';

const identities = ShareIdentityService.createInstance();
const context = ShareContextService.createInstance();
const cipher = ShareCipherService.createInstance();
const service = WriteRequestService.createInstance();

let vectors: LinkLessVectors;
let owner: ShareIdentity;
let ownerDevice2: ShareIdentity;
let sender: ShareIdentity;
let shareKey: Buffer;

beforeAll(() => {
  vectors = loadLinkLessVectors();
  const restore = (name: 'sharer' | 'recipient' | 'recipientDevice2'): ShareIdentity =>
    identities.restoreIdentityOrFail(
      vectors.keys[name].x25519.privateKey,
      vectors.keys[name].ed25519.privateKey,
    );
  owner = restore('sharer');
  sender = restore('recipient');
  ownerDevice2 = restore('recipientDevice2');
  shareKey = Buffer.from(vectors.writeRequest.shareKeyHex, 'hex');
});

function rootOf(identity: ShareIdentity): { x25519PublicKey: Buffer; ed25519PublicKey: Buffer } {
  return {
    x25519PublicKey: identity.x25519.publicKey,
    ed25519PublicKey: identity.ed25519.publicKey,
  };
}

function device(
  identityId: string,
  identity: ShareIdentity,
  endorsement: PeerDevice['endorsement'] = null,
): PeerDevice {
  return {
    identityId,
    x25519PublicKey: identity.x25519.publicKey.toString('base64url'),
    ed25519PublicKey: identity.ed25519.publicKey.toString('base64url'),
    fingerprint: identities.fingerprintOf(identity),
    endorsement,
    state: 'active',
  };
}

function vectorRequest(): WriteRequest {
  const { v: _v, ...request } = JSON.parse(vectors.writeRequest.plaintext) as WriteRequest & {
    v: number;
  };
  return request;
}

function vectorAck(): WriteAck {
  const { v: _v, ...ack } = JSON.parse(vectors.writeAck.plaintext) as WriteAck & { v: number };
  return ack;
}

function sealInput(
  overrides: Partial<WriteRequest> = {},
  kind: HabitKind = 'MEASURABLE',
): SealWriteRequestInput {
  return {
    serverBaseUrl: vectors.writeRequest.server,
    shareKey,
    sender,
    ownerRoot: rootOf(owner),
    kind,
    request: { ...vectorRequest(), ...overrides },
  };
}

function openInput(overrides: Partial<OpenWriteRequestInput> = {}): OpenWriteRequestInput {
  const { server, shareId, keyRevision, requestId, payload, signature } = vectors.writeRequest;
  return {
    serverBaseUrl: server,
    shareKey,
    kind: 'MEASURABLE',
    item: { shareId, senderIdentityId: 'sender', keyRevision, requestId, payload, signature },
    senderRoot: rootOf(sender),
    senderDevices: [device('sender', sender)],
    ownerRoot: rootOf(owner),
    ...overrides,
  };
}

function ackInput(overrides: Partial<OpenWriteAckInput> = {}): OpenWriteAckInput {
  const { server, shareId, keyRevision, requestId, payload, signature } = vectors.writeAck;
  return {
    serverBaseUrl: server,
    shareKey,
    shareId,
    requestId,
    sender,
    ownerRoot: rootOf(owner),
    ownerDevices: [device('owner', owner)],
    ack: { signerIdentityId: 'owner', keyRevision, payload, signature },
    ...overrides,
  };
}

function vectorService(nonceHex: string): WriteRequestService {
  return WriteRequestService.createInstance(
    ShareCipherService.createInstance(() => Buffer.from(nonceHex, 'hex')),
  );
}

/** A request whose signature verifies, over whatever payload is given. */
function signedItem(payload: string): OpenWriteRequestInput['item'] {
  const { server, shareId, keyRevision, requestId } = vectors.writeRequest;
  const message = writeSignatureMessage({
    serverBaseUrl: server,
    shareId,
    keyRevision,
    signerFingerprint: identities.fingerprintOf(sender),
    peerFingerprint: identities.fingerprintOf(owner),
    requestId,
    payload,
  }) as Buffer;
  return {
    shareId,
    senderIdentityId: 'sender',
    keyRevision,
    requestId,
    payload,
    signature: identities.signWith(sender, message),
  };
}

function sealPlaintext(plaintext: string): string {
  const { shareId, keyRevision, requestId } = vectors.writeRequest;
  return cipher.sealText(shareKey, plaintext, context.writeAad(shareId, keyRevision, requestId));
}

describe.each(['writeRequest', 'writeAck'] as const)('spec vector %s', (name) => {
  test('builds the AAD and the signed message of the vector', () => {
    const vector = vectors[name];
    const [aad, build] =
      name === 'writeRequest'
        ? [context.writeAad.bind(context), writeSignatureMessage]
        : [context.writeAckAad.bind(context), writeAckSignatureMessage];

    const message = build({ ...vector, serverBaseUrl: vector.server });

    expect(aad(vector.shareId, vector.keyRevision, vector.requestId).toString()).toBe(vector.aad);
    expect(message?.toString()).toBe(vector.message);
  });

  test('does not verify any negative signature case', () => {
    const vector = vectors[name];

    const verified = vector.negativeSignature.filter((negative) =>
      identities.verifyWith(
        vector.signerEd25519PublicKey,
        Buffer.from(negative.message),
        negative.signature,
      ),
    );

    expect(vector.negativeSignature.length).toBeGreaterThan(0);
    expect(verified).toEqual([]);
  });

  test('does not open any negative case', () => {
    const vector = vectors[name];

    const opened = vector.negativeOpen.filter(
      (negative) =>
        cipher.open(
          Buffer.from(negative.shareKeyHex, 'hex'),
          negative.payload,
          Buffer.from(negative.aad),
        ) !== undefined,
    );

    expect(vector.negativeOpen.length).toBeGreaterThan(0);
    expect(opened).toEqual([]);
  });
});

describe('sealRequest', () => {
  test('produces the payload and signature of the spec vector', () => {
    const sealed = vectorService(vectors.writeRequest.nonceHex).sealRequestOrFail(sealInput());

    expect(sealed).toEqual({
      requestId: vectors.writeRequest.requestId,
      keyRevision: vectors.writeRequest.keyRevision,
      payload: vectors.writeRequest.payload,
      signature: vectors.writeRequest.signature,
    });
  });

  test.each<[string, Partial<WriteRequest>, HabitKind]>([
    [
      'an uppercase request id',
      { requestId: '3F2A9C1E-7B4D-4E8A-9C2F-5A6B7C8D9E0F' },
      'MEASURABLE',
    ],
    ['a day that does not exist', { date: '2026-02-30' }, 'MEASURABLE'],
    ['an unparsable day', { date: '2026-13-01' }, 'MEASURABLE'],
    ['add on a yes/no habit', {}, 'YES_NO'],
    ['add on a duration', {}, 'DURATION'],
    ['add of zero', { value: 0 }, 'MEASURABLE'],
    ['a value above the maximum', { value: 1_000_001 }, 'MEASURABLE'],
    ['a missing value', { value: undefined }, 'MEASURABLE'],
    ['a value with YES', { op: 'set', state: 'YES' }, 'YES_NO'],
    ['SKIP', { op: 'set', state: 'SKIP' as 'YES', value: undefined }, 'YES_NO'],
    ['a fractional time of day value', { op: 'set', timeOfDay: undefined }, 'TIME_OF_DAY'],
    ['timeOfDay for a time of day habit', { op: 'set', value: 60 }, 'TIME_OF_DAY'],
    ['timeOfDay with NO', { op: 'set', state: 'NO', value: undefined }, 'YES_NO'],
    ['timeOfDay out of range', { timeOfDay: 1440 }, 'MEASURABLE'],
    ['a timestamp without offset', { createdAt: '2026-12-12T07:20:00' }, 'MEASURABLE'],
    ['expiry before creation', { expiresAt: '2026-12-12T07:20:00.000Z' }, 'MEASURABLE'],
    ['a lifetime over 7 days', { expiresAt: '2026-12-19T07:20:00.001Z' }, 'MEASURABLE'],
  ])('refuses %s', (_case, overrides, kind) => {
    expect(service.sealRequest(sealInput(overrides, kind))).toBeUndefined();
  });

  test('refuses a share id with a line break and a bad server URL', () => {
    expect(() => service.sealRequestOrFail(sealInput({ shareId: 'a\nb' }))).toThrow(/line break/);
    expect(service.sealRequest({ ...sealInput(), serverBaseUrl: 'ftp://x' })).toBeUndefined();
  });
});

describe('openRequest', () => {
  test('opens the request of the spec vector', () => {
    expect(service.openRequestOrFail(openInput())).toEqual(vectorRequest());
  });

  test('accepts a request of an endorsed second device of the friend', () => {
    const endorsement = {
      endorserIdentityId: 'owner',
      signature: identities.signEndorsementOrFail(
        owner,
        vectors.writeRequest.server,
        identities.fingerprintOf(ownerDevice2),
      ),
    };
    const sealed = service.sealRequestOrFail({ ...sealInput(), sender: ownerDevice2 });
    const item = { ...openInput().item, ...sealed, senderIdentityId: 'd2' };

    const request = service.openRequest(
      openInput({
        item,
        senderRoot: rootOf(owner),
        senderDevices: [device('owner', owner), device('d2', ownerDevice2, endorsement)],
      }),
    );

    expect(request).toEqual(vectorRequest());
  });

  test.each<[string, () => Partial<OpenWriteRequestInput>]>([
    ['another server', () => ({ serverBaseUrl: 'https://other.example.org' })],
    ['an invalid server URL', () => ({ serverBaseUrl: 'nonsense' })],
    ['another share', () => ({ item: { ...openInput().item, shareId: 'other' } })],
    ['another revision', () => ({ item: { ...openInput().item, keyRevision: 3 } })],
    ['another request id', () => ({ item: { ...openInput().item, requestId: 'other' } })],
    ['another owner', () => ({ ownerRoot: rootOf(ownerDevice2) })],
    ['another pinned root', () => ({ senderRoot: rootOf(ownerDevice2) })],
    [
      'a device without endorsement',
      () => ({
        item: { ...openInput().item, senderIdentityId: 'd2' },
        senderDevices: [device('sender', sender), device('d2', ownerDevice2)],
      }),
    ],
  ])('ignores a request for %s', (_case, overrides) => {
    const input = openInput(overrides());

    expect(service.openRequest(input)).toBeUndefined();
    expect(() => service.openRequestOrFail(input)).toThrow(WriteSignerUnverifiedError);
  });

  test.each<[string, () => string]>([
    ['another share key', () => 'v1.' + 'A'.repeat(60)],
    ['another version', () => sealPlaintext('{"v":2}')],
    ['no JSON object', () => sealPlaintext('null')],
    [
      'another inner request id',
      () =>
        sealPlaintext(
          vectors.writeRequest.plaintext.replace(
            vectors.writeRequest.requestId,
            '11111111-1111-4111-8111-111111111111',
          ),
        ),
    ],
  ])('reports a signed request with %s as invalid', (_case, payload) => {
    const input = openInput({ item: signedItem(payload()) });

    expect(() => service.openRequestOrFail(input)).toThrow(WriteContentInvalidError);
  });

  test('reports a request that breaks the rules of the habit kind as invalid', () => {
    expect(() => service.openRequestOrFail(openInput({ kind: 'YES_NO' }))).toThrow(
      WriteContentInvalidError,
    );
  });
});

describe('sealAck', () => {
  test('produces the payload and signature of the spec vector', () => {
    const sealed = vectorService(vectors.writeAck.nonceHex).sealAckOrFail({
      serverBaseUrl: vectors.writeAck.server,
      shareKey,
      shareId: vectors.writeAck.shareId,
      keyRevision: vectors.writeAck.keyRevision,
      owner,
      sender: rootOf(sender),
      ack: vectorAck(),
    });

    expect(sealed).toEqual({
      keyRevision: vectors.writeAck.keyRevision,
      payload: vectors.writeAck.payload,
      signature: vectors.writeAck.signature,
    });
  });

  test.each<[string, Partial<WriteAck>]>([
    ['rejected without reason', { status: 'rejected', appliedValue: undefined }],
    ['a reason without rejected', { reason: 'date' }],
    ['appliedValue without applied', { status: 'conflict' }],
    ['an unknown status', { status: 'maybe' as 'applied' }],
  ])('refuses %s', (_case, overrides) => {
    const sealed = service.sealAck({
      serverBaseUrl: vectors.writeAck.server,
      shareKey,
      shareId: vectors.writeAck.shareId,
      keyRevision: vectors.writeAck.keyRevision,
      owner,
      sender: rootOf(sender),
      ack: { ...vectorAck(), ...overrides },
    });

    expect(sealed).toBeUndefined();
  });
});

describe('openAck', () => {
  test('opens the acknowledgement of the spec vector', () => {
    expect(service.openAckOrFail(ackInput())).toEqual(vectorAck());
  });

  test('accepts an answer of an endorsed device with a newer key revision', () => {
    const newKey = Buffer.alloc(32, 7);
    const ack: WriteAck = {
      requestId: vectors.writeAck.requestId,
      status: 'rejected',
      reason: 'key_rotated',
    };
    const sealed = service.sealAckOrFail({
      serverBaseUrl: vectors.writeAck.server,
      shareKey: newKey,
      shareId: vectors.writeAck.shareId,
      keyRevision: 3,
      owner: ownerDevice2,
      sender: rootOf(sender),
      ack,
    });
    const endorsement = {
      endorserIdentityId: 'owner',
      signature: identities.signEndorsementOrFail(
        owner,
        vectors.writeAck.server,
        identities.fingerprintOf(ownerDevice2),
      ),
    };

    const opened = service.openAck(
      ackInput({
        shareKey: newKey,
        ownerDevices: [device('owner', owner), device('d2', ownerDevice2, endorsement)],
        ack: { ...sealed, signerIdentityId: 'd2' },
      }),
    );

    expect(opened).toEqual(ack);
  });

  test.each<[string, () => Partial<OpenWriteAckInput>]>([
    ['another server', () => ({ serverBaseUrl: 'https://other.example.org' })],
    ['another share', () => ({ shareId: 'other' })],
    ['another request', () => ({ requestId: 'other' })],
    ['another sending device', () => ({ sender: ownerDevice2 })],
    ['another pinned root', () => ({ ownerRoot: rootOf(ownerDevice2) })],
    ['another revision', () => ({ ack: { ...ackInput().ack, keyRevision: 3 } })],
    ['an unknown signer', () => ({ ack: { ...ackInput().ack, signerIdentityId: 'x' } })],
    [
      'a signer that does not chain to the root',
      () => ({
        ownerDevices: [device('owner', owner), device('d2', ownerDevice2)],
        ack: { ...ackInput().ack, signerIdentityId: 'd2' },
      }),
    ],
    [
      'a reader of the share signing with its own key',
      () => ({
        ownerDevices: [device('owner', sender)],
      }),
    ],
  ])('does not accept an answer for %s', (_case, overrides) => {
    const input = ackInput(overrides());

    expect(service.openAck(input)).toBeUndefined();
    expect(() => service.openAckOrFail(input)).toThrow(WriteSignerUnverifiedError);
  });

  test('rejects a verified answer that does not open with the given key', () => {
    expect(() => service.openAckOrFail(ackInput({ shareKey: Buffer.alloc(32) }))).toThrow(
      WriteContentInvalidError,
    );
  });

  test('rejects a verified answer whose inner request id differs', () => {
    const { server, shareId, keyRevision, requestId } = vectors.writeAck;
    const payload = cipher.sealText(
      shareKey,
      '{"v":1,"requestId":"other","status":"applied"}',
      context.writeAckAad(shareId, keyRevision, requestId),
    );
    const message = writeAckSignatureMessage({
      serverBaseUrl: server,
      shareId,
      keyRevision,
      signerFingerprint: identities.fingerprintOf(owner),
      peerFingerprint: identities.fingerprintOf(sender),
      requestId,
      payload,
    }) as Buffer;
    const signature = identities.signWith(owner, message);

    const input = ackInput({
      ack: { signerIdentityId: 'owner', keyRevision, payload, signature },
    });

    expect(() => service.openAckOrFail(input)).toThrow(WriteContentInvalidError);
  });
});
