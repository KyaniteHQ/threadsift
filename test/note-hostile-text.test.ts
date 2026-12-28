import assert from "node:assert/strict";

import { it } from "vitest";

import { markdownTree } from "../src/core/kernel/markdown-images.ts";
import type { MarkdownNode } from "../src/core/kernel/markdown-images.ts";
import type { VaultSubject } from "../src/core/schema/vault-subject.ts";
import { itemNote } from "../src/features/item-note/core/item-note.ts";
import { drawing, hostileText } from "./hostile-text.ts";
import { notedLibrary } from "./noted-library.ts";

const ROUNDS = 25;

const TEXTS = 100;

const MARKER = "zqmarkerzq";

const MARKDOWN_ROUNDS: Readonly<Record<string, number>> = {
  "items.post_text": 100,
  "thread_comments.body": 100,
};

const SHOWN_AT_LEAST = [
  "digests.key_points",
  "digests.summary",
  "digests.title",
  "disagreement_pins.reason",
  "highlights.exact",
  "items.post_text",
  "items.title",
  "log_entries.title",
  "notes.body",
  "related_items.reason",
  "thread_comments.author",
  "thread_comments.body",
  "topic_pages.overview",
  "topics.name",
];

function withoutFrontMatter(note: string): string {
  return note.replace(/^---\n[^]*?\n---\n/u, "");
}

const CODE = new Set(["code", "inlineCode"]);

function rawTexts(note: string): string {
  let text = note;

  for (const { type, position } of markdownTree(note).nodes) {
    const from = position?.start.offset;
    const to = position?.end.offset;

    if (CODE.has(type) && from !== undefined && to !== undefined) {
      text = text.slice(0, from) + " ".repeat(to - from) + text.slice(to);
    }
  }

  return text;
}

const OWN_LINK = /(?<!!)\[\[Threadsift\/[^\]|]*(?:\|(?<label>[^\n]*?))?\]\]/gu;

const ACTING_ADDRESS = /^(?!https?:|mailto:)[a-z][\d+.a-z-]*:/iu;

const DANGERS = {
  "raw HTML": ["html"],
  "a picture from the web": ["image", "imageReference"],
  "a link that starts another program": ["link", "definition"],
} as const;

const OBSIDIAN = "Obsidian syntax";

const OBSIDIAN_MARKS = /\[\[|%%/u;

const ESCAPE = "an escape that the reader sees";

function acts({ type, url }: MarkdownNode, types: ReadonlyArray<string>): boolean {
  return (
    types.includes(type) && (url === undefined || type === "image" || ACTING_ADDRESS.test(url))
  );
}

function dangersIn(note: string): ReadonlyArray<string> {
  const { nodes } = markdownTree(note);
  const linksAsLabels = note.replaceAll(OWN_LINK, (_link, label?: string) => label ?? "");

  return [
    ...Object.entries(DANGERS)
      .filter(([, types]) => nodes.some((node) => acts(node, types)))
      .map(([danger]) => danger),
    ...(OBSIDIAN_MARKS.test(linksAsLabels) && OBSIDIAN_MARKS.test(rawTexts(linksAsLabels))
      ? [OBSIDIAN]
      : []),
    ...(nodes.some(({ type, value }) => type === "text" && /&#\d+;/u.test(value ?? ""))
      ? [ESCAPE]
      : []),
  ];
}

type Library = Awaited<ReturnType<typeof notedLibrary>>;

async function shownColumns(library: Library) {
  const shown = new Map<string, ReadonlyArray<VaultSubject>>();

  for (const column of library.textColumns) {
    library.write(column, () => MARKER);

    const notes = await library.notes();
    const holding = notes.filter(({ text }) => text.includes(MARKER));

    if (holding.length > 0) {
      shown.set(
        column,
        holding.map(({ subject }) => subject),
      );
    }

    library.restore(column);
  }

  return shown;
}

async function dangersOf(library: Library, column: string, subjects: ReadonlyArray<VaultSubject>) {
  const draw = drawing(7);
  const found = new Map<string, string>();

  for (let round = 0; round < (MARKDOWN_ROUNDS[column] ?? ROUNDS); round += 1) {
    const texts: Array<string> = [];

    library.write(column, () => {
      const text = hostileText(draw);

      texts.push(text);

      return text;
    });

    const notes = await library.notes(subjects);

    assert.equal(notes.length, subjects.length, `${column} hides a note: ${JSON.stringify(texts)}`);

    for (const note of notes) {
      for (const danger of dangersIn(withoutFrontMatter(note.text))) {
        const place = `${column} in the ${note.subject.kind} note becomes ${danger}`;

        if (!found.has(place)) found.set(place, JSON.stringify(texts));
      }
    }
  }

  library.restore(column);

  return found;
}

it("text of a stranger in any column that a note shows stays text", async () => {
  await using library = await notedLibrary();
  const shown = await shownColumns(library);

  assert.deepEqual(
    SHOWN_AT_LEAST.filter((column) => !shown.has(column)),
    [],
    "the notes of notedLibrary no longer show these columns, so nothing checks them",
  );

  const found: Array<readonly [string, string]> = [];

  for (const [column, subjects] of shown) {
    found.push(...(await dangersOf(library, column, subjects)));
  }

  assert.deepEqual(Object.fromEntries(found), {});
});

const BLOCKS = ["blockquote", "code", "listItem", "table"];

function blocksOf(markdown: string): ReadonlyArray<number> {
  const { nodes } = markdownTree(markdown);

  return BLOCKS.map((block) => nodes.filter(({ type }) => type === block).length);
}

function postTextIn(note: string): string {
  return note.split("## Original post\n\n").at(1) ?? "";
}

const noteOf = (postText: string) =>
  itemNote(
    {
      id: 9,
      source: "reddit",
      kind: "reddit-post",
      url: "https://example.com/",
      author: null,
      community: null,
      postedAt: null,
      savedAt: 1,
      fetchedAt: null,
      topic: null,
      tags: [],
      title: null,
      summary: null,
      keyPoints: [],
      highlights: [],
      note: null,
      postText,
      storedImages: [],
      comments: [],
    },
    { links: [], omittedImages: [] },
  );

it("a post keeps its lists, quotes and code when its raw HTML becomes text", () => {
  const draw = drawing(11);

  for (let round = 0; round < TEXTS; round += 1) {
    const text = hostileText(draw);
    const note = noteOf(text);

    assert.deepEqual(blocksOf(postTextIn(note)), blocksOf(text), JSON.stringify([text, note]));
  }
});
