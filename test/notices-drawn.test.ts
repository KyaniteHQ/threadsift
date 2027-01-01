import assert from "node:assert/strict";

import { describe, it, onTestFinished, vi } from "vitest";

import type { DismissNotice, LibraryNotice } from "../src/core/contract/notice-contract.ts";
import { NavigateContext } from "../web/src/base/navigate-context.ts";
import { Notices } from "../web/src/library/Notices.tsx";
import { inLibrary } from "./library-frame.ts";
import { LIBRARY } from "./library-storage.ts";
import { openOn, reactPage } from "./react-page.ts";

const { createElement } = await import("react");

const NOTICES: ReadonlyArray<LibraryNotice> = [
  { notice: "text-lost", id: 4, title: "Four" },
  { notice: "text-lost", id: 5, title: null },
  { notice: "x-removed", at: 1, posts: 1 },
];

describe("the notices on the library page", () => {
  const page = reactPage();

  it("link to the place that helps, and only what can be dismissed has the button", async () => {
    const dismiss = vi.fn<(notice: DismissNotice) => Promise<void>>(() => Promise.resolve());
    const { close } = await openOn(
      page,
      inLibrary(
        LIBRARY,
        createElement(
          NavigateContext,
          { value: vi.fn<() => void>() },
          createElement(Notices, { notices: NOTICES, now: 2, dismiss }),
        ),
      ),
    );

    onTestFinished(close);
    assert.deepEqual(
      [...page.querySelectorAll("p")].map(({ textContent }) => textContent),
      [
        "The saved text of “Four” is missing from storage. Open the item",
        "The saved text of an item is missing from storage. Open the item",
        "The daily check removed 1 post that X no longer shows.",
      ],
    );
    assert.equal(page.querySelectorAll("a").length, 2);
    assert.equal(page.querySelectorAll("button").length, 1);
  });
});
