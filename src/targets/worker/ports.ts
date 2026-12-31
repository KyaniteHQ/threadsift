import { drizzle } from "drizzle-orm/d1";

import { NOTHING } from "../../core/contract/nothing.ts";
import { OPENING_REQUESTS } from "../../core/contract/request-waits.ts";
import {
  RESTORE_DIRECTORY_ENTRIES,
  RESTORE_ROW_BYTES,
} from "../../core/contract/restore-contract.ts";
import { batchesOf } from "../../core/kernel/batches.ts";
import type { Database } from "../../core/kernel/database.ts";
import type { TargetAdapters } from "../shared/ports.ts";
import type { SettingVariables } from "../shared/settings.ts";
import { r2FileStore } from "./file-store.ts";
import type { FilesBucket } from "./file-store.ts";
import type { MigratedDatabase } from "./migrate.ts";
import { workerNetwork } from "./network.ts";
import { workerPageReader } from "./page-reader.ts";

// The runtime derives Content-Length from the FixedLengthStream body instead of using the supplied header: https://developers.cloudflare.com/workers/runtime-apis/response/#set-the-content-length-header
declare const FixedLengthStream: new (length: number) => TransformStream<Uint8Array, Uint8Array>;

const MAX_QUEUE_DELAY_SECONDS = 86_400;

// sendBatch takes at most 100 messages per call: https://developers.cloudflare.com/queues/platform/limits/
const QUEUE_BATCH_MESSAGES = 100;

export interface Env extends SettingVariables {
  readonly DB: MigratedDatabase;
  readonly FILES: FilesBucket;
  readonly JOBS: Readonly<{
    sendBatch: (
      messages: ReadonlyArray<Readonly<{ body: Readonly<{ jobId: number }> }>>,
      options: Readonly<{ delaySeconds: number }>,
    ) => Promise<void>;
  }>;
  readonly ASSETS: Readonly<{ fetch: (input: Request) => Promise<Response> }>;
}

const DATABASES = new WeakMap<Env["DB"], Database>();

function databaseOf(binding: Env["DB"]): Database {
  const known = DATABASES.get(binding);

  if (known !== undefined) return known;

  const created: Database = drizzle(binding);

  DATABASES.set(binding, created);

  return created;
}

export function workerAdapters(env: Env): TargetAdapters {
  return {
    limits: {
      configHome: "secret",
      openingRequestLimit: OPENING_REQUESTS.cloudflare,
      restoreRowLimit: RESTORE_ROW_BYTES.cloudflare,
      restoreEntryLimit: RESTORE_DIRECTORY_ENTRIES.cloudflare,
      startedAt: 0,
    },
    db: databaseOf(env.DB),
    files: r2FileStore(env.FILES),
    sizedBody: (body, size) => body.pipeThrough(new FixedLengthStream(size)),
    network: workerNetwork,
    pages: workerPageReader,
    jobs: {
      wake: NOTHING,
      enqueue: async (jobIds: ReadonlyArray<number>, delayMs: number) => {
        await Promise.all(
          batchesOf(jobIds, QUEUE_BATCH_MESSAGES).map((batch) =>
            env.JOBS.sendBatch(
              batch.map((jobId) => ({ body: { jobId } })),
              { delaySeconds: Math.min(Math.ceil(delayMs / 1000), MAX_QUEUE_DELAY_SECONDS) },
            ),
          ),
        );
      },
    },
    fetchers: [],
    ai: { cli: [], unavailable: [], pictures: null },
  };
}
