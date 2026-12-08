import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ToolRepository } from "./tool-repository.ts";

const SOURCE = "export const helper = 1;\nexport const other = 2;\n";

describe("the doc reference check reports each doc line that names a missing path, a line past the end or a symbol the file lacks", () => {
  it("passes a doc whose paths, line ranges and symbols exist, and skips a line marked not built", () => {
    using repository = new ToolRepository({
      "src/real.ts": SOURCE,
      "docs/guide.md": [
        "# Guide",
        "",
        "`src/real.ts` holds the helper.",
        "`src/real.ts:1-2` is the whole file.",
        "`helper` in `src/real.ts` is the entry.",
        "`src/later.ts` is not built yet.",
        "",
      ].join("\n"),
    });

    repository.commit();

    assert.deepEqual(repository.run("doc-refs.ts"), { status: 0, stdout: "", stderr: "" });
  });

  it("names the doc, the line and the reason for each broken reference, then counts them", () => {
    using repository = new ToolRepository({
      "src/real.ts": SOURCE,
      "docs/broken.md": [
        "# Broken",
        "",
        "`src/gone.ts` was removed.",
        "`src/real.ts:1-9` is longer than the file.",
        "`src/real.ts:1-3` ends one line past the file.",
        "`src/real.ts:0-1` starts before line 1.",
        "`src/real.ts:2-1` ends before it starts.",
        "`ghost` in `src/real.ts` is not there.",
        "`src/later.ts` is not built yet.",
        "",
      ].join("\n"),
    });

    repository.commit();

    const { status, stderr } = repository.run("doc-refs.ts");

    assert.equal(status, 1);
    assert.deepEqual(stderr.split("\n"), [
      "docs/broken.md:3: `src/gone.ts` does not exist",
      "docs/broken.md:4: `src/real.ts:1-9` names lines 1-9, and src/real.ts has 2 lines",
      "docs/broken.md:5: `src/real.ts:1-3` names lines 1-3, and src/real.ts has 2 lines",
      "docs/broken.md:6: `src/real.ts:0-1` names lines 0-1, and src/real.ts has 2 lines",
      "docs/broken.md:7: `src/real.ts:2-1` names lines 2-1, and src/real.ts has 2 lines",
      "docs/broken.md:8: `ghost` does not appear in src/real.ts",
      "6 broken doc references",
      "",
    ]);
  });
});
