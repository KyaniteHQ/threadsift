import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ToolRepository } from "./tool-repository.ts";

const layoutOf = (extra: ReadonlyArray<string> = []) =>
  JSON.stringify({
    order: ["contract", "kernel", "alpha", "beta", ...extra, "compose"],
    stateOwners: {
      value: { declaration: "src/core/kernel/values.ts", owner: "src/features/alpha/core/base.ts" },
    },
  });

const MODULE = "export const value = 1;\n";

const SOUND = {
  "tools/core-layout.json": layoutOf(),
  "src/core/contract/shape.ts": MODULE,
  "src/core/kernel/values.ts": MODULE,
  "src/core/kernel/schema.ts": 'export { value } from "./values.ts";\n',
  "src/features/alpha/core/base.ts": MODULE,
  "src/features/beta/core/entry.ts": MODULE,
};

describe("the core layout check reports a file or a state owner that the layout does not allow", () => {
  it("passes a tree whose files sit in a place of the layout", () => {
    using repository = new ToolRepository(SOUND);

    repository.commit();

    assert.deepEqual(repository.run("check-core-layout.ts"), { status: 0, stdout: "", stderr: "" });
  });

  it("rejects a table that moved while the old module still exists", () => {
    using repository = new ToolRepository({
      ...SOUND,
      "src/core/kernel/values.ts": "export const other = 1;\n",
      "src/core/kernel/schema.ts": MODULE,
    });

    repository.commit();
    const { status, stderr } = repository.run("check-core-layout.ts");

    assert.equal(status, 1);
    assert.match(stderr, /stateOwners.*value.*values\.ts/u);
  });

  it("rejects a missing table declaration", () => {
    const { "src/core/kernel/values.ts": _omitted, ...files } = SOUND;
    using repository = new ToolRepository({ ...files, "src/core/kernel/schema.ts": MODULE });

    repository.commit();
    const { status, stderr } = repository.run("check-core-layout.ts");

    assert.equal(status, 1);
    assert.match(stderr, /stateOwners.*values\.ts.*kernel module/u);
  });

  it("rejects a missing state owner", () => {
    const { "src/features/alpha/core/base.ts": _omitted, ...files } = SOUND;
    using repository = new ToolRepository(files);

    repository.commit();
    const { status, stderr } = repository.run("check-core-layout.ts");

    assert.equal(status, 1);
    assert.match(stderr, /stateOwners.*value.*base\.ts/u);
  });

  it("names each problem, then counts them", () => {
    using repository = new ToolRepository({
      ...SOUND,
      "tools/core-layout.json": layoutOf(["gamma"]),
      "src/features/beta/core/base.ts": MODULE,
      "src/core/stray/file.ts": MODULE,
    });

    repository.commit();

    const { status, stderr } = repository.run("check-core-layout.ts");

    assert.equal(status, 1);
    const [misplaced = "", ...others] = stderr.split("\n");

    assert.match(
      misplaced,
      /^src\/core\/stray\/file\.ts sits where the layout has no place for it; /u,
    );
    assert.deepEqual(others, [
      "order lists gamma, and src/features/gamma/core holds no module",
      "base.ts is on the core side more than once (src/features/alpha/core/base.ts, src/features/beta/core/base.ts); a basename is unique within each side",
      "3 layout problems (tools/core-layout.json, docs/architecture/repository-layout.md)",
      "",
    ]);
  });
});
