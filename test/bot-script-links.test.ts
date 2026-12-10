import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { after, before, describe, it } from "node:test";

import { z } from "zod";

import { TopicIndexSchema } from "../src/core/contract/topic-index-contract.ts";
import { ScriptWorld } from "./bot-script-world.ts";
import { pasteThread } from "./bot-skills-examples.ts";
import { SKILL_PATH, botFile, fencesOf } from "./bot-skills-reader.ts";

const STATUS_ID = "1999999999999999001";

const CursorSchema = z.object({ cursor: z.string() });

const IdsSchema = z.object({ ids: z.array(z.string()) });

const SentLinksSchema = z.object({
  items: z.array(z.object({ id: z.number(), originalUrl: z.string() })),
});

const SearchFileSchema = z.object({
  items: z.array(z.object({ normalizedUrl: z.string() })),
});

describe("the script checks the connection, saves, searches and lists topics, and prints one word for each answer of a real Instance", () => {
  let world: ScriptWorld;

  const run = async (
    args: readonly string[],
    env: Readonly<Record<string, string>> = world.env(),
  ) => (await world.folder.run(args, env)).word;

  const xPost = () => link("x", `https://x.com/someone/status/${STATUS_ID}`);

  const link = (name: string, text: string) => world.folder.tmpFile(name, text, "txt");

  const ids = (list: readonly string[]) =>
    world.folder.made("bookmarks", JSON.stringify({ ids: list }));

  const read = async <Schema extends z.ZodType>(
    path: string,
    schema: Schema,
  ): Promise<z.infer<Schema>> =>
    schema.parse(
      await (
        await fetch(`${world.address}${path}`, {
          headers: { Authorization: `Bearer ${world.agentToken}` },
        })
      ).json(),
    );

  const cursorOf = async (name: string) =>
    (await read(`/api/imports/${name}`, CursorSchema)).cursor;

  const stored = async () =>
    (await read("/api/items", SentLinksSchema)).items.map(({ originalUrl }) => originalUrl);

  const idOf = async (url: string) =>
    (await read("/api/items", SentLinksSchema)).items.find(({ originalUrl }) => originalUrl === url)
      ?.id;

  before(async () => {
    world = await ScriptWorld.start();
  });

  after(() => world.close());

  it("answers check with ok for a token that reads or only adds, and unauthorized, unreachable or failed for the other outcomes, and hints at a missing scope or at the Bot setup token only for the refusal that names it", async () => {
    const addOnly = await world.tokenWith("add-only", ["add"]);

    assert.equal(await run(["check"]), "ok");
    assert.equal(await run(["check"], world.env(world.address, "wrong")), "unauthorized");
    assert.equal(await run(["check"], world.env(world.address, addOnly)), "ok");
    assert.equal(
      await run(["search", link("query", "backup")], world.env(world.address, addOnly)),
      "forbidden",
    );

    const { word: delimiter } = await world.folder.run(["mark"], {});
    const refused = await world.folder.run(
      ["topics", delimiter.slice("TS_".length)],
      world.env(world.address, addOnly),
    );

    assert.equal(refused.word, "forbidden");
    assert.match(refused.reasons, /lacks the read scope, which topics needs/u);
    writeFileSync(join(world.folder.path, "VERSION"), "bot-v21\n");
    const readOnly = world.env(world.address, await world.tokenWith("read-only", ["read"]));
    const lacksAdd = await world.folder.run(["update"], readOnly);
    const notBotSetup = await world.folder.run(["update"], world.env(world.address, addOnly));
    assert.deepEqual([lacksAdd.word, notBotSetup.word], ["forbidden", "forbidden"]);
    assert.doesNotMatch(lacksAdd.reasons, /Bot setup/u);
    assert.match(notBotSetup.reasons, /Bot setup made reports the install/u);
    assert.equal(await run(["check"], world.env("http://127.0.0.1:1")), "unreachable");
    assert.equal(await run(["check"], world.env(world.failingAddress)), "failed");
  });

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
      "https://good.example\\@evil",
      "http://good.example:80",
    ];

    assert.deepEqual(
      await Promise.all(addresses.map((address) => run(["check"], world.env(address)))),
      addresses.map(() => "not-configured"),
    );
  });

  it("ignores the curl settings of the home folder", async () => {
    const home = mkdtempSync(join(tmpdir(), "threadsift-home-"));

    writeFileSync(join(home, ".curlrc"), 'proxy = "http://127.0.0.1:1"\n');

    try {
      assert.equal(await run(["check"], { ...world.env(), HOME: home }), "ok");
    } finally {
      rmSync(home, { recursive: true });
    }
  });

  it("saves a new link as ok with the Item's id and its path in the library, and no part of THREADSIFT_URL, answers duplicate with the same id and path for the same link, invalid with the reasons for a link the Instance refuses and bad-input for text that is not a link, and deletes every file it was given", async () => {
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
    assert.equal(
      await run(["save", link("failing", saved)], world.env(world.failingAddress)),
      "failed",
    );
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

  it("writes the matches of a search to tmp/search-<hex of the query file>.json and prints ok, and none for a search that finds nothing", async () => {
    await world.instance.tick();

    const query = await world.folder.made("query", "backup", "txt");
    const hex = basename(query).slice("query-".length, -".txt".length);
    const found = await run(["search", query]);

    const file = SearchFileSchema.parse(
      JSON.parse(readFileSync(join(world.folder.path, "tmp", `search-${hex}.json`), "utf8")),
    );

    assert.equal(found, "ok");
    assert.equal(existsSync(query), false);
    assert.equal(await run(["search", link("nothing", "zzzqqqxxx")]), "none");
    assert.ok(file.items.length > 0);
    assert.equal(await run(["search", link("long", "a".repeat(201))]), "invalid");
  });

  it("writes the Topics of the library to tmp/topics-<hex>.json for the hex of a fresh mark and prints ok, and bad-input for any other name", async () => {
    await world.instance.tick();

    const { word: delimiter } = await world.folder.run(["mark"], {});
    const hex = delimiter.slice("TS_".length);

    assert.equal(await run(["topics", hex]), "ok");

    const index = TopicIndexSchema.parse(
      JSON.parse(readFileSync(join(world.folder.path, "tmp", `topics-${hex}.json`), "utf8")),
    );

    assert.ok(index.topics.length > 0);
    assert.equal(await run(["topics"]), "bad-input");
    assert.equal(await run(["topics", "../x"]), "bad-input");
    assert.equal(await run(["topics", "ABC"]), "bad-input");
  });

  it("saves bookmarks by post id and keeps distinct single-id cursors for the older skill and Import all", async () => {
    const three = ["2000000000000000001", "2000000000000000002", "2000000000000000003"] as const;

    assert.equal(await run(["bookmarks-cursor"]), "none");
    assert.equal(await run(["bookmarks-send", await ids(three)]), "ok 3 0 0");

    const urls = await stored();

    assert.ok(three.every((id) => urls.includes(`https://x.com/i/status/${id}`)));
    assert.equal(await run(["bookmarks-send", await ids(three)]), "ok 0 3 0");
    assert.equal(await run(["bookmarks-cursor"]), "none");

    const sent = await ids(three.slice(2));

    assert.equal(await run(["bookmarks-send", sent, "cursor"]), "ok 0 1 0");
    assert.equal(existsSync(sent), false);
    assert.equal(await run(["bookmarks-cursor"]), "2000000000000000003");
    assert.equal(
      await run(["bookmarks-send", await ids(three.slice(0, 2).toReversed()), "cursor", "all"]),
      "ok 0 2 0",
    );
    assert.equal(await run(["bookmarks-cursor"]), "2000000000000000003");
    assert.equal(await cursorOf("x-bookmarks-all"), "2000000000000000002");
  });

  it("sends the ids of the example in the skill, and answers bad-input and changes neither the library nor the cursor for a file that is not 1 to 100 post ids or for an unknown bookmark command option", async () => {
    const shown = fencesOf(botFile(SKILL_PATH).text).find(({ label }) => label === "ids");
    const example = IdsSchema.parse(JSON.parse(shown?.body ?? ""));
    const file = (text: string) => world.folder.made("bookmarks", text);
    const valid = '{"ids":["2000000000000000011"]}';

    assert.equal(
      await run(["bookmarks-send", await file(shown?.body ?? "")]),
      `ok ${String(example.ids.length)} 0 0`,
    );

    const unchanged = [await stored(), await run(["bookmarks-cursor"])];

    const refused = [
      "not json",
      '{"ids":[]}',
      '{"ids":["12a"]}',
      '{"ids":[12]}',
      '{"ids":["1"],"extra":1}',
      JSON.stringify({ ids: Array.from({ length: 101 }, (_, index) => String(index + 1)) }),
    ];

    assert.deepEqual(
      await Promise.all(refused.map(async (text) => run(["bookmarks-send", await file(text)]))),
      refused.map(() => "bad-input"),
    );

    const words = [["abc"], ["all"], ["", "all"], ["cursor", "abc"], ["2000000000000000011"]];

    assert.deepEqual(
      await Promise.all(
        words.map(async (rest) => run(["bookmarks-send", await file(valid), ...rest])),
      ),
      words.map(() => "bad-input"),
    );
    assert.equal(
      await run(["bookmarks-send", join(world.folder.path, "threadsift.sh")]),
      "bad-input",
    );
    assert.deepEqual([await stored(), await run(["bookmarks-cursor"])], unchanged);
  });

  it("answers bad-input for a command the script does not offer, a search without a file and a task id that is not a number", async () => {
    assert.equal(await run(["bogus"]), "bad-input");
    assert.equal(await run(["task-get", "1"]), "bad-input");
    assert.equal(await run(["task-intake", "1", "x"]), "bad-input");
    assert.equal(await run(["search"]), "bad-input");
    assert.equal(await run(["task-answer", "abc", link("any", "{}")]), "bad-input");
  });
});
