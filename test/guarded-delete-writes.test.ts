import assert from "node:assert/strict";

import { it } from "vitest";
import { z } from "zod";

import { digests } from "../src/core/kernel/schema.ts";
import { keptByRevision } from "./guarded-delete-fixtures.ts";
import { selectorIn } from "./highlight-selector.ts";
import type { Instance, Json } from "./instance.ts";
import { inOrder } from "./library-fixtures.ts";
import { ARTICLE, marked, published, storedItem } from "./reading-fixtures.ts";
import { TARGETS } from "./reading-targets.ts";

const TEXT = "The owner keeps a passage of this text and goes on.";

const PASSAGE = "a passage of this text";

const KeptSchema = z.object({ highlight: z.object({ id: z.number() }) });

type Write = () => Promise<void>;

type Prepare = (instance: Instance, id: number) => Write | Promise<Write>;

async function sent(
  instance: Instance,
  method: string,
  path: string,
  body: Json = null,
): Promise<void> {
  const answer = await instance.send(method, path, body);

  assert.ok(answer.status < 300, answer.body);
}

const notePath = (id: number) => `/api/items/${String(id)}/note`;

const highlightsPath = (id: number) => `/api/items/${String(id)}/highlights`;

const HIGHLIGHT = {
  target: { kind: "post" },
  revision: 0,
  selector: selectorIn(TEXT, PASSAGE),
};

const noted = (instance: Instance, id: number, body: string, revision: number) =>
  sent(instance, "PUT", notePath(id), { body, revision });

const WRITES: Readonly<Record<string, Prepare>> = {
  "a first Note": (instance, id) => () => noted(instance, id, "First.", 0),
  "a changed Note": async (instance, id) => {
    await noted(instance, id, "First.", 0);

    return () => noted(instance, id, "Second.", 1);
  },
  "a Highlight": (instance, id) => () => sent(instance, "POST", highlightsPath(id), HIGHLIGHT),
  "a removed Highlight": async (instance, id) => {
    const path = highlightsPath(id);
    const { highlight } = await instance.read("POST", path, KeptSchema, HIGHLIGHT);

    return () => sent(instance, "DELETE", `${path}/${String(highlight.id)}`);
  },
  "a Digest": (instance, id) => async () => {
    await instance.core.db.insert(digests).values({
      itemId: id,
      title: "Clean",
      summary: "Two lines.",
      keyPoints: [],
      generation: 0,
      createdAt: 1,
    });
  },
  "a fetch that ends": (instance, id) => () => published(instance, id, ARTICLE, ARTICLE.postText),
  "a mark as read": (instance, id) => async () => {
    assert.equal((await marked(instance, id, { read: true, itemRevision: 0 })).status, 200);
  },
};

for (const target of TARGETS) {
  it(`${target.name} keeps an Item from a delete pressed before a Note, a Highlight, a Digest, a fetch or a mark changed it`, async (t) => {
    const { instance } = await target(t);

    await inOrder(Object.entries(WRITES), async ([what, prepare]) => {
      const id = await storedItem(instance.core.db, { postText: TEXT });

      await keptByRevision(instance, id, what, await prepare(instance, id));
    });
  });
}
