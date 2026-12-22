import assert from "node:assert/strict";

import { z } from "zod";

import { Slots } from "../src/targets/node/slots.ts";
import { SlottedCli } from "../src/targets/node/slotted-cli.ts";

export class WaitingCli extends SlottedCli {
  readonly provider = "codex";
  readonly recommendation = undefined;
  readonly models = [];
  readonly listSource = "fixed";
  readonly unset = {};
  protected modelChoice(): never {
    return assert.fail("slot wait needs no model selection");
  }
  protected probe(): never {
    return assert.fail("slot wait needs no sign-in");
  }
  protected attempt(): never {
    return assert.fail("cancelled wait reached transport");
  }
}
export async function cancelledWait() {
  const slots = new Slots(1);
  const controller = new AbortController();
  const release = await slots.acquire(controller.signal);
  assert.ok(release);
  const runner = new WaitingCli(slots);
  const pending = runner.run(
    {
      config: { kind: "cli", provider: runner.provider, model: null, effort: undefined },
      instructions: "Pick",
      input: "Garden",
      schema: z.string(),
      maxOutputTokens: 10,
    },
    controller.signal,
  );
  controller.abort();
  release();
  const result = await pending;
  assert.equal(result.kind, "refused");
  assert.equal(result.undispatched, true);
  return result;
}
