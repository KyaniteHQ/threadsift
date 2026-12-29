import type { Settings } from "../../design/system/settings-table.ts";
import { STORAGE_KEY } from "../../design/system/settings.ts";
import { browserCookie } from "../sample-instance/signed-in-page.ts";
import type { BrowserInstance } from "./info.ts";
import { waitingLook } from "./look-apply.ts";
import type { SessionState } from "./presses.ts";

export function signedOutOf(instance: BrowserInstance, settings: Settings): SessionState {
  return {
    cookies: [],
    origins: [
      {
        origin: instance.base,
        localStorage: [{ name: STORAGE_KEY, value: JSON.stringify(settings) }],
      },
    ],
  };
}

export function signedInWith(
  instance: BrowserInstance,
  settings: Settings,
  instanceLook: Settings = settings,
): SessionState {
  return {
    cookies: [browserCookie(instance.cookie)],
    origins: [
      {
        origin: instance.base,
        localStorage: [
          { name: STORAGE_KEY, value: JSON.stringify(settings) },
          ...waitingLook(instanceLook),
        ],
      },
    ],
  };
}
