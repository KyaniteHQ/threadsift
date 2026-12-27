import { createElement } from "react";
import type { ReactNode } from "react";

import { DEFAULTS } from "../design/system/settings.ts";
import type { SettingId } from "../web/src/base/address.ts";
import { NavigateContext } from "../web/src/base/navigate-context.ts";
import { SettingsViewContext } from "../web/src/base/setting-context.ts";
import { DatabaseContext } from "../web/src/data/database-context.ts";
import { ShellContext } from "../web/src/frame/shell-context.ts";
import type { SignOutOwner } from "../web/src/frame/shell-context.ts";
import { DATABASE } from "./react-page.ts";

const LOOK = {
  ready: true,
  phone: false,
  narrow: false,
  single: false,
  wide: true,
  settings: DEFAULTS,
  unsaved: [],
  themeNote: null,
  pick: () => {},
  reset: () => {},
} as const;

export function inSettings(
  shownId: Extract<SettingId, "tokens" | "owner-key">,
  signOut: SignOutOwner,
  children: ReactNode,
) {
  const shell = {
    look: LOOK,
    screen: "settings",
    place: null,
    path: "/settings",
    signOut,
    announce: () => {},
  } as const;

  return createElement(
    DatabaseContext,
    { value: DATABASE },
    createElement(
      NavigateContext,
      { value: () => {} },
      createElement(
        ShellContext,
        { value: shell },
        createElement(SettingsViewContext, { value: { shownId, report: () => {} } }, children),
      ),
    ),
  );
}
