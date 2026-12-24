import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { rememberFingerprint } from "../web/src/restore-fingerprint.ts";
import { component } from "./component.ts";
import { LIBRARY, enter, withFreshStorage } from "./note-storage.ts";
import type { matchAfterReload as matchAfter } from "./reloaded-storage.ts";

const zipNamed = (name: string) => new File([new Uint8Array(64)], name, { lastModified: 1 });

describe("the fingerprint of a Restore upload after the page loaded again", () => {
  withFreshStorage();

  it("is read from this browser's storage", async () => {
    await enter(LIBRARY);
    rememberFingerprint(LIBRARY, 7, zipNamed("a.zip"));

    const { matchAfterReload } = await component<{ matchAfterReload: typeof matchAfter }>(
      "../../test/reloaded-storage.ts",
    );

    assert.equal(matchAfterReload(LIBRARY, 7, zipNamed("a.zip")), "match");
    assert.equal(matchAfterReload(LIBRARY, 7, zipNamed("b.zip")), "other");
  });
});
