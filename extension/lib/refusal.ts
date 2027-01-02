import type { NotSaved } from "../../src/core/contract/save-wire.ts";

type RefusedSave = {
  readonly kind:
    | "private-link"
    | "unsupported-short"
    | "unsupported-github"
    | "unsupported-x"
    | "token-refused"
    | "delete-refused"
    | "scope-refused"
    | "access-refused"
    | "too-large"
    | "budget-spent"
    | "waiting"
    | "gone"
    | "overtaken"
    | "restoring"
    | "failed";
};

type RefusedCheck = "token-refused" | "scope-refused" | "not-instance";

function stateOfStatus(status: number, scope: NotSaved["scope"]): RefusedSave {
  if (status === 403 && scope !== undefined) {
    return { kind: scope === "delete" ? "delete-refused" : "scope-refused" };
  }

  switch (status) {
    case 401:
    case 403:
      return { kind: "access-refused" };
    case 413:
      return { kind: "too-large" };
    default:
      return { kind: "failed" };
  }
}

export function saveStateOfRefusal(status: number, refusal: NotSaved | null): RefusedSave {
  const code = refusal?.code;

  switch (code) {
    case undefined:
      return stateOfStatus(status, refusal?.scope);
    case "refused-host":
      return { kind: "private-link" };
    case "unknown-token":
      return { kind: "token-refused" };
    case "unsupported-reddit":
      return { kind: "failed" };
    case "unsupported-short":
    case "unsupported-github":
    case "unsupported-x":
    case "too-large":
    case "budget-spent":
    case "restoring":
    case "waiting":
    case "gone":
    case "overtaken":
      return { kind: code };
    default:
      return code satisfies never;
  }
}

export function addressCheckOfRefusal(status: number, refusal: NotSaved): RefusedCheck {
  switch (status) {
    case 401:
      return refusal.code === "unknown-token" ? "token-refused" : "not-instance";
    case 403:
      return refusal.scope === "read" ? "scope-refused" : "not-instance";
    default:
      return "not-instance";
  }
}
