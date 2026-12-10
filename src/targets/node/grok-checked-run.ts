import { bestEffort } from "../../core/kernel/failure-log.ts";
import type { RunFolders } from "./grok-folders.ts";
import type { GrokCli, RunRecord } from "./grok-process.ts";
import { type RunCheck, checkedRun, exitedCleanly } from "./grok-proof.ts";

export async function runChecked(
  cli: GrokCli,
  folders: RunFolders,
  prompt: string,
  signal: AbortSignal,
): Promise<{ readonly run: RunRecord; readonly check: RunCheck }> {
  const run = await cli.run(folders, prompt, signal);
  const check = checkedRun(run);

  if (check.kind === "surface-held" && exitedCleanly(run)) {
    await bestEffort({ event: "grok-login-not-kept", fields: {} }, () =>
      cli.keepRenewedLogin(folders),
    );
  }

  return { run, check };
}
