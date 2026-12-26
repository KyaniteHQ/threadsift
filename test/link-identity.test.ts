import assert from "node:assert/strict";

import { it } from "vitest";

import { parseLink } from "../src/core/contract/links.ts";

const PAGE = "https://example.com/guide?page=2";

const REPOSITORY = "https://github.com/owner/mirror";

const SAME_ITEM: ReadonlyArray<readonly [string, string]> = [
  [`${PAGE}#install`, PAGE],
  [`${PAGE}&UTM_SOURCE=letter&FBCLID=1`, PAGE],
  ["https://owner:secret@www.example.com/guide?page=2", PAGE],
  [`${REPOSITORY}.git`, REPOSITORY],
  ["https://github.com/Owner/Mirror.GIT", REPOSITORY],
  [`${REPOSITORY}?tab=readme-ov-file#install`, REPOSITORY],
];

it("gives every way to write the address of a page or repository one saved address", () => {
  assert.deepEqual(
    SAME_ITEM.map(([written]) => parseLink(written).normalizedUrl),
    SAME_ITEM.map(([, saved]) => saved),
  );
});
