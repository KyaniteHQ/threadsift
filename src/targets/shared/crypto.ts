import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

import type { Crypto } from "../../core/contract/crypto.ts";

export const nodeCrypto: Crypto = {
  randomBytes: (length) => new Uint8Array(randomBytes(length)),
  sha256: (value) => new Uint8Array(createHash("sha256").update(value).digest()),
  equal: (left, right) => left.length === right.length && timingSafeEqual(left, right),
};
