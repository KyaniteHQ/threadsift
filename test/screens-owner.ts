import { createElement } from "react";

import { SignOutAll } from "../web/src/AccessActions.tsx";
import type { SignOutOwner } from "../web/src/shell-context.ts";
import { inSettings } from "./settings-frame.ts";

export function SignOutAllScreen({ signOut }: Readonly<{ signOut: SignOutOwner }>) {
  return inSettings("owner-key", signOut, createElement(SignOutAll));
}
