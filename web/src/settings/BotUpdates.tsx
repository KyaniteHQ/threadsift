import { useMemo, useState } from "react";

import type { BotUpdateView } from "../../../src/core/contract/bot-install-contract.ts";
import { ageLabel } from "../base/saved-label.ts";
import { NOTE_CLASS } from "../kit/form-class.ts";
import { saveBotUpdate } from "./bot-update-api.ts";
import { BOT_UPDATE_TEXT, botStateText } from "./bot-update-text.ts";
import { SavedSelect } from "./SavedSelect.tsx";

const ON = "on";

const OPTIONS = [
  { value: ON, label: BOT_UPDATE_TEXT.installOn },
  { value: "off", label: BOT_UPDATE_TEXT.installOff },
] as const;

const save = (value: string) => saveBotUpdate(value === ON);

function factsOf({ bot, expected }: BotUpdateView, now: number) {
  const target = { name: BOT_UPDATE_TEXT.expectedLabel, value: expected };

  if (bot.state === "unreported") {
    return [{ name: BOT_UPDATE_TEXT.versionLabel, value: BOT_UPDATE_TEXT.unreported }, target];
  }

  return [
    { name: BOT_UPDATE_TEXT.versionLabel, value: bot.version },
    target,
    { name: BOT_UPDATE_TEXT.reportedLabel, value: ageLabel(bot.reportedAt, now) },
  ];
}

export function BotUpdates({
  view,
  changed,
}: Readonly<{ view: BotUpdateView; changed: (view: BotUpdateView) => void }>) {
  const { autoInstall, bot } = view;
  const [now] = useState(Date.now);

  const text = useMemo(
    () => ({
      label: BOT_UPDATE_TEXT.installLabel,
      help: autoInstall ? BOT_UPDATE_TEXT.helpOn : BOT_UPDATE_TEXT.helpOff,
      saving: BOT_UPDATE_TEXT.saving,
      failed: BOT_UPDATE_TEXT.saveFailed,
      restoring: BOT_UPDATE_TEXT.saveFailed,
    }),
    [autoInstall],
  );

  return (
    <>
      <dl className="grid gap-1 text-body">
        {factsOf(view, now).map(({ name, value }) => (
          <div key={name} className="flex flex-wrap justify-between gap-x-4">
            <dt>{name}</dt>
            <dd className="text-muted wrap-anywhere">{value}</dd>
          </div>
        ))}
      </dl>
      {bot.state === "current" ? null : (
        <p className={NOTE_CLASS}>{botStateText(bot.state, autoInstall)}</p>
      )}
      <SavedSelect
        name="bot-install"
        text={text}
        value={autoInstall ? ON : "off"}
        options={OPTIONS}
        save={save}
        changed={changed}
      />
    </>
  );
}
