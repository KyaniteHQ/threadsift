export const TEXT = {
  saving: "Saving…",
  saved: "Saved",
  savedLink: "Saved the link only. The extension doesn’t read Reddit pages.",
  savedShort: "Saved the link. This page has too little text to save as an article.",
  otherSpelling:
    "This page is already in Threadsift under another spelling of its address. Its text there was not changed.",
  openItem: "Open in Threadsift",
  notConfigured: "Add your Threadsift address and agent token to save pages.",
  openSettings: "Open settings",
  accessMissing:
    "The extension doesn’t have permission to reach your Threadsift address. Press Save settings in Threadsift extension settings so your browser asks for access.",
  nonWebTab: "This tab isn’t a web page. Open one to save it.",
  unsupportedShort: "The extension can’t save a short link. Open the destination page and save it.",
  unsupportedGithub: "The extension can’t save a GitHub page. Paste its link in Threadsift.",
  unsupportedX: "The extension can’t save an X page. Paste its link in Threadsift.",
  pageBlocked:
    "Couldn’t read this page because the page or browser blocked access. Paste the link in Threadsift.",
  notThePage:
    "Nothing was saved. This looks like a sign-in page or a robot check. Get past it, then save the page again.",
  tokenRefused:
    "Threadsift rejected the saved agent token because it’s wrong or revoked. Create a new one under Agent tokens in Threadsift’s Settings, then enter it in Threadsift extension settings.",
  deleteRefused:
    "The saved item is unchanged because replacing it needs the Delete scope. Nothing else in the extension does. Create a token with Read, Add and Delete under Agent tokens in Threadsift’s Settings, then enter it in Threadsift extension settings.",
  scopeRefused:
    "Couldn’t save this page because the agent token needs the Read and Add scopes. Create a token with both under Agent tokens in Threadsift’s Settings, then enter it in Threadsift extension settings.",
  accessRefused: "Couldn’t save this page. Check access to your instance in Settings.",
  tooLarge: "The text on this page is too long to save.",
  privateLink: "This page can’t be saved. Its address isn’t reachable from the public internet.",
  budgetSpent:
    "Couldn’t save this page because the agent token reached its daily budget. Raise it with Change budget under Agent tokens in Threadsift’s Settings, or wait until 00:00 UTC.",
  waiting:
    "This link didn’t open. It is under Waiting links in Threadsift, which tries it again and saves it when it opens.",
  gone: "Nothing was saved, because this link doesn’t open. It is under Waiting links in Threadsift, where you can fix or remove it.",
  overtaken:
    "Nothing was saved, because this waiting link was removed or changed at the same time.",
  restoring:
    "Nothing can be saved during a restore. Wait for it to finish in Threadsift, then try again.",
  unreachable: "Couldn’t reach your Threadsift address. Check the address and your connection.",
  nameNotFound:
    "Couldn’t save this page. The browser couldn’t find the Threadsift address. Check its spelling in Threadsift extension settings, and check your connection.",
  connectionRefused:
    "Couldn’t save this page. Nothing at the Threadsift address accepted the connection. Check that Threadsift is running.",
  timedOut:
    "The Threadsift address didn’t answer in time, so it isn’t clear whether this page was saved. Try again in a moment.",
  secureConnection:
    "Couldn’t save this page. The browser couldn’t make a secure connection to the Threadsift address. Check the address and its certificate in Threadsift extension settings.",
  failed: "Couldn’t save this page.",
  cutOff: "An earlier save was cut off before it finished. Open the page below and save it again.",
  tryAgain: "Try again",
  settingsTitle: "Threadsift extension settings",
  addressLabel: "Threadsift address",
  helpAbout: "About {name}",
  addressHint: "Use an https:// address, or http:// only for localhost or 127.0.0.1.",
  addressInvalid: "Enter an https:// address, or http:// for localhost or 127.0.0.1.",
  tokenLabel: "Agent token",
  tokenKept: "A token is saved",
  tokenHint:
    "Create one with the Read and Add scopes under Agent tokens in Threadsift’s Settings. To keep a saved token, leave the field empty. A new address needs its own token.",
  tokenMissing: "Enter an agent token.",
  tokenForNewAddress:
    "Settings weren’t saved. The extension doesn’t send the saved token to another address. Enter the agent token for the new address.",
  saveSettings: "Save settings",
  checkWorks: "Settings saved. Your Threadsift instance answered, and the agent token works.",
  checkNameNotFound:
    "Settings saved. The browser couldn’t find that address. Check its spelling and your connection, then press Save settings again.",
  checkConnectionRefused:
    "Settings saved. Nothing at that address accepted the connection. Check that Threadsift is running there and the port in the address is right.",
  checkTimedOut:
    "Settings saved. The address didn’t answer in time. Check the address and your connection, then press Save settings again.",
  checkSecureConnection:
    "Settings saved. The browser couldn’t make a secure connection: the address doesn’t support HTTPS or its certificate was rejected. Check that your instance serves HTTPS with a valid certificate.",
  checkUnreachable:
    "Settings saved. Couldn’t connect to the address. Check the address and your connection.",
  checkNotInstance:
    "Settings saved. Something answered at that address, but it isn’t a Threadsift instance. Check that it points to your instance and accepts agent tokens.",
  checkTokenRefused:
    "Settings saved. Threadsift rejected the agent token because it’s wrong or revoked. Enter a new one.",
  checkScopeRefused:
    "Settings saved. The agent token needs the Read and Add scopes. Create a token with both under Agent tokens in Threadsift’s Settings, then enter it here.",
  checkFailed:
    "Settings saved. Couldn’t finish checking the address. Press Save settings again later.",
  checkStale:
    "Settings saved. You edited the fields during the check, so the result is out of date. Press Save settings again to save and check the current values.",
  settingsNotSaved: "Couldn’t save the settings. Try again.",
  accessNotRemoved:
    "The browser couldn’t remove the extension’s access to the previous address. You can remove it in the browser’s extension settings.",
  accessKeptNotSaved:
    "Couldn’t save the settings. The browser also couldn’t remove the extension’s access to that address. You can remove it in the browser’s extension settings.",
  settingsUnreadable: "Couldn’t load the settings. Reload the page.",
  accessDenied:
    "Access to the address was denied, so the settings weren’t saved. The extension can’t save pages without it.",
  manifestDescription: "Save the current page to your Threadsift reading library.",
  actionTitle: "Save to Threadsift",
  badgeSaved: "✓",
  badgeNotSaved: "!",
} as const;
