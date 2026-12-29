import assert from "node:assert/strict";

import { it, vi } from "vitest";
import { z } from "zod";

import { MINUTE_MS } from "../src/core/contract/time-units.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { saveProvider } from "./library-fixtures.ts";
import { oldRedditThread } from "./old-reddit-fixtures.ts";

const LINKED = "https://github.com/threadsift-test/linked-repository";

const COOLDOWN_MS = 30 * MINUTE_MS;

const HopLine = z.object({ event: z.literal("digest-hop"), result: z.string() });

it("saving a Provider opens the Digest of an older Item that only links to a page, and none for an Item without a source", async (t) => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const warned = vi.spyOn(console, "warn").mockReturnValue();
  t.onTestFinished(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  const instance = await Instance.start({ secretKey: SECRET_KEY });
  t.onTestFinished(() => instance.close());
  await instance.setUp();
  instance.database.exec(
    "insert into github_cooldown (id, until) values (1, ?)",
    Date.now() + COOLDOWN_MS,
  );

  const linked = oldRedditThread(instance, "older1", { linkedUrl: LINKED });
  const bare = oldRedditThread(instance, "older2", {});

  await saveProvider(instance);
  assert.equal((await instance.settledItem(linked)).status, "ready");

  const hops = warned.mock.calls.flatMap(([line]) => {
    const hop = HopLine.safeParse(JSON.parse(String(line)));

    return hop.success ? [hop.data.result] : [];
  });

  assert.deepEqual(hops, ["waiting"]);
  assert.equal(
    instance.database.rowCount(
      "jobs",
      "item_id = ? and kind = 'digest' and state = 'done'",
      linked,
    ),
    1,
  );
  assert.equal(instance.database.rowCount("jobs", "item_id = ? and kind = 'digest'", bare), 0);
  assert.equal(instance.database.rowCount("ai_tasks"), 0);
});
