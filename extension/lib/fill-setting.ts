import { browser } from "wxt/browser";

import { requestAccess } from "./config.ts";
import { FILL_PERMISSIONS } from "./fill-access.ts";
import { askConfigView, requestChange } from "./settings.ts";

export type FillState =
  | { readonly kind: "loading" }
  | { readonly kind: "unreadable" }
  | { readonly kind: "idle" | "working" | "failed"; readonly on: boolean }
  | { readonly kind: "denied"; readonly on: false };

async function readFill(kind: Extract<FillState["kind"], "idle" | "failed">): Promise<FillState> {
  const stored = await askConfigView();

  return stored === null ? { kind: "unreadable" } : { kind, on: stored.fill };
}

export function loadFill(): Promise<FillState> {
  return readFill("idle");
}

export async function turnFill(turnOn: boolean): Promise<FillState> {
  if (turnOn) {
    const granted = await requestAccess(
      () => browser.permissions.request(FILL_PERMISSIONS),
      "fill-request-failed",
    );

    if (granted === null) return readFill("failed");

    if (!granted) return { kind: "denied", on: false };
  }

  const answer = await requestChange({ kind: "fill", on: turnOn });

  if (answer === null) return { kind: "unreadable" };

  const settled = answer.write === "done" && answer.access === "reconciled";

  return {
    kind: settled && answer.stored.fill === turnOn ? "idle" : "failed",
    on: answer.stored.fill,
  };
}
