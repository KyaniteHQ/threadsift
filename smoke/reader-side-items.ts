import type { Locator, Page } from "@playwright/test";

import { NOTE_TITLE } from "../src/core/contract/reader-text.ts";
import { CONTENTS_TITLE } from "../web/src/reader-text.ts";
import { heldGet } from "./held-reads.ts";
import { reply } from "./reader-items.ts";

export const SIDE_VIEWPORT = { width: 1920, height: 1080 };

const PARAGRAPH = "A long page keeps its last section below the first screen of the Reader.";

export const LONG_PAGE = {
  url: "https://example.com/guides/reader-side-column",
  page: {
    markdown: Array.from({ length: 60 }, () => PARAGRAPH).join("\n\n"),
    title: "A long page read beside its side column",
  },
  digest: {
    title: "A long page read beside its side column",
    topic: "Databases",
    tags: ["sqlite"],
    summary: "The page is long.\nIts last section starts below the first screen.",
    keyPoints: ["Contents marks the section being read"],
  },
};

const POST_ID = "3000000000000000101";

export const PLACE_PAGE = {
  url: "https://example.com/guides/reader-side-place",
  page: { ...LONG_PAGE.page, title: "A long page the Reader returns to" },
  digest: { ...LONG_PAGE.digest, title: "A long page the Reader returns to" },
};

export const REPLY = "Run the backup command, then check that the copy opens.";

export const THREAD = {
  url: `https://x.com/someone/status/${POST_ID}`,
  content: JSON.stringify({
    post: {
      id: POST_ID,
      author: "someone",
      text: "Which backup do you trust for a database file that is in use?",
      postedAt: "2026-03-06T09:00:00Z",
      replies: 3,
    },
    replies: [
      reply("3000000000000000111", POST_ID, "bob", REPLY),
      reply("3000000000000000112", POST_ID, "bob", "The same works from a script."),
      reply("3000000000000000113", POST_ID, "bob", "lol"),
    ],
  }),
  digest: {
    title: "A thread read beside its side column",
    topic: "Databases",
    tags: ["sqlite"],
    summary: "Use the backup command.\nCheck the copy.",
    keyPoints: ["The copy must open"],
    keptComments: ["3000000000000000111", "3000000000000000112"],
  },
};

const SECTION_BODY = Array.from({ length: 10 }, () => PARAGRAPH).join("\n\n");

const section = (heading: string) => `${heading}\n\n${SECTION_BODY}`;

const LOGO =
  '<img src="https://example.com/terminal.svg" width="24" height="24" style="vertical-align: middle">';

export const HEADED_PAGE = {
  url: "https://example.com/guides/reader-side-headings",
  page: {
    markdown: [
      "## Install",
      "### Linux",
      "### macOS",
      "## Back up",
      "### Online",
      "### Offline",
      "## Restore",
      "### Verify",
      `## ${LOGO} Quickstart`,
      `### ${LOGO}`,
      "## Array<T>",
    ]
      .map((heading) => section(heading))
      .join("\n\n"),
    title: "A page with headings",
  },
  digest: {
    title: "A page with headings",
    topic: "Databases",
    tags: ["sqlite"],
    summary: "The page has three sections.\nEach section has parts.",
    keyPoints: ["Contents lists the headings"],
  },
};

export const HEADED_ENTRIES = [
  "Install",
  "Linux",
  "macOS",
  "Back up",
  "Online",
  "Offline",
  "Restore",
  "Verify",
  "Quickstart",
  "Array<T>",
];

const PART_COUNT = 13;

export const PARTS = Array.from({ length: PART_COUNT }, (_, at) => `Part ${String(at + 1)}`);

export const MANY_PAGE = {
  url: "https://example.com/guides/reader-side-many-headings",
  page: {
    markdown: [...PARTS.map((part) => `## ${part}`), "### Detail 1", "### Detail 2", "### Detail 3"]
      .map((heading) => section(heading))
      .join("\n\n"),
    title: "A page with many headings",
  },
  digest: {
    title: "A page with many headings",
    topic: "Databases",
    tags: ["sqlite"],
    summary: "The page has thirteen sections.\nThree of them have parts.",
    keyPoints: ["Contents lists the sections"],
  },
};

const BARE_ID = "rside1";

export const BARE_COMMENT =
  "Run sqlite3 app.db '.backup copy.db' while writers are busy, then check the copy.";

const bareComment = (id: string, parent: string) => ({
  kind: "t1",
  data: {
    id,
    author: "bob",
    body: `${BARE_COMMENT} ${id}`,
    parent_id: parent,
    score: 3,
    created_utc: 1_700_000_100,
    replies: "",
  },
});

export const BARE_THREAD = {
  url: `https://www.reddit.com/r/links/comments/${BARE_ID}/a_post/`,
  content: JSON.stringify([
    {
      kind: "Listing",
      data: {
        children: [
          {
            kind: "t3",
            data: {
              id: BARE_ID,
              title: "A link post read beside its side column",
              author: "poster",
              subreddit: "links",
              selftext: "",
              created_utc: 1_700_000_000,
              num_comments: 2,
              is_self: false,
              url: "http://127.0.0.1:9/page",
            },
          },
        ],
      },
    },
    {
      kind: "Listing",
      data: { children: [bareComment("c1", `t3_${BARE_ID}`), bareComment("c2", `t3_${BARE_ID}`)] },
    },
  ]),
};

export const REASON = "Both cover a backup of a database file in use.";

export const FIRST_NOTE = "Check the copy before trusting it.";

export const SECOND_NOTE = "Check the copy before trusting it, then delete the old file.";

export const reader = (page: Page) => page.locator(".reader");

export const contents = (page: Page) =>
  page.getByRole("navigation", { name: CONTENTS_TITLE, exact: true });

export const entry = (page: Page, name: string) => contents(page).getByRole("button", { name });

export const CURRENT = ["aria-current", "location"] as const;

export const noteField = (page: Page) =>
  page.getByRole("textbox", { name: NOTE_TITLE, exact: true });

export const headingEntry = (page: Page, name: string) =>
  contents(page).getByRole("button", { name, exact: true });

export const heightOf = (field: Locator) =>
  field.evaluate((element) => element.getBoundingClientRect().height);

export const hint = (page: Page) => reader(page).locator(".rd-key-hint");

export function holdDetail(page: Page, id: number) {
  const held = heldGet();
  const detail = (url: URL) => url.pathname === `/api/items/${String(id)}`;

  return {
    hold: () => page.route(detail, held.hold),
    release: held.release,
    drop: () => page.unroute(detail, held.hold),
  };
}

export const openFromList = (page: Page, title: string) =>
  page.locator("article.it").filter({ hasText: title }).getByRole("link").first().click();

export const afterTwoFrames = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((done) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            done();
          });
        });
      }),
  );
