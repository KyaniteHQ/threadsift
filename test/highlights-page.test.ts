import assert from "node:assert/strict";

import { parseHTML } from "linkedom";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, it } from "vitest";

import { NOTHING } from "../src/core/contract/nothing.ts";
import { NOT_FOUND } from "../src/core/contract/reader-text.ts";
import { SECOND_MS } from "../src/core/contract/time-units.ts";
import { NavigateContext } from "../web/src/base/navigate-context.ts";
import { HighlightDays } from "../web/src/highlights/HighlightDays.tsx";
import { keepAt, keepNote, pageOf, entryLines } from "./highlights-page-fixtures.ts";
import { Instance } from "./instance.ts";
import { paste, SAVED_THREAD } from "./library-fixtures.ts";
import { highlightPath, notePassage, textHolding } from "./passage-fixtures.ts";

describe("the Highlights page lists every Highlight and every Item Note newest first", () => {
  let instance: Instance;
  let alpha: number;
  let beta: number;
  let thread: number;
  let quokka: number;
  let bilby: number;
  let nothing: number;
  let start: number;

  const instantOf = (step: number) => start + step * SECOND_MS;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();

    alpha = await paste(instance, "alpha", {
      title: "Alpha guide",
      topic: "Reading",
      tags: ["alpha", "shared"],
      postText: textHolding("quokka passage"),
    });
    beta = await paste(instance, "beta", {
      title: "Beta recipe",
      topic: "Cooking",
      tags: ["beta", "shared"],
      postText: textHolding("bilby passage"),
    });
    thread = await paste(instance, "thread", {
      title: "A thread",
      topic: "Science",
      tags: ["gamma"],
      ...SAVED_THREAD,
    });

    start = Date.now();
    quokka = await keepAt(instance, instantOf(1), alpha, "quokka passage");
    bilby = await keepAt(instance, instantOf(2), beta, "bilby passage");
    nothing = await keepAt(instance, instantOf(3), thread, "Nothing to see");

    await keepNote(instance, instantOf(4), { itemId: alpha, body: "alpha chickpeas", revision: 0 });

    const { note } = await keepNote(instance, instantOf(5), {
      itemId: beta,
      body: "cleared soon",
      revision: 0,
    });

    await keepNote(instance, instantOf(6), { itemId: beta, body: "   ", revision: note.revision });
    await keepNote(instance, instantOf(7), { itemId: thread, body: "gamma pickles", revision: 0 });
    await notePassage(instance, highlightPath(beta, bilby), "ask the wombat");
  });

  afterAll(() => instance.close());

  it("lists each Highlight with the note on it and each Note newest first, by when the passage was kept, with its Item's Source and title, and has no entry for a cleared Note", async () => {
    const page = await pageOf(instance);

    assert.deepEqual(entryLines(page), [
      `note:${String(thread)}:gamma pickles`,
      `note:${String(alpha)}:alpha chickpeas`,
      `highlight:${String(nothing)}:Nothing to see`,
      `highlight:${String(bilby)}:bilby passage`,
      `highlight:${String(quokka)}:quokka passage`,
    ]);
    assert.deepEqual(
      page.entries.map((entry) => (entry.kind === "highlight" ? entry.note : undefined)),
      [undefined, undefined, null, "ask the wombat", null],
    );
    assert.equal(page.next, null);
    assert.deepEqual(
      page.entries.map(({ item }) => item),
      [
        { id: thread, source: "x", title: "A thread" },
        { id: alpha, source: "article", title: "Alpha guide" },
        { id: thread, source: "x", title: "A thread" },
        { id: beta, source: "article", title: "Beta recipe" },
        { id: alpha, source: "article", title: "Alpha guide" },
      ],
    );
  });

  it("shows the note on a Highlight under its quote, after the line that says the quote is lost", async () => {
    const entries = (await pageOf(instance)).entries.flatMap((entry) =>
      entry.kind === "highlight" && entry.id === bilby ? [{ ...entry, found: false }] : [],
    );
    const { document } = parseHTML(
      renderToStaticMarkup(
        createElement(
          NavigateContext,
          { value: NOTHING },
          createElement(HighlightDays, {
            state: { status: "ready", entries, next: null, more: "idle" },
            entries,
            loadMore: () => false,
          }),
        ),
      ),
    );
    const parts = [...(document.querySelector("[data-entry]")?.children ?? [])];

    assert.deepEqual(
      parts.map(({ textContent }) => textContent),
      ["bilby passage", NOT_FOUND, "Note: ask the wombat", "Beta recipe"],
    );
    assert.equal(document.querySelector("a")?.textContent, "Beta recipe");
  });
});
