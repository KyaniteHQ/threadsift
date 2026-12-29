import assert from "node:assert/strict";

import { describe, it, onTestFinished } from "vitest";
import type { TestContext } from "vitest";

import { SETTINGS } from "../web/src/base/access-text.ts";
import { fetchTokens } from "../web/src/data/access-api.ts";
import { useTokenSection } from "../web/src/settings/use-tokens.ts";
import { createAgentToken } from "./agent-token.ts";
import { givenElement } from "./given-element.ts";
import { drawnHook, losingAnswersOf } from "./hook-page.ts";
import { openOn, reactPage } from "./react-page.ts";
import { typeInto } from "./typing.ts";
import { until } from "./until.ts";

const { createElement } = await import("react");

const { TokensScreen } = await import("./screens-tokens.ts");

const lost = (t: TestContext) => {
  givenElement(t);

  return losingAnswersOf(t, ["/api/tokens", "/api/settings/bot-token"]);
};

describe("the screens that create an agent token", () => {
  const page = reactPage();

  const shown = (text: string) => page.textContent.includes(text);

  const submit = () => {
    page
      .querySelector("form")
      ?.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
  };

  it("marks the row that a lost answer left, then shows the value in place of the form", async (t) => {
    const { answerAgain } = await lost(t);
    const { close } = await openOn(page, createElement(TokensScreen));
    onTestFinished(close);
    const name = page.querySelector<HTMLInputElement>("input[name=token-name]");

    assert.ok(name);
    typeInto(name, "Reader");
    submit();
    await until(() => shown(SETTINGS.tokenUnconfirmed) && shown(SETTINGS.tokenFromFailedAttempt));
    answerAgain();
    submit();
    await until(() => shown(SETTINGS.revealPaste));
    assert.equal(page.querySelector("input[name=token-name]"), null);
    assert.equal(page.querySelector("form"), null);
  });

  it("list no token after all were revoked", async (t) => {
    const { instance, answerAgain } = await lost(t);

    answerAgain();
    await createAgentToken(instance, "one");
    await createAgentToken(instance, "two");

    const initial = { kind: "ready", view: await fetchTokens() } as const;
    const { form, close } = await drawnHook(page, () => useTokenSection(initial));
    onTestFinished(close);

    assert.equal(form().tokens.length, 2);
    await form().bulk.run();
    await until(() => form().bulk.done);
    assert.deepEqual(form().tokens, []);
  });
});
