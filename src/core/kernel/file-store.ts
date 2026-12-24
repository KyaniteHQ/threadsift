import {
  requireFileKey,
  requireFilePrefix,
  requireListLimit,
  requireStoredKey,
} from "../contract/file-keys.ts";
import type { StoreKey, StorePrefix } from "../contract/file-keys.ts";

export interface FilePage {
  readonly keys: ReadonlyArray<string>;
  readonly cursor: string | null;
}

export interface ByteRange {
  readonly offset: number;
  readonly length: number;
}

export interface FileStore {
  readonly put: (key: string, bytes: Uint8Array) => Promise<void>;
  readonly get: (
    key: string,
    range?: Readonly<ByteRange>,
  ) => Promise<ReadableStream<Uint8Array> | null>;
  readonly delete: (keys: ReadonlyArray<string>) => Promise<void>;
  readonly list: (prefix: string, cursor: string | null, limit: number) => Promise<FilePage>;
}

interface FileBackend {
  readonly put: (key: Readonly<StoreKey>, bytes: Uint8Array) => Promise<void>;
  readonly get: (
    key: Readonly<StoreKey>,
    range?: Readonly<ByteRange>,
  ) => Promise<ReadableStream<Uint8Array> | null>;
  readonly delete: (keys: ReadonlyArray<Readonly<StoreKey>>) => Promise<void>;
  readonly list: (
    prefix: Readonly<StorePrefix>,
    cursor: string | null,
    limit: number,
  ) => Promise<FilePage>;
}

export function checkedFileStore(backend: Readonly<FileBackend>): FileStore {
  return {
    put: async (key, bytes) => {
      await backend.put(requireFileKey(key), bytes);
    },
    get: async (key, range) => {
      const stored = requireStoredKey(key);
      const body = await backend.get(stored, range);

      return body;
    },
    delete: async (keys) => {
      await backend.delete(Array.from(keys, (key) => requireStoredKey(key)));
    },
    list: async (prefix, cursor, limit) => {
      const checkedLimit = requireListLimit(limit);
      const page = await backend.list(requireFilePrefix(prefix), cursor, checkedLimit);

      return page;
    },
  };
}
