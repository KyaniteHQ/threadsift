import { rejectsKeyWith400 } from "../../../core/contract/ai-contract.ts";
import { MODEL_LIST_PAGES } from "../../../core/contract/ai-settings-contract.ts";
import type {
  ModelList,
  ModelOption,
  ModelUnlistedReason,
} from "../../../core/contract/ai-settings-contract.ts";
import { AiRedirected } from "../../../core/contract/ai-url.ts";
import type { HttpProvider } from "../../../core/contract/provider-families.ts";
import { HOP_DEADLINE_MS } from "../../../core/contract/request-waits.ts";
import { readCapped } from "../../../core/kernel/capped.ts";
import { errorClassOf, report } from "../../../core/kernel/failure-log.ts";
import type { Fetch } from "../../../core/kernel/network.ts";
import { aiTransport } from "./ai-transport.ts";
import { LISTINGS } from "./provider-model-pages.ts";
import type { Page } from "./provider-model-pages.ts";

const MODEL_LIST_BYTES = 4 * 1024 * 1024;

export type Unlisted = Extract<ModelList, { readonly kind: "unlisted" }>;

export function unlisted(reason: ModelUnlistedReason): Unlisted {
  return { kind: "unlisted", reason };
}

function statusReason(
  provider: HttpProvider,
  status: number,
  text: string,
  keySent: boolean,
): ModelUnlistedReason {
  if (status === 401 || status === 403) return keySent ? "wrong-key" : "key-needed";

  if (rejectsKeyWith400(provider, status, text)) return "wrong-key";

  return status === 429 || status >= 500 ? "unreachable" : "no-list";
}

interface Listing {
  readonly request: Fetch;
  readonly provider: HttpProvider;
  readonly base: string;
  readonly key: string | undefined;
  readonly signal: AbortSignal;
}

async function fetchPage(
  { request, provider, base, key, signal }: Readonly<Listing>,
  after: string | null,
): Promise<Page | Unlisted> {
  const listing = LISTINGS[provider];

  try {
    const response = await aiTransport(request)(listing.address(base, after), {
      headers: key === undefined ? {} : listing.headers(key),
      signal: AbortSignal.any([signal, AbortSignal.timeout(HOP_DEADLINE_MS)]),
    });
    const { bytes, cut } =
      response.body === null
        ? { bytes: new Uint8Array(), cut: false }
        : await readCapped(response.body, MODEL_LIST_BYTES);
    const text = new TextDecoder().decode(bytes);

    if (response.status !== 200) {
      return unlisted(statusReason(provider, response.status, text, key !== undefined));
    }

    return (cut ? null : listing.read(text)) ?? unlisted("no-list");
  } catch (error) {
    if (error instanceof AiRedirected) return unlisted("redirected");

    report("model-list-failed", { provider, error: errorClassOf(error) });

    return unlisted("unreachable");
  }
}

export async function fetchModels(
  fetching: Readonly<Listing>,
): Promise<ReadonlyArray<ModelOption> | Unlisted> {
  const models: Array<ModelOption> = [];
  let after: string | null = null;

  for (let pages = 0; pages < MODEL_LIST_PAGES; pages += 1) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- each page starts after the last model of the one before it.
    const page = await fetchPage(fetching, after);

    if ("kind" in page) return page;

    models.push(...page.models);

    if (page.after === null) break;

    ({ after } = page);
  }

  return models;
}
