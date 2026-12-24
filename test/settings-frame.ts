import { createElement } from "react";
import type { ReactNode } from "react";

import { DEFAULTS } from "../design/system/settings.ts";
import { DatabaseContext } from "../web/src/database-context.ts";
import { NavigateContext } from "../web/src/navigate-context.ts";
import { SettingsViewContext } from "../web/src/setting-context.ts";
import { ShellContext } from "../web/src/shell-context.ts";
import type { StartSignOut } from "../web/src/shell-context.ts";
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
  shownId: "tokens" | "owner-key",
  startSignOut: StartSignOut,
  children: ReactNode,
) {
  const shell = {
    look: LOOK,
    screen: "settings",
    place: null,
    path: "/settings",
    startSignOut,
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
