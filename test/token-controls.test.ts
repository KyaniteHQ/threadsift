import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { TestContext } from "node:test";

import { SETTINGS } from "../web/src/access-text.ts";
import { BOT_SETUP_TEXT } from "../web/src/bot-setup-text.ts";
import { component, givenElement } from "./component.ts";
import { losingAnswersOf } from "./hook-page.ts";
import { openOn, reactPage } from "./react-page.ts";
import type { BotTokenScreen as BotScreen, TokensScreen as Screen } from "./screens-tokens.ts";
import { typeInto } from "./typing.ts";
import { until } from "./until.ts";

const { createElement } = await import("react");

const { TokensScreen, BotTokenScreen } = await component<{
  TokensScreen: typeof Screen;
  BotTokenScreen: typeof BotScreen;
}>("../../test/screens-tokens.ts");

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
    await close();
  });

  it("says the same on the Bot setup page, and shows the value in place of the button", async (t) => {
    const { answerAgain } = await lost(t);
    const { close } = await openOn(page, createElement(BotTokenScreen));
    const press = () =>
      [...page.querySelectorAll("button")]
        .find((button) => button.textContent.includes(BOT_SETUP_TEXT.createToken))
        ?.dispatchEvent(new window.Event("click", { bubbles: true, cancelable: true }));

    press();
    await until(() => shown(SETTINGS.tokenUnconfirmed) && shown(BOT_SETUP_TEXT.tokenListLink));
    answerAgain();
    press();
    await until(() => shown(SETTINGS.revealPaste));
    assert.ok(
      ![...page.querySelectorAll("button")].some((b) =>
        b.textContent.includes(BOT_SETUP_TEXT.createToken),
      ),
    );
    await close();
  });
});
