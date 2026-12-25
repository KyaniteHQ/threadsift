import { createElement } from "react";

import type { SignOutOwner } from "../web/src/frame/shell-context.ts";
import { SignOutAll } from "../web/src/settings/AccessActions.tsx";
import { inSettings } from "./settings-frame.ts";

export function SignOutAllScreen({ signOut }: Readonly<{ signOut: SignOutOwner }>) {
  return inSettings("owner-key", signOut, createElement(SignOutAll));
}
