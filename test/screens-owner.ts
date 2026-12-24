import { createElement } from "react";

import { SignOutAll } from "../web/src/AccessActions.tsx";
import { RestoreBlock } from "../web/src/RestoreBlock.tsx";
import type { StartSignOut } from "../web/src/shell-context.ts";
import type { useRestore } from "../web/src/use-restore.ts";
import { inSettings } from "./settings-frame.ts";

export function SignOutAllScreen({ startSignOut }: Readonly<{ startSignOut: StartSignOut }>) {
  return inSettings("owner-key", startSignOut, createElement(SignOutAll));
}

export function RestoreScreen({
  restore,
}: Readonly<{ restore: Readonly<ReturnType<typeof useRestore>> }>) {
  return inSettings("owner-key", () => () => {}, createElement(RestoreBlock, { restore }));
}
