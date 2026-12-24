import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { AiSettingsViewSchema } from "../src/core/contract/ai-settings-contract.ts";
import { BotUpdateViewSchema } from "../src/core/contract/bot-install-contract.ts";
import { ExportStatusSchema } from "../src/core/contract/export-contract.ts";
import { GrokBotViewSchema } from "../src/core/contract/grok-bot-contract.ts";
import { RestoreStatusSchema } from "../src/core/contract/restore-contract.ts";
import { VaultViewSchema } from "../src/core/contract/vault-contract.ts";
import { X_CHECK_FAILURES, XApiSettingsViewSchema } from "../src/core/contract/x-api-contract.ts";
import {
  aiException,
  backupException,
  botUpdateException,
  githubException,
  grokBotException,
  obsidianException,
  ownerKeyException,
  redditException,
  xException,
} from "../web/src/setting-exceptions.ts";

const PROVIDERS = {
  http: { family: "http", provider: "anthropic", baseUrl: "", model: "a-model" },
  binding: { family: "binding", provider: "workers-ai", model: "a-model" },
  bot: { family: "bot", provider: "grok-bot" },
  cli: { family: "cli", provider: "codex", choice: "cli-defaults" },
} as const;

function ai(settings: object | null, key: string) {
  return AiSettingsViewSchema.parse({
    settings,
    providers: ["anthropic"],
    unavailable: [],
    recommendations: {},
    key,
    keySaved: key === "saved",
    revision: 1,
    connect: true,
    publicOnly: false,
    signedIn: [],
  });
}

const NEVER = {
  state: "never",
  startedAt: null,
  endedAt: null,
  slice: "all",
  ids: 0,
  looked: 0,
  removed: 0,
  refreshed: 0,
  reason: null,
} as const;

function x(token: string, scheduled: object = {}, manual: object = {}) {
  return XApiSettingsViewSchema.parse({
    token,
    itemLimitMicros: 1,
    dayLimitMicros: 1,
    checkLimitMicros: 1,
    today: { day: "2026-01-01", posts: 0, users: 0, micros: 0 },
    check: {
      scheduled: { ...NEVER, ...scheduled },
      manual: { ...NEVER, ...manual },
      storedPosts: 0,
      needMicros: 0,
      batchNeedMicros: 0,
      spentTodayMicros: 0,
    },
  });
}

const failed = (reason: string) => ({ state: "failed", endedAt: 1, reason });

const NO_RESTORE = RestoreStatusSchema.parse({
  state: "none",
  libraryEmpty: false,
  database: "a-library",
});

function restore(state: string, more: object = {}) {
  return RestoreStatusSchema.parse({
    state,
    libraryEmpty: true,
    database: "a-library",
    id: 1,
    ...more,
  });
}

const NO_EXPORT = ExportStatusSchema.parse({ state: "none" });
const FAILED_EXPORT = ExportStatusSchema.parse({
  state: "failed",
  id: 1,
  createdAt: 1,
  failure: "gave-up",
});

function bot(state: string) {
  return BotUpdateViewSchema.parse({
    expected: "bot-v15",
    autoInstall: true,
    bot: { state, version: "bot-v14", reportedAt: 1, skill: "bot-v14" },
  });
}

function folder(conflicts: ReadonlyArray<string>) {
  return VaultViewSchema.parse({
    mode: "folder",
    folderAvailable: true,
    folder: "/vault",
    conflicts,
    token: "none",
  });
}

function repository(token: string) {
  return VaultViewSchema.parse({
    mode: "github",
    folderAvailable: false,
    repository: "owner/vault",
    branch: "main",
    token,
  });
}

function grokBot(key: string) {
  return GrokBotViewSchema.parse({ configured: true, webhookUrl: "https://grok.test/a", key });
}

describe("the Settings list names a setting that needs the owner", () => {
  it("shows a Provider key that cannot be opened before anything else", () => {
    assert.equal(aiException(ai(PROVIDERS.http, "unreadable")), "Key unreadable");
    assert.equal(aiException(ai(null, "unreadable")), "Key unreadable");
  });

  it("shows that no Provider is saved, and nothing for one that needs no key", () => {
    assert.equal(aiException(ai(null, "none")), "Not set up");

    for (const settings of [PROVIDERS.binding, PROVIDERS.bot, PROVIDERS.cli]) {
      assert.equal(aiException(ai(settings, "none")), null, settings.provider);
    }
  });

  it("shows an unreadable X token before a failed Daily check", () => {
    assert.equal(xException(x("unreadable", failed("api-out-of-credits"))), "Key unreadable");
  });

  it("names why the last Daily check failed, and leaves Check now out", () => {
    const words = new Map([
      ["api-key-rejected", "Token refused"],
      ["api-out-of-credits", "No credit"],
    ]);

    for (const reason of X_CHECK_FAILURES) {
      const expected = words.get(reason) ?? "Check failed";
      assert.equal(xException(x("saved", failed(reason))), expected, reason);
      assert.equal(xException(x("saved", {}, failed(reason))), null, reason);
    }
  });

  it("shows a GitHub token and a Grok Bot key that cannot be opened", () => {
    assert.equal(githubException({ token: "unreadable" }), "Key unreadable");
    assert.equal(grokBotException(grokBot("unreadable")), "Key unreadable");
  });

  it("shows only a refused update of the Threadsift bot", () => {
    assert.equal(botUpdateException(bot("refused")), "Update refused");

    for (const state of ["unreported", "current", "waits", "ahead", "skill-waits"]) {
      assert.equal(botUpdateException(bot(state)), null, state);
    }
  });

  it("shows a Reddit session that cannot be opened or has expired", () => {
    assert.equal(
      redditException({ state: "unreadable", readPath: "archive" }),
      "Session unreadable",
    );
    assert.equal(redditException({ state: "expired", readPath: "archive" }), "Session expired");
  });

  it("shows a used reset code that is still set", () => {
    assert.equal(ownerKeyException("secret"), "Reset code still set");
    assert.equal(ownerKeyException("environment"), "Reset code still set");
  });

  it("shows an unreadable Obsidian token, and files that Folder mode skipped", () => {
    assert.equal(obsidianException(repository("unreadable"), []), "Key unreadable");
    assert.equal(obsidianException(folder([]), ["A note.md"]), "Files skipped");
    assert.equal(obsidianException(folder(["A note.md"]), []), null, "the files now, not at load");
  });

  it("shows a Restore that needs the owner before a failed Export", () => {
    const held = { failure: "crc", holdsLibrary: true };

    assert.equal(backupException(restore("failed", held), FAILED_EXPORT), "Restore failed");
    assert.equal(backupException(restore("cancel-failed"), FAILED_EXPORT), "Restore failed");
    assert.equal(
      backupException(restore("paused", { resumable: true }), FAILED_EXPORT),
      "Restore stopped",
    );
    assert.equal(backupException(NO_RESTORE, FAILED_EXPORT), "Export failed");
    assert.equal(backupException(null, FAILED_EXPORT), "Export failed");
    assert.equal(backupException(restore("paused", { resumable: true }), null), "Restore stopped");
  });

  it("shows nothing for a healthy library", () => {
    assert.deepEqual(
      [
        aiException(ai(PROVIDERS.http, "saved")),
        xException(x("none")),
        xException(x("saved", { state: "done", endedAt: 1 })),
        githubException({ token: "none" }),
        grokBotException(grokBot("saved")),
        redditException({ state: "connected", readPath: "account" }),
        redditException({ state: "none", readPath: "archive" }),
        ownerKeyException(null),
        obsidianException(repository("saved"), []),
        backupException(NO_RESTORE, NO_EXPORT),
        backupException(null, null),
      ].filter((text) => text !== null),
      [],
    );
  });
});
