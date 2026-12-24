import { createElement } from "react";

import { SignOutAll } from "../web/src/AccessActions.tsx";
import { RestoreBlock } from "../web/src/RestoreBlock.tsx";
import type { SignOutOwner } from "../web/src/shell-context.ts";
import type { useRestore } from "../web/src/use-restore.ts";
import { useSessionView } from "../web/src/use-session-view.ts";
import { inSettings } from "./settings-frame.ts";

const IDLE: SignOutOwner = { running: false, start: () => null };

const NOTHING = () => {};

export function SessionSignOutAllScreen({
  seen,
}: Readonly<{ seen: (owner: SignOutOwner) => void }>) {
  const session = useSessionView(NOTHING, NOTHING);

  seen(session.signOut);

  return createElement(SignOutAllScreen, { signOut: session.signOut });
}

export function SignOutAllScreen({ signOut }: Readonly<{ signOut: SignOutOwner }>) {
  return inSettings("owner-key", signOut, createElement(SignOutAll));
}

export function RestoreScreen({
  restore,
}: Readonly<{ restore: Readonly<ReturnType<typeof useRestore>> }>) {
  return inSettings("owner-key", IDLE, createElement(RestoreBlock, { restore }));
}
