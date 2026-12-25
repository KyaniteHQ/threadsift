import { VAULT_FILE_BYTES } from "../../../core/contract/vault-contract.ts";
import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import { startedAhead } from "../../../core/kernel/in-order.ts";
import type { VaultFile } from "../../../core/kernel/vault-target.ts";
import { vaultContent } from "./vault-content.ts";

const READ_AT_ONCE = 6;

type StoredFile = Readonly<Extract<VaultFile, { kind: "binary" }>>;

type ReadableFile = Readonly<Exclude<VaultFile, { kind: "delete" }>>;

interface OwnedFile {
  readonly itemId: number;
  readonly file: StoredFile;
}

interface Started extends OwnedFile {
  readonly bytes: Promise<Uint8Array>;
  readonly cancel: () => void;
}

export interface ReadAhead {
  readonly contentOf: (file: ReadableFile, held: number) => Promise<Uint8Array>;
  readonly passed: (itemId: number) => void;
  readonly stop: () => void;
}

function nameOf({ path, location, size }: StoredFile): string {
  return JSON.stringify([path, location, size]);
}

export function readingAhead(
  { ports, signal }: Readonly<{ ports: JobPorts; signal: AbortSignal }>,
  files: ReadonlyArray<OwnedFile>,
): ReadAhead {
  const stopping = new AbortController();
  const either = AbortSignal.any([signal, stopping.signal]);
  const started = new Map<string, Started>();
  let waiting = files;
  let reading = 0;
  let ahead = 0;
  let held = 0;

  const start = (next: OwnedFile): void => {
    const unwanted = new AbortController();
    const bytes = startedAhead(
      vaultContent({
        ports,
        file: next.file,
        signal: AbortSignal.any([either, unwanted.signal]),
      }),
    );
    const settled = (): void => {
      reading -= 1;
      startMore();
    };

    reading += 1;
    ahead += next.file.size;
    started.set(nameOf(next.file), {
      ...next,
      bytes,
      cancel: () => {
        unwanted.abort();
      },
    });
    bytes.then(settled, settled);
  };

  const startable = (): OwnedFile | undefined => {
    const [next, ...rest] = waiting;

    if (
      next === undefined ||
      either.aborted ||
      reading >= READ_AT_ONCE ||
      held + ahead + next.file.size > VAULT_FILE_BYTES
    ) {
      return undefined;
    }

    waiting = rest;

    return next;
  };

  const startMore = (): void => {
    for (let next = startable(); next !== undefined; next = startable()) start(next);
  };

  const taken = (name: string): Started | undefined => {
    const found = started.get(name);

    if (found !== undefined) {
      started.delete(name);
      ahead -= found.file.size;
    }

    return found;
  };

  return {
    contentOf: (file, heldBytes) => {
      held = heldBytes;
      startMore();

      if (file.kind === "memory") return Promise.resolve(file.bytes);

      held += file.size;

      const name = nameOf(file);
      const found = taken(name);

      if (found !== undefined) return found.bytes;

      waiting = waiting.filter((next) => nameOf(next.file) !== name);

      return vaultContent({ ports, file, signal });
    },
    passed: (itemId) => {
      waiting = waiting.filter((next) => next.itemId !== itemId);

      for (const [name, file] of started) if (file.itemId === itemId) taken(name)?.cancel();
    },
    stop: () => {
      stopping.abort();
    },
  };
}
