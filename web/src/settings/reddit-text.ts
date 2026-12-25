export const REDDIT_TEXT = {
  help: "For Reddit links added without the extension, Threadsift can fill the post and its comments from the public Arctic Shift archive. It sends the archive only the post’s ID. A connected Reddit account reads those links instead, and saving with the extension replaces the archive copy.",
  fieldLabel: "Fill new Reddit links",
  optionOn: "On",
  optionOff: "Off",
  loadFailed: "Couldn’t load the Reddit archive fill setting. Reload the page.",
  failed: "Couldn’t confirm whether the setting was saved. Reload the page to check, or try again.",
  restoring:
    "Couldn’t save the setting during a restore. Choose On or Off again after it finishes, or cancel it under Backup in Settings.",
  saving: "Saving…",
} as const;
