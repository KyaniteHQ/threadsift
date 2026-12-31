import type { ResetWay } from "../../../src/core/contract/access-contract.ts";
import type { SetupCodeProblem } from "../../../src/core/contract/setup-code.ts";
import type { SettingId } from "../base/address.ts";
import { PAGE, RESET_PAGE, isOwnerOnlyPath, isPageName, pageAt } from "../base/pages.ts";
import type { PageName } from "../base/pages.ts";
import { SETTING_TITLES } from "../base/settings-text.ts";
import type { View } from "../data/session-state.ts";

const FRAME_TITLES = {
  setup: "Set up Threadsift",
  login: "Sign in to Threadsift",
  reset: RESET_PAGE.title,
  loading: "Threadsift",
  unreachable: "Threadsift",
} as const;

type Named<Name extends string> = { readonly name: Name };

export type ScreenState =
  | Named<"loading">
  | Named<"unreachable">
  | { readonly name: "login"; readonly passkey: boolean }
  | { readonly name: "reset"; readonly way: ResetWay }
  | { readonly name: "setup"; readonly problem: SetupCodeProblem | null }
  | Named<PageName>;

export type ScreenName = ScreenState["name"];

export function isLibraryScreen(screen: Readonly<ScreenState>): screen is Named<PageName> {
  return isPageName(screen.name);
}

export function screenOf(view: View, path: string): ScreenState {
  switch (view.state) {
    case "setup":
      return { name: "setup", problem: view.code === "set" ? null : view.code };
    case "signed-out":
      return path === RESET_PAGE.path
        ? { name: "reset", way: view.resetWay }
        : { name: "login", passkey: view.passkey };
    case "demo":
      return isOwnerOnlyPath(path) ? { name: "library" } : { name: pageAt(path) };
    case "signed-in":
      return { name: pageAt(path) };
    case "loading":
    case "unreachable":
      return { name: view.state };
    default:
      return view satisfies never;
  }
}

function titled(name: string): string {
  return `${name}, ${PAGE.library.title}`;
}

export function screenTitle(name: ScreenName): string {
  if (!isPageName(name)) return FRAME_TITLES[name];

  const { title } = PAGE[name];

  return name === "library" ? title : titled(title);
}

export function settingTitle(setting: SettingId | null): string {
  const page = screenTitle("settings");

  return setting === null ? page : `${SETTING_TITLES[setting]}, ${page}`;
}

export function titleOf(name: string): string {
  return name === "" ? screenTitle("library") : titled(name);
}
