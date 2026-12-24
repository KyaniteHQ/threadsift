import { createElement } from "react";

import { BotSetupToken } from "../web/src/BotSetupToken.tsx";
import { TokensSection } from "../web/src/TokensSection.tsx";
import { inSettings } from "./settings-frame.ts";

const NO_SIGN_OUT = () => () => {};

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
