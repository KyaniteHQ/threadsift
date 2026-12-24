import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { useGithubForm } from "../web/src/use-github-form.ts";
import { useGrokBotForm } from "../web/src/use-grok-bot-form.ts";
import { useRedditAccountForm } from "../web/src/use-reddit-account-form.ts";
import { answering, drawnHook, pressed } from "./hook-page.ts";
import { withFreshStorage } from "./note-storage.ts";
import { drawn, reactPage } from "./react-page.ts";

const NOTHING_SAVED = { token: "none" } as const;
const SAVED = { token: "saved" } as const;

describe("what a Settings form keeps when its request does not save", () => {
  const page = reactPage();

  withFreshStorage();

  it("keeps the GitHub token after a removal and clears it after its own save", async (t) => {
    const answerWith = answering(t, () => Response.json(NOTHING_SAVED));

    const { form, close } = await drawnHook(page, () => useGithubForm(SAVED, mock.fn()));

    form().token.set("typed-github-token");
    await drawn();
    pressed(form().buttons, "remove");
    await drawn();
    await drawn();
    assert.equal(form().token.value, "typed-github-token");
    answerWith(() => Response.json(SAVED));
    form().submit();
    await drawn();
    await drawn();
    assert.equal(form().token.value, "");
    await close();
  });

  it("keeps the Reddit session after a disconnect", async (t) => {
    answering(t, () => Response.json({ state: "none", readPath: "archive" }));

    const { form, close } = await drawnHook(page, () =>
      useRedditAccountForm({ state: "connected", readPath: "account" }, mock.fn()),
    );

    form().session.set("typed-session");
    await drawn();
    pressed(form().buttons, "remove");
    await drawn();
    await drawn();
    assert.equal(form().session.value, "typed-session");
    await close();
  });

  it("keeps the webhook address and key after the Grok Bot is removed", async (t) => {
    answering(t, () => Response.json({ configured: false, webhookUrl: null, key: "none" }));

    const { form, close } = await drawnHook(page, () =>
      useGrokBotForm(
        { configured: true, webhookUrl: "https://bot.example/hook", key: "saved" },
        mock.fn(),
      ),
    );

    form().address.set("https://another.example/hook");
    form().key.set("typed-key");
    await drawn();
    pressed(form().buttons, "remove");
    await drawn();
    await drawn();
    assert.equal(form().address.value, "https://another.example/hook");
    assert.equal(form().key.value, "typed-key");
    await close();
  });

  it("empties the address of a removed webhook that was never edited, and keeps the key", async (t) => {
    answering(t, () => Response.json({ configured: false, webhookUrl: null, key: "none" }));

    const { form, close } = await drawnHook(page, () =>
      useGrokBotForm(
        { configured: true, webhookUrl: "https://bot.example/hook", key: "saved" },
        mock.fn(),
      ),
    );

    assert.equal(form().address.value, "https://bot.example/hook");
    form().key.set("typed-key");
    await drawn();
    pressed(form().buttons, "remove");
    await drawn();
    await drawn();
    assert.equal(form().address.value, "");
    assert.equal(form().key.value, "typed-key");
    await close();
  });
});
