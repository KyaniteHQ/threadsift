import assert from "node:assert/strict";

import { it } from "vitest";
import { z } from "zod";

import type { Database } from "../src/core/kernel/database.ts";
import { commit, written } from "../src/core/library-hold/change.ts";
import type { Change } from "../src/core/library-hold/change.ts";
import { xRepliesDropped } from "../src/features/item/core/thread-removal.ts";
import { postDataWithdrawn } from "../src/features/x/core/x-check-withdraw.ts";
import {
  dependentsWithdrawn,
  replyCopiesWithdrawn,
} from "../src/features/x/core/x-derived-withdraw.ts";
import { partChanges } from "../src/features/x/core/x-part-withdraw.ts";
import { redigested } from "../src/features/x/core/x-redigest.ts";
import { itemFileKeys } from "../src/features/x/core/x-withdraw-files.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { saveProvider } from "./library-fixtures.ts";
import { vaultOn } from "./reading-fixtures.ts";
import { fullXItem } from "./x-withdraw-item.ts";

const POST = 1_000_000_000_000_020_000n;
const NOW = 1;

const Named = z.object({ name: z.string() });
const Row = z.record(z.string(), z.unknown());

const VARIES =
  /(?:^|_)(?:at|sequence|expires|until)$|^(?:lease|callback_hash|deadline|sealed_.*)$/u;

type Changes = Readonly<Record<string, Change>>;

function libraryOf({ database: { rows } }: Instance) {
  const tables = rows(
    Named,
    "select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name not in ('sessions', 'owner', 'library_changes', 'item_revisions')",
  );

  return Object.fromEntries(
    tables.map(({ name }) => [
      name,
      rows(Row, `select * from "${name}"`)
        .map((row) =>
          JSON.stringify(Object.entries(row).filter(([column]) => !VARIES.test(column))),
        )
        .toSorted(),
    ]),
  );
}

const LINKED = `
  insert into related_items (item_id, related_id, position, reason) values (3, 1, 0, 'Same subject'), (1, 3, 0, 'Same subject');
  insert into topic_pages (topic_id, overview, revision, built_from, updated_at)
    select topic_id, 'About databases.', 1, json_array(json_object('item', 1, 'digest', 0), json_object('item', 3, 'digest', 0)), 1 from items where id = 1;
  insert into proposals (id, kind, reason, state, created_at) values (1, 'items-disagree', 'They differ.', 'rejected', 1), (2, 'overview-gap', null, 'open', 1);
  insert into items_disagree_proposals (proposal_id, kind, from_item_id, into_item_id, from_digest, into_digest) values (1, 'items-disagree', 1, 3, 1, 1);
  insert into overview_gap_proposals (proposal_id, kind, topic_id) select 2, 'overview-gap', topic_id from items where id = 1;
  insert into disagreement_pins (low_item_id, high_item_id, low_digest, high_digest, reason, created_at) values (1, 3, 1, 1, 'They differ.', 1);
  insert into ai_tasks (kind, item_id, inputs, input_revision, executor, attempts, deadline, state, result) values ('digest', 1, '{}', 1, 'caller', 1, 1, 'done', 'the words of the post');
  update digests set task_id = (select max(id) from ai_tasks) where item_id = 1;
  insert into jobs (kind, item_id, address, state, next_attempt_at) values ('fetch', 1, 'https://x.com/i/status/1', 'queued', 1), ('related_pick', 1, null, 'queued', 1);
  insert into ai_tasks (kind, item_id, job_id, inputs, input_revision, executor, attempts, deadline, state) select 'related_pick', 1, max(id), '{}', 1, 'grok-bot', 1, 9e15, 'running' from jobs;
  insert into exports (state, created_at, updated_at) values ('running', 1, 1);
  update items set post_text = null, post_text_key = 'items/1/post-1-1.md' where id = 1;
  delete from mirror_notes;
`;

async function linkedLibrary(instance: Instance) {
  await instance.setUp();

  const item = await fullXItem(instance, POST);

  await fullXItem(instance, POST + 50n);
  assert.equal(item.itemId, 1);
  instance.database.exec("update jobs set state = 'done', claim_expires = null");
  await saveProvider(instance);
  await vaultOn(instance.core.db);
  instance.database.script(LINKED);

  return item;
}

type Library = Awaited<ReturnType<typeof linkedLibrary>>;

async function withdrawnIn(
  changesOf: (db: Database, item: Library) => Changes,
  ordered: (changes: Changes) => Changes,
) {
  const instance = await Instance.start({ secretKey: SECRET_KEY });

  try {
    const changes = changesOf(instance.core.db, await linkedLibrary(instance));
    const results = await commit(instance.core.db, ordered(changes));

    assert.ok(results !== null);

    return { library: libraryOf(instance), files: results["files"] };
  } finally {
    await instance.close();
  }
}

function reversed(changes: Changes): Changes {
  return Object.fromEntries(Object.entries(changes).toReversed());
}

const ADDRESS = `https://x.com/someone/status/${String(POST)}`;

const whole = (after: Parameters<typeof postDataWithdrawn>[2]) => (db: Database) => ({
  files: itemFileKeys(db, 1),
  ...postDataWithdrawn(db, 1, after, NOW),
});

const part = (
  db: Database,
  item: Library,
  given: Readonly<Pick<Parameters<typeof partChanges>[2], "redigest">> & {
    readonly dependents: Changes;
  },
) => {
  const { part: rest } = partChanges(
    db,
    1,
    {
      address: ADDRESS,
      dropped: written([xRepliesDropped(db, 1, [item.kept, item.plain])]),
      dependents: {},
      redigest: given.redigest,
    },
    NOW,
  );

  return { ...given.dependents, part: rest };
};

const WITHDRAWALS: Readonly<Record<string, (db: Database, item: Library) => Changes>> = {
  "a post that is gone": whole("absent"),
  "a post that is read again": whole({ kind: "refresh", address: ADDRESS, revision: 1 }),
  "replies the Digest did not keep": (db, item) =>
    part(db, item, {
      dependents: replyCopiesWithdrawn(db, 1, [item.plain], NOW),
      redigest: null,
    }),
  "a part the Digest used": (db, item) =>
    part(db, item, {
      dependents: dependentsWithdrawn(db, 1, NOW),
      redigest: redigested(db, 1, { generation: 1, comments: { held: [], staying: [] } }),
    }),
};

it("keeps no Proposal about a withdrawn post when the owner had rejected it", async () => {
  const { library } = await withdrawnIn(whole("absent"), (changes) => changes);

  assert.deepEqual(library["items_disagree_proposals"], []);
  assert.ok(!JSON.stringify(library["proposals"]).includes("They differ."));
});

it.each(Object.entries(WITHDRAWALS))(
  "leaves the same rows in whatever order the Changes of %s are given",
  async (_what, changesOf) => {
    const given = await withdrawnIn(changesOf, (changes) => changes);

    assert.deepEqual(await withdrawnIn(changesOf, reversed), given);
    assert.match(String(given.library["exports"]), /"failed".*"x-post-removed"/u);
  },
);
