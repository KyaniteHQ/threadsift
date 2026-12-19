import { useState } from "react";

import type { BotUpdateView } from "../../src/core/contract/bot-install-contract.ts";
import { saveBotUpdate } from "./bot-update-api.ts";
import { BOT_UPDATE_TEXT, botStateText } from "./bot-update-text.ts";
import type { SectionSpec } from "./LoadedSection.tsx";
import { ageLabel } from "./saved-label.ts";
import { SavedToggle } from "./SavedToggle.tsx";

const INSTALL_TEXT = {
  label: BOT_UPDATE_TEXT.installLabel,
  on: BOT_UPDATE_TEXT.installOn,
  off: BOT_UPDATE_TEXT.installOff,
  saving: BOT_UPDATE_TEXT.saving,
  failed: BOT_UPDATE_TEXT.saveFailed,
  restoring: BOT_UPDATE_TEXT.saveFailed,
} as const;

function BotUpdateRows({
  view,
  changed,
}: Readonly<{ view: BotUpdateView; changed: (view: BotUpdateView) => void }>) {
  const { bot } = view;
  const [now] = useState(Date.now);

  return (
    <>
      <p>
        {BOT_UPDATE_TEXT.versionLabel}:{" "}
        {bot.state === "unreported" ? BOT_UPDATE_TEXT.unreported : bot.version}
      </p>
      <p>
        {BOT_UPDATE_TEXT.expectedLabel}: {view.expected}
      </p>
      {bot.state === "unreported" ? null : (
        <p>
          {BOT_UPDATE_TEXT.reportedLabel}: {ageLabel(bot.reportedAt, now)}
        </p>
      )}
      <p>{botStateText(bot, view.autoInstall)}</p>
      <SavedToggle
        id="bot-install"
        text={INSTALL_TEXT}
        value={view.autoInstall}
        help={view.autoInstall ? BOT_UPDATE_TEXT.helpOn : BOT_UPDATE_TEXT.helpOff}
        save={saveBotUpdate}
        changed={changed}
      />
    </>
  );
}

export const BOT_UPDATE_SECTION: SectionSpec<BotUpdateView> = {
  id: "threadsift-bot",
  title: BOT_UPDATE_TEXT.sectionTitle,
  intro: BOT_UPDATE_TEXT.intro,
  loadFailed: BOT_UPDATE_TEXT.loadFailed,
  Form: BotUpdateRows,
};
