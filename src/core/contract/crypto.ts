export interface Crypto {
  readonly randomBytes: (length: number) => Uint8Array;
  readonly sha256: (value: string) => Uint8Array;
  readonly equal: (left: Uint8Array, right: Uint8Array) => boolean;
}
