import assert from "node:assert/strict";

import { parseHTML } from "linkedom";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, it } from "vitest";

import { NOTHING } from "../src/core/contract/nothing.ts";
import { SECOND_MS } from "../src/core/contract/time-units.ts";
import { NavigateContext } from "../web/src/base/navigate-context.ts";
import { HighlightEntry } from "../web/src/highlights/HighlightEntry.tsx";
import { keepAt, keepNote, pageOf, entryLines } from "./highlights-page-fixtures.ts";
import { Instance } from "./instance.ts";
import { paste, SAVED_THREAD } from "./library-fixtures.ts";
import { highlightPath, notePassage, textHolding } from "./passage-fixtures.ts";

describe("the Highlights page lists every Highlight and every Item Note newest first, with search and filters that read the entry's own text", () => {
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

  it("lists each Highlight with the note on it and each Note newest first, by when the passage was kept, with its Item's Source, title and saved date, counts each kind, and has no entry for a cleared Note", async () => {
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
    assert.equal(page.counts.total, 5);
    assert.equal(page.counts.highlights, 3);
    assert.equal(page.counts.notes, 2);

    const items = await Promise.all([alpha, beta, thread].map((id) => instance.detail(id)));

    for (const { item } of page.entries) {
      const detail = items.find(({ id }) => id === item.id);

      assert.deepEqual(
        [item.id, item.source, item.savedAt],
        [detail?.id, detail?.source, detail?.savedAt],
      );
    }

    assert.deepEqual(
      page.entries.map(({ item }) => [item.source, item.title]),
      [
        ["x", "A thread"],
        ["article", "Alpha guide"],
        ["x", "A thread"],
        ["article", "Beta recipe"],
        ["article", "Alpha guide"],
      ],
    );
  });

  it("matches a search only against the entry's own quote, the note on it or its Note text, with every word in the same entry", async () => {
    const cases: ReadonlyArray<readonly [string, ReadonlyArray<string>]> = [
      ["?q=chickpeas", [`note:${String(alpha)}:alpha chickpeas`]],
      ["?q=recipe", []],
      ["?q=shared", []],
      ["?q=bilby%20passage", [`highlight:${String(bilby)}:bilby passage`]],
      ["?q=wombat", [`highlight:${String(bilby)}:bilby passage`]],
      ["?q=bilby%20wombat", [`highlight:${String(bilby)}:bilby passage`]],
      ["?q=bilby%20chickpeas", []],
      ["?q=alpha", [`note:${String(alpha)}:alpha chickpeas`]],
    ];
    const answers = await Promise.all(cases.map(([query]) => pageOf(instance, query)));

    assert.deepEqual(
      answers.map((answer) => entryLines(answer)),
      cases.map(([, expected]) => expected),
    );
  });

  it("shows the note that a search found under its quote, outside the link that the quote names", async () => {
    const [found] = (await pageOf(instance, "?q=wombat")).entries;

    assert.ok(found !== undefined);

    const { document } = parseHTML(
      renderToStaticMarkup(
        createElement(
          NavigateContext,
          { value: NOTHING },
          createElement(HighlightEntry, { entry: found }),
        ),
      ),
    );
    const link = document.querySelector("a");

    assert.equal(link?.textContent, "bilby passage");
    assert.equal(link.nextElementSibling?.textContent, "Note ask the wombat");
  });
});
