export type ReaderCredentials = {
  shareId: string;
  readerToken: string;
};

export type ShareStatus = 'active' | 'inactive' | 'ended';

export type ShareEntrySnapshot = {
  date: string;
  data: string;
  updatedAt: string;
  deviceId: string;
};

/** The raw (still encrypted) response of `GET /api/v1/shares/{id}`. */
export type ShareSnapshot = {
  status: ShareStatus;
  meta: string | undefined;
  revision: number;
  entries: ShareEntrySnapshot[];
};

/** The parts of an invite link (`https://<server>/invite/<code>#k=<key>&v=1`). */
export type InviteLink = {
  serverBaseUrl: string;
  code: string;
  /** The share key from the URL fragment. Treat it as a secret. */
  key: string;
  version: number;
};
