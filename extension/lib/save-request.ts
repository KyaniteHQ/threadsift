import { BudgetRefusalSchema } from "../../src/core/contract/error-wire.ts";
import { SavedItemResponseSchema } from "../../src/core/contract/item-route-wire.ts";
import { MIN_ARTICLE_WORDS } from "../../src/core/contract/limits.ts";
import { wordCount } from "../../src/core/contract/page-look.ts";
import type { SaveItemInput } from "../../src/core/contract/save-wire.ts";
import { instanceAnswer, instanceRequest } from "./config.ts";
import type { Config } from "./config.ts";
import { logFailure } from "./log.ts";
import { RefusalSchema, saveStateOfRefusal } from "./refusal.ts";
import type { SaveState } from "./state.ts";

const SavedSchema = SavedItemResponseSchema.pick({ url: true });

type SaveBody = Readonly<Pick<SaveItemInput, "url" | "page">>;

function savedKindOf(page: SaveBody["page"]): "saved" | "saved-link" | "saved-short" {
  if (page === undefined) return "saved-link";

  return wordCount(page.markdown) < MIN_ARTICLE_WORDS ? "saved-short" : "saved";
}

async function stateOf(response: Response, origin: string, body: SaveBody): Promise<SaveState> {
  switch (response.status) {
    case 200:
    case 201: {
      const saved = await instanceAnswer(response, SavedSchema);

      if (saved === null) return { kind: "failed" };

      const itemUrl = URL.parse(saved.url, origin)?.href;

      if (itemUrl === undefined) {
        logFailure("save-request-failed", new Error("the saved address does not parse"));

        return { kind: "failed" };
      }

      return { kind: savedKindOf(body.page), itemUrl };
    }

    case 429:
      return (await instanceAnswer(response, BudgetRefusalSchema)) === null
        ? { kind: "failed" }
        : { kind: "budget-spent" };
    default:
      return saveStateOfRefusal(response.status, await instanceAnswer(response, RefusalSchema));
  }
}

export async function send(config: Readonly<Config>, body: SaveBody): Promise<SaveState> {
  const reply = await instanceRequest(config, "/api/v1/items", {
    method: "POST",
    body,
    event: "save-request-failed",
  });

  if (reply.kind === "answered") return stateOf(reply.response, config.origin, body);

  return { kind: reply.failure === "unknown" ? "unreachable" : reply.failure };
}
