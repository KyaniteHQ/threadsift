import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it, vi } from "vitest";

import { executeClaimed } from "../src/core/compose/jobs.ts";
import { ExportStatusSchema, StartedExportSchema } from "../src/core/contract/export-contract.ts";
import { openJobOfKind } from "./bot-task-fixtures.ts";
import { chatModel } from "./chat-model.ts";
import { countedCalls } from "./database-calls.ts";
import { exportedZip, savedLibrary } from "./export-restore-fixtures.ts";
import { generationOf } from "./grok-bot-provider-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { paste, saveProvider, until } from "./library-fixtures.ts";
import { restoredDone, startedRestore } from "./restore-fixtures.ts";

const MOST = {
  read: 2,
  oneLink: 2,
  newLinks: 6,
  knownLinks: 4,
  digest: 8,
  exporting: 22,
  restoring: 50,
} as const;

const READS = [
  "/api/items",
  "/api/items?q=one",
  "/api/items/1",
  "/api/topics",
  "/api/topics/backups",
  "/api/highlights",
  "/api/highlights?q=one",
];

const LINKS = Array.from({ length: 100 }, (_, at) => ({
  url: `https://new.invalid/${String(at)}`,
}));

const DIGEST = {
  title: "A Digest of the model",
  topic: "Backups",
  tags: ["backups"],
  summary: "What the page says.",
  keyPoints: ["One point"],
  keptComments: [],
};

const SAVED = { inlineText: 20, linkOnly: 0, fileText: 1 };

function atMost(most: number, made: ReadonlyArray<string>): void {
  assert.ok(made.length > 0, "the calls are counted");
  assert.ok(
    made.length <= most,
    [`${String(made.length)} calls, at most ${String(most)}:`, ...made].join("\n").slice(0, 8000),
  );
}

describe("the database calls of an action, each of which waits on Cloudflare", () => {
  let instance: Instance;

  beforeEach(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  afterEach(() => instance.close());

  const holdTheJobLoop = () => {
    vi.spyOn(instance.core.jobs, "enqueue").mockResolvedValue();
    vi.spyOn(instance.core.jobs, "wake").mockImplementation(() => {});
  };

  it.each(READS)("GET %s: the session and one batch", async (path) => {
    await paste(instance, "one", { title: "One", topic: "Backups" });

    using counted = await countedCalls(instance);
    const answer = await counted.during(() => instance.send("GET", path));

    assert.equal(answer.status, 200, answer.body);
    atMost(MOST.read, counted.firstStatements());
  });

  it("saves one link", async () => {
    holdTheJobLoop();

    using counted = await countedCalls(instance);
    const answer = await counted.during(() => instance.send("POST", "/api/items", LINKS[0]));

    assert.equal(answer.status, 201, answer.body);
    atMost(MOST.oneLink, counted.firstStatements());
  });

  it("saves 100 new links, and answers them again when they are known", async () => {
    holdTheJobLoop();

    using first = await countedCalls(instance);
    const added = await first.during(() =>
      instance.send("POST", "/api/items/batch", { links: LINKS }),
    );

    assert.equal(added.status, 200, added.body);
    atMost(MOST.newLinks, first.firstStatements());

    using second = await countedCalls(instance);
    const known = await second.during(() =>
      instance.send("POST", "/api/items/batch", { links: LINKS }),
    );

    assert.equal(known.status, 200, known.body);
    atMost(MOST.knownLinks, second.firstStatements());
  });

  it("writes one Digest", async (t) => {
    const model = await chatModel(() => DIGEST);

    t.onTestFinished(() => model.stop());

    const itemId = await paste(instance, "one", { title: "One", noDigest: true });

    holdTheJobLoop();
    await saveProvider(instance, `${model.url}/v1`);

    const job = await openJobOfKind(instance, {
      kind: "digest",
      itemId,
      attemptGeneration: generationOf(instance, itemId),
    });

    using counted = await countedCalls(instance);
    await counted.during(() => executeClaimed(instance.core, job));

    assert.equal(instance.database.rowCount("digests", "title = ?", DIGEST.title), 1);
    atMost(MOST.digest, counted.firstStatements());
  });

  it("exports 21 Items, and restores them", async (t) => {
    vi.spyOn(performance, "now").mockReturnValue(performance.now());
    await savedLibrary(instance, SAVED);

    using exporting = await countedCalls(instance);
    await exporting.during(() => instance.read("POST", "/api/export", StartedExportSchema));

    const { state } = await until(
      "the Export has stopped running",
      () => instance.read("GET", "/api/export", ExportStatusSchema),
      (status) => status.state !== "running",
    );

    assert.equal(state, "ready");
    atMost(MOST.exporting, exporting.firstStatements());

    const zip = await exportedZip(instance);
    const target = await Instance.start();

    t.onTestFinished(() => target.close());
    await target.setUp();

    using restoring = await countedCalls(target);
    await restoring.during(() => startedRestore(target, zip));
    await restoredDone(target);
    atMost(MOST.restoring, restoring.firstStatements());
  });
});
