import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { oembedAnswerOf } from "../src/features/x/core/x-oembed.ts";
import { recorded } from "./x-oembed-fixtures.ts";

describe("a post is read from the oEmbed answer X gave for its id", () => {
  it("reads a status that X does not show as absent, one that it hides as hidden, an answer of X that is not an answer as unavailable, and a 200 that cannot be read as unusable", () => {
    const html403 = "<html><title>Access denied</title></html>";

    assert.deepEqual(
      [
        oembedAnswerOf(404, recorded("status-404.html")).kind,
        oembedAnswerOf(410, "").kind,
        oembedAnswerOf(403, recorded("status-403.json")).kind,
        oembedAnswerOf(
          403,
          JSON.stringify({ error: "Sorry, you are not authorized to use the embed service." }),
        ).kind,
        oembedAnswerOf(403, html403).kind,
        oembedAnswerOf(403, "").kind,
        oembedAnswerOf(429, "").kind,
        oembedAnswerOf(500, "").kind,
        oembedAnswerOf(200, "not json").kind,
        oembedAnswerOf(200, recorded("reply-short.json")).kind,
      ],
      [
        "absent",
        "absent",
        "hidden",
        "unavailable",
        "unavailable",
        "unavailable",
        "unavailable",
        "unavailable",
        "unusable",
        "post",
      ],
    );
  });
});
