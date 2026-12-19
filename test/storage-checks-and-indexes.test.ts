import assert from "node:assert/strict";
import type { DatabaseSync } from "node:sqlite";
import { after, before, describe, it } from "node:test";

import type { ProposalKind } from "../src/core/contract/proposal-contract.ts";
import { subjectStorage, openStorage } from "./proposal-storage-fixtures.ts";
import type { SubjectStorage, Storage } from "./proposal-storage-fixtures.ts";

describe("jobs and the Log accept only known values", () => {
  let storage: Storage;
  let database: DatabaseSync;

  before(async () => {
    storage = await openStorage();
    database = storage.database;
  });

  after(() => storage?.close());

  it("refuses a Log entry with an action the code does not list, on insert and on update", () => {
    assert.throws(() => {
      database.prepare("insert into log_entries (at, action) values (0, 'unknown')").run();
    }, /log_entries_action/u);

    database.prepare("insert into log_entries (at, action) values (0, 'topic')").run();
    assert.throws(() => {
      database.exec(
        "update log_entries set action = 'unknown' where id = (select max(id) from log_entries)",
      );
    }, /log_entries_action/u);
  });

  it("refuses an unknown job kind on insert and update, and an Item or an address on a job of a kind that has none", () => {
    database.exec(
      "insert into items (id, source, kind, normalized_url, original_url, saved_at) values (1, 'article', 'article', 'https://example.com/job', 'https://example.com/job', 0)",
    );

    const insert = database.prepare(
      "insert into jobs (kind, item_id, address, state, next_attempt_at) values (?, 1, 'https://example.com/job', 'queued', 0)",
    );

    assert.throws(() => insert.run("unknown"), /jobs_values_check/u);
    insert.run("fetch");
    assert.throws(() => {
      database.exec("update jobs set kind = 'unknown' where item_id = 1");
    }, /jobs_values_check/u);

    for (const kind of ["digest", "topic_overview", "proposals", "export"]) {
      assert.throws(() => insert.run(kind), /jobs_(?:subject|address)_check/u);
    }
  });
});

const REASONED = ["tag-merge", "topic-merge", "items-disagree"] as const;

const PLAIN = ["highlight-lost", "overview-gap"] as const;

const insertion = (kind: ProposalKind, reason: string): string =>
  `insert into proposals (kind, reason, state, created_at) values ('${kind}', ${reason}, 'open', 0)`;

const setting = (id: number, assignment: string): string =>
  `update proposals set ${assignment} where id = ${String(id)}`;

describe("the Proposal constraints keep a reason with the kinds the agent explains, until a disagreement is accepted", () => {
  let storage: SubjectStorage;
  before(async () => {
    storage = await subjectStorage();
  });
  after(() => storage?.close());

  const open = (kind: ProposalKind): number => storage.head(kind);

  const refuses = (title: string, statement: () => string, message: RegExp): void => {
    it(title, () => {
      assert.throws(() => {
        storage.database.exec(statement());
      }, message);
    });
  };

  for (const kind of REASONED) {
    for (const reason of ["null", "''"]) {
      refuses(
        `refuses an open ${kind} Proposal whose reason is ${reason}, on insert`,
        () => insertion(kind, reason),
        /proposals_reason/u,
      );
      refuses(
        `refuses to set the reason of an open ${kind} Proposal to ${reason}`,
        () => setting(open(kind), `reason = ${reason}`),
        /proposals_reason/u,
      );
    }
  }

  for (const kind of PLAIN) {
    refuses(
      `refuses a ${kind} Proposal with a reason, on insert`,
      () => insertion(kind, "'r'"),
      /proposals_reason/u,
    );
    refuses(
      `refuses to give a ${kind} Proposal a reason`,
      () => setting(open(kind), "reason = 'r'"),
      /proposals_reason/u,
    );
  }

  refuses(
    "refuses an accepted items-disagree Proposal that keeps its reason",
    () => setting(open("items-disagree"), "state = 'accepted'"),
    /proposals_reason/u,
  );
});

describe("the Pin constraints hold which target each merge Pin kind uses", () => {
  let storage: Storage;
  let database: DatabaseSync;

  before(async () => {
    storage = await openStorage();
    database = storage.database;
    database.exec(`
      insert into tags (id, key, name) values (1, 'a', 'A');
      insert into topics (id, key, name) values (1, 'x', 'X');
    `);
  });

  after(() => storage?.close());

  const INVALID_PINS = [
    ["a Tag Pin without a Tag", "tag-merge", [], []],
    ["a Tag Pin that names a Topic", "tag-merge", ["into_topic_id"], [1]],
    [
      "a Tag Pin that names a Tag and a Topic",
      "tag-merge",
      ["into_tag_id", "into_topic_id"],
      [1, 1],
    ],
    ["a Topic Pin without a Topic", "topic-merge", [], []],
    ["a Topic Pin that names a Tag", "topic-merge", ["into_tag_id"], [1]],
  ] as const;

  INVALID_PINS.forEach(([name, kind, columns, values]) => {
    it(`refuses ${name} on insert`, () => {
      assert.throws(() => storage.insertPin(kind, "refused", columns, values), /pins_subject/u);
    });
  });

  it("refuses an update that breaks a Pin of each kind", () => {
    storage.insertPin("tag-merge", "tag", ["into_tag_id"], [1]);
    storage.insertPin("topic-merge", "topic", ["into_topic_id"], [1]);

    [
      "update pins set into_topic_id = 1 where kind = 'tag-merge'",
      "update pins set into_tag_id = null where kind = 'tag-merge'",
      "update pins set into_tag_id = 1 where kind = 'topic-merge'",
    ].forEach((statement) => {
      assert.throws(() => {
        database.exec(statement);
      }, /pins_subject/u);
    });
  });
});

describe("Proposals and Pins refuse unknown values and mismatched subjects", () => {
  let storage: SubjectStorage;

  before(async () => {
    storage = await subjectStorage();
  });

  after(() => storage?.close());

  it("refuses a proposal with a kind or state the code does not list, on insert and on update", () => {
    const insert = storage.database.prepare(
      "insert into proposals (kind, reason, state, created_at) values (?, 'a reason', ?, 0)",
    );

    assert.throws(() => insert.run("unknown", "open"), /proposals_values/u);
    assert.throws(() => insert.run("tag-merge", "unknown"), /proposals_values/u);

    const id = Number(insert.run("tag-merge", "open").lastInsertRowid);
    const update = storage.database.prepare(
      "update proposals set kind = ?, state = ? where id = ?",
    );

    assert.throws(() => update.run("unknown", "open", id), /proposals_values/u);
    assert.throws(() => update.run("tag-merge", "unknown", id), /proposals_values/u);
  });

  it("refuses a Pin with a kind the code does not list, on insert and on update", () => {
    const [, into] = storage.parents("tags");

    const insert = storage.database.prepare(
      "insert into pins (kind, from_key, from_name, into_tag_id, created_at) values (?, 'refused key', 'a name', ?, 0)",
    );

    assert.throws(() => insert.run("unknown", into), /pins_values/u);
    assert.throws(() => insert.run("items-disagree", into), /pins_values/u);

    insert.run("tag-merge", into);

    assert.throws(() => {
      storage.database.exec("update pins set kind = 'unknown' where from_key = 'refused key'");
    }, /pins_values/u);
  });

  it("refuses a Pin whose target column does not match its kind, on insert and on update", () => {
    const [, intoTag] = storage.parents("tags");
    const [, intoTopic] = storage.parents("topics");

    const { insertPin } = storage;

    for (const [kind, columns, values] of [
      ["tag-merge", ["into_topic_id"], [intoTopic]],
      ["topic-merge", ["into_tag_id"], [intoTag]],
      ["topic-merge", ["into_tag_id", "into_topic_id"], [intoTag, intoTopic]],
      ["tag-merge", [], []],
    ] as const) {
      assert.throws(() => insertPin(kind, "wrong target", columns, values), /pins_subject/u);
    }

    storage.insertPin("tag-merge", "tag for update", ["into_tag_id"], [intoTag]);
    storage.insertPin("topic-merge", "topic for update", ["into_topic_id"], [intoTopic]);

    assert.throws(
      () =>
        storage.database
          .prepare("update pins set kind = 'topic-merge' where from_key = 'tag for update'")
          .run(),
      /pins_subject/u,
    );
    assert.throws(
      () =>
        storage.database
          .prepare("update pins set into_tag_id = ? where from_key = 'topic for update'")
          .run(intoTag),
      /pins_subject/u,
    );
  });

  it("lets a Tag Pin and a Topic Pin share a key", () => {
    const [, intoTag] = storage.parents("tags");
    const [, intoTopic] = storage.parents("topics");

    storage.insertPin("tag-merge", "shared key", ["into_tag_id"], [intoTag]);

    assert.doesNotThrow(() => {
      storage.insertPin("topic-merge", "shared key", ["into_topic_id"], [intoTopic]);
    });
    assert.throws(() => {
      storage.insertPin("topic-merge", "shared key", ["into_topic_id"], [intoTopic]);
    }, /UNIQUE/u);
  });
});
