import assert from "node:assert/strict";

import { it } from "vitest";

import { pageOf } from "./highlights-page-fixtures.ts";
import { paste } from "./library-fixtures.ts";
import { keepPassage, textHolding } from "./passage-fixtures.ts";
import { container } from "./reading-fixtures.ts";

it("the Highlights page says that a passage is gone from the text when a later save of the page left it out", async (t) => {
  const { instance } = await container(t);
  const save = (passage: string) =>
    paste(instance, "guide", { title: "Guide", postText: textHolding(passage) });
  const found = async () =>
    (await pageOf(instance)).entries.map((entry) =>
      entry.kind === "highlight" ? [entry.text, entry.found] : [],
    );

  await keepPassage(instance, await save("quokka passage"), "quokka passage");
  assert.deepEqual(await found(), [["quokka passage", true]]);
  await save("other words");
  assert.deepEqual(await found(), [["quokka passage", false]]);
});
