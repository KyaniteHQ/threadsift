import { createElement } from "react";

import type { SignOutOwner } from "../web/src/frame/shell-context.ts";
import { TokensSection } from "../web/src/settings/TokensSection.tsx";
import { useTokenSection } from "../web/src/settings/use-tokens.ts";
import { inSettings } from "./settings-frame.ts";

const NO_SIGN_OUT: SignOutOwner = { running: false, start: () => null };

const NO_TOKENS = { kind: "ready", view: [] } as const;

export function TokensScreen() {
  const section = useTokenSection(NO_TOKENS);

  return inSettings("tokens", NO_SIGN_OUT, createElement(TokensSection, { section }));
}
