import type { SasExchange } from '../emoji-verification/index.js';
import type { DeviceEndorsement, PeerDevice } from '../friend-grant/index.js';
import { ShareSyncError } from './share-sync.errors.js';
import type {
  AcceptedFriendRequest,
  CreatedFriendCode,
  FriendPeerKeys,
  FriendRequest,
  FriendRequestDirection,
  FriendRequestState,
  Friendship,
  FriendshipSummary,
  IdentityChallenge,
  IdentitySession,
  InboxItem,
  RedeemedGrant,
  RegisteredIdentity,
  ResolvedFriendCode,
  SentFriendRequest,
  SentWriteRequest,
} from './share-sync.types.js';

type Raw = Record<string, unknown>;

function object(raw: unknown, what: string): Raw {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new ShareSyncError(`${what} is not an object`);
  }
  return raw as Raw;
}

function text(raw: Raw, key: string, what: string): string {
  const value = raw[key];
  if (typeof value !== 'string') throw new ShareSyncError(`${what} is missing "${key}"`);
  return value;
}

function optionalText(raw: Raw, key: string, what: string): string | undefined {
  const value = raw[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') throw new ShareSyncError(`${what} has an invalid "${key}"`);
  return value;
}

function integer(raw: Raw, key: string, what: string): number {
  const value = raw[key];
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new ShareSyncError(`${what} is missing "${key}"`);
  }
  return value;
}

function oneOf<T extends string>(raw: Raw, key: string, allowed: readonly T[], what: string): T {
  const value = text(raw, key, what);
  const match = allowed.find((candidate) => candidate === value);
  if (match === undefined) throw new ShareSyncError(`${what} has an unknown "${key}"`);
  return match;
}

function list(raw: unknown, key: string, what: string): unknown[] {
  const value = object(raw, what)[key];
  if (!Array.isArray(value)) throw new ShareSyncError(`${what} is missing "${key}"`);
  return value as unknown[];
}

const REQUEST_STATES: readonly FriendRequestState[] = [
  'pending',
  'accepted',
  'declined',
  'cancelled',
  'expired',
];
const DIRECTIONS: readonly FriendRequestDirection[] = ['incoming', 'outgoing'];
const FRIENDSHIP_STATES = ['active', 'ended'] as const;

function peerKeys(raw: unknown, what: string): FriendPeerKeys {
  const peer = object(raw, what);
  return {
    identityId: text(peer, 'identityId', what),
    x25519PublicKey: text(peer, 'x25519PublicKey', what),
    ed25519PublicKey: text(peer, 'ed25519PublicKey', what),
    fingerprint: text(peer, 'fingerprint', what),
    displayName: optionalText(peer, 'displayName', what),
  };
}

function sasExchange(raw: unknown, what: string): SasExchange | undefined {
  if (raw === null || raw === undefined) return undefined;
  const value = object(raw, `${what} sas`);
  return {
    commitment: text(value, 'commitment', `${what} sas`),
    requesterNonce: optionalText(value, 'requesterNonce', `${what} sas`),
    issuerNonce: optionalText(value, 'issuerNonce', `${what} sas`),
  };
}

function endorsement(raw: unknown, what: string): DeviceEndorsement | null {
  if (raw === null || raw === undefined) return null;
  const value = object(raw, what);
  return {
    endorserIdentityId: text(value, 'endorserIdentityId', what),
    signature: text(value, 'signature', what),
  };
}

function device(raw: unknown): PeerDevice {
  const what = 'Friendship device';
  const value = object(raw, what);
  return {
    identityId: text(value, 'identityId', what),
    x25519PublicKey: text(value, 'x25519PublicKey', what),
    ed25519PublicKey: text(value, 'ed25519PublicKey', what),
    fingerprint: text(value, 'fingerprint', what),
    endorsement: endorsement(value.endorsement, what),
    state: oneOf(value, 'state', ['active', 'expired'], what),
  };
}

function writeAnswer(raw: unknown): SentWriteRequest['ack'] {
  if (raw === null) return null;
  const what = 'Write request ack';
  const value = object(raw, what);
  return {
    keyRevision: integer(value, 'keyRevision', what),
    signerIdentityId: text(value, 'signerIdentityId', what),
    payload: text(value, 'payload', what),
    signature: text(value, 'signature', what),
    ackedAt: text(value, 'ackedAt', what),
  };
}

/** Validates and maps the JSON bodies of the friends API (identities, friendships, inbox, write requests) to domain types. */
export class FriendApiMapper {
  public static registeredIdentity(raw: unknown): RegisteredIdentity {
    const what = 'Identity response';
    const body = object(raw, what);
    return {
      identityId: text(body, 'identityId', what),
      personId: text(body, 'personId', what),
      fingerprint: text(body, 'fingerprint', what),
      ownerId: optionalText(body, 'ownerId', what),
      createdAt: text(body, 'createdAt', what),
    };
  }

  public static challenge(raw: unknown): IdentityChallenge {
    const what = 'Challenge response';
    const body = object(raw, what);
    return {
      challengeId: text(body, 'challengeId', what),
      nonce: text(body, 'nonce', what),
      expiresAt: text(body, 'expiresAt', what),
    };
  }

  public static session(raw: unknown): IdentitySession {
    const what = 'Session response';
    const body = object(raw, what);
    return {
      sessionToken: text(body, 'sessionToken', what),
      expiresAt: text(body, 'expiresAt', what),
    };
  }

  public static createdFriendCode(raw: unknown): CreatedFriendCode {
    const what = 'Friend code response';
    const body = object(raw, what);
    return {
      codeId: text(body, 'codeId', what),
      code: text(body, 'code', what),
      url: text(body, 'url', what),
      fingerprint: text(body, 'fingerprint', what),
      expiresAt: text(body, 'expiresAt', what),
      sasCommitment: optionalText(body, 'sasCommitment', what),
    };
  }

  public static resolvedFriendCode(raw: unknown): ResolvedFriendCode {
    const what = 'Friend code lookup response';
    const body = object(raw, what);
    return {
      issuer: peerKeys(body.issuer, `${what} issuer`),
      expiresAt: text(body, 'expiresAt', what),
      sasCommitment: optionalText(body, 'sasCommitment', what),
    };
  }

  public static sentFriendRequest(raw: unknown): SentFriendRequest {
    const what = 'Friend request response';
    const body = object(raw, what);
    return {
      requestId: text(body, 'requestId', what),
      state: oneOf(body, 'state', REQUEST_STATES, what),
      issuer: peerKeys(body.issuer, `${what} issuer`),
      expiresAt: text(body, 'expiresAt', what),
      sas: sasExchange(body.sas, what),
    };
  }

  public static friendRequests(raw: unknown): FriendRequest[] {
    const what = 'Friend request';
    return list(raw, 'requests', 'Friend requests response').map((item) => {
      const request = object(item, what);
      return {
        requestId: text(request, 'requestId', what),
        direction: oneOf(request, 'direction', DIRECTIONS, what),
        state: oneOf(request, 'state', REQUEST_STATES, what),
        peer: peerKeys(request.peer, `${what} peer`),
        createdAt: text(request, 'createdAt', what),
        expiresAt: text(request, 'expiresAt', what),
        sas: sasExchange(request.sas, what),
      };
    });
  }

  public static acceptedFriendRequest(raw: unknown): AcceptedFriendRequest {
    const what = 'Accept response';
    const body = object(raw, what);
    return {
      friendshipId: text(body, 'friendshipId', what),
      peer: peerKeys(body.peer, `${what} peer`),
    };
  }

  public static friendshipSummaries(raw: unknown): FriendshipSummary[] {
    const what = 'Friendship';
    return list(raw, 'friendships', 'Friendships response').map((item) => {
      const friendship = object(item, what);
      const peer = object(friendship.peer, `${what} peer`);
      const reason = optionalText(friendship, 'endedReason', what);
      return {
        friendshipId: text(friendship, 'friendshipId', what),
        state: oneOf(friendship, 'state', FRIENDSHIP_STATES, what),
        endedReason: reason === 'removed' || reason === 'identity_expired' ? reason : undefined,
        peer: {
          personId: text(peer, 'personId', what),
          displayName: optionalText(peer, 'displayName', what),
          fingerprint: text(peer, 'fingerprint', what),
        },
        createdAt: text(friendship, 'createdAt', what),
        endedAt: optionalText(friendship, 'endedAt', what),
      };
    });
  }

  public static friendship(raw: unknown): Friendship {
    const what = 'Friendship response';
    const body = object(raw, what);
    const peer = object(body.peer, `${what} peer`);
    return {
      friendshipId: text(body, 'friendshipId', what),
      state: oneOf(body, 'state', FRIENDSHIP_STATES, what),
      peer: {
        personId: text(peer, 'personId', what),
        displayName: optionalText(peer, 'displayName', what),
        devices: list(peer, 'devices', `${what} peer`).map(device),
      },
    };
  }

  public static sentWriteRequest(raw: unknown): SentWriteRequest {
    const what = 'Write request';
    const body = object(raw, what);
    return {
      writeRequestId: text(body, 'writeRequestId', what),
      requestId: text(body, 'requestId', what),
      shareId: text(body, 'shareId', what),
      keyRevision: integer(body, 'keyRevision', what),
      payload: text(body, 'payload', what),
      signature: text(body, 'signature', what),
      createdAt: text(body, 'createdAt', what),
      ack: writeAnswer(body.ack),
    };
  }

  public static sentWriteRequests(raw: unknown): SentWriteRequest[] {
    return list(raw, 'writeRequests', 'Write requests response').map((item) =>
      FriendApiMapper.sentWriteRequest(item),
    );
  }

  public static serverFeatures(raw: unknown): string[] {
    const { features } = object(raw, 'Discovery response');
    // Servers before the friends features answer without the field.
    if (!Array.isArray(features)) return [];
    return (features as unknown[]).filter((feature) => typeof feature === 'string');
  }

  public static inbox(raw: unknown): InboxItem[] {
    const what = 'Inbox item';
    return list(raw, 'items', 'Inbox response').map((entry) => {
      const item = object(entry, what);
      return {
        grantId: text(item, 'grantId', what),
        friendshipId: text(item, 'friendshipId', what),
        shareId: text(item, 'shareId', what),
        keyRevision: integer(item, 'keyRevision', what),
        grant: text(item, 'grant', what),
        senderIdentityId: text(item, 'senderIdentityId', what),
        senderSignature: text(item, 'senderSignature', what),
        createdAt: text(item, 'createdAt', what),
        expiresAt: text(item, 'expiresAt', what),
      };
    });
  }

  public static redeemedGrant(raw: unknown): RedeemedGrant {
    const what = 'Grant redemption response';
    const body = object(raw, what);
    return {
      shareId: text(body, 'shareId', what),
      readerId: text(body, 'readerId', what),
      readerToken: text(body, 'readerToken', what),
      keyRevision: integer(body, 'keyRevision', what),
    };
  }
}
