import { execFile } from "node:child_process";
import { access } from "node:fs/promises";
import { join } from "node:path";

import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { CreatedTokenResponseSchema } from "../src/core/contract/access-wire.ts";
import { VAULT_DEADLINE_MS } from "../src/core/contract/vault-contract.ts";
import { READ_DEADLINE_MS } from "../web/src/calls.ts";
import { OBSIDIAN_TEXT } from "../web/src/obsidian-text.ts";
import { runOnDatabase } from "./saved-item.ts";
import {
  expectFitsPhone,
  shownText,
  expectException,
  openSetting,
  setting,
} from "./screen-checks.ts";

const LOCAL_VAULT = join(process.cwd(), ".wrangler/smoke/node/vault");

const FOLDER = process.env["THREADSIFT_TARGET"] === "node" ? LOCAL_VAULT : "/tmp";

function folderIndexArrived(): Promise<boolean> {
  if (process.env["THREADSIFT_TARGET"] === "node") {
    return access(join(LOCAL_VAULT, "Threadsift/Index.md")).then(
      () => true,
      () => false,
    );
  }

  const name = `threadsift-smoke-${process.env["THREADSIFT_SMOKE_PORT"] ?? "8799"}`;
  return new Promise((resolve) => {
    execFile(
      "podman",
      ["exec", name, "test", "-f", "/tmp/Threadsift/Index.md"],
      { timeout: 5000 },
      (error) => {
        resolve(error === null);
      },
    );
  });
}

function observeVerifyDeadline(page: Page) {
  return page.evaluateHandle(() => {
    const waits = new WeakMap<AbortSignal, number>();
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    const send = window.fetch.bind(window);
    let verify: number | undefined;
    AbortSignal.timeout = (waitMs) => {
      const signal = timeout(waitMs);
      waits.set(signal, waitMs);
      return signal;
    };
    window.fetch = (input, init) => {
      const url = input instanceof Request ? input.url : input.toString();
      if (url.endsWith("/verify") && init?.signal) verify = waits.get(init.signal);
      return send(input, init);
    };
    return {
      deadline: () => verify,
      restore: () => {
        AbortSignal.timeout = timeout;
        window.fetch = send;
      },
    };
  });
}

const vault = (page: Page) => setting(page, "obsidian");

const SKIPPED = "Threadsift/A note of my own.md";

const FAR_AHEAD = 9_000_000_000_000;

async function skippedFileLeavesTheList(page: Page): Promise<void> {
  const shown = vault(page).getByText(OBSIDIAN_TEXT.conflict.replace("{path}", SKIPPED), {
    exact: true,
  });

  await runOnDatabase(
    `insert into mirror_notes (kind, subject_key, retry_at, conflict_path) values ('item', ${String(FAR_AHEAD)}, ${String(FAR_AHEAD)}, '${SKIPPED}')`,
  );
  try {
    await expect(shown.first()).toBeVisible();
    await expectException(page, "obsidian", "filesSkipped");
  } finally {
    await runOnDatabase(`delete from mirror_notes where conflict_path = '${SKIPPED}'`);
  }
  await expectException(page, "obsidian", null);
  await expect(shown).toHaveCount(0);
}

export async function obsidianFlow(page: Page): Promise<void> {
  await openSetting(page, "obsidian");
  await expect(
    vault(page).getByRole("button", { name: OBSIDIAN_TEXT.remove, exact: true }),
  ).toHaveAccessibleDescription(OBSIDIAN_TEXT.missing);
  const destination = page.getByRole("radiogroup", { name: OBSIDIAN_TEXT.modeLabel, exact: true });
  if (process.env["THREADSIFT_TARGET"] === "worker") {
    await expect(destination).toHaveCount(0);
    const data = { mode: "folder", folder: "/vault" };
    const [saved, verified] = await Promise.all([
      page.request.put("/api/settings/obsidian", { data }),
      page.request.post("/api/settings/obsidian/verify", { data }),
    ]);
    const refusal = { kind: "refused", reason: "folder-unavailable" };
    expect(await saved.json()).toEqual(refusal);
    expect(await verified.json()).toEqual(refusal);
  } else {
    await expect(destination.getByRole("radio", { name: OBSIDIAN_TEXT.githubMode })).toBeChecked();
    await destination.getByRole("radio", { name: OBSIDIAN_TEXT.folderMode }).check();
    await vault(page).getByLabel(OBSIDIAN_TEXT.folderLabel, { exact: true }).fill(FOLDER);
    const observed = await observeVerifyDeadline(page);
    try {
      await vault(page).getByRole("button", { name: OBSIDIAN_TEXT.verify, exact: true }).click();
      await expect(shownText(page, OBSIDIAN_TEXT.folderVerified, { exact: true })).toBeVisible();
      expect(await observed.evaluate((seen) => seen.deadline())).toBe(
        VAULT_DEADLINE_MS + READ_DEADLINE_MS,
      );
    } finally {
      await observed.evaluate((seen) => {
        seen.restore();
      });
    }
    await vault(page).getByRole("button", { name: OBSIDIAN_TEXT.save, exact: true }).click();
    await expect(shownText(page, OBSIDIAN_TEXT.saved, { exact: true })).toBeVisible();
    const refreshed = () => page.waitForResponse("**/api/settings/obsidian");
    expect((await refreshed()).ok()).toBe(true);
    expect((await refreshed()).ok()).toBe(true);
    await skippedFileLeavesTheList(page);
    await expect.poll(folderIndexArrived, { timeout: 75_000, intervals: [1000] }).toBe(true);
    await page.reload();
    await expect(vault(page).getByLabel(OBSIDIAN_TEXT.folderLabel, { exact: true })).toHaveValue(
      FOLDER,
    );
    await expectFitsPhone(page);
    await destination.getByRole("radio", { name: OBSIDIAN_TEXT.githubMode }).check();
  }
  await vault(page)
    .getByLabel(OBSIDIAN_TEXT.repositoryLabel, { exact: true })
    .fill("example/threadsift-vault");
  await vault(page).getByLabel(OBSIDIAN_TEXT.branchLabel, { exact: true }).fill("main");
  await vault(page)
    .getByLabel(OBSIDIAN_TEXT.tokenLabel, { exact: true })
    .fill("made-up-vault-token-for-local-smoke");
  await vault(page).getByRole("button", { name: OBSIDIAN_TEXT.save, exact: true }).click();
  await expect(shownText(page, OBSIDIAN_TEXT.saved, { exact: true })).toBeVisible();
  await expect(vault(page).getByLabel(OBSIDIAN_TEXT.tokenLabel, { exact: true })).toHaveValue("");
  await page.reload();
  await expect(vault(page).getByLabel(OBSIDIAN_TEXT.repositoryLabel, { exact: true })).toHaveValue(
    "example/threadsift-vault",
  );
  const settings = await page.request.get("/api/settings/obsidian");
  expect(settings.status()).toBe(200);
  expect(await settings.text()).not.toContain("made-up-vault-token-for-local-smoke");
  const created = await page.request.post("/api/tokens", {
    data: { name: "Vault settings refusal" },
  });
  expect(created.status()).toBe(201);
  const token = CreatedTokenResponseSchema.parse(await created.json());
  await Promise.all(
    ["GET", "PUT", "DELETE", "POST"].map(async (method) => {
      const endpoint =
        method === "POST" ? "/api/settings/obsidian/verify" : "/api/settings/obsidian";
      const refused = await page.request.fetch(endpoint, {
        method,
        headers: { authorization: `Bearer ${token.value}` },
      });
      expect(refused.status()).toBe(403);
    }),
  );
  await page.request.delete(`/api/tokens/${String(token.token.id)}`);
  await expectFitsPhone(page);
  await vault(page).getByRole("button", { name: OBSIDIAN_TEXT.remove, exact: true }).click();
  await expect(shownText(page, OBSIDIAN_TEXT.removed, { exact: true })).toBeVisible();
  await expect(
    vault(page).getByRole("button", { name: OBSIDIAN_TEXT.remove, exact: true }),
  ).toHaveAccessibleDescription(OBSIDIAN_TEXT.missing);
}
