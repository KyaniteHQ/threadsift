import type { Settings } from "../../design/system/settings-table.ts";
import { STORAGE_KEY } from "../../design/system/settings.ts";
import type { BrowserInstance } from "../layout-shift/info.ts";
import { waitingLook } from "../layout-shift/look-apply.ts";
import type { SessionState } from "../layout-shift/presses.ts";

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
    cookies: [
      {
        ...instance.cookie,
        domain: "127.0.0.1",
        path: "/",
        expires: -1,
        httpOnly: true,
        secure: true,
        sameSite: "Lax",
      },
    ],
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
