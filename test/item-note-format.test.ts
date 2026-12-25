import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { FILE_ROUTE, itemFileKey } from "../src/core/contract/file-keys.ts";
import { ITEM_NOTE_FORMAT, itemNote } from "../src/features/item-note/core/item-note.ts";

const IMAGE = itemFileKey(7, "img-1-0-0.png");

const LAYOUTS: Readonly<Record<number, string>> = {
  1: `---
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
};

describe("the layout of an Item note", () => {
  it("changes only together with ITEM_NOTE_FORMAT, which has the Vault write its notes again", () => {
    const note = itemNote(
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

    assert.equal(note, LAYOUTS[ITEM_NOTE_FORMAT], "raise ITEM_NOTE_FORMAT and add its layout here");
  });
});
