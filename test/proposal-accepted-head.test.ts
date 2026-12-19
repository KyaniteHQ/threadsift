import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { z } from "zod";

import { PROPOSAL_KINDS, ProposalPageSchema } from "../src/core/contract/proposal-contract.ts";
import type { ProposalKind } from "../src/core/contract/proposal-contract.ts";
import { Instance } from "./instance.ts";
import { seedReason } from "./proposal-seed.ts";

const IdSchema = z.object({ id: z.number() });

describe("an accepted Proposal head, which keeps no subject row", () => {
  let instance: Instance;

  before(async () => {
    instance = await Instance.start();
    await instance.setUp();

    PROPOSAL_KINDS.forEach((kind) => {
      instance.database.exec(
        "insert into proposals (kind, reason, state, created_at) values (?, ?, 'accepted', 1)",
        kind,
        seedReason(kind, "accepted"),
      );
    });
  });

  after(() => instance.close());

  it("is left out of the list", async () => {
    const page = await instance.read("GET", "/api/proposals", ProposalPageSchema);

    assert.deepEqual(page.proposals, []);
  });

  const answer = async (
    method: "GET" | "POST",
    path: string,
  ): Promise<readonly [number, unknown]> => {
    const { status, body } = await instance.send(method, path);

    return [status, JSON.parse(body)];
  };

  const staysDecided = async (kind: ProposalKind): Promise<void> => {
    const [found] = instance.database.rows(
      IdSchema,
      "select id from proposals where kind = ?",
      kind,
    );

    assert.ok(found !== undefined);

    const path = `/api/proposals/${String(found.id)}`;

    assert.deepEqual(await answer("GET", path), [200, { state: "accepted" }]);
    assert.deepEqual(await answer("POST", `${path}/accept`), [409, { error: "not-open" }]);
    assert.deepEqual(await answer("POST", `${path}/reject`), [409, { error: "not-open" }]);
  };

  for (const kind of PROPOSAL_KINDS) {
    it(`answers accepted on the state read of a ${kind} head and not-open to Accept and Reject`, async () => {
      await staysDecided(kind);
    });
  }
});
