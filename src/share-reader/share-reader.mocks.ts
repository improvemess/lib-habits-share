import type { ShareCredentials } from './share-reader.types.js';

export const mockShareCredentials: ShareCredentials = {
  shareId: '9f8e7d6c-5b4a-4f3e-a2d1-c0b9a8f7e6d5',
  serverBaseUrl: 'https://example.com',
  readerToken: 'rt_test-token',
  key: Buffer.alloc(32, 1),
};
