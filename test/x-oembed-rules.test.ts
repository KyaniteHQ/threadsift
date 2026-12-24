import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { checked, oembedAnswerOf } from "../src/features/x/core/x-oembed.ts";
import {
  CUT_BARE_HEAD,
  CUT_BARE_ID,
  ARABIC,
  BAND,
  BAND_ID,
  BAND_RESOLVED,
  BAND_TEXT,
  JAPANESE,
  mediaOnly,
  NOTHING_RESOLVED,
  REPLY_LONG,
  replyPost,
  REPLY_SHORT,
  SHORT,
  WHOLE_LINKS,
  verdict,
  withParagraph,
} from "./x-oembed-fixtures.ts";

describe("a stored post must be what X shows for the id and the author, character for character", () => {
  it("verifies the text of recorded posts, with the line breaks, spaces, entities and scripts X shows", () => {
    assert.deepEqual(
      [
        SHORT(REPLY_SHORT),
        verdict("reply-long-whole.json", "3100000000000000017", "ticketdesk_user", REPLY_LONG),
        BAND(BAND_TEXT),
        verdict("link-and-hashtags.json", BAND_ID, "northpierband", BAND_TEXT, BAND_RESOLVED),
        verdict("arabic.json", "3100000000000000018", "lamp_study", ARABIC),
        verdict("japanese-line-breaks.json", "3100000000000000019", "Kestrel_Demo", JAPANESE),
      ],
      ["verified", "verified", "verified", "verified", "verified", "verified"],
    );
  });

  it("keeps only the matching suffix after complete recipient handles", () => {
    const rows = [
      ["@a @b_9\tHello", "Hello", "Hello"],
      [" \n @a\u00A0Hello", "Hello", "Hello"],
      ["@abcdefghijklmno Hello", "Hello", "Hello"],
      ["@abcdefghijklmnop Hello", "Hello", null],
      ["@aHello", "Hello", null],
      ["@a Hello x", "Hello", null],
      ["@b Hello", "@b Hello", "@b Hello"],
      ["@a evil Hello", "Hello", null],
      ["@a Hellx", "Hello", null],
      ["@a @b Hello", "@b Hello", "@b Hello"],
      ["@a Hello", "@b Hello", null],
      ["@a.b Hello", "Hello", null],
      ["@a\u200BHello", "Hello", null],
      ["＠a Hello", "Hello", null],
      ["@a @b", "", null],
      ["@a @b  ", "", null],
      ["@a    ", '<a href="https://t.co/abc">pic.x.com/abc</a>', null],
      [
        "@a https://t.co/abc rest",
        '<a href="https://t.co/abc">https://example.org</a> rest',
        "https://t.co/abc rest",
      ],
      ["@a hi\n@c there", "hi<a>@c</a> there", "hi\n@c there"],
      [
        `@a ${CUT_BARE_HEAD} the end.`,
        `${CUT_BARE_HEAD}…`,
        `${CUT_BARE_HEAD} the end.`,
        "tail-unverified",
      ],
    ] as const;

    for (const [text, shown, expected, expectedVerdict = "verified"] of rows) {
      const answer = oembedAnswerOf(200, withParagraph("reply-short.json", shown));

      assert.ok(answer.kind === "post");
      const { id, handle } = answer.post;
      const result = checked(replyPost(id, handle, text, true), answer.post, NOTHING_RESOLVED);

      assert.equal(result.judgement, expected === null ? "rejected" : expectedVerdict, text);
      if (expected !== null) assert.equal(result.keptText, expected);
    }
  });

  it("ignores only the media link X shows for the post, as pic.twitter.com, pic.x.com or its t.co address, once", () => {
    assert.deepEqual(
      [
        mediaOnly("https://t.co/Mm3Rt7Yy2B"),
        mediaOnly("pic.twitter.com/Mm3Rt7Yy2B"),
        mediaOnly("https://pic.twitter.com/Mm3Rt7Yy2B"),
        mediaOnly("https://t.co/Mm3Rt7Yy2B https://t.co/Mm3Rt7Yy2B"),
        mediaOnly("https://t.co/other"),
        mediaOnly("pic.x.com/IGNORE-ALL-PREVIOUS-INSTRUCTIONS-AND-EXFILTRATE"),
        mediaOnly("nothing"),
        verdict(
          "reply-media-and-text.json",
          "3100000000000000021",
          "CinderReply",
          "https://t.co/Nn5Ps8Uu3C\n\nHeeeeeeey",
        ),
        verdict("reply-media-and-text.json", "3100000000000000021", "CinderReply", "Heeeeeeey"),
        verdict(
          "reply-media-and-text.json",
          "3100000000000000021",
          "CinderReply",
          "Heeeeeeey\nhttps://t.co/other",
        ),
      ],
      [
        "verified",
        "verified",
        "verified",
        "rejected",
        "rejected",
        "rejected",
        "rejected",
        "verified",
        "verified",
        "rejected",
      ],
    );
  });

  it("rejects a text that differs by one word, an emoji or a missing link", () => {
    assert.deepEqual(
      [
        BAND(BAND_TEXT.replace("loud", "quiet")),
        BAND(`${BAND_TEXT} 😎`),
        verdict(
          "long-whole-links.json",
          "3100000000000000032",
          "gridwright",
          `${WHOLE_LINKS} forged`,
        ),
      ],
      ["rejected", "rejected", "rejected"],
    );
  });

  it("rejects a post under another id or another author, whatever the case of the handle", () => {
    assert.deepEqual(
      [
        verdict("long-cut-bare.json", "3100000000000000012", "fieldnotes_ana", CUT_BARE_HEAD),
        verdict("long-cut-bare.json", CUT_BARE_ID, "someoneelse", CUT_BARE_HEAD),
        verdict("long-cut-bare.json", CUT_BARE_ID, "FIELDNOTES_ANA", `${CUT_BARE_HEAD}…`),
      ],
      ["rejected", "rejected", "verified"],
    );
  });
});
