import type { InstanceConfig } from "../contract/instance-config.ts";
import type { SyncCrypto } from "../contract/sync-crypto.ts";
import type { AiRuntime } from "./ai-runtime.ts";
import type { Database } from "./database.ts";
import type { LoadedFetcher } from "./fetcher.ts";
import type { FileStore } from "./file-store.ts";
import type { JobQueue } from "./job-queue.ts";
import type { Network } from "./network.ts";
import type { PageReader } from "./page-reader.ts";
import type { Sealer } from "./sealed-secret.ts";
import type { VaultFolder } from "./vault-target.ts";

export interface Ports {
  readonly db: Database;
  readonly files: FileStore;
  readonly sizedBody: (
    body: ReadableStream<Uint8Array>,
    size: number,
  ) => ReadableStream<Uint8Array>;
  readonly network: Network;
  readonly vaultFolder: VaultFolder | null;
  readonly pages: PageReader;
  readonly jobs: JobQueue;
  readonly crypto: SyncCrypto;
  readonly secrets: Sealer | null;
  readonly config: InstanceConfig;
  readonly ai: AiRuntime;
  readonly fetchers: ReadonlyArray<LoadedFetcher>;
}

export type AiPorts = Pick<Ports, "db" | "ai" | "secrets">;

export type SettingsPorts = Pick<Ports, "db" | "ai" | "secrets"> & {
  readonly config: Pick<InstanceConfig, "publicOrigin">;
};
