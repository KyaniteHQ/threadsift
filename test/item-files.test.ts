import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { createAgentToken } from "./agent-token.ts";
import { Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";

const PNG = new Uint8Array(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
    "base64",
  ),
);

const JPEG = Buffer.from("ffd8ffe000104a4649460001ffd9", "hex");

const GIF = new TextEncoder().encode("GIF89a\u0001\u0000\u0001\u0000\u0000\u0000\u0000;");

const WEBP = new TextEncoder().encode(
  "RIFF\u0000\u0000\u0000\u0000WEBPVP8 \u0000\u0000\u0000\u0000",
);

const AVIF = Buffer.concat([
  Buffer.from([0, 0, 0, 0x18]),
  Buffer.from("ftypavif"),
  Buffer.alloc(4),
  Buffer.from("avifmif1"),
]);

const HTML = new TextEncoder().encode("<html><script>alert(1)</script></html>");

const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');

const dataUrl = (type: string, bytes: Uint8Array) =>
  `data:${type};base64,${Buffer.from(bytes).toString("base64")}`;

interface Case {
  readonly alt: string;
  readonly address: string;
  readonly expected: string | null;
}

const CASES: ReadonlyArray<Case> = [
  {
    alt: "png",
    address: dataUrl("image/png", PNG),
    expected: "image/png",
  },
  {
    alt: "jpeg",
    address: dataUrl("image/jpeg", JPEG),
    expected: "image/jpeg",
  },
  {
    alt: "jpg",
    address: dataUrl("image/jpg", JPEG),
    expected: "image/jpeg",
  },
  {
    alt: "gif",
    address: dataUrl("image/gif", GIF),
    expected: "image/gif",
  },
  {
    alt: "webp",
    address: dataUrl("image/webp", WEBP),
    expected: "image/webp",
  },
  {
    alt: "avif",
    address: dataUrl("image/avif", AVIF),
    expected: "image/avif",
  },
  {
    alt: "png that is a jpeg",
    address: dataUrl("image/png", JPEG),
    expected: null,
  },
  {
    alt: "png that is a page",
    address: dataUrl("image/png", HTML),
    expected: null,
  },
  {
    alt: "svg",
    address: dataUrl("image/svg+xml", SVG),
    expected: null,
  },
  {
    alt: "page typed as html",
    address: dataUrl("text/html", HTML),
    expected: null,
  },
  {
    alt: "not base64",
    address: "data:image/png,abc",
    expected: null,
  },
];

const MediaRowSchema = z.object({
  position: z.number(),
  file_key: z.string(),
  content_type: z.string(),
});

describe("an Article's inline images are stored when the declared type and the bytes agree, and every other one stays out of the file route", () => {
  let instance: Instance;
  let itemId: number;
  let stored: ReadonlyArray<z.infer<typeof MediaRowSchema>>;

  const storedPng = () => {
    const png = stored.find(({ content_type: type }) => type === "image/png");

    assert.ok(png !== undefined, "a PNG is stored");

    return png;
  };

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();

    const images = CASES.map(({ alt, address }) => `![${alt}](${address})`).join("\n\n");

    itemId = await paste(instance, "with-images", {
      title: "With images",
      noDigest: true,
      postText: images,
    });
    await paste(instance, "without-images", { title: "Without images", noDigest: true });

    stored = instance.database.rows(
      MediaRowSchema,
      "select position, file_key, content_type from media where item_id = ? and outcome = 'stored' order by position",
      itemId,
    );
  });

  afterAll(() => instance.close());

  it("stores each image whose declared type matches its bytes, and no other", () => {
    assert.deepEqual(
      stored.map(({ content_type: contentType }) => contentType),
      CASES.flatMap(({ expected }) => (expected === null ? [] : [expected])),
    );
  });

  it("serves a stored image with its own bytes, a generated filename and nosniff", async () => {
    const { head, get, bytes } = await instance.headThenGet(`/api/files/${storedPng().file_key}`);

    assert.equal(head.status, 200);
    assert.equal(get.status, 200);
    assert.equal(get.headers.get("content-type"), "image/png");
    assert.equal(get.headers.get("x-content-type-options"), "nosniff");
    assert.match(
      get.headers.get("content-disposition") ?? "",
      /^inline; filename="image-\d+\.png"$/u,
    );
    assert.deepEqual(bytes, PNG);
  });

  it("leaves each image it did not store as its alt text, with no data address in the post text", async () => {
    const { postText } = await instance.detail(itemId);

    assert.ok(postText !== null);
    assert.ok(!postText.includes("data:"));

    for (const { alt } of CASES.filter(({ expected }) => expected === null)) {
      assert.ok(postText.includes(alt), `the post text keeps the alt text "${alt}"`);
    }
  });

  it("serves the image to a token with the read scope and refuses a token without it", async () => {
    const reader = await createAgentToken(instance, "reads", { scopes: ["read"] });
    const adder = await createAgentToken(instance, "adds", { scopes: ["add"] });

    const path = `/api/files/${storedPng().file_key}`;
    const answers = await Promise.all(
      [reader, adder].map((token) =>
        instance.sendWithToken(token.value, "GET", path).then(({ status }) => status),
      ),
    );

    assert.deepEqual(answers, [200, 403]);
  });
});
