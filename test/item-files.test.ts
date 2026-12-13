import assert from "node:assert/strict";
import { mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, before, describe, it } from "node:test";

import { z } from "zod";

import { NOT_FOUND } from "../src/core/contract/error-wire.ts";
import { storedBytes, storedItemKeys } from "./file-store-fixtures.ts";
import { Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { createAgentToken } from "./mcp-client.ts";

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
  let otherId: number;
  let stored: ReadonlyArray<z.infer<typeof MediaRowSchema>>;

  const storedPng = () => {
    const png = stored.find(({ content_type: type }) => type === "image/png");

    assert.ok(png !== undefined, "a PNG is stored");

    return png;
  };

  before(async () => {
    instance = await Instance.start();
    await instance.setUp();

    const images = CASES.map(({ alt, address }) => `![${alt}](${address})`).join("\n\n");

    itemId = await paste(instance, "with-images", {
      title: "With images",
      noDigest: true,
      postText: images,
    });
    otherId = await paste(instance, "without-images", { title: "Without images", noDigest: true });

    stored = instance.database.rows(
      MediaRowSchema,
      "select position, file_key, content_type from media where item_id = ? and outcome = 'stored' order by position",
      itemId,
    );
  });

  after(() => instance.close());

  it("stores each image whose declared type matches its bytes, and no other", () => {
    assert.deepEqual(
      stored.map(({ content_type: contentType }) => contentType),
      CASES.flatMap(({ expected }) => (expected === null ? [] : [expected])),
    );
  });

  it("serves a stored image with its own bytes, a generated filename and nosniff", async () => {
    const response = await instance.request(`/api/files/${storedPng().file_key}`);

    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "image/png");
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.match(
      response.headers.get("content-disposition") ?? "",
      /^inline; filename="image-\d+\.png"$/u,
    );
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()), PNG);
  });

  it("serves every stored type with its own content type", async () => {
    const served = await Promise.all(
      stored.map(async ({ file_key: key }) => {
        const response = await instance.request(`/api/files/${key}`);

        await response.arrayBuffer();

        return [response.status, response.headers.get("content-type")];
      }),
    );

    assert.deepEqual(
      served,
      CASES.flatMap(({ expected }) => (expected === null ? [] : [[200, expected]])),
    );
  });

  it("leaves each image it did not store as its alt text, with no data address in the post text", async () => {
    const { postText } = await instance.detail(itemId);

    assert.ok(postText !== null);
    assert.ok(!postText.includes("data:"));

    for (const { alt } of CASES.filter(({ expected }) => expected === null)) {
      assert.ok(postText.includes(alt), `the post text keeps the alt text "${alt}"`);
    }
  });

  it("answers 404, with the body of an unknown key, for image bytes in the store that no stored media row of the Item names, and lists them in key order past empty Item folders", async () => {
    const { file_key: pngKey } = storedPng();
    const [name = ""] = pngKey.split("/").slice(-1);
    const orphans = [`items/${String(itemId)}/img-0-0-98.png`, `items/${String(otherId)}/${name}`];
    const unknown = `items/${String(itemId)}/img-0-0-99.png`;
    const itemFolders = join(dirname(instance.databaseFile), "data", "files", "items");
    const emptyFolders = [itemId, otherId].flatMap((id) =>
      Array.from({ length: 150 }, (_, at) => join(itemFolders, `${String(id)}0000${String(at)}`)),
    );

    try {
      await Promise.all(orphans.map((key) => instance.core.files.put(key, PNG)));

      const held = await Promise.all(orphans.map((key) => storedBytes(instance, key)));

      assert.deepEqual(held, [PNG, PNG]);

      const listed = await storedItemKeys(instance);

      assert.deepEqual(listed, listed.toSorted());
      assert.ok(orphans.every((key) => listed.includes(key)));

      for (const folder of emptyFolders) mkdirSync(folder);

      assert.deepEqual(await storedItemKeys(instance), listed);
      assert.deepEqual(await instance.core.files.list("items/", null, 2), {
        keys: listed.slice(0, 2),
        cursor: listed[1],
      });
      assert.deepEqual(await instance.core.files.list("items/", listed[0] ?? null, 1), {
        keys: listed.slice(1, 2),
        cursor: listed[1],
      });

      const answers = await Promise.all(
        [...orphans, unknown].map((key) => instance.request(`/api/files/${key}`)),
      );
      const bodies = await Promise.all(answers.map((answer) => answer.text()));

      assert.deepEqual(
        answers.map(({ status }) => status),
        [404, 404, 404],
      );
      assert.deepEqual(
        bodies,
        Array.from({ length: 3 }, () => JSON.stringify({ error: NOT_FOUND })),
      );
      assert.ok(
        answers.every((answer) => answer.headers.get("x-content-type-options") === "nosniff"),
      );
      const control = await instance.request(`/api/files/${pngKey}`);

      await control.arrayBuffer();
      assert.equal(control.status, 200);
    } finally {
      await instance.core.files.delete(orphans);

      for (const folder of emptyFolders) rmSync(folder, { recursive: true, force: true });
    }
  });

  it("serves the image to a token with the read scope and refuses a token without it", async () => {
    const reader = await createAgentToken(instance, "reads", ["read"]);
    const adder = await createAgentToken(instance, "adds", ["add"]);

    const path = `/api/files/${storedPng().file_key}`;
    const answers = await Promise.all(
      [reader, adder].map((token) =>
        instance.sendWithToken(token.value, "GET", path).then(({ status }) => status),
      ),
    );

    assert.deepEqual(answers, [200, 403]);
  });
});
