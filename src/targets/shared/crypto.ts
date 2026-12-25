import { createHash, timingSafeEqual } from "node:crypto";

import type { SyncCrypto } from "../../core/contract/sync-crypto.ts";

export const nodeCrypto: SyncCrypto = {
  sha256: (value) => new Uint8Array(createHash("sha256").update(value).digest()),
  equal: (left, right) => left.length === right.length && timingSafeEqual(left, right),
};
