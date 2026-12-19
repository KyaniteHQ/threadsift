import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import type { ProposalKind } from "../src/core/contract/proposal-contract.ts";
import { subjectStorage } from "./proposal-storage-fixtures.ts";
import type { SubjectStorage } from "./proposal-storage-fixtures.ts";

const running = (id: number, kind: ProposalKind): string =>
  `insert into merge_runs (proposal_id, kind) values (${String(id)}, '${kind}')`;

describe("a merge run belongs to one accepted merge Proposal", () => {
  let storage: SubjectStorage;

  before(async () => {
    storage = await subjectStorage();
  });

  after(() => storage?.close());

  const refuses = (statement: string, message: RegExp): void => {
    assert.throws(() => {
      storage.database.exec(statement);
    }, message);
  };

  it("refuses a run for a Proposal whose kind is no merge", () => {
    refuses(running(storage.head("overview-gap", "accepted"), "overview-gap"), /merge_runs_kind/u);
  });

  it("refuses a run of another kind than its Proposal, and a run with no Proposal", () => {
    refuses(
      running(storage.head("tag-merge", "accepted"), "topic-merge"),
      /FOREIGN KEY constraint failed/u,
    );
    refuses(running(0, "tag-merge"), /FOREIGN KEY constraint failed/u);
  });

  it("starts a run with nothing moved, refuses a second run for the Proposal, and refuses to remove the Proposal while it runs", () => {
    const id = storage.head("tag-merge", "accepted");

    storage.database.exec(running(id, "tag-merge"));

    assert.deepEqual(
      { ...storage.database.prepare("select * from merge_runs where proposal_id = ?").get(id) },
      { proposal_id: id, kind: "tag-merge", cursor: null, moved: 0, revision: 0, failed_runs: 0 },
    );
    refuses(running(id, "tag-merge"), /UNIQUE constraint failed/u);
    refuses(`delete from proposals where id = ${String(id)}`, /FOREIGN KEY constraint failed/u);
  });
});

describe("a declined pair is stored once, lower id first", () => {
  let storage: SubjectStorage;

  before(async () => {
    storage = await subjectStorage();
  });

  after(() => storage?.close());

  const keptOnce = (table: string, parent: "tags" | "topics"): void => {
    const insert = storage.database.prepare(`insert into ${table} (low_id, high_id) values (?, ?)`);

    const pairs = (): number =>
      Number(storage.database.prepare(`select count(*) as n from ${table}`).get()?.["n"]);

    const [low, high] = storage.parents(parent);
    const [first, second] = storage.parents(parent);

    insert.run(low, high);
    insert.run(first, second);

    assert.throws(() => insert.run(low, high), /UNIQUE constraint failed/u);
    assert.throws(() => insert.run(high, low), /_pairs_order/u);
    assert.throws(() => insert.run(low, low), /_pairs_order/u);
    assert.throws(() => insert.run(0, low), /FOREIGN KEY constraint failed/u);
    assert.equal(pairs(), 2);

    storage.database.prepare(`delete from ${parent} where id = ?`).run(low);
    assert.equal(pairs(), 1);
    storage.database.prepare(`delete from ${parent} where id = ?`).run(second);
    assert.equal(pairs(), 0);
  };

  for (const [table, parent] of [
    ["declined_tag_pairs", "tags"],
    ["declined_topic_pairs", "topics"],
  ] as const) {
    it(`keeps a pair of ${table} once and removes it with either row it names`, () => {
      keptOnce(table, parent);
    });
  }
});
