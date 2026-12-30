import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { afterAll, beforeAll, describe, it, vi } from "vitest";
import { z } from "zod";

import { bookmarkSync, post } from "./bot-bookmark-sync-harness.ts";
import { ScriptWorld } from "./bot-script-world.ts";
import { pasteThread } from "./bot-skills-examples.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { listening } from "./loopback-server.ts";
import { outsideServer } from "./outside-server.ts";

const STATUS_ID = "1999999999999999001";

const SentLinksSchema = z.object({
  items: z.array(z.object({ id: z.number(), originalUrl: z.string() })),
});

describe("the script checks the connection, saves, searches and lists topics, and prints one word for each answer of a real Instance", () => {
  let world: ScriptWorld;

  const sync = bookmarkSync(() => world);

  const run = async (
    args: ReadonlyArray<string>,
    env: Readonly<Record<string, string>> = world.env(),
  ) => (await world.folder.run(args, env)).word;

  const xPost = () => link("x", `https://x.com/someone/status/${STATUS_ID}`);

  const link = (name: string, text: string) => world.folder.tmpFile(name, text, "txt");

  const read = async <Schema extends z.ZodType>(
    path: string,
    schema: Schema,
  ): Promise<z.infer<Schema>> => {
    const answer = await fetch(`${world.address}${path}`, {
      headers: { Authorization: `Bearer ${world.agentToken}` },
    });

    assert.equal(answer.status, 200);

    return schema.parse(await answer.json());
  };

  const idOf = async (url: string) =>
    (await read("/api/items", SentLinksSchema)).items.find(({ originalUrl }) => originalUrl === url)
      ?.id;

  beforeAll(async () => {
    world = await ScriptWorld.start();
  });

  afterAll(() => world.close());

  it("answers not-configured before any request when the address or the token is missing or the address is more than an origin", async () => {
    const options = { PATH: process.env["PATH"] ?? "" };
    const without = (name: string) => ({ ...world.env(), [name]: "" });

    assert.equal(await run(["check"], without("THREADSIFT_URL")), "not-configured");
    assert.equal(await run(["check"], without("THREADSIFT_AGENT_TOKEN")), "not-configured");
    assert.equal((await world.folder.run(["check"], options)).word, "not-configured");

    const addresses = [
      `${world.address}/x`,
      "https://good.example?x=",
      "https://good.example#a",
      "https://user@evil.example",
      String.raw`https://good.example\@evil`,
      "http://good.example:80",
    ];

    assert.deepEqual(
      await Promise.all(addresses.map((address) => run(["check"], world.env(address)))),
      addresses.map(() => "not-configured"),
    );
  });

  it("saves a new link as ok with the Item's id and its path in the library, and no part of THREADSIFT_URL, answers duplicate with the same id and path for the same link, invalid with the reasons for a link the Instance refuses and bad-input for text that is not a link, and deletes every file it was given", async (t) => {
    const saved = "https://first.test/threadsift-script";
    const first = await world.folder.made("link", saved, "txt");

    const refused = await world.folder.run(
      ["save", link("refused", "http://127.0.0.1/")],
      world.env(),
    );

    const added = await run(["save", first]);
    const id = await idOf(saved);

    assert.notEqual(id, undefined);
    assert.equal(added, `ok ${String(id)} /items/${String(id)}`);
    assert.equal(existsSync(first), false);
    assert.equal(
      await run(["save", link("saved", saved)]),
      `duplicate ${String(id)} /items/${String(id)}`,
    );
    assert.equal(refused.word, "invalid");
    assert.notEqual(refused.reasons, "");
    assert.equal(await run(["save", link("text", "not a link")]), "bad-input");

    const closed = await Instance.start({ secretKey: SECRET_KEY });

    await closed.close();

    const failing = await listening((request) => closed.fetch(request));

    t.onTestFinished(() => failing.stop());
    assert.equal(await run(["save", link("failing", saved)], world.env(failing.url)), "failed");
    assert.deepEqual(
      world.folder.tree().filter((entry) => entry.startsWith("tmp/")),
      [],
    );
  });

  it("saves an X link with its thread from a file, and refuses content that is not a thread", async () => {
    const thread = () => world.folder.tmpFile("thread", pasteThread(STATUS_ID));

    const added = await run(["save", xPost(), thread()]);
    const id = await idOf(`https://x.com/someone/status/${STATUS_ID}`);

    assert.notEqual(id, undefined);
    assert.equal(added, `ok ${String(id)} /items/${String(id)}`);
    assert.equal(await run(["save", xPost(), thread()]), "saved-copy-kept");

    const canReplace = await world.tokenWith("replace thread", ["add", "delete"]);
    assert.equal(
      await run(["save", xPost(), thread()], world.env(world.address, canReplace)),
      `duplicate ${String(id)} /items/${String(id)}`,
    );
    assert.equal(
      await run(["save", xPost(), world.folder.tmpFile("wrong", "not a thread")]),
      "invalid",
    );
  });

  it("knows a token without the Read scope, and a token that Bot setup did not create, by the answer of the Instance", async () => {
    const addOnly = world.env(world.address, await world.tokenWith("add only", ["add"]));

    assert.equal(await run(["check"], addOnly), "ok");

    const readOnly = world.env(world.address, await world.tokenWith("read only", ["read"]));

    assert.equal(
      await run(["save", link("unsaved", "https://first.test/unsaved")], readOnly),
      "forbidden",
    );

    const topics = await world.folder.run(["topics", "a".repeat(32)], addOnly);

    assert.equal(topics.word, "forbidden");
    assert.match(topics.reasons, /lacks the read scope, which topics needs/u);

    writeFileSync(join(world.folder.path, "VERSION"), "bot-v14\n");

    const update = await world.folder.run(["update"], world.env());

    assert.equal(update.word, "forbidden");
    assert.match(update.reasons, /only the agent token that Bot setup made/u);
  });

  it("prints failed for a link whose site cannot be reached now, each time it is sent, and counts a post that has to wait as refused in a batch", async (t) => {
    const site = await outsideServer(() => new Response(null, { status: 502 }));

    const unreached = vi
      .spyOn(world.instance.core.network, "get")
      .mockImplementation(site.network.get);

    t.onTestFinished(async () => {
      unreached.mockRestore();
      await site.stop();
    });

    assert.equal(await run(["save", link("late", "https://late.test/page")]), "failed");
    assert.equal(await run(["save", link("late", "https://late.test/page")]), "failed");
    assert.equal(world.instance.database.rowCount("waiting_links"), 1);

    const oneOpened = vi
      .spyOn(world.instance.core.config, "openingRequestLimit", "get")
      .mockReturnValue(1);

    t.onTestFinished(() => {
      oneOpened.mockRestore();
    });

    const hex = await sync.beginBookmarks();
    const page = await sync.ids([STATUS_ID, post(1), post(2)]);

    assert.equal(await run(["bookmarks-send", page, "page", hex]), "ok 1 1 1 more");
    assert.equal(world.instance.database.rowCount("waiting_links"), 2);
  });

  it("saves with standard input closed", async () => {
    const file = await world.folder.made("link", "https://first.test/stdin", "txt");
    const ran = await world.folder.runWithClosedStdin(["save", file], world.env());
    assert.match(ran.word, /^ok /u);
  });

  it("prints failed and names the wait when another process holds the lock of the task", async (t) => {
    const task = await world.result();
    const script = join(world.folder.path, "threadsift.sh");
    const released = readFileSync(script, "utf8");
    const shortened = released.replace("TASK_LOCK_WAIT=20\n", "TASK_LOCK_WAIT=1\n");
    const lock = join(world.folder.path, "tmp", `open-${String(task.id)}.lock`);

    assert.notEqual(shortened, released);
    writeFileSync(script, shortened);
    mkdirSync(dirname(lock), { recursive: true });

    const release = await world.folder.lockedElsewhere(lock);

    t.onTestFinished(() => {
      release();
      writeFileSync(script, released);
    });

    const event = world.folder.event(world.eventOf(task, "related_pick"));
    const ran = await world.folder.run(["task-open", event], world.env());

    assert.deepEqual([ran.word, ran.code], ["failed", 2]);
    assert.match(ran.reasons, /another run held the task for 1 seconds/u);
  });
});
