import { ClassifiedError } from "./classified-error.ts";

type VaultNoteReason = "file-missing" | "file-changed" | "file-too-large" | "log-unreadable";

export class VaultNoteFailure extends ClassifiedError<VaultNoteReason> {
  get reason(): VaultNoteReason {
    return this.detail;
  }
}
