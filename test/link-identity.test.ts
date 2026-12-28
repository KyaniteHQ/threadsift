import assert from "node:assert/strict";

import { it } from "vitest";

import { parseLink } from "../src/core/contract/links.ts";

const PAGE = "https://example.com/guide?page=2";

const REPOSITORY = "https://github.com/owner/mirror";

const REDDIT_POST = "https://reddit.com/r/all/comments/1abc2d/";

const REDDIT_COMMENT = "https://reddit.com/r/all/comments/1abc2d/_/kx7z9/";

const X_POST = "https://x.com/i/status/1234567890123456789";

const SAME_ITEM: ReadonlyArray<readonly [string, string]> = [
  [`${PAGE}#install`, PAGE],
  [`${PAGE}&UTM_SOURCE=letter&FBCLID=1`, PAGE],
  ["https://owner:secret@www.example.com/guide?page=2", PAGE],
  ["https://www.www.EXAMPLE.com./guide?page=2", PAGE],
  [`${REPOSITORY}.git`, REPOSITORY],
  [`${REPOSITORY}.git.git`, REPOSITORY],
  ["https://github.com./Owner/Mirror.GIT", REPOSITORY],
  [`${REPOSITORY}?tab=readme-ov-file#install`, REPOSITORY],
  ["https://www.reddit.com/r/homelab/comments/1abc2d/a_quiet_rack/", REDDIT_POST],
  ["https://old.reddit.com/user/ada/comments/1ABC2D", REDDIT_POST],
  ["https://www.reddit.com/r/homelab/comments/1abc2d/a_quiet_rack/kx7z9/", REDDIT_COMMENT],
  ["https://new.reddit.com/r/homelab/comments/1abc2d/x/KX7Z9?context=3", REDDIT_COMMENT],
  ["https://twitter.com/Ada/status/1234567890123456789/photo/1", X_POST],
  ["https://mobile.twitter.com./ada/status/01234567890123456789", X_POST],
];

it("gives every way to write the address of one thing one saved address, which reads as itself", () => {
  const saved = SAME_ITEM.map(([, address]) => address);

  assert.deepEqual(
    SAME_ITEM.map(([written]) => parseLink(written).normalizedUrl),
    saved,
  );
  assert.deepEqual(
    saved.map((address) => parseLink(address).normalizedUrl),
    saved,
  );
});
