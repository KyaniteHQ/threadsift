import { createElement } from "react";
import type { ReactNode } from "react";

import { DEFAULTS } from "../design/system/settings.ts";
import { NavigateContext } from "../web/src/base/navigate-context.ts";
import { SettingContext } from "../web/src/base/setting-context.ts";
import { DatabaseContext } from "../web/src/data/database-context.ts";
import { ShellContext } from "../web/src/frame/shell-context.ts";
import type { SignOutOwner } from "../web/src/frame/shell-context.ts";
import { OpenSettingsContext } from "../web/src/settings/use-open-settings.ts";
import { DATABASE } from "./react-page.ts";

const LOOK = {
  ready: true,
  dark: false,
  settings: DEFAULTS,
  unsaved: [],
  themeNote: null,
  pick: () => {},
  reset: () => {},
} as const;

export function inSettings(
  shownId: "tokens" | "owner-key",
  signOut: SignOutOwner,
  children: ReactNode,
) {
  const shell = {
    look: LOOK,
    screen: "settings",
    path: "/settings",
    signOut,
    announce: () => {},
    searchKey: { wanted: false, reached: () => {} },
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
        createElement(
          SettingContext,
          { value: { id: shownId, shown: true } },
          createElement(
            OpenSettingsContext,
            { value: { open: [shownId], toggle: () => {} } },
            children,
          ),
        ),
      ),
    ),
  );
}
