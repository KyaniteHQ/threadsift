export interface SyncCrypto {
  readonly sha256: (value: string) => Uint8Array;
  readonly equal: (left: Uint8Array, right: Uint8Array) => boolean;
}
