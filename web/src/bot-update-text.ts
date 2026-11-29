import type { BotState } from "../../src/core/contract/bot-install-contract.ts";

export const BOT_UPDATE_TEXT = {
  sectionTitle: "Threadsift bot",
  intro:
    "Check the bot’s version against the expected release and choose whether it installs updates by itself.",
  versionLabel: "Bot version",
  expectedLabel: "Expected release",
  reportedLabel: "Last reported",
  unreported: "Not reported yet",
  installLabel: "Install bot updates",
  installOn: "Automatically",
  installOff: "When asked",
  helpOn:
    "The bot installs the expected release only when it is newer than the one it runs and only after every downloaded file matches the release’s hash list; it never moves back to an older release or changes its routines.",
  helpOff: "Say “update threadsift” in the bot’s chat to install the expected release.",
  stateUnreported:
    "The bot hasn’t reported its version yet. Only a bot running release bot-v14 or later reports, and one installed before bot-v14 never reports until you say “update threadsift” once in the bot’s chat.",
  stateCurrent: "The bot runs the release this instance expects.",
  stateWaitsOn:
    "The bot runs an older release than this instance expects. It installs the expected release on its next task or routine run.",
  stateWaitsOff:
    "The bot runs an older release than this instance expects. To update it, say “update threadsift” in the bot’s chat or choose Automatically.",
  stateAhead:
    "The bot runs a newer release than this instance expects, so it installs nothing and keeps its version. Say “update threadsift” in the bot’s chat to move it back to the expected release.",
  stateSkillWaits:
    "The bot installed the files of the expected release, but its skill is still the older one. It saves the new skill the next time you send a Threadsift request in the bot’s chat.",
  stateRefusedOn:
    "The bot installed nothing because a downloaded file didn’t match the expected release’s hash list. It tells you once in its chat and tries again on later runs.",
  stateRefusedOff:
    "The bot installed nothing because a downloaded file didn’t match the expected release’s hash list. It tells you once in its chat and tries again only when you say “update threadsift”.",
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
