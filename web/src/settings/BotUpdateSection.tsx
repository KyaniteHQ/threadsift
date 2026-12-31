import type { BotUpdateView } from "../../../src/core/contract/bot-install-contract.ts";
import type { Loaded } from "../base/loaded.ts";
import { ageLabel } from "../base/saved-label.ts";
import { botUpdateException } from "../base/setting-exceptions.ts";
import { useToday } from "../base/today.ts";
import { SETTING_FORM, SETTING_NOTE, SettingFacts } from "../kit/SettingParts.tsx";
import { fetchBotUpdate, saveBotUpdate } from "./bot-update-api.ts";
import { BOT_UPDATE_TEXT, botStateText } from "./bot-update-text.ts";
import { LoadedSection } from "./LoadedSection.tsx";
import { SavedToggle } from "./SavedToggle.tsx";

const INSTALL_TEXT = {
  label: BOT_UPDATE_TEXT.installLabel,
  on: BOT_UPDATE_TEXT.installOn,
  off: BOT_UPDATE_TEXT.installOff,
  saving: BOT_UPDATE_TEXT.saving,
  failed: BOT_UPDATE_TEXT.saveFailed,
  restoring: BOT_UPDATE_TEXT.saveFailed,
} as const;

function factsOf({ bot, expected }: BotUpdateView, now: number) {
  const target = { id: "expected", name: BOT_UPDATE_TEXT.expectedLabel, value: expected };

  if (bot.state === "unreported") {
    return [
      { id: "version", name: BOT_UPDATE_TEXT.versionLabel, value: BOT_UPDATE_TEXT.unreported },
      target,
    ];
  }

  return [
    { id: "version", name: BOT_UPDATE_TEXT.versionLabel, value: bot.version },
    target,
    {
      id: "reported",
      name: BOT_UPDATE_TEXT.reportedLabel,
      value: ageLabel(bot.reportedAt, now),
    },
  ];
}

function BotUpdateRows({
  view,
  changed,
}: Readonly<{ view: BotUpdateView; changed: (view: BotUpdateView) => void }>) {
  const { bot } = view;
  const now = useToday();

  return (
    <>
      <SettingFacts facts={factsOf(view, now)} />
      {bot.state === "current" ? null : (
        <p className={SETTING_NOTE}>{botStateText(bot.state, view.autoInstall)}</p>
      )}
      <div className={SETTING_FORM}>
        <SavedToggle
          id="bot-install"
          text={INSTALL_TEXT}
          value={view.autoInstall}
          help={view.autoInstall ? BOT_UPDATE_TEXT.helpOn : BOT_UPDATE_TEXT.helpOff}
          save={saveBotUpdate}
          changed={changed}
        />
      </div>
    </>
  );
}

export function BotUpdateSection({
  initial,
}: Readonly<{ initial: Loaded<BotUpdateView> | undefined }>) {
  return (
    <LoadedSection
      id="threadsift-bot"
      loadFailed={BOT_UPDATE_TEXT.loadFailed}
      initial={initial}
      read={fetchBotUpdate}
      exception={botUpdateException}
      Form={BotUpdateRows}
    />
  );
}
