export const REDDIT_TEXT = {
  sectionTitle: "Reddit archive fill",
  intro:
    "For Reddit links added without the extension, Threadsift can fill the post and its comments from the public Arctic Shift archive. It sends the archive only the post’s id. Saving with the extension replaces the archive copy.",
  fieldLabel: "Fill new Reddit links",
  optionOn: "On",
  optionOff: "Off",
  stateOn:
    "Threadsift fills Reddit links added without the extension from the Arctic Shift archive unless a connected Reddit account reads them. Links that fail stay link-only items.",
  stateOff:
    "Reddit links added without the extension stay link-only items unless a connected Reddit account reads them. Use the extension to save a thread.",
  loadFailed: "Couldn’t load the Reddit archive fill setting. Reload the page.",
  failed: "Couldn’t save the setting. Try again.",
  restoring:
    "Couldn’t save the setting during a restore. Pick On or Off again after it finishes, or cancel it under Backup in Settings.",
  saving: "Saving…",
} as const;
