import { lookup } from "node:dns";
import type { LookupAddress } from "node:dns";
import { realpath, stat } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { z } from "zod";

import { errnoCodeOf, errorClassOf, loggable, report } from "../../core/kernel/failure-log.ts";
import { isFetcher } from "../../core/kernel/fetcher.ts";
import type { Fetcher, LoadedFetcher } from "../../core/kernel/fetcher.ts";
import { NetworkFailure } from "../../core/kernel/network.ts";
import { assertPublicHost, publicAddressesOf } from "../../core/kernel/public-host.ts";
import { ownAddresses } from "./network.ts";

function lookedUp(
  hostname: string,
  signal: AbortSignal,
): Promise<ReadonlyArray<LookupAddress> | null> {
  if (signal.aborted) return Promise.resolve(null);

  return new Promise((resolve) => {
    const abandon = () => {
      resolve(null);
    };

    signal.addEventListener("abort", abandon, { once: true });

    lookup(hostname, { all: true }, (error, addresses) => {
      signal.removeEventListener("abort", abandon);
      resolve(error === null ? addresses : null);
    });
  });
}

async function assertHostIsPublic(url: string, signal: AbortSignal): Promise<void> {
  let own: ReadonlyArray<string> | undefined;
  const interfaces = (): ReadonlyArray<string> => (own ??= ownAddresses());
  assertPublicHost(url, interfaces);

  const hostname = new URL(url).hostname.replaceAll(/^\[|\]$/gu, "");
  const addresses = await lookedUp(hostname, signal);

  if (signal.aborted) throw new NetworkFailure("timeout", "the fetch deadline passed");

  const verdict =
    addresses === null ? null : publicAddressesOf("the plug-in host", addresses, interfaces());

  if (verdict?.kind === "refused") throw verdict.failure;
}

type Stage = "specifier" | "file" | "import" | "shape";

interface Entry {
  readonly module: string;
  readonly path: string;
}

const FILE_URL = /^file:/iu;

const IMPORT_DEADLINE_MS = 30_000;

const ModuleSchema = z.object({ default: z.custom<Fetcher>(isFetcher) });

class FetcherLoadError extends Error {
  constructor(module: string, stage: Stage, reason: string) {
    super(
      `THREADSIFT_FETCHERS: fetcher module ${JSON.stringify(module)} failed at ${stage} (${reason})`,
    );
  }
}

async function atStage<Value>(
  module: string,
  stage: Stage,
  step: () => Promise<Value> | Value,
): Promise<Value> {
  try {
    return await step();
  } catch (error) {
    const errno = errnoCodeOf(error);

    throw new FetcherLoadError(module, stage, errno === "none" ? errorClassOf(error) : errno);
  }
}

function pathOf(module: string): string {
  if (!FILE_URL.test(module)) {
    if (!isAbsolute(module)) throw new TypeError();

    return module;
  }

  if (module.includes("?") || module.includes("#")) throw new TypeError();

  return fileURLToPath(module);
}

async function realFileOf(path: string): Promise<string> {
  const real = await realpath(path);

  if (!(await stat(real)).isFile()) throw new TypeError();

  return real;
}

function withinDeadline<Value>(module: string, step: () => Promise<Value>): Promise<Value> {
  return new Promise<Value>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new FetcherLoadError(module, "import", "TimeoutError"));
    }, IMPORT_DEADLINE_MS);

    step()
      .then(resolve, reject)
      .finally(() => {
        clearTimeout(timer);
      });
  });
}

async function importedFetcher({ module, path }: Readonly<Entry>): Promise<LoadedFetcher> {
  const namespace: unknown = await withinDeadline(module, () =>
    atStage(module, "import", () => import(pathToFileURL(path).href)),
  );

  const exported = await atStage(module, "shape", () => ModuleSchema.parse(namespace));

  const fetcher = exported.default;

  return {
    module,
    matches: async (url, signal) => {
      await assertHostIsPublic(url, signal);

      const answer = fetcher.matches(url);
      const verdict = z.boolean().safeParse(answer);

      if (!verdict.success) {
        Promise.resolve(answer).catch(() => null);
        throw verdict.error;
      }

      return verdict.data;
    },
    fetch: fetcher.fetch.bind(fetcher),
  };
}

async function importedInOrder(
  entries: ReadonlyArray<Entry>,
): Promise<ReadonlyArray<LoadedFetcher>> {
  const loaded: Array<LoadedFetcher> = [];

  for (const entry of entries) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- The modules load in the order the owner names them.
    loaded.push(await importedFetcher(entry));
  }

  return loaded;
}

function withoutRepeats(entries: ReadonlyArray<Entry>): ReadonlyArray<Entry> {
  const seen = new Set<string>();

  for (const { module, path } of entries) {
    if (seen.has(path)) throw new FetcherLoadError(module, "file", "TypeError");

    seen.add(path);
  }

  return entries;
}

async function resolved(modules: ReadonlyArray<string>): Promise<ReadonlyArray<Entry>> {
  const entries = await Promise.all(
    modules.map(async (module) => {
      const specified = await atStage(module, "specifier", () => pathOf(module));

      return { module, path: await atStage(module, "file", () => realFileOf(specified)) };
    }),
  );

  return withoutRepeats(entries);
}

export async function loadFetchers(
  list: string | undefined,
): Promise<ReadonlyArray<LoadedFetcher>> {
  if (list === undefined || list.trim() === "") return [];

  const entries = await resolved(list.split(",").map((module) => module.trim()));

  const loaded = await importedInOrder(entries);

  for (const { module } of loaded) report("fetcher-loaded", { module: loggable(module) });

  return loaded;
}
