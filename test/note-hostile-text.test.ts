import assert from "node:assert/strict";

import { it } from "vitest";

import { markdownTree } from "../src/core/kernel/markdown-images.ts";
import type { MarkdownNode } from "../src/core/kernel/markdown-images.ts";
import { itemNote } from "../src/features/item-note/core/item-note.ts";
import type { ItemNoteInput } from "../src/features/item-note/core/item-note.ts";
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
  "digests.from_comments",
  "digests.key_points",
  "digests.title",
  "highlights.exact",
  "highlights.note",
  "items.post_text",
  "items.title",
  "notes.body",
  "thread_comments.author",
  "thread_comments.body",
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

const ACTING_ADDRESS = /^(?!https?:|mailto:)[a-z][\d+.a-z-]*:/iu;

const DANGERS = {
  "raw HTML": ["html"],
  "a picture from the web": ["image", "imageReference"],
  "a link that starts another program": ["link", "definition"],
} as const;

const NOTE_APP_SYNTAX = "syntax of a note app";

const NOTE_APP_MARKS = /\[\[|%%/u;

const ESCAPE = "an escape that the reader sees";

function acts({ type, url }: MarkdownNode, types: ReadonlyArray<string>): boolean {
  return (
    types.includes(type) && (url === undefined || type === "image" || ACTING_ADDRESS.test(url))
  );
}

function dangersIn(note: string): ReadonlyArray<string> {
  const { nodes } = markdownTree(note);

  return [
    ...Object.entries(DANGERS)
      .filter(([, types]) => nodes.some((node) => acts(node, types)))
      .map(([danger]) => danger),
    ...(NOTE_APP_MARKS.test(note) && NOTE_APP_MARKS.test(rawTexts(note)) ? [NOTE_APP_SYNTAX] : []),
    ...(nodes.some(({ type, value }) => type === "text" && /&#\d+;/u.test(value ?? ""))
      ? [ESCAPE]
      : []),
  ];
}

type Library = Awaited<ReturnType<typeof notedLibrary>>;

async function shownColumns(library: Library) {
  const shown = new Map<string, ReadonlyArray<number>>();

  for (const column of library.textColumns) {
    library.write(column, () => MARKER);

    const notes = await library.notes();
    const holding = notes.filter(({ text }) => text.includes(MARKER));

    if (holding.length > 0) {
      shown.set(
        column,
        holding.map(({ id }) => id),
      );
    }

    library.restore(column);
  }

  return shown;
}

async function dangersOf(library: Library, column: string, itemIds: ReadonlyArray<number>) {
  const draw = drawing(7);
  const found = new Map<string, string>();

  for (let round = 0; round < (MARKDOWN_ROUNDS[column] ?? ROUNDS); round += 1) {
    const texts: Array<string> = [];

    library.write(column, () => {
      const text = hostileText(draw);

      texts.push(text);

      return text;
    });

    for (const note of await library.notes(itemIds)) {
      for (const danger of dangersIn(withoutFrontMatter(note.text))) {
        const place = `${column} becomes ${danger}`;

        if (!found.has(place)) found.set(place, JSON.stringify(texts));
      }
    }
  }

  library.restore(column);

  return found;
}

it("text of a stranger in any column that a note of the Export shows stays text", async () => {
  await using library = await notedLibrary();
  const shown = await shownColumns(library);

  assert.deepEqual(
    SHOWN_AT_LEAST.filter((column) => !shown.has(column)),
    [],
    "the notes of notedLibrary no longer show these columns, so nothing checks them",
  );

  const found: Array<readonly [string, string]> = [];

  for (const [column, itemIds] of shown) {
    found.push(...(await dangersOf(library, column, itemIds)));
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

const noteOf = (postText: string, words: Partial<ItemNoteInput> = {}) =>
  itemNote(
    {
      id: 9,
      source: "x",
      kind: "x-post",
      url: "https://example.com/",
      author: null,
      community: null,
      postedAt: null,
      savedAt: 1,
      fetchedAt: null,
      topic: null,
      tags: [],
      title: null,
      keyPoints: [],
      fromComments: [],
      highlights: [],
      note: null,
      postText,
      storedImages: [],
      comments: [],
      ...words,
    },
    (image) => image.split("/").at(-1),
  );

it("a post keeps its lists, quotes and code when its raw HTML becomes text", () => {
  const draw = drawing(11);

  for (let round = 0; round < TEXTS; round += 1) {
    const text = hostileText(draw);
    const note = noteOf(text);

    assert.deepEqual(blocksOf(postTextIn(note)), blocksOf(text), JSON.stringify([text, note]));
  }
});

const everywhere = (text: string) =>
  withoutFrontMatter(
    noteOf("", {
      title: text,
      keyPoints: [text],
      fromComments: [text],
      highlights: [{ exact: text, note: text, found: true }],
      note: text,
    }),
  );

const PLACES = 6;

const ADDRESSES = {
  "https://example.test/foo_bar?x=1&y=2#top": "https://example.test/foo_bar?x=1&y=2#top",
  "(https://example.test/~bob/a_(b))": "https://example.test/~bob/a_(b)",
  "“https://example.test/web/*/c_d”": "https://example.test/web/*/c_d",
  '"https://example.test/a_b", he wrote': "https://example.test/a_b",
  "'https://example.test/a_b'.": "https://example.test/a_b",
  "[the page](https://example.test/a_b)": "https://example.test/a_b",
  "[https://example.test/a_b]": "https://example.test/a_b",
  "<https://example.test/a_b>.": "https://example.test/a_b",
  "**https://example.test/a_b**": "https://example.test/a_b",
  "`https://example.test/a_b`": "https://example.test/a_b",
  "https://example.test/?in[name]=a|b_c&token=ab==":
    "https://example.test/?in%5Bname%5D=a%7Cb_c&token=ab=%3D",
  "[https://example.test/?a[b]=1]": "https://example.test/?a%5Bb%5D=1",
  "https://example.test/id_ and c_d": "https://example.test/id%5F",
  "_Read https://example.test/a_b_": "https://example.test/a_b",
  "https://example.test/~": "https://example.test/%7E",
  "https://example.test/?$filter=x&$select=a_b": "https://example.test/?%24filter=x&$select=a_b",
  "https://example.test/?a=1&copy=2": "https://example.test/?a=1&copy=2",
} as const;

it("an address in the words of the owner and the agent opens the page it names", () => {
  for (const [text, address] of Object.entries(ADDRESSES)) {
    const { nodes } = markdownTree(everywhere(text));

    assert.deepEqual(
      nodes.filter(({ type }) => type === "link").map(({ url }) => url),
      Array.from({ length: PLACES }, () => address),
      text,
    );
  }
});

const ADDRESS_PIECES = [
  "https://e.test/",
  "https://e.test/a_b",
  "http://localhost:3000/_a_",
  "https://é.test/_é_",
  "https://_x_/y_z",
  "httpſ://e.test/*word*/",
  "me@example.https://e.test/*word*/",
  "https://",
  "?in[a]=",
  "](javascript:x)",
  "](",
  "]",
  "[",
  '"',
  "'",
  ")",
  "&lt;b&gt;",
  "&copy;",
  "&",
  "==",
  "#top",
  "_",
  "~~",
  "!",
];

const ADDRESS_ROUNDS = 400;

const EMPHASIS = new Set(["delete", "emphasis", "strong"]);

it("hostile text in and around an address stays text", () => {
  const draw = drawing(13);

  for (let round = 0; round < ADDRESS_ROUNDS; round += 1) {
    const text = Array.from({ length: 2 + draw(8) }, () =>
      draw(3) === 0 ? hostileText(draw) : (ADDRESS_PIECES[draw(ADDRESS_PIECES.length)] ?? ""),
    ).join("");
    const note = everywhere(text);

    assert.deepEqual(
      [
        ...dangersIn(note),
        ...markdownTree(note).nodes.flatMap(({ type }) => (EMPHASIS.has(type) ? [type] : [])),
      ],
      [],
      JSON.stringify([text, note]),
    );
  }
});
