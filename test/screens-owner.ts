import { createElement } from "react";

import { SignOutAll } from "../web/src/AccessActions.tsx";
import { RestoreBlock } from "../web/src/RestoreBlock.tsx";
import type { SignOutOwner } from "../web/src/shell-context.ts";
import type { useRestore } from "../web/src/use-restore.ts";
import { inSettings } from "./settings-frame.ts";

const IDLE: SignOutOwner = { running: false, start: () => null };

export function SignOutAllScreen({ signOut }: Readonly<{ signOut: SignOutOwner }>) {
  return inSettings("owner-key", signOut, createElement(SignOutAll));
}

export function RestoreScreen({
  restore,
}: Readonly<{ restore: Readonly<ReturnType<typeof useRestore>> }>) {
  return inSettings("owner-key", IDLE, createElement(RestoreBlock, { restore }));
}
