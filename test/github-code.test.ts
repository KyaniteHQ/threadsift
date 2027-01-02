import assert from "node:assert/strict";

import { describe, it } from "vitest";
import type { TestContext } from "vitest";

import { SavedItemResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { projectText } from "../src/core/contract/text-projection.ts";
import { selectorIn } from "./highlight-selector.ts";
import type { Instance } from "./instance.ts";
import { answers, instanceBefore, leadsTo } from "./waiting-fixtures.ts";

const SITE = "https://github.com/owner/mirror";
const RAW = "https://raw.githubusercontent.com/owner/mirror";
const TITLE = "mirror/src/copy.py at main";
const FILE = "src/a%20copy%23.py";
const PAGE = `${SITE}/blob/main/${FILE}`;
const LINES = Array.from({ length: 120 }, (_, at) => `copied line ${String(at)}`);
const PAGE_TEXT = LINES.map((line, at) => `${String(at + 1)}\n\n${line}`).join("\n\n");

const CODE = 'def copy(text):\n\tmark = "````"\n\n    return f"{mark}\\n{text}"';

const html = (body: string) =>
  new Response(`<title>${TITLE}</title><article>${body}</article>`, {
    headers: { "content-type": "text/html" },
  });

const filePage = () =>
  html(LINES.map((line, at) => `<p>${String(at + 1)}</p><p>${line}</p>`).join(""));

const plain = (body: string | Uint8Array<ArrayBuffer>) =>
  new Response(body, { headers: { "content-type": "text/plain; charset=utf-8" } });

const libraryBefore = (t: TestContext, raw: () => Response, direct?: () => Response) =>
  instanceBefore(t, ["github.com", "raw.githubusercontent.com"], (url) => {
    if (url.startsWith(RAW)) return raw();
    if (!url.startsWith(`${SITE}/raw/`)) return filePage();

    return direct?.() ?? leadsTo(url.replace(`${SITE}/raw`, RAW));
  });

async function saved(instance: Instance, url: string) {
  const { item } = await instance.read("POST", "/api/v1/items", SavedItemResponseSchema, { url });

  await instance.settledItem(item.id);

  return instance.detail(item.id);
}

describe("a file of code on GitHub", () => {
  it("is saved as one block of code, with every space and line of the file", async (t) => {
    const { instance, asked } = await libraryBefore(t, () =>
      plain(`\uFEFF${CODE.replaceAll("\n", "\r\n")}\r\n`),
    );
    const { title, kind, postText } = await saved(instance, `${PAGE}#L2`);

    assert.deepEqual([title, kind], [TITLE, "article"]);
    assert.equal(postText, `\`\`\`\`\`\`\`py\n${CODE}\n\`\`\`\`\`\`\``);
    assert.equal(projectText(postText), CODE);
    assert.ok(asked().includes(`${RAW}/main/${FILE}`));
  });

  it("gives its code to an Item that holds the numbered lines, and keeps its Highlights", async (t) => {
    const site = { raw: () => answers(404) };
    const { instance } = await libraryBefore(t, () => site.raw());
    const { id, postText, highlights } = await saved(instance, PAGE);

    assert.equal(postText?.trim(), PAGE_TEXT);

    for (const passage of ["copied line 99", "copied line 50\n52\ncopied line 51"]) {
      const { status } = await instance.send("POST", `/api/items/${String(id)}/highlights`, {
        target: { kind: "post" },
        revision: highlights.revisions.post,
        selector: selectorIn(projectText(postText), passage),
      });

      assert.equal(status, 201);
    }

    site.raw = () => plain(LINES.join("\n"));

    const healed = await saved(instance, PAGE);

    assert.deepEqual([healed.id, healed.postText], [id, `\`\`\`py\n${LINES.join("\n")}\n\`\`\``]);
    assert.deepEqual(
      healed.highlights.items.map(({ selector, status }) => [selector.exact, status]),
      [
        ["copied line 99", "attached"],
        ["copied line 50\n52\ncopied line 51", "unattached"],
      ],
    );
  });

  it.for([
    ["is missing", () => answers(404)],
    ["holds a NUL", () => plain("a\0b")],
    ["is not UTF-8", () => plain(new Uint8Array([0x61, 0xe9, 0x62]))],
    ["is empty", () => plain("\n")],
    ["is too large", () => plain("x".repeat(512 * 1024 + 1))],
    ["has too many lines", () => plain("x\n".repeat(30_001))],
    ["leads to another host", () => leadsTo("https://github.com/login")],
  ] as const)("keeps the text of the page when the file %s", async ([, raw], t) => {
    const { instance } = await libraryBefore(t, raw);
    const { title, postText } = await saved(instance, PAGE);

    assert.deepEqual([title, postText?.trim()], [TITLE, PAGE_TEXT]);
  });

  it("is not read from an answer that GitHub itself gives, such as a sign-in page", async (t) => {
    const { instance } = await libraryBefore(
      t,
      () => plain(CODE),
      () => plain("Sign in to GitHub"),
    );

    assert.equal((await saved(instance, PAGE)).postText?.trim(), PAGE_TEXT);
  });

  it.for(["blob/main/README.md", "blob/main/src/notes.RST", "tree/main/src", "blame/main/a.py"])(
    "is not asked for at %s",
    async (path, t) => {
      const { instance, asked } = await libraryBefore(t, () => plain(CODE));

      assert.equal((await saved(instance, `${SITE}/${path}`)).postText?.trim(), PAGE_TEXT);
      assert.ok(asked().every((url) => url === `${SITE}/${path}`));
    },
  );
});
