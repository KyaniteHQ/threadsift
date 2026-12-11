import type { ResetWay } from "../../src/core/contract/access-contract.ts";
import type { SetupCodeProblem } from "../../src/core/contract/setup-code.ts";
import { topicKeyOf } from "../../src/core/contract/topic-path.ts";
import {
  BOT_SETUP_PATH,
  HIGHLIGHTS_PATH,
  IMPORT_PATH,
  isOwnerOnlyPath,
  INDEX_PATH,
  LOG_PATH,
  PROPOSALS_PATH,
  RESET_PATH,
  SETTINGS_PATH,
  TODAY_PATH,
} from "./routing.ts";
import type { View } from "./session-state.ts";
import { BOT_SETUP_NAME } from "./text.ts";

const TITLES = {
  setup: "Set up Threadsift",
  login: "Sign in to Threadsift",
  reset: "Reset owner key, Threadsift",
  settings: "Settings, Threadsift",
  highlights: "Highlights, Threadsift",
  import: "Import, Threadsift",
  "bot-setup": `${BOT_SETUP_NAME}, Threadsift`,
  index: "Index, Threadsift",
  log: "Log, Threadsift",
  proposals: "Proposals, Threadsift",
  today: "Today, Threadsift",
  topic: "Topic, Threadsift",
  library: "Threadsift",
  loading: "Threadsift",
  unreachable: "Threadsift",
} as const;

type Named<Name extends string> = { readonly name: Name };

export type ScreenState =
  | Named<"loading">
  | Named<"unreachable">
  | { readonly name: "login"; readonly needsOwnerKey: boolean }
  | { readonly name: "reset"; readonly way: ResetWay }
  | Named<"settings">
  | Named<"highlights">
  | Named<"import">
  | Named<"bot-setup">
  | Named<"index">
  | Named<"log">
  | Named<"proposals">
  | Named<"today">
  | Named<"library">
  | { readonly name: "setup"; readonly problem: SetupCodeProblem | null }
  | { readonly name: "topic"; readonly key: string };

export type ScreenName = ScreenState["name"];

const SIGNED_IN_SCREENS = [
  "settings",
  "highlights",
  "import",
  "bot-setup",
  "index",
  "log",
  "proposals",
  "today",
  "library",
  "topic",
] as const;

export type SignedInState = Extract<
  ScreenState,
  { readonly name: (typeof SIGNED_IN_SCREENS)[number] }
>;

export function isSignedInScreen(screen: Readonly<ScreenState>): screen is SignedInState {
  return SIGNED_IN_SCREENS.some((name) => name === screen.name);
}

function signedInScreen(path: string): ScreenState {
  if (path === SETTINGS_PATH) return { name: "settings" };

  if (path === HIGHLIGHTS_PATH) return { name: "highlights" };

  if (path === IMPORT_PATH) return { name: "import" };

  if (path === BOT_SETUP_PATH) return { name: "bot-setup" };

  if (path === INDEX_PATH) return { name: "index" };

  if (path === LOG_PATH) return { name: "log" };

  if (path === PROPOSALS_PATH) return { name: "proposals" };

  if (path === TODAY_PATH) return { name: "today" };

  const key = topicKeyOf(path);

  return key === null ? { name: "library" } : { name: "topic", key };
}

export function screenOf(view: View, path: string): ScreenState {
  switch (view.state) {
    case "setup":
      return { name: "setup", problem: view.code === "set" ? null : view.code };
    case "signed-out":
      return path === RESET_PATH
        ? { name: "reset", way: view.resetWay }
        : { name: "login", needsOwnerKey: view.needsOwnerKey };
    case "demo":
      return isOwnerOnlyPath(path) ? { name: "library" } : signedInScreen(path);
    case "signed-in":
      return signedInScreen(path);
    case "loading":
    case "unreachable":
      return { name: view.state };
    default:
      return view satisfies never;
  }
}

export function titleOf(screen: ScreenState, pageName: string): string {
  return pageName !== "" && (screen.name === "library" || screen.name === "topic")
    ? `${pageName}, ${TITLES.library}`
    : TITLES[screen.name];
}
