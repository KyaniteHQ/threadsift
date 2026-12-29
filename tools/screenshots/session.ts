import type { Settings } from "../../design/system/settings-table.ts";
import { STORAGE_KEY } from "../../design/system/settings.ts";
import { knownLook, sharedKeys } from "../../src/core/contract/look-contract.ts";
import { choiceAfter, choiceEntry } from "../../web/src/look/look-storage.ts";
import { browserCookie } from "../sample-instance/signed-in-page.ts";
import type { BrowserInstance } from "./info.ts";

const lookEntry = (settings: Settings) => ({
  name: STORAGE_KEY,
  value: JSON.stringify(settings),
});

export const signedOutOf = ({ base }: BrowserInstance, settings: Settings) => ({
  cookies: [],
  origins: [{ origin: base, localStorage: [lookEntry(settings)] }],
});

export const signedInWith = ({ base, cookie }: BrowserInstance, settings: Settings) => ({
  cookies: [browserCookie(cookie)],
  origins: [
    {
      origin: base,
      localStorage: [
        lookEntry(settings),
        ...sharedKeys.map((key) =>
          choiceEntry(choiceAfter([], key, knownLook({ [key]: settings[key] }))),
        ),
      ],
    },
  ],
});
