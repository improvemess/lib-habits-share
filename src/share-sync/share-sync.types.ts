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
