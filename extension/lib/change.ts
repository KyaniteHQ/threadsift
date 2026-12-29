import { exclusive, reconcileAccess } from "./access.ts";
import { checkAddress } from "./address-check.ts";
import type { Config } from "./config.ts";
import { loadConfig, loadConfigView, storeConfig } from "./credentials.ts";
import { instanceOrigin } from "./instance-origin.ts";
import { logFailure } from "./log.ts";
import type { ChangeAnswer, SettingsRequest } from "./state.ts";

type Written = Exclude<ChangeAnswer["write"], "failed">;

async function write(request: Readonly<SettingsRequest>): Promise<Written> {
  const origin = instanceOrigin(request.origin);
  const { token } = request;

  if (origin === null) throw new Error("the address is not an Instance origin");

  if (token !== null) {
    await storeConfig({ origin, token });

    return "done";
  }

  const kept = await loadConfig();

  return kept?.origin === origin ? "done" : "token-needed";
}

async function tryWrite(request: Readonly<SettingsRequest>): Promise<ChangeAnswer["write"]> {
  try {
    return await write(request);
  } catch (cause) {
    logFailure("settings-write-failed", cause);

    return "failed";
  }
}

interface Applied {
  readonly written: ChangeAnswer["write"];
  readonly access: ChangeAnswer["access"];
  readonly stored: ChangeAnswer["stored"];
  readonly checked: Config | null;
}

async function applyChange(request: Readonly<SettingsRequest>): Promise<Applied> {
  const written = await tryWrite(request);

  const access = await reconcileAccess();
  const checked = written === "done" ? await loadConfig() : null;

  return { written, access, stored: await loadConfigView(), checked };
}

export async function changeSettings(request: Readonly<SettingsRequest>): Promise<ChangeAnswer> {
  const { written, access, stored: view, checked } = await exclusive(() => applyChange(request));

  if (written !== "done") return { write: written, stored: view, access };

  return {
    write: "done",
    stored: view,
    access,
    check: checked === null ? "check-failed" : await checkAddress(checked),
  };
}
