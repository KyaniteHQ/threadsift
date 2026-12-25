import {
  isRefusedLink,
  aliasAnswers,
  needsResolving,
  parseLink,
} from "../../../core/contract/links.ts";
import { FETCH_DEADLINE_MS } from "../../../core/contract/request-waits.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { startedAhead } from "../../../core/kernel/in-order.ts";
import type { Network } from "../../../core/kernel/network.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import { itemAliases } from "../../../core/schema/schema.ts";
import { resolveShortLink } from "../../fetch/core/short-link-resolve.ts";
import type { ShortLinkResolution } from "../../fetch/core/short-link-resolve.ts";

const RESOLVED_AT_ONCE = 5;

export type Resolve = (address: string) => Promise<ShortLinkResolution>;

interface Ahead {
  readonly resolve: Resolve;
  readonly stop: () => void;
}

export function resolverOf(network: Network): Resolve {
  return (address) => resolveShortLink(network, address, AbortSignal.timeout(FETCH_DEADLINE_MS));
}

async function unansweredLinks(
  db: Database,
  urls: ReadonlyArray<string>,
): Promise<ReadonlyArray<string>> {
  const short = [...new Set(urls.filter((url) => !isRefusedLink(url) && needsResolving(url)))];

  if (short.length < 2) return [];

  const rows = await db
    .select({ key: itemAliases.normalizedUrl, address: itemAliases.address })
    .from(itemAliases)
    .where(
      among(
        itemAliases.normalizedUrl,
        short.map((url) => parseLink(url).normalizedUrl),
      ),
    );
  const answered = new Set(
    rows.flatMap(({ key, address }) => (aliasAnswers(address) ? [key] : [])),
  );

  return short.filter((url) => !answered.has(parseLink(url).normalizedUrl));
}

export async function resolvedAhead(
  { db, network }: Readonly<Pick<Ports, "db" | "network">>,
  urls: ReadonlyArray<string>,
): Promise<Ahead> {
  const stopping = new AbortController();
  const resolve = resolverOf(network);
  const waiting = (await unansweredLinks(db, urls)).map((url) => ({
    url,
    answer: Promise.withResolvers<ShortLinkResolution>(),
  }));
  const ahead = new Map(waiting.map(({ url, answer }) => [url, startedAhead(answer.promise)]));

  const work = async (): Promise<void> => {
    for (let next = waiting.shift(); next !== undefined; next = waiting.shift()) {
      const { url, answer } = next;
      const signal = AbortSignal.any([stopping.signal, AbortSignal.timeout(FETCH_DEADLINE_MS)]);

      // oxlint-disable-next-line eslint/no-await-in-loop -- One worker looks up one link at a time.
      await resolveShortLink(network, url, signal).then(answer.resolve, answer.reject);
    }
  };

  for (let worker = 0; worker < RESOLVED_AT_ONCE; worker += 1) void work();

  return {
    resolve: (address) => {
      const started = ahead.get(address);

      ahead.delete(address);

      return started ?? resolve(address);
    },
    stop: () => {
      waiting.length = 0;
      stopping.abort();
    },
  };
}
