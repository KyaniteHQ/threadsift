import assert from "node:assert/strict";

import { it } from "vitest";
import { z } from "zod";

import { digests } from "../src/core/schema/schema.ts";
import { keptByRevision } from "./guarded-delete-fixtures.ts";
import { selectorIn } from "./highlight-selector.ts";
import type { Instance, Json } from "./instance.ts";
import { inOrder } from "./library-fixtures.ts";
import { highlightPath, notePassage } from "./passage-fixtures.ts";
import { ARTICLE, container, published, storedItem } from "./reading-fixtures.ts";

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

async function highlighted(instance: Instance, id: number): Promise<string> {
  const { highlight } = await instance.read("POST", highlightsPath(id), KeptSchema, HIGHLIGHT);

  return highlightPath(id, highlight.id);
}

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
    const path = await highlighted(instance, id);

    return () => sent(instance, "DELETE", path, { noteRevision: 0 });
  },
  "a note on a Highlight": async (instance, id) => {
    const path = await highlighted(instance, id);

    return () => notePassage(instance, path, "A remark.");
  },
  "a Digest": (instance, id) => async () => {
    await instance.core.db.insert(digests).values({
      itemId: id,
      title: "Clean",
      keyPoints: [],
      generation: 0,
      createdAt: 1,
    });
  },
  "a fetch that ends": (instance, id) => () => published(instance, id, ARTICLE, ARTICLE.postText),
};

it("keeps an Item from a delete pressed before a Note, a Highlight, a Digest or a fetch changed it", async (t) => {
  const { instance } = await container(t);

  await inOrder(Object.entries(WRITES), async ([what, prepare]) => {
    const id = await storedItem(instance.core.db, { postText: TEXT });

    await keptByRevision(instance, id, what, await prepare(instance, id));
  });
});
