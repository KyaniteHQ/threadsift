import type { BotState } from "../../src/core/contract/bot-install-contract.ts";

export const BOT_UPDATE_TEXT = {
  sectionTitle: "Threadsift bot",
  intro: "Check the bot’s version and choose whether it installs updates automatically.",
  versionLabel: "Bot version",
  expectedLabel: "Expected release",
  reportedLabel: "Last reported",
  unreported: "Not reported yet",
  installLabel: "Install bot updates",
  installOn: "Automatically",
  installOff: "When asked",
  helpOn:
    "The bot installs the expected release only when it’s newer and every file matches the release hash list. It never moves back to an older release or changes its routines.",
  helpOff: "Say “update threadsift” in the bot’s chat to install the expected release.",
  stateUnreported:
    "The bot hasn’t reported its version yet. Releases before bot-v14 don’t report; say “update threadsift” in the bot’s chat to update an older install.",
  stateCurrent: "The bot is on the expected release.",
  stateWaitsOn: "The bot is on an older release. It will update on its next task or routine run.",
  stateWaitsOff:
    "The bot is on an older release. Say “update threadsift” in the bot’s chat to update it, or choose Automatically.",
  stateAhead:
    "The bot is on a newer release than this instance expects, so it won’t update itself. Say “update threadsift” in the bot’s chat to move it back.",
  stateSkillWaits:
    "The bot installed the release files, but still uses the older skill. It will save the new skill on your next Threadsift request in chat.",
  stateRefusedOn:
    "Skipped the update because a downloaded file didn’t match the release hash list. The bot alerts you once in chat and tries again on later runs.",
  stateRefusedOff:
    "Skipped the update because a downloaded file didn’t match the release hash list. The bot alerts you once in chat and won’t try again until you say “update threadsift”.",
  saving: "Saving…",
  saveFailed: "Couldn’t save the update setting. Try again.",
  loadFailed: "Couldn’t load the Threadsift bot settings. Reload the page.",
} as const;

export function botStateText(bot: BotState, autoInstall: boolean): string {
  switch (bot.state) {
    case "unreported":
      return BOT_UPDATE_TEXT.stateUnreported;
    case "current":
      return BOT_UPDATE_TEXT.stateCurrent;
    case "waits":
      return autoInstall ? BOT_UPDATE_TEXT.stateWaitsOn : BOT_UPDATE_TEXT.stateWaitsOff;
    case "skill-waits":
      return BOT_UPDATE_TEXT.stateSkillWaits;
    case "ahead":
      return BOT_UPDATE_TEXT.stateAhead;
    case "refused":
      return autoInstall ? BOT_UPDATE_TEXT.stateRefusedOn : BOT_UPDATE_TEXT.stateRefusedOff;
    default: {
      const exhaustive: never = bot;

      return exhaustive;
    }
  }
}
