import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { FILE_ROUTE, itemFileKey } from "../src/core/contract/file-keys.ts";
import { itemNote, noteFileName } from "../src/features/item-note/core/item-note.ts";

const IMAGE = itemFileKey(7, "img-1-0-0.png");
const OTHER_IMAGE = itemFileKey(8, "img-1-0-0.png");

const LAYOUT = {
  full: `---
id: 7
aliases: ["A *plain* title"]
source: "reddit"
url: "https://www.reddit.com/comments/abc"
author: "asker"
community: "r/science"
posted: "2023-11-14T22:13:20.000Z"
saved: "2023-11-14T22:15:00.000Z"
fetched: ""
topic: "Storage"
tags: ["sqlite", "backup"]
---

# A \\*plain\\* title

## Key points

- The first point
- The second point

## From the comments

- What a reply adds

## Highlights

> A sentence that is still there

> A sentence that is gone

*The item’s text changed. This passage is missing or appears more than once.*

Ask \\*Selin\\*
about it.

## Note

What the owner wrote.

## Original post

\`\`\`
A *pasted* post.
\`\`\`

## Comments

> **u/someone**
>
> A reply.
>
> > *Not shown: The digest didn’t keep this comment.*
`,
  sparse: `---
id: 8
source: "x"
url: "https://x.com/i/status/1"
author: ""
community: ""
posted: ""
saved: "2023-11-14T22:15:00.000Z"
fetched: "2023-11-14T22:16:40.000Z"
topic: ""
tags: []
---

# Untitled

## Key points

- One point
  on two lines

## Original post

![other](img-1-0-0.png)

## Comments

> See &#91;&#91;Index]].
>
> The end.

> *Not shown: Further replies weren’t saved.*
`,
};

describe("the layout of an Item note", () => {
  it("holds every part of a full Item and leaves out the parts that a sparse one lacks", () => {
    const full = itemNote(
      {
        id: 7,
        source: "reddit",
        kind: "reddit-post",
        url: "https://www.reddit.com/comments/abc",
        author: "asker",
        community: "science",
        postedAt: 1_700_000_000_000,
        savedAt: 1_700_000_100_000,
        fetchedAt: null,
        topic: "Storage",
        tags: ["sqlite", "backup"],
        title: "A *plain* title",
        keyPoints: ["The first point", "The second point"],
        fromComments: ["What a reply adds"],
        highlights: [
          { exact: "A sentence that is still there", note: null, found: true },
          { exact: "A sentence that is gone", note: "Ask *Selin*\nabout it.", found: false },
        ],
        note: "What the owner wrote.",
        postText: "A *pasted* post.",
        storedImages: [IMAGE],
        comments: [
          {
            kind: "comment",
            id: "a",
            parentId: null,
            depth: 0,
            author: "someone",
            byAuthor: false,
            body: "A reply.",
            postedAt: null,
          },
          { kind: "stub", id: "b", parentId: "a", depth: 1, reason: "not-kept" },
        ],
      },
      (image) => image.split("/").at(-1),
    );
    const sparse = itemNote(
      {
        id: 8,
        source: "x",
        kind: "x-post",
        url: "https://x.com/i/status/1",
        author: null,
        community: null,
        postedAt: null,
        savedAt: 1_700_000_100_000,
        fetchedAt: 1_700_000_200_000,
        topic: null,
        tags: [],
        title: null,
        keyPoints: ["One point\non two lines"],
        fromComments: [],
        highlights: [],
        note: null,
        postText: `![other](${FILE_ROUTE}${OTHER_IMAGE})`,
        storedImages: [OTHER_IMAGE],
        comments: [
          {
            kind: "comment",
            id: "a",
            parentId: null,
            depth: 0,
            author: null,
            byAuthor: false,
            body: "See [[Index]].\n\nThe end.",
            postedAt: null,
          },
          { kind: "more", id: "b", parentId: null, depth: 0 },
        ],
      },
      (image) => image.split("/").at(-1),
    );

    assert.deepEqual({ full, sparse }, LAYOUT);
  });
});

const noteBodyOf = (keyPoint: string, postText: string) =>
  itemNote(
    {
      id: 9,
      source: "other",
      kind: "link",
      url: "https://example.com/",
      author: null,
      community: null,
      postedAt: null,
      savedAt: 1_700_000_100_000,
      fetchedAt: null,
      topic: null,
      tags: [],
      title: "A title",
      keyPoints: [keyPoint],
      fromComments: [],
      highlights: [],
      note: null,
      postText,
      storedImages: [],
      comments: [],
    },
    (image) => image.split("/").at(-1),
  )
    .split("# A title\n\n")
    .at(-1);

it("shows the words of a key point and a post as words, not as formatting that a note app hides or draws", () => {
  assert.equal(
    noteBodyOf("Uses *stars*, <b>tags</b> and [[a link]].", "Use %%cell magic%% in notebooks."),
    `## Key points

- Uses \\*stars\\*, &lt;b\\>tags&lt;/b\\> and \\[\\[a link\\]\\].

## Page text

Use &#37;&#37;cell magic&#37;&#37; in notebooks.
`,
  );
  assert.equal(
    noteBodyOf("Short.", "See ![a *drawing*](javascript:alert) here."),
    "## Key points\n\n- Short.\n\n## Page text\n\nSee a drawing here.\n",
  );
  assert.equal(
    noteBodyOf("Short.", String.raw`A Vec\<String\> holds 1 \< 2.`),
    String.raw`## Key points

- Short.

## Page text

A Vec&lt;String\> holds 1 &lt; 2.
`,
  );
});

it("leaves out the heading of a post whose text is blank", () => {
  assert.equal(noteBodyOf("Short.", " \n "), "## Key points\n\n- Short.\n");
});

it("names a note file by its title in any script, cut at 80 characters and 240 bytes", () => {
  const names: ReadonlyArray<readonly [string | null, string]> = [
    ["Backing up: SQLite, safely!", "backing-up-sqlite-safely"],
    ["Yedekleme ÇOK önemli", "yedekleme-çok-önemli"],
    ["İstanbul'da Yapay Zekâ", "istanbul-da-yapay-zekâ"],
    ["TÜRKİYE İÇİN BİR PLAN", "türkiye-için-bir-plan"],
    ["❤️ Love letters to SQLite", "love-letters-to-sqlite"],
    ["1️⃣ First steps ✔️", "1-first-steps"],
    ["⚠️", "item"],
    ["バックアップの方法", "バックアップの方法"],
    ["วิธีสำรองข้อมูล", "วิธีสำรองข้อมูล"],
    ["a".repeat(100), "a".repeat(80)],
    [`${"a".repeat(79)} b`, "a".repeat(79)],
    ["𠀋".repeat(70), "𠀋".repeat(60)],
    ["?!", "item"],
    [null, "item"],
  ];

  assert.deepEqual(
    names.map(([title]) => noteFileName(title)),
    names.map(([, slug]) => `note-${slug}.md`),
  );
});
