const UNUSED_ACCOUNT_TEXT = {
  none: {
    archive:
      "No Reddit account is connected. Threadsift tries to fill Reddit links added without the extension from the Arctic Shift archive. If that fails, they stay link-only items.",
    "link-only":
      "No Reddit account is connected. Reddit links added without the extension stay link-only items. Connect an account, turn Reddit archive fill On, or save threads from your tab with the extension.",
  },
  expired: {
    archive:
      "Reddit stopped accepting the saved session. Connect again. Until then, Threadsift tries to fill Reddit links added without the extension from the Arctic Shift archive. If that fails, they stay link-only items.",
    "link-only":
      "Reddit stopped accepting the saved session. Connect again. Until then, Reddit links added without the extension stay link-only items.",
  },
  unreadable: {
    archive:
      "Threadsift can’t open your saved Reddit session. Until you reconnect it, Reddit links fall back to the Arctic Shift archive, or stay link-only items without their threads.",
    "link-only":
      "Threadsift can’t open your saved Reddit session, so Reddit links stay link-only items without their threads. Reconnect your account, or save threads from your tab with the browser extension.",
  },
} as const;

export function unusedAccountText(
  state: keyof typeof UNUSED_ACCOUNT_TEXT,
  readPath: keyof (typeof UNUSED_ACCOUNT_TEXT)["none"],
): string {
  return UNUSED_ACCOUNT_TEXT[state][readPath];
}
