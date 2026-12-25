import { ClassifiedError } from "../../../core/contract/classified-error.ts";
import type { RestoreRefusal } from "../../../core/contract/restore-contract.ts";
import { ZipRefused } from "../../archive/core/zip-read.ts";
import type { ZipFault } from "../../archive/core/zip-read.ts";

export class RestoreRefused extends ClassifiedError<RestoreRefusal> {
  get code(): RestoreRefusal {
    return this.detail;
  }
}

const REFUSAL_OF_FAULT: Readonly<Record<ZipFault, RestoreRefusal>> = {
  malformed: "not-a-zip",
  "too-many-entries": "too-many-entries",
  "unsupported-method": "unsupported-compression",
  "bad-name": "bad-entry-name",
  "bad-checksum": "crc",
};

export interface RefusalDetail {
  readonly code: RestoreRefusal;
  readonly message: string;
}

export function restoreRefusalOf(cause: unknown): RefusalDetail | null {
  if (cause instanceof RestoreRefused) return { code: cause.code, message: cause.message };

  return cause instanceof ZipRefused
    ? { code: REFUSAL_OF_FAULT[cause.fault], message: cause.message }
    : null;
}
