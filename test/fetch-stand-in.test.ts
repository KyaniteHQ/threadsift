import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { answering } from "./hook-page.ts";

const NOTHING = () => new Response(null, { status: 204 });

describe("a fetch stand-in", () => {
  it("is refused while another one is installed", (t) => {
    answering(t, NOTHING);

    assert.throws(() => answering(t, NOTHING), /already installed/u);
  });

  it("can be installed again by the next test", async (t) => {
    answering(t, NOTHING);

    assert.equal((await fetch("/api/anything")).status, 204);
  });
});
