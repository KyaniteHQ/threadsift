import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { commentsViewOf } from "../src/core/contract/comment-view.ts";
import type { CommentRow, ThreadReport } from "../src/core/contract/comment-view.ts";
import { selectorIn } from "./highlight-selector.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import type { Json } from "./instance.ts";
import { FACT, readerOf, threadOf } from "./reader-thread-fixtures.ts";
import { DIGEST } from "./x-thread-client.ts";

describe("the Reader shows the comments that pass the script's first step until a Digest covers the thread, then the Kept ones", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  afterAll(() => instance.close());

  const { paste: send, listed, nodes, view } = readerOf(() => instance);

  const paste = async (id: string, extra: Readonly<Record<string, Json>>) => {
    const saved = await send(id, extra);

    await instance.settledItem(saved);

    return saved;
  };

  it("shows the Kept comments, named in any letter case, the stub of a dropped parent once a Digest covers the thread, also after Digests of another Item", async () => {
    const id = await paste("kept1", {
      content: threadOf("kept1"),
      digest: { ...DIGEST, keptComments: ["T1_C3"] },
    });

    const row = await listed(id);

    assert.deepEqual(await view(id), {
      filter: "kept",
      count: { filter: "kept", shown: 1, kept: 1, total: 6 },
    });
    assert.deepEqual(await nodes(id), ["stub:c2", "comment:c3"]);
    assert.deepEqual(row?.commentCount, { filter: "kept", shown: 1, kept: 1, total: 6 });
    assert.equal((await instance.detail(id)).comments.kept, 1);

    const other = { digest: { ...DIGEST, keptComments: ["c6"] } };

    await paste("other1", { content: threadOf("other1"), ...other });
    await paste("other1", { content: threadOf("other1", { selftext: "An edit." }), ...other });

    assert.deepEqual(await nodes(id), ["stub:c2", "comment:c3"]);
  });

  it("lets the owner keep a Highlight on a comment the Reader shows, named in any letter case, refuses one on a comment it does not show, and keeps the shown one, still attached, after a Digest drops it and a Paste brings no Digest", async () => {
    const id = await paste("mark1", { content: threadOf("mark1") });
    const detail = await instance.detail(id);

    assert.deepEqual(await nodes(id), ["comment:c1", "stub:c2", "comment:c3", "comment:c6"]);
    assert.deepEqual((await listed(id))?.commentCount, {
      filter: "unfiltered",
      shown: 3,
      total: 6,
    });
    assert.partialDeepStrictEqual(detail.comments.nodes[0], { id: "c1", points: 3 });

    const path = `/api/items/${String(id)}/highlights`;
    const revision = detail.highlights.revisions.comments;

    assert.ok(revision !== undefined, "the Reader names the revision of the comments");
    const body = `${FACT} First.`;
    const selector = selectorIn(body, "sqlite3 app.db");

    const shown = await instance.send("POST", path, {
      target: { kind: "comment", commentId: "c1" },
      revision,
      selector,
    });

    assert.equal(shown.status, 201, shown.body);

    const prefixed = await instance.send("POST", path, {
      target: { kind: "comment", commentId: "t1_c1" },
      revision,
      selector,
    });

    assert.equal(prefixed.status, 400, prefixed.body);

    const upper = await instance.send("POST", path, {
      target: { kind: "comment", commentId: "C1" },
      revision,
      selector,
    });

    assert.equal(upper.status, 200, upper.body);
    assert.equal(upper.body, shown.body);

    const hidden = await instance.send("POST", path, {
      target: { kind: "comment", commentId: "c5" },
      revision,
      selector: { exact: "lol", prefix: "", suffix: "", hint: 0 },
    });

    assert.equal(hidden.status, 404);

    await paste("mark1", {
      content: threadOf("mark1"),
      digest: { ...DIGEST, keptComments: ["c6"] },
    });

    assert.deepEqual(await nodes(id), ["comment:c1", "comment:c6"]);
    assert.deepEqual((await listed(id))?.commentCount, {
      filter: "kept",
      shown: 2,
      kept: 1,
      total: 6,
    });

    await paste("mark1", { content: threadOf("mark1") });

    assert.deepEqual(
      (await instance.detail(id)).highlights.items.map(({ status }) => status),
      ["attached"],
    );
  });
});

const COMMENT: CommentRow = {
  source: "reddit",
  id: "c1",
  parentId: null,
  depth: 0,
  kind: "comment",
  eligible: true,
  kept: false,
  readable: true,
  author: null,
  byAuthor: false,
  body: "A comment.",
  score: 1,
  postedAt: null,
};

const causeOf = (outcome: ThreadReport["digest"]["outcome"], stored: boolean, provider = true) => {
  const { view } = commentsViewOf([COMMENT], {
    reported: null,
    archive: null,
    published: false,
    digest: { outcome, stored, provider, eligible: true },
  });

  return view.filter === "unfiltered" ? view.cause : view.filter;
};

it("shows the place of a parent that was not saved before its reply", () => {
  const { nodes } = commentsViewOf([{ ...COMMENT, id: "b", parentId: "a" }], {
    reported: null,
    archive: null,
    published: false,
    digest: { outcome: "none", stored: false, provider: true, eligible: true },
  });

  assert.deepEqual(
    nodes.map(({ kind, id }) => [kind, id]),
    [
      ["stub", "a"],
      ["comment", "b"],
    ],
  );
});

it("names why the comments are unfiltered, a running or failed Digest before an older stored one", () => {
  assert.deepEqual(
    [
      causeOf("pending", true),
      causeOf("failed", true),
      causeOf("none", true),
      causeOf("none", false),
      causeOf("none", false, false),
    ],
    ["pending", "failed", "older", "not-run", "no-provider"],
  );
});
