import { test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { backupFlow } from "./backup-flow.ts";
import { grokBotFlow } from "./grok-bot-flow.ts";
import { highlightsFlow } from "./highlights-flow.ts";
import { obsidianFlow } from "./obsidian-flow.ts";
import { proposalsFlow } from "./proposals-flow.ts";
import { redditAccountFlow } from "./reddit-account-flow.ts";
import { railFlow } from "./settings-rail-flow.ts";

export async function settingsSteps(page: Page): Promise<void> {
  await test.step("follow the masthead's Highlights link, see a full page of entries with the Note first, load the oldest Highlight, open its Item at its mark in the Reader, fit a phone width, remove Highlights while the delete is held, keep focus where it moved to and move it to the next entry when it stayed, and see the page empty after the Item is deleted", () =>
    highlightsFlow(page));
  await test.step("follow the masthead's Proposals link, see the no-Provider empty state with no Proposal, reload on the address, fit a phone width on the trailing-slash address, keep one pair of tags apart, merge another, and read the help of the page after a tap", () =>
    proposalsFlow(page));
  await test.step("save a Grok Bot address and key in Settings, see the key marked saved after a reload, see a new address ask for a key, fit a phone width, and remove it", () =>
    grokBotFlow(page));
  await test.step("save a made-up Reddit session in Settings, see it connected after a reload, fit a phone width, disconnect it, and see read checked and Reddit unchecked for a new token", () =>
    redditAccountFlow(page));
  await test.step("mark the Settings section in view in the rail, fit the scopes, X status and commands, copy a command with the clipboard allowed and refused, open the Jump to section menu on a phone and close it by an outside press, by Tab and by a wider window, open /settings/obsidian and /settings/obsidian#tokens at their sections, press a rail link while Settings loads, and use the rail on a short window", () =>
    railFlow(page));
  await test.step("save and reload the Obsidian settings in their Settings section, hide the saved token, refuse agent-token access, fit a phone, and disconnect", () =>
    obsidianFlow(page));
  await test.step("start an export in Settings, wait for it to be ready, download the zip and find every saved Item in its manifest and records, fit a phone width, and delete the export", () =>
    backupFlow(page));
}
