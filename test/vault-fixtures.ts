import assert from "node:assert/strict";

import type { Instance } from "./instance.ts";

export const VAULT_SETTINGS = "/api/settings/obsidian";

export const itemNote = (id: number) => `Threadsift/items/${String(id)}/note-${String(id)}.md`;

export async function connectFolder(instance: Instance, folder: string): Promise<void> {
  const saved = await instance.send("PUT", VAULT_SETTINGS, { mode: "folder", folder });

  assert.equal(saved.status, 200, saved.body);
}
