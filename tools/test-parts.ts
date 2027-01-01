import { relative } from "node:path";

import { BaseSequencer } from "vitest/node";
import type { TestSpecification } from "vitest/node";

const SLOWEST_FIRST = [
  "double-fire-routes",
  "double-fire-jobs",
  "linear-text",
  "restore-highlights",
  "bot-script-tasks",
  "waiting-links",
  "library-notices",
  "made-picture",
  "export-changes",
  "check-writes-guards",
  "restore-visits",
  "related-picks",
  "restore-object-recovery",
  "bot-script-links",
  "double-fire-pairs",
  "batch",
  "markdown-tree",
  "bot-bookmark-sync",
  "grok-bot-provider-verify",
].map((name) => `test/${name}.test.ts`);

function partOf(place: number, parts: number): number {
  const at = place % (2 * parts);

  return at < parts ? at + 1 : 2 * parts - at;
}

export class TestParts extends BaseSequencer {
  private split(files: ReadonlyArray<TestSpecification>) {
    const byPath = new Map(
      files.map((file) => [relative(this.ctx.config.root, file.moduleId), file]),
    );
    const slow = SLOWEST_FIRST.flatMap((path) => byPath.get(path) ?? []);

    return { slow, others: files.filter((file) => !slow.includes(file)) };
  }

  override async shard(files: Array<TestSpecification>): Promise<Array<TestSpecification>> {
    const { slow, others } = this.split(files);
    const { index, count } = this.ctx.config.shard ?? { index: 1, count: 1 };

    return [
      ...slow.filter((_, place) => partOf(place, count) === index),
      ...(await super.shard(others)),
    ];
  }

  override async sort(files: Array<TestSpecification>): Promise<Array<TestSpecification>> {
    const { slow, others } = this.split(files);

    // oxlint-disable-next-line unicorn/no-array-sort -- This is the method of Vitest's sequencer, not of an array.
    return [...slow, ...(await super.sort(others))];
  }
}
