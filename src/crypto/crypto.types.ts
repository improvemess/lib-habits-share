/**
 * A ciphertext produced by `ShareCipherService.seal`: a version prefix such
 * as `v1.` followed by base64url (nonce ‖ ciphertext ‖ tag), without padding.
 */
export type SealedPayload = string;
