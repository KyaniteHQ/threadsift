import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { codePointCount } from "../src/core/contract/code-points.ts";
import { selectorAt } from "../src/core/contract/highlight-anchor.ts";
import { HighlightResponseSchema } from "../src/core/contract/highlight-contract.ts";
import { projectText } from "../src/core/contract/text-projection.ts";
import { libraryHeader } from "./library-header.ts";
import { reply } from "./reader-items.ts";
import { itemDetail } from "./saved-item.ts";

const THREAD_ID = "3000000000000000500";

const REPLIES = 40;

const FOLDED_REPLY = 38;

const LINE = "The copy opened after the restore and held every row of the table.";

export const KEPT_LINE = "This line sits below the fold of a long reply.";

const LONG_REPLY = [...Array.from({ length: 30 }, () => LINE), KEPT_LINE].join("\n\n");

const replyId = (at: number): string => `30000000000000005${String(at).padStart(2, "0")}`;

export const LONG_THREAD = {
  url: `https://x.com/someone/status/${THREAD_ID}`,
  content: JSON.stringify({
    post: {
      id: THREAD_ID,
      author: "someone",
      text: "How do you check that a copy of a database is whole?",
      postedAt: "2026-03-06T09:00:00Z",
      replies: REPLIES,
    },
    replies: Array.from({ length: REPLIES }, (_unused, at) =>
      reply(
        replyId(at + 1),
        THREAD_ID,
        `reader${String(at)}`,
        at + 1 === FOLDED_REPLY ? LONG_REPLY : `${LINE} Answer number ${String(at + 1)}.`,
      ),
    ),
  }),
};

export async function highlightInTheFold(page: Page, item: number): Promise<number> {
  const { highlights } = await itemDetail(page.request, item);
  const text = projectText(LONG_REPLY);
  const kept = await page.request.post(`/api/items/${String(item)}/highlights`, {
    headers: await libraryHeader(page.request),
    data: {
      target: { kind: "comment", commentId: replyId(FOLDED_REPLY) },
      revision: highlights.revisions.comments,
      selector: selectorAt(
        text,
        codePointCount(text, text.indexOf(KEPT_LINE)),
        codePointCount(KEPT_LINE),
      ),
    },
  });

  expect(kept.status(), "a Highlight in a long reply").toBe(201);

  return HighlightResponseSchema.parse(await kept.json()).highlight.id;
}
