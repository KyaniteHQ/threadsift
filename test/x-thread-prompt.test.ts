import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { z } from "zod";

import { Instance, SECRET_KEY } from "./instance.ts";
import { until } from "./library-fixtures.ts";
import { saveRecordingProvider } from "./sent-prompts.ts";
import { xClient } from "./x-thread-client.ts";
import { SQLITE_FACT, authored } from "./x-thread-fixtures.ts";

const PARENT = "1000000000000000011";

const CHILD = "1000000000000000012";

describe("the prompt of a Digest of an X thread", () => {
  it("sends the eligible replies with their ids and no author name to the Digest", async (t) => {
    const instance = await Instance.start({ secretKey: SECRET_KEY });

    t.after(() => instance.close());
    await instance.setUp();

    const provider = await saveRecordingProvider(instance);

    t.after(() => provider.stop());

    const item = await xClient(instance).saved({
      url: "https://x.com/someone/status/1000000000000000006",
      content: JSON.stringify(authored("1000000000000000006")),
    });

    const [sent = ""] = await until(
      `the Provider received the text of Item ${String(item.id)}`,
      () => provider.prompts(),
      (prompts) => prompts.length > 0,
    );

    const { comments } = z
      .object({ comments: z.array(z.object({ id: z.string() })) })
      .parse(JSON.parse(sent.slice(sent.indexOf("\n") + 1)));

    const ids = comments.map(({ id }) => id);

    assert.deepEqual(ids, [PARENT, CHILD, "1000000000000000016"]);
    assert.ok(sent.includes(SQLITE_FACT));
    assert.equal(/"1000000000000000(?:013|014|015)"|Remember the rules/u.test(sent), false, sent);
    assert.equal(/bob|carol|dave|erin|AutoModerator/iu.test(sent), false, sent);
  });
});
