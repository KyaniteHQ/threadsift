import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { FILE_ROUTE, itemFileKey } from "../src/core/contract/file-keys.ts";
import {
  ITEM_NOTE_FORMAT,
  itemNote,
  noteFileName,
} from "../src/features/item-note/core/item-note.ts";

const IMAGE = itemFileKey(7, "img-1-0-0.png");
const OMITTED = itemFileKey(8, "img-1-0-0.png");

const LAYOUTS: Readonly<Record<number, Readonly<{ full: string; sparse: string }>>> = {
  2: {
    full: `---
id: 7
aliases: ["A *plain* title"]
source: "reddit"
url: "https://www.reddit.com/comments/abc"
author: "asker"
community: "science"
posted: "2023-11-14T22:13:20.000Z"
saved: "2023-11-14T22:15:00.000Z"
fetched: ""
topic: "Storage"
tags: ["sqlite", "backup"]
---

# A \\*plain\\* title

## Summary

What the thread says.

## Key points

- The first point
- The second point

## Highlights

> A sentence that is still there

> A sentence that is gone

*The item’s text changed. This passage is missing or appears more than once.*

## Note

What the owner wrote.

## Original post

The post.

![shot](img-1-0-0.png)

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

Topic: [[Threadsift/topics/topic-1|Storage]]

## Key points

- One point
  on two lines

## Original post



## Comments

> See &#91;&#91;Index]].
>
> The end.

> *Not shown: Further replies weren’t saved.*
`,
  },
};

describe("the layout of an Item note", () => {
  it("changes only together with ITEM_NOTE_FORMAT, which has the Vault write its notes again", () => {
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
        summary: "What the thread says.",
        keyPoints: ["The first point", "The second point"],
        highlights: [
          { exact: "A sentence that is still there", found: true },
          { exact: "A sentence that is gone", found: false },
        ],
        note: "What the owner wrote.",
        postText: `The post.\n\n![shot](${FILE_ROUTE}${IMAGE})`,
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
            points: 5,
          },
          { kind: "stub", id: "b", parentId: "a", depth: 1, reason: "not-kept" },
        ],
      },
      { links: [], omittedImages: [] },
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
        summary: null,
        keyPoints: ["One point\non two lines"],
        highlights: [],
        note: null,
        postText: `![gone](${FILE_ROUTE}${OMITTED})`,
        storedImages: [OMITTED],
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
            likes: null,
          },
          { kind: "more", id: "b", parentId: null, depth: 0 },
        ],
      },
      { links: ["Topic: [[Threadsift/topics/topic-1|Storage]]", ""], omittedImages: [OMITTED] },
    );

    assert.deepEqual(
      { full, sparse },
      LAYOUTS[ITEM_NOTE_FORMAT],
      "raise ITEM_NOTE_FORMAT and add its layouts here",
    );
  });
});

const noteBodyOf = (summary: string, postText: string) =>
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
      summary,
      keyPoints: [],
      highlights: [],
      note: null,
      postText,
      storedImages: [],
      comments: [],
    },
    { links: [], omittedImages: [] },
  )
    .split("# A title\n\n")
    .at(-1);

it("shows the words of a summary and a post as words, not as formatting that Obsidian hides or draws", () => {
  assert.equal(
    noteBodyOf("Uses *stars*, <b>tags</b> and [[a link]].", "Use %%cell magic%% in notebooks."),
    `## Summary

Uses \\*stars\\*, &lt;b\\>tags&lt;/b\\> and \\[\\[a link\\]\\].

## Page text

Use &#37;&#37;cell magic&#37;&#37; in notebooks.
`,
  );
  assert.equal(
    noteBodyOf("Short.", "See ![a *drawing*](javascript:alert) here."),
    "## Summary\n\nShort.\n\n## Page text\n\nSee a drawing here.\n",
  );
});

it("leaves out the heading of a post whose text is blank", () => {
  assert.equal(noteBodyOf("Short.", " \n "), "## Summary\n\nShort.\n");
});

it("names a note file by its title in any script, cut at 80 characters and 240 bytes", () => {
  const names: ReadonlyArray<readonly [string | null, string]> = [
    ["Backing up: SQLite, safely!", "backing-up-sqlite-safely"],
    ["Yedekleme ÇOK önemli", "yedekleme-çok-önemli"],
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
