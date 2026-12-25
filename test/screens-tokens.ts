import { createElement } from "react";

import { BotSetupToken } from "../web/src/bot-setup/BotSetupToken.tsx";
import type { SignOutOwner } from "../web/src/frame/shell-context.ts";
import { TokensSection } from "../web/src/settings/TokensSection.tsx";
import { inSettings } from "./settings-frame.ts";

const NO_SIGN_OUT: SignOutOwner = { running: false, start: () => null };

export function TokensScreen() {
  return inSettings(
    "tokens",
    NO_SIGN_OUT,
    createElement(TokensSection, { initial: { kind: "ready", view: [] } }),
  );
}

export function BotTokenScreen() {
  return inSettings("tokens", NO_SIGN_OUT, createElement(BotSetupToken));
}
