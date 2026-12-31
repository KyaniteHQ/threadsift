import assert from "node:assert/strict";

import { describe, it, onTestFinished, vi } from "vitest";
import type { TestContext } from "vitest";

import { PastedText } from "../web/src/reader/PastedText.tsx";
import { PASTED_TEXT, TEXT_NOT_SAVED } from "../web/src/reader/reader-text.ts";
import { answering } from "./hook-page.ts";
import { inLibrary } from "./library-frame.ts";
import { drawn, openOn, reactPage } from "./react-page.ts";
import { container } from "./reading-fixtures.ts";
import { redditItem } from "./reddit-fixtures.ts";
import { typeInto } from "./typing.ts";
import { until } from "./until.ts";

const { createElement } = await import("react");

describe("a pasted text that another tab changes meanwhile", () => {
  const page = reactPage();

  async function opened(t: TestContext, first: string | null = "First.") {
    const { instance } = await container(t);
    const id = redditItem(instance, "tabs");
    const path = `/api/items/${String(id)}/text`;

    const statuses: Array<number> = [];

    answering(t, async (_, init) => {
      const answer = await instance.request(path, init);

      statuses.push(answer.status);

      return answer;
    });

    const otherTabSaves = async (text: string | null) => {
      const { revision } = await instance.detail(id);

      assert.equal((await instance.send("PUT", path, { text, revision })).status, 200);
    };

    if (first !== null) await otherTabSaves(first);

    const shown = async () =>
      inLibrary(
        instance.database.libraryName(),
        createElement(PastedText, {
          detail: await instance.detail(id),
          reload: vi.fn<() => void>(),
          announce: vi.fn<() => void>(),
        }),
      );
    const { draw, close } = await openOn(page, await shown());

    onTestFinished(close);

    return {
      statuses,
      otherTabSaves,
      refresh: async () => draw(await shown()),
      text: async () => (await instance.detail(id)).postText,
    };
  }

  const press = async (label: string) => {
    const button = Array.from(page.querySelectorAll("button")).find(
      ({ textContent }) => textContent === label,
    );

    assert.ok(button, label);
    button.dispatchEvent(new window.Event("click", { bubbles: true }));
    await drawn();
    await until(() => !button.isConnected || button.getAttribute("aria-disabled") !== "true");
  };

  it("closes the question about its removal, so that a yes never removes the newer text", async (t) => {
    const { otherTabSaves, refresh, text } = await opened(t);

    await press(PASTED_TEXT.remove);
    await until(() => page.textContent.includes(PASTED_TEXT.removeAsk));
    await otherTabSaves("Second.");
    await refresh();

    assert.equal(page.textContent.includes(PASTED_TEXT.removeAsk), false);
    assert.equal(await text(), "Second.");
  });

  it("is not replaced by a draft until the newer text was shown, also when it changes a second time", async (t) => {
    const { statuses, otherTabSaves, refresh, text } = await opened(t);
    const refused = async (times: number) => {
      await press(PASTED_TEXT.save);
      await until(() => statuses.length === times);
      assert.equal(statuses.at(-1), 409);
      await until(() => page.textContent.includes(TEXT_NOT_SAVED.changed));
    };

    await press(PASTED_TEXT.edit);
    await until(() => page.querySelector("textarea") !== null);
    await otherTabSaves("Second.");
    await refresh();
    await refused(1);
    await refresh();
    await otherTabSaves("Third.");
    await refresh();
    await refused(2);
    assert.equal(await text(), "Third.");

    await refresh();
    await press(PASTED_TEXT.save);
    await until(() => page.querySelector("textarea") === null);
    assert.equal(await text(), "First.");
  });

  for (const [now, next] of [
    [null, "Second."],
    ["First.", null],
  ] as const) {
    it(`leaves the draft and the reason it was refused in place when the Item ${next === null ? "loses" : "gets"} its text`, async (t) => {
      const { otherTabSaves, refresh, text } = await opened(t, now);
      const field = () => page.querySelector("textarea");

      await press(now === null ? PASTED_TEXT.paste : PASTED_TEXT.edit);
      await until(() => field() !== null);

      const typed = field();

      assert.ok(typed !== null);
      typeInto(typed, "Mine.");
      await otherTabSaves(next);
      await press(PASTED_TEXT.save);
      await until(() => page.textContent.includes(TEXT_NOT_SAVED.changed));
      await refresh();

      assert.equal(field()?.value, "Mine.");
      assert.ok(page.textContent.includes(TEXT_NOT_SAVED.changed));

      await press(PASTED_TEXT.save);
      await until(() => field() === null);
      assert.equal(await text(), "Mine.");
    });
  }
});
