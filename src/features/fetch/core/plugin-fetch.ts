import type { FetchFailure } from "../../../core/contract/fetch-results.ts";
import { PAGE_BYTES, pageBytes, pageHostRefusal } from "../../../core/contract/supplied-page.ts";
import { logFailure, loggable } from "../../../core/kernel/failure-log.ts";
import { PluginPageSchema } from "../../../core/kernel/fetcher.ts";
import type { LoadedFetcher, PluginPage } from "../../../core/kernel/fetcher.ts";
import { NetworkFailure } from "../../../core/kernel/network.ts";

type PluginFailure = {
  readonly kind: "failed";
  readonly status: Extract<FetchFailure, "unreadable" | "timeout" | "refused">;
};

type PluginResult =
  | { readonly kind: "unclaimed" }
  | { readonly kind: "page"; readonly page: PluginPage }
  | PluginFailure;

type Claim =
  | { readonly kind: "unclaimed" }
  | { readonly kind: "claimed"; readonly entry: LoadedFetcher }
  | PluginFailure;

type Stage = "matches" | "fetch" | "page" | "size" | "timeout";

const UNCLAIMED = { kind: "unclaimed" } as const;

const UNREADABLE = { kind: "failed", status: "unreadable" } as const;

const TIMEOUT = { kind: "failed", status: "timeout" } as const;

const EXPIRED = Symbol("the fetch deadline passed");

function failed(module: string | null, stage: Stage, cause: unknown): PluginFailure {
  logFailure(
    "fetcher-failed",
    module === null ? { stage } : { module: loggable(module), stage },
    cause,
  );

  return stage === "timeout" ? TIMEOUT : UNREADABLE;
}

async function claim(
  [entry, ...rest]: ReadonlyArray<LoadedFetcher>,
  address: string,
  deadline: AbortSignal,
): Promise<Claim> {
  if (entry === undefined) return UNCLAIMED;

  try {
    const matches = await beforeDeadline(() => entry.matches(address, deadline), deadline);

    if (matches === EXPIRED) return failed(entry.module, "timeout", deadline.reason);

    if (matches) return { kind: "claimed", entry };
  } catch (error) {
    if (deadline.aborted) return failed(entry.module, "timeout", error);

    if (error instanceof NetworkFailure) return { kind: "failed", status: error.reason };

    return failed(entry.module, "matches", error);
  }

  return claim(rest, address, deadline);
}

export async function isClaimed(
  fetchers: ReadonlyArray<LoadedFetcher>,
  address: string,
  deadline: AbortSignal,
): Promise<boolean> {
  if (fetchers.length === 0 || pageHostRefusal(address) !== null) return false;

  return (await claim(fetchers, address, deadline)).kind === "claimed";
}

async function beforeDeadline<Answer>(
  start: () => Promise<Answer>,
  deadline: AbortSignal,
): Promise<Answer | typeof EXPIRED> {
  if (deadline.aborted) return EXPIRED;

  const finished = new AbortController();

  const expired = new Promise<typeof EXPIRED>((resolve) => {
    deadline.addEventListener(
      "abort",
      () => {
        resolve(EXPIRED);
      },
      { once: true, signal: finished.signal },
    );
  });

  try {
    return await Promise.race([start(), expired]);
  } finally {
    finished.abort();
  }
}

async function fetchedFrom(
  { module, fetch: fetchPage }: Readonly<LoadedFetcher>,
  address: string,
  deadline: AbortSignal,
): Promise<PluginResult> {
  let answer: PluginPage | typeof EXPIRED;

  try {
    answer = await beforeDeadline(() => fetchPage(address, { signal: deadline }), deadline);
  } catch (error) {
    if (deadline.aborted) return failed(module, "timeout", error);

    return failed(module, "fetch", error);
  }

  if (answer === EXPIRED) return failed(module, "timeout", deadline.reason);

  const parsed = PluginPageSchema.safeParse(answer);

  if (!parsed.success) return failed(module, "page", parsed.error);

  if (pageBytes(parsed.data) > PAGE_BYTES) return failed(module, "size", new RangeError());

  return { kind: "page", page: parsed.data };
}

export async function pluginPage(
  fetchers: ReadonlyArray<LoadedFetcher>,
  address: string,
  deadline: AbortSignal,
): Promise<PluginResult> {
  if (deadline.aborted) return failed(null, "timeout", deadline.reason);

  const claimed = await claim(fetchers, address, deadline);

  if (claimed.kind === "claimed") return fetchedFrom(claimed.entry, address, deadline);

  return claimed;
}
