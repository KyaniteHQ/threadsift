import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { SEALED_AS, sealedSecrets } from "../src/core/kernel/sealed-secret.ts";
import { SECRET_KEY } from "./instance.ts";

async function sealers() {
  const [own, other] = await Promise.all([
    sealedSecrets(SECRET_KEY),
    sealedSecrets("ab".repeat(32)),
  ]);

  assert.ok(own !== null && other !== null);

  return { own, other };
}

function changed(part: string): string {
  return (part.startsWith("A") ? "B" : "A") + part.slice(1);
}

describe("a sealed secret", () => {
  const { grokBotKey, ...withoutAddress } = SEALED_AS;
  const ADDRESS = "https://bot.example.com/hook";

  it("opens only under its own key and purpose", async () => {
    const { own, other } = await sealers();
    const purposes = Object.values(withoutAddress);

    for (const purpose of purposes) {
      const sealed = await own.seal("secret", purpose);

      assert.deepEqual(
        await Promise.all(purposes.map((each) => own.open(sealed, each))),
        purposes.map((each) => (each === purpose ? "secret" : null)),
      );
      assert.equal(await other.open(sealed, purpose), null);
    }
  });

  it("opens a key that is bound to an address only for that address", async () => {
    const { own, other } = await sealers();
    const sealed = await own.seal("secret", grokBotKey, ADDRESS);

    assert.equal(await own.open(sealed, grokBotKey, ADDRESS), "secret");
    assert.equal(await own.open(sealed, grokBotKey, "https://moved.example.com/hook"), null);
    assert.equal(await own.open(sealed, SEALED_AS.githubToken), null);
    assert.equal(await other.open(sealed, grokBotKey, ADDRESS), null);
  });

  it("does not open after a change to its tag, its nonce or its text", async () => {
    const { own } = await sealers();
    const [tag = "", iv = "", text = ""] = (await own.seal("secret", SEALED_AS.githubToken)).split(
      ".",
    );

    assert.equal(await own.open([tag, iv, text].join("."), SEALED_AS.githubToken), "secret");

    for (const parts of [
      ["v0", iv, text],
      [tag, changed(iv), text],
      [tag, iv, changed(text)],
      [tag, iv],
      [tag, iv, text, "more"],
    ]) {
      assert.equal(await own.open(parts.join("."), SEALED_AS.githubToken), null);
    }
  });
});
