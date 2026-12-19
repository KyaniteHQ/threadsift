import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono, z } from "@hono/zod-openapi";

import { BUDGET_SPENT } from "../../../core/contract/agent-token-contract.ts";
import {
  BatchBudgetRefusalSchema,
  BatchInvalidSchema,
  BatchRequestSchema,
  BatchResponseSchema,
} from "../../../core/contract/batch-wire.ts";
import {
  BATCH_LINKS_MAX,
  IMPORT_CURSOR_MAX,
  IMPORT_NAME_MAX,
} from "../../../core/contract/import-contract.ts";
import type { Audience } from "../../../core/contract/link-place.ts";
import { reasonsOf } from "../../../core/contract/zod-reasons.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { access } from "../../../http/access.ts";
import { savedView } from "../../../http/item-view.ts";
import {
  accessNote,
  accessRefusals,
  budgetRefusal,
  jsonBody,
  jsonRequest,
  restoringResponse,
} from "../../../http/openapi.ts";
import { refusing } from "../../../http/refusals.ts";
import { audienceOf } from "../../../http/route-input.ts";
import { callerOf, requirePasteScopes } from "../../../http/token-scopes.ts";
import { retryAfterSeconds } from "../../access/core/agent-token-budget.ts";
import { pasteLinksThenSaveCursor } from "../core/batch-paste.ts";
import type { BatchEntry } from "../core/batch-paste.ts";
import { BATCH_CUT_SHORT, refusalOf } from "../core/paste-refusal.ts";

const BATCH_DIGEST_SCOPE =
  " An entry with a `digest` needs the `digest` scope as well, and the call saves nothing without it.";

const BATCH = access("add");

const batchRoute = createRoute({
  method: "post",
  path: "/api/items/batch",
  middleware: BATCH,
  description: `Save many links in one call and, optionally, keep a cursor on the Instance. \`links\` holds 1 to ${String(BATCH_LINKS_MAX)} entries of \`url\` and optionally \`digest\`, with the rules of \`POST /api/items\`; an entry takes no \`content\`, \`page\` or \`fill\`. The links are saved one after the other, in the order given. \`results[i]\` answers \`links[i]\`: \`added\` (a new Item, with its \`item\` and \`url\` as \`POST /api/items\` answers them), \`known\` (the library already holds the link, so it is not fetched again, gets no new Digest and keeps the Digest sent with it unused; \`POST /api/items\` refreshes it) or \`refused\` (the host is not globally reachable; \`url\` is the link sent). A refused link does not stop the others. \`import\` is \`{name, cursor}\`: \`name\` is 1 to ${String(IMPORT_NAME_MAX)} characters of letters, digits, \`.\`, \`_\` and \`-\` that the caller chooses, and \`cursor\` is an opaque text of 1 to ${String(IMPORT_CURSOR_MAX)} characters, such as the last bookmark id. The Instance saves \`cursor\` under \`name\` only after every link has an outcome, so a call that dies half way leaves the old cursor and the caller sends the same links again, and the repeat answers \`known\` for the links already saved. \`import.previous\` is optional: with null, the Instance saves \`cursor\` only while nothing is stored; without it, always, with no guard, so a late call can move the cursor back. Send no \`previous\` only when the caller is the one writer of \`name\`, as the bot is for its legacy \`x-bookmarks\` and Import all \`x-bookmarks-all\` cursors. The batch refuses \`x-bookmarks-marker\`, the path of the bot's bookmark window, which only its guarded PUT writes. A text \`previous\` comes with \`import.previousUpdatedAt\`, the \`updatedAt\` that \`GET /api/imports/{name}\` answered with that cursor, and the Instance saves \`cursor\` only while the stored cursor equals \`previous\` and the stored \`updatedAt\` equals \`previousUpdatedAt\`. Every save gives the row a new \`updatedAt\`, so a cursor that left \`previous\` and came back to it does not match, and a late call that sends a text \`previous\` cannot move the cursor back. A text \`previous\` without \`previousUpdatedAt\`, a \`previousUpdatedAt\` with \`previous\` null or absent, and another key in \`import\` answer 400 and save nothing. The answer holds the \`import\` the Instance stores after the call, which is not the one sent when the guard did not match, or null when the call sent none or \`previous\` was a text and nothing is stored. \`GET /api/imports/{name}\` reads the cursor back. ${accessNote(BATCH, BATCH_DIGEST_SCOPE)}`,
  request: { body: jsonRequest(BatchRequestSchema) },
  responses: {
    ...accessRefusals(BATCH, BATCH_DIGEST_SCOPE),
    ...budgetRefusal(
      "The count is checked once before the first save. If the token lacks budget for every possibly new link, nothing is saved, `results` is absent and the import cursor stays. Each new Item is checked again as it is saved, so concurrent requests of one token never pass the limit together. When another request used the budget first, the batch stops at the first link that would cross it: `results` holds the outcomes of the links before it, which stay saved, in the order sent, and the import cursor stays.",
      BatchBudgetRefusalSchema,
    ),
    200: jsonBody(
      BatchResponseSchema,
      "Every link has an outcome in `results`, in the order sent. The cursor is saved when its guard matches, and `import` holds the cursor the Instance stores.",
    ),
    400: jsonBody(
      BatchInvalidSchema,
      `The error names the field it refuses: the entry's index, as \`links.2.url\`, or \`import\` for an \`import\` the rules above refuse. When a link or the import cursor is invalid, the field property gives the zero-based link index or the string "import". Nothing is saved and the cursor stays.`,
    ),
    503: restoringResponse(
      "the batch stops at the link it was saving when the restore began: the links before it stay saved, that link and the ones after it are not saved, and the cursor stays.",
    ),
  },
});

function resultOf(entry: Readonly<BatchEntry>, audience: Audience) {
  if (entry.outcome === "refused") return entry;

  return { ...savedView(entry.item, audience), outcome: entry.outcome };
}

function cutShort(
  entries: ReadonlyArray<BatchEntry>,
  audience: Audience,
): z.infer<typeof BatchBudgetRefusalSchema> {
  return {
    error: BATCH_CUT_SHORT,
    code: BUDGET_SPENT,
    results: entries.map((entry) => resultOf(entry, audience)),
  };
}

function invalidBatch(issue: z.ZodError) {
  const [field, index] = issue.issues[0]?.path ?? [];
  const error = reasonsOf(issue);
  if (field === "import") return { error, field: "import" as const };
  if (field === "links" && Number.isInteger(index)) return { error, field: Number(index) };
  return { error };
}

export function registerBatchRoutes(app: OpenAPIHono, ports: Ports): void {
  app.openapi(
    batchRoute,
    async (c) => {
      const { links, import: cursor } = c.req.valid("json");

      requirePasteScopes(
        c,
        links.some(({ digest }) => digest !== undefined),
      );

      const pasted = await pasteLinksThenSaveCursor(ports, links, callerOf(c), cursor);
      const audience = audienceOf(c);

      if ("entries" in pasted && pasted.kind === "budget-spent") {
        c.header("Retry-After", String(retryAfterSeconds(pasted, Date.now())));

        return c.json(cutShort(pasted.entries, audience), 429);
      }

      if (pasted.kind !== "done") return refusing(c, refusalOf(pasted));

      return c.json(
        {
          results: pasted.entries.map((entry) => resultOf(entry, audience)),
          import: pasted.import,
        },
        200,
      );
    },
    (result, c) => (result.success ? undefined : c.json(invalidBatch(result.error), 400)),
  );
}
