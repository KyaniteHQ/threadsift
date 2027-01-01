import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono, z } from "@hono/zod-openapi";

import { BUDGET_SPENT, pasteScopes } from "../../../core/contract/agent-token-contract.ts";
import {
  BatchInvalidSchema,
  BatchRequestSchema,
  BatchResponseSchema,
} from "../../../core/contract/batch-wire.ts";
import {
  BATCH_LINKS_MAX,
  IMPORT_CURSOR_MAX,
  IMPORT_NAME_MAX,
} from "../../../core/contract/import-contract.ts";
import { reasonsOf } from "../../../core/contract/zod-reasons.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { access } from "../../../http/access.ts";
import {
  accessNote,
  accessRefusals,
  budgetRefusal,
  jsonBody,
  jsonRequest,
  restoringResponse,
} from "../../../http/openapi.ts";
import { refusing } from "../../../http/refusals.ts";
import { callerOf, requireScopes } from "../../../http/token-scopes.ts";
import { retryAfterSeconds } from "../../access/core/agent-token-budget.ts";
import { pasteLinksThenSaveCursor } from "../core/batch-paste.ts";
import { BATCH_CUT_SHORT, refusalOf } from "../core/paste-refusal.ts";

const BATCH_DIGEST_SCOPE =
  " An entry with a `digest` needs the `change` scope as well, and the call saves nothing without it.";

const BATCH = access("add");

const batchRoute = createRoute({
  method: "post",
  path: "/api/v1/items/batch",
  middleware: BATCH,
  description: `Save 1 to ${String(BATCH_LINKS_MAX)} links, each with its \`url\` and optionally your own \`digest\`, which is not kept when the link has to wait. New links are opened for at most 45 seconds in all, then saved in the order sent. \`results[i]\` answers \`links[i]\`: \`added\`, \`known\` (the library held it, and nothing changes) or \`refused\`. The \`code\` of a refused link is \`gone\` (nothing answers at the address), \`waiting\` (its site did not open now) or \`unopened\` (the call had no time for it); the Instance tries the last two again by itself. Without \`code\` the host, or an address that the link leads to, is not public, or another request removed the link meanwhile. \`import\` is optional: \`{name, cursor}\` stores a text of yours of at most ${String(IMPORT_CURSOR_MAX)} characters under a name of at most ${String(IMPORT_NAME_MAX)}, once every link has an outcome. Without \`previous\` it replaces the stored cursor. With \`previous\` null it is stored only while the name is new, and with \`previous\` and \`previousUpdatedAt\` only while the stored cursor is still that one; \`GET /api/imports/{name}\` answers both as \`cursor\` and \`updatedAt\`. The answer holds the cursor stored now. ${accessNote(BATCH, BATCH_DIGEST_SCOPE)}`,
  request: { body: jsonRequest(BatchRequestSchema) },
  responses: {
    ...accessRefusals(BATCH, BATCH_DIGEST_SCOPE),
    ...budgetRefusal(
      "Nothing is saved when the budget has no room for every new link. When another request used it up meanwhile, the links before that point stay saved and the import cursor stays: send the same links again.",
    ),
    200: jsonBody(BatchResponseSchema, "Every link has an outcome."),
    400: jsonBody(
      BatchInvalidSchema,
      "Nothing is saved. `error` names what is refused, and `field` is the index of the link or `import`.",
    ),
    503: restoringResponse(
      "the links saved before the restore began stay saved, the others are not saved, and the import cursor stays.",
    ),
  },
});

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

      requireScopes(c, pasteScopes(links.some(({ digest }) => digest !== undefined)));

      const pasted = await pasteLinksThenSaveCursor(ports, links, callerOf(c), cursor);

      if ("cutShort" in pasted) {
        c.header("Retry-After", String(retryAfterSeconds(pasted, Date.now())));

        return c.json({ error: BATCH_CUT_SHORT, code: BUDGET_SPENT }, 429);
      }

      if (pasted.kind !== "done") return refusing(c, refusalOf(pasted));

      return c.json(
        {
          results: pasted.entries.map((entry) =>
            "code" in entry
              ? { outcome: entry.outcome, code: entry.code }
              : { outcome: entry.outcome },
          ),
          import: pasted.import,
        },
        200,
      );
    },
    (result, c) => (result.success ? undefined : c.json(invalidBatch(result.error), 400)),
  );
}
