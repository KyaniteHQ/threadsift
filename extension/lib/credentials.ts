import { browser } from "wxt/browser";
import { z } from "zod";

import type { Config } from "./config.ts";
import { instanceOrigin } from "./instance-origin.ts";
import { logFailure } from "./log.ts";
import type { ConfigView } from "./state.ts";

const StoredSchema = z.object({
  instance: z.string().optional(),
  token: z.string().optional(),
});

type Stored = z.infer<typeof StoredSchema>;

export async function stored(): Promise<Stored> {
  const read = StoredSchema.safeParse(
    await browser.storage.local.get(StoredSchema.keyof().options),
  );

  return read.success ? read.data : {};
}

export function storeConfig({ origin, token }: Readonly<Config>): Promise<void> {
  return browser.storage.local.set({ instance: origin, token } satisfies Required<Stored>);
}

export async function restrictStorage(): Promise<void> {
  try {
    if ("setAccessLevel" in browser.storage.local) {
      await browser.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
    }
  } catch (cause) {
    logFailure("storage-restrict-failed", cause);
  }
}

export async function loadConfig(): Promise<Config | null> {
  const { instance, token } = await stored();
  const origin = instanceOrigin(instance ?? "");

  return origin !== null && token !== undefined && token !== "" ? { origin, token } : null;
}

export async function loadConfigView(): Promise<ConfigView> {
  const { instance, token } = await stored();

  return {
    origin: instanceOrigin(instance ?? ""),
    hasToken: token !== undefined && token !== "",
  };
}
