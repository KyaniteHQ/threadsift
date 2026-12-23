import { requireScopes } from "@modelcontextprotocol/server";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

import { CanonicalNumberSchema } from "../core/contract/canonical-number.ts";
import { NOT_FOUND } from "../core/contract/error-wire.ts";
import { PROVIDER_SAVED_DESCRIPTION } from "../core/contract/filter-counts-contract.ts";
import {
  ItemDetailResponseSchema,
  ItemReadResponseSchema,
} from "../core/contract/item-route-wire.ts";
import { COVER_CHARACTERS, HIGHLIGHT_LINE_DESCRIPTION } from "../core/contract/item-wire.ts";
import { PAGE_SIZE } from "../core/contract/paging.ts";
import type { Ports } from "../core/kernel/ports.ts";
import { readItem, readItemPage } from "./item-read.ts";
import { answered, guarded, refused } from "./mcp-results.ts";
import { ItemQuerySchema } from "./route-input.ts";

const READ_ONLY = requireScopes("read");

const ReadInputSchema = z.object({ id: CanonicalNumberSchema });

export function registerReadTools(server: McpServer, ports: Ports): void {
  server.registerTool(
    "search",
    {
      title: "Search Items",
      description: `List Items of the library, ${String(PAGE_SIZE)} to a page, newest saved first unless \`sort\` says otherwise: \`saved-oldest\` puts the oldest saved first, and \`posted-newest\` the newest posted date first with Items that have no posted date last. Cover fields are \`excerpt\`, \`firstKept\` (author and text), \`description\` and \`language\`. The excerpt or Kept comment text has at most ${String(COVER_CHARACTERS)} Unicode code points. ${HIGHLIGHT_LINE_DESCRIPTION} Every filter is optional. Without \`view\` the answer holds Items the owner has read too. Send \`next\` from the answer as \`cursor\`, with the same filters and the same \`sort\`, to read the following page. \`counts\` is present only without a \`cursor\`. ${PROVIDER_SAVED_DESCRIPTION} Read an Item in full with \`read\`.`,
      inputSchema: ItemQuerySchema,
      outputSchema: ItemReadResponseSchema,
      annotations: { readOnlyHint: true },
      scopeChallenge: READ_ONLY,
    },
    guarded("search", async (query) =>
      answered(ItemReadResponseSchema, await readItemPage(ports, query, "owner")),
    ),
  );

  server.registerTool(
    "read",
    {
      title: "Read an Item",
      description:
        "Read one Item by `id`: its status, post text, Digest, comments (the Kept ones, or every comment that passes the script's first step while no Digest covers the thread), Highlights and Note.",
      inputSchema: ReadInputSchema,
      outputSchema: ItemDetailResponseSchema,
      annotations: { readOnlyHint: true },
      scopeChallenge: READ_ONLY,
    },
    guarded("read", async ({ id }) => {
      const read = await readItem(ports, id, "owner");

      return read === undefined ? refused(NOT_FOUND) : answered(ItemDetailResponseSchema, read);
    }),
  );
}
