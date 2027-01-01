import { z } from "zod";

import { NOW_HEADER } from "../../src/core/contract/access-contract.ts";
import { CanonicalNumberTextSchema } from "../../src/core/contract/canonical-number.ts";
import { ITEMS_PATH, itemPath } from "../../src/core/contract/item-path.ts";
import { SavedItemResponseSchema } from "../../src/core/contract/item-route-wire.ts";
import { ItemBaseSchema } from "../../src/core/contract/item-wire.ts";
import { NotSavedSchema } from "../../src/core/contract/save-wire.ts";
import type { SaveItemInput } from "../../src/core/contract/save-wire.ts";
import { instanceAnswer, instanceRequest } from "./config.ts";
import type { Config } from "./config.ts";
import { logFailure } from "./log.ts";
import { saveStateOfRefusal } from "./refusal.ts";
import { CHECK_DEADLINE_MS } from "./save-waits.ts";
import type { SaveState } from "./state.ts";

const SavedSchema = SavedItemResponseSchema.pick({ url: true, unchanged: true });

const FoundSchema = z.object({
  items: z.array(ItemBaseSchema.pick({ id: true, savedAt: true })),
});

type SavedKind = Extract<SaveState, { readonly itemUrl: string }>["kind"];

type SaveBody = Readonly<Pick<SaveItemInput, "url" | "page">>;

interface Attempt {
  readonly state: SaveState;
  readonly doubted: boolean;
}

async function savedAttempt(
  response: Response,
  origin: string,
  { page }: SaveBody,
  kind: SavedKind,
): Promise<Attempt> {
  const saved = await instanceAnswer(response, SavedSchema);

  if (saved === null) return { state: { kind: "failed" }, doubted: true };

  const itemUrl = URL.parse(saved.url, origin)?.href;

  if (itemUrl === undefined) {
    logFailure("save-request-failed", new Error("the saved address does not parse"));

    return { state: { kind: "failed" }, doubted: true };
  }

  const isPageLeft = page !== undefined && saved.unchanged === true;

  return {
    state: { kind: isPageLeft ? "other-spelling" : kind, itemUrl },
    doubted: false,
  };
}

async function attempt(
  config: Readonly<Config>,
  body: SaveBody,
  kind: SavedKind,
): Promise<Attempt> {
  const reply = await instanceRequest(config, ITEMS_PATH, {
    method: "POST",
    body,
    event: "save-request-failed",
  });

  if (reply.kind === "failed") {
    const { failure } = reply;

    return {
      state: { kind: failure === "unknown" ? "unreachable" : failure },
      doubted: failure === "unknown" || failure === "timed-out",
    };
  }

  const { response } = reply;

  if (response.status === 200 || response.status === 201) {
    return savedAttempt(response, config.origin, body, kind);
  }

  const state = saveStateOfRefusal(response.status, await instanceAnswer(response, NotSavedSchema));

  return { state, doubted: response.status >= 500 && state.kind === "failed" };
}

async function savedSince(
  config: Readonly<Config>,
  url: string,
  startedAt: number,
): Promise<string | null> {
  const reply = await instanceRequest(
    config,
    `${ITEMS_PATH}?${new URLSearchParams({ url }).toString()}`,
    { method: "GET", event: "save-check-failed", deadlineMs: CHECK_DEADLINE_MS },
  );

  if (reply.kind === "failed" || !reply.response.ok) return null;

  const sinceStart = performance.now() - startedAt;
  const now = CanonicalNumberTextSchema.safeParse(reply.response.headers.get(NOW_HEADER));
  const [item] = (await instanceAnswer(reply.response, FoundSchema))?.items ?? [];

  if (item === undefined || !now.success || item.savedAt < now.data - sinceStart) return null;

  return new URL(itemPath(item.id), config.origin).href;
}

export async function send(
  config: Readonly<Config>,
  body: SaveBody,
  kind: SavedKind,
): Promise<SaveState> {
  const startedAt = performance.now();
  const { state, doubted } = await attempt(config, body, kind);
  const itemUrl = doubted ? await savedSince(config, body.url, startedAt) : null;

  return itemUrl === null ? state : { kind, itemUrl };
}
