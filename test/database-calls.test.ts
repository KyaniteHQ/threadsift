import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it, vi } from "vitest";

import { executeClaimed } from "../src/core/compose/jobs.ts";
import { fakeAnswer } from "../tools/sample-instance/fake-claude.ts";
import { openJobOfKind } from "./bot-task-fixtures.ts";
import { countedCalls } from "./database-calls.ts";
import { exportedZip, savedLibrary, stoppedExport } from "./export-restore-fixtures.ts";
import { fakeModel } from "./fake-model.ts";
import { generationOf } from "./grok-bot-provider-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { paste, saveProvider } from "./library-fixtures.ts";
import type { Listening } from "./loopback-server.ts";
import { outsideServer } from "./outside-server.ts";
import { restoredDone, startedRestore } from "./restore-fixtures.ts";
import { answers, page } from "./waiting-fixtures.ts";

const MOST = {
  oneLink: 3,
  onePage: 2,
  newLinks: 6,
  knownLinks: 4,
  digest: 8,
  exporting: 22,
  restoring: 50,
} as const;

const LINKS = Array.from({ length: 100 }, (_, at) => ({
  url: `https://new.invalid/${String(at)}`,
}));

const GONE = "https://gone.invalid/";

const DIGEST = {
  title: "A Digest of the model",
  topic: "Backups",
  tags: ["backups"],
  language: "en",
  keyPoints: ["One point"],
  fromComments: [],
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
  let model: Listening;
  let web: Awaited<ReturnType<typeof outsideServer>>;

  beforeEach(async () => {
    web = await outsideServer(
      (url) => (url.startsWith(GONE) ? answers(404) : page()),
      ["new.invalid", "gone.invalid"],
    );
    model = await fakeModel(() => fakeAnswer(DIGEST));
    instance = await Instance.start({
      secretKey: SECRET_KEY,
      fakeAiAddress: model.url,
      network: web.network,
    });
    await instance.setUp();
  });

  afterEach(async () => {
    await instance.close();
    await model.stop();
    await web.stop();
  });

  const holdTheJobLoop = () => {
    vi.spyOn(instance.core.jobs, "enqueue").mockResolvedValue();
    vi.spyOn(instance.core.jobs, "wake").mockImplementation(() => {});
  };

  it("saves one link", async () => {
    holdTheJobLoop();

    using counted = await countedCalls(instance);
    const answer = await counted.during(() => instance.send("POST", "/api/v1/items", LINKS[0]));

    assert.equal(answer.status, 201, answer.body);
    atMost(MOST.oneLink, counted.firstStatements());
  });

  it("finds the Item of a link that is written another way", async () => {
    holdTheJobLoop();
    await instance.send("POST", "/api/v1/items", LINKS[0]);

    using counted = await countedCalls(instance);
    const answer = await counted.during(() =>
      instance.send("POST", "/api/v1/items", { url: `${String(LINKS[0]?.url)}/` }),
    );

    assert.equal(answer.status, 200, answer.body);
    atMost(MOST.oneLink, counted.firstStatements());
  });

  it("saves one page that the Extension sent", async () => {
    holdTheJobLoop();

    using counted = await countedCalls(instance);
    const answer = await counted.during(() =>
      instance.send("POST", "/api/v1/items", {
        ...LINKS[0],
        page: { title: "Sent", markdown: "The words of a page that a tab showed. ".repeat(40) },
      }),
    );

    assert.equal(answer.status, 201, answer.body);
    atMost(MOST.onePage, counted.firstStatements());
  });

  it("saves 100 new links, and answers them again when they are known", async () => {
    holdTheJobLoop();

    using first = await countedCalls(instance);
    const added = await first.during(() =>
      instance.send("POST", "/api/v1/items/batch", { links: LINKS }),
    );

    assert.equal(added.status, 200, added.body);
    atMost(MOST.newLinks, first.firstStatements());

    using second = await countedCalls(instance);
    const known = await second.during(() =>
      instance.send("POST", "/api/v1/items/batch", { links: LINKS }),
    );

    assert.equal(known.status, 200, known.body);
    atMost(MOST.knownLinks, second.firstStatements());
  });

  it("saves 100 links of which every other one is gone", async () => {
    holdTheJobLoop();

    using counted = await countedCalls(instance);
    const answer = await counted.during(() =>
      instance.send("POST", "/api/v1/items/batch", {
        links: LINKS.map(({ url }, at) => ({ url: at % 2 === 0 ? url : `${GONE}${String(at)}` })),
      }),
    );

    assert.equal(answer.status, 200, answer.body);
    assert.equal(await instance.itemTotal(), LINKS.length / 2);
    atMost(MOST.newLinks, counted.firstStatements());
  });

  it("writes one Digest", async () => {
    const itemId = await paste(instance, "one", { title: "One", noDigest: true });

    holdTheJobLoop();
    await saveProvider(instance);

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
    await exporting.during(() => instance.send("POST", "/api/export"));

    const { state } = await stoppedExport(instance);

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
