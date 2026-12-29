import { browser } from "wxt/browser";
import { z } from "zod";

import { stored } from "./credentials.ts";
import { hostPattern, instanceOrigin } from "./instance-origin.ts";
import { logFailure } from "./log.ts";
import { oneAtATime } from "./one-at-a-time.ts";
import type { ChangeAnswer } from "./state.ts";

export const exclusive = oneAtATime();

const ManifestSchema = z.object({
  host_permissions: z.array(z.string()).nullish(),
  content_scripts: z.array(z.object({ matches: z.array(z.string()).nullish() })).nullish(),
});

function requiredOrigins(): ReadonlySet<string> {
  const { host_permissions: hosts, content_scripts: scripts } = ManifestSchema.parse(
    browser.runtime.getManifest(),
  );

  return new Set([...(hosts ?? []), ...(scripts ?? []).flatMap(({ matches }) => matches ?? [])]);
}

async function neededOrigins(): Promise<ReadonlySet<string>> {
  const { instance } = await stored();
  const origin = instanceOrigin(instance ?? "");

  return new Set(origin === null ? [] : [hostPattern(origin)]);
}

async function drop(remove: () => Promise<boolean>): Promise<boolean> {
  try {
    if (await remove()) return true;

    logFailure("access-remove-refused", new Error("permissions.remove resolved false"));

    return false;
  } catch (cause) {
    logFailure("access-remove-failed", cause);

    return false;
  }
}

async function reconcile(): Promise<ChangeAnswer["access"]> {
  const [needed, held] = await Promise.all([neededOrigins(), browser.permissions.getAll()]);
  const required = requiredOrigins();

  const stale = (held.origins ?? []).filter(
    (origin) => !needed.has(origin) && !required.has(origin),
  );

  const dropped = await Promise.all(
    stale.map((origin) => drop(() => browser.permissions.remove({ origins: [origin] }))),
  );

  return dropped.every(Boolean) ? "reconciled" : "kept";
}

export async function reconcileAccess(): Promise<ChangeAnswer["access"]> {
  try {
    return await reconcile();
  } catch (cause) {
    logFailure("access-reconcile-failed", cause);

    return "kept";
  }
}
