import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { z } from "zod";

import { CATALOG_KEY_MAX } from "../../../core/contract/catalog-key-limit.ts";
import { PAGE_SIZE } from "../../../core/contract/paging.ts";
import { TopicListSchema } from "../../../core/contract/topic-list-contract.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { access } from "../../../http/access.ts";
import { gated, jsonBody, accessRefusals } from "../../../http/openapi.ts";
import { readTopicList } from "../core/topic-list.ts";

const TopicListQuerySchema = z.object({ cursor: z.string().max(CATALOG_KEY_MAX).optional() });

const READER = access("read", { demoRead: true });

const listTopicsRoute = createRoute({
  method: "get",
  path: "/api/v1/topics",
  ...gated(READER, "List the Topics that have Items."),
  request: { query: TopicListQuerySchema },
  responses: {
    ...accessRefusals(READER),
    200: jsonBody(
      TopicListSchema,
      `One page of at most ${String(PAGE_SIZE)} \`topics\`, every Topic that has Items once. \`name\` is the one spelling the library keeps for the Topic; \`itemCount\` is the number of Items linked to it. \`next\` is the \`cursor\` of the following page, or null on the last page; send it unchanged. The order compares the names in lower case byte by byte, so it is not a sort for any one language.`,
    ),
  },
});

export function registerTopicListRoute(app: OpenAPIHono, ports: Ports): void {
  app.openapi(listTopicsRoute, async (c) => {
    const { cursor } = c.req.valid("query");

    return c.json(await readTopicList(ports.db, cursor ?? null), 200);
  });
}
