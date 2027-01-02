import assert from "node:assert/strict";

import { describe, it } from "vitest";
import type { TestContext } from "vitest";

import { SavedItemResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { projectText } from "../src/core/contract/text-projection.ts";
import { selectorIn } from "./highlight-selector.ts";
import type { Instance } from "./instance.ts";
import { answers, instanceBefore, leadsTo } from "./waiting-fixtures.ts";

const PATH = "/Owner/d4dee566867f8291f086";
const PAGE = `https://gist.github.com${PATH}`;
const SHORT_PAGE = "https://gist.github.com/d4dee566867f8291f086";
const RAW = `https://gist.githubusercontent.com${PATH}/raw/119a6930`;
const TITLE = "A small model · GitHub";

const CODE = "def f():\n\treturn 1\n\n\nprint(f())  ";

const LINES = Array.from({ length: 120 }, (_, at) => `gist line ${String(at)}`);

const COMMENT = "A remark of a reader below the files.";

const PIXEL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

type Files = Readonly<Record<string, string | (() => Response)>>;

const plain = (body: string) =>
  new Response(body, { headers: { "content-type": "text/plain; charset=utf-8" } });

const boxOf = (name: string) =>
  `<div id="file-${name}" class="file my-2"><div class="file-header"><div class="file-actions flex-order-2 pt-0">
  <a href="${PATH}/raw/119a6930/${encodeURIComponent(name)}" class="Button">Raw</a></div></div></div>`;

const pageOf = (names: ReadonlyArray<string>, boxes = names.map((name) => boxOf(name)).join("")) =>
  new Response(
    `<title>${TITLE}</title><article>${boxes}${LINES.map((line) => `<p>${line}</p>`).join("")}<p>${COMMENT} <a href="${PATH}/raw/119a6930/other.py">raw</a></p></article>`,
    { headers: { "content-type": "text/html" } },
  );

const PAGE_TEXT = [...LINES, `${COMMENT} [raw](${PAGE}/raw/119a6930/other.py)`].join("\n\n");

interface Site {
  files: Files;
  page?: () => Response;
}

const libraryBefore = (t: TestContext, site: Readonly<Site>) =>
  instanceBefore(t, ["gist.github.com", "gist.githubusercontent.com"], (url) => {
    if (url === SHORT_PAGE) return leadsTo(PAGE);
    if (!url.startsWith(RAW)) return site.page?.() ?? pageOf(Object.keys(site.files));

    const body = site.files[decodeURIComponent(url.slice(RAW.length + 1))];

    return typeof body === "string" ? plain(body) : (body?.() ?? answers(404));
  });

async function saved(
  instance: Instance,
  page?: Readonly<Record<string, string>>,
  url: string = PAGE,
) {
  const { item } = await instance.read("POST", "/api/v1/items", SavedItemResponseSchema, {
    url,
    ...(page === undefined ? null : { page }),
  });

  await instance.settledItem(item.id);

  return instance.detail(item.id);
}

async function keep(instance: Instance, id: number, passage: string) {
  const { postText, highlights } = await instance.detail(id);

  const { status } = await instance.send("POST", `/api/items/${String(id)}/highlights`, {
    target: { kind: "post" },
    revision: highlights.revisions.post,
    selector: selectorIn(projectText(postText ?? ""), passage),
  });

  assert.equal(status, 201);
}

const placesOf = ({ highlights }: Awaited<ReturnType<typeof saved>>) =>
  highlights.items.map(({ selector, status }) => [selector.exact, status]);

describe("a Gist", () => {
  it("is saved as its one file, with every space and line, without its comments", async (t) => {
    const { instance, asked } = await libraryBefore(t, {
      files: { "min char.py": `${CODE.replaceAll("\n", "\r\n")}\r\n` },
    });
    const { title, kind, postText } = await saved(instance);

    assert.deepEqual([title, kind], [TITLE, "article"]);
    assert.equal(postText, `\`\`\`py\n${CODE}\n\`\`\`\n`);
    assert.equal(projectText(postText), CODE);
    assert.deepEqual(asked().slice(-1), [`${RAW}/min%20char.py`]);
  });

  it("is saved as all its files in the order of the page, each under its name", async (t) => {
    const { instance } = await libraryBefore(t, {
      files: { "b_x_.py": CODE, "notes.md": "# Notes\n\n\n~~~\nopen", Makefile: "all:\n\tcc" },
    });
    const { postText } = await saved(instance);

    assert.equal(
      postText,
      `## b\\_x\\_.py\n\n\`\`\`py\n${CODE}\n\`\`\`\n\n## notes.md\n\n# Notes\n\n\n~~~\nopen\n~~~\n\n## Makefile\n\n\`\`\`makefile\nall:\n\tcc\n\`\`\`\n`,
    );
  });

  it("is saved as its Markdown when that is its one file", async (t) => {
    const { instance } = await libraryBefore(t, { files: { "a.md": "  # A\n\n\n\tcode\n" } });

    assert.equal((await saved(instance)).postText, "  # A\n\n\n\tcode\n");
  });

  it("stores the pictures of a Markdown file", async (t) => {
    const { instance } = await libraryBefore(t, {
      files: { "a.py": CODE, "b.md": `One ![A chart](${PIXEL}) end` },
    });

    assert.match(
      (await saved(instance)).postText ?? "",
      /\n## b\.md\n\nOne !\[A chart\]\(\/[^)\s]+\.png\) end\n$/u,
    );
  });

  it.for<[string, Files]>([
    ["a file is missing", { "a.py": CODE, "b.py": () => answers(404) }],
    ["a file holds a NUL", { "a.py": "a\0b" }],
    ["a file leads to another host", { "a.py": () => leadsTo("https://github.com/login") }],
    ["it is over 512 KB", { "a.py": "x".repeat(300_000), "b.py": "x".repeat(300_000) }],
    ["it has over 20,000 lines", { "a.py": "x\n".repeat(11_000), "b.py": "x\n".repeat(11_000) }],
    ["it has over 20 files", Object.fromEntries(LINES.slice(0, 21).map((name) => [name, "x"]))],
    ["GitHub draws a file", { "a.py": CODE, "b.ipynb": "{}" }],
    ["a Markdown file holds a picture as a tag", { "a.md": 'A <img src="a.png">' }],
  ])("keeps the text of the page when %s", async ([, files], t) => {
    const { instance } = await libraryBefore(t, { files });

    assert.equal((await saved(instance)).postText?.endsWith(PAGE_TEXT), true);
  });

  it.for([
    ["has no file box", ""],
    ["has a file box without a link", `${boxOf("a.py")}<div id="file-b" class="file my-2"></div>`],
    ["links a file of another Gist", boxOf("a.py").replace(PATH, "/Owner/aaaa")],
  ] as const)("keeps the text of the page when it %s", async ([, boxes], t) => {
    const { instance, asked } = await libraryBefore(t, {
      files: { "a.py": CODE },
      page: () => pageOf([], boxes),
    });

    assert.equal((await saved(instance)).postText?.endsWith(PAGE_TEXT.slice(-500)), true);
    assert.ok(asked().every((url) => url === PAGE));
  });

  it("gives its files to an Item that holds the page, and moves no Highlight to another place", async (t) => {
    const site: Site = { files: { "a.py": () => answers(404) } };
    const { instance } = await libraryBefore(t, site);
    const { id } = await saved(instance);

    await keep(instance, id, "gist line 99");
    await keep(instance, id, "gist line 50");
    await keep(instance, id, COMMENT);
    site.files = { "a.py": "x = 1\n# gist line 99\n# gist line 50\n# gist line 50" };

    const healed = await saved(instance);

    assert.deepEqual(
      [healed.id, healed.fetch, healed.postText],
      [id, "ok", "```py\nx = 1\n# gist line 99\n# gist line 50\n# gist line 50\n```\n"],
    );
    assert.deepEqual(placesOf(healed), [
      ["gist line 99", "attached"],
      ["gist line 50", "unattached"],
      [COMMENT, "unattached"],
    ]);
  });

  it("keeps the place of a repeated line when a later read brings a new version", async (t) => {
    const site: Site = { files: { "a.py": "one\nsame\ntwo\nsame\nthree", "b.md": "Words." } };
    const { instance } = await libraryBefore(t, site);
    const { id } = await saved(instance);

    await keep(instance, id, "same\nthree".slice(0, 4));
    site.files = { "a.py": "zero\none\nsame\ntwo\nsame\nthree", "b.md": "Words." };
    assert.deepEqual(placesOf(await saved(instance)), [["same", "attached"]]);
  });

  it("keeps its files when a new version is much shorter, as another page does", async (t) => {
    const site: Site = { files: { "a.py": LINES.join("\n") } };
    const { instance } = await libraryBefore(t, site);
    const { postText } = await saved(instance);

    site.files = { "a.py": "removed" };

    const after = await saved(instance);

    assert.deepEqual([after.postText, after.fetch], [postText, "shorter"]);
  });

  it("gives its files to an Item that holds a longer text of the page", async (t) => {
    const site: Site = { files: { "a.py": () => answers(404) } };
    const { instance } = await libraryBefore(t, site);

    await saved(instance);
    site.files = { "a.md": "Only `<img>` words." };

    const { postText, fetch } = await saved(instance);

    assert.deepEqual([postText, fetch], ["Only `<img>` words.\n", "ok"]);
  });

  it("asks for a picture at the address that GitHub shows it from", async (t) => {
    const shown = "https://gist.githubusercontent.com/shown/picture.png";
    const { instance, asked } = await libraryBefore(t, {
      files: { "a.md": "![A chart](http://gone.invalid/a.png?b=1&c=2)" },
      page: () =>
        pageOf(
          [],
          `${boxOf("a.md")}<img src="${shown}" alt="A chart" data-canonical-src="http://gone.invalid/a.png?b=1&amp;c=2">`,
        ),
    });
    const { postText } = await saved(instance);

    assert.ok(asked().includes(shown));
    assert.equal(postText, "![A chart](http://gone.invalid/a.png?b=1&c=2)\n");
  });

  it.for<[string, Files, string]>([
    ["does not come", { "a.py": () => answers(429), "b.md": "B" }, "no-text"],
    ["is too large", { "a.py": "x".repeat(600_000), "b.md": "B" }, "too-large"],
  ])("keeps its files and Highlights when a file %s later", async ([, files, doubt], t) => {
    const site: Site = { files: { "a.py": LINES.join("\n"), "b.md": "B" } };
    const { instance } = await libraryBefore(t, site);
    const { id, postText } = await saved(instance);

    await keep(instance, id, "gist line 50\ngist line 51");
    site.files = files;

    const after = await saved(instance);

    assert.deepEqual([after.id, after.postText, after.fetch], [id, postText, doubt]);
    assert.deepEqual(placesOf(after), [["gist line 50\ngist line 51", "attached"]]);
  });

  it.for([PAGE, SHORT_PAGE])(
    "is read from its files also when its page is sent for %s",
    async (url, t) => {
      const site: Site = { files: { "a.py": CODE } };
      const { instance } = await libraryBefore(t, site);
      const page = { markdown: PAGE_TEXT, title: TITLE };
      const { postText } = await saved(instance, page, url);

      assert.equal(projectText(postText ?? ""), CODE);
      site.files = { "a.py": () => answers(404) };

      const after = await saved(instance, page, url);

      assert.deepEqual([after.postText, after.fetch], [postText, "no-text"]);
    },
  );

  it("is saved as the page that the Extension sends when its files do not come", async (t) => {
    const { instance } = await libraryBefore(t, { files: { "a.py": () => answers(404) } });
    const markdown = `${PAGE_TEXT}\n\nSent.`;

    assert.equal((await saved(instance, { markdown, title: TITLE })).postText, markdown);
  });
});
