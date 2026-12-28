import type { ExportFailure } from "../../../core/contract/export-contract.ts";
import { loggable, report } from "../../../core/kernel/failure-log.ts";
import { ExportLibraryBusy } from "./export-changes.ts";
import { ExportRecordRefused } from "./export-record-line.ts";

export type Refused = Extract<ExportFailure, "record-refused" | "library-busy">;

export async function refusing<Built>(
  exportId: number,
  build: () => Promise<Built>,
): Promise<Built | Refused> {
  try {
    return await build();
  } catch (error) {
    if (error instanceof ExportLibraryBusy) {
      report("export-library-busy", { exportId });

      return "library-busy";
    }

    if (!(error instanceof ExportRecordRefused)) throw error;

    report("export-record-refused", { itemId: error.itemId, reason: loggable(error.message) });

    return "record-refused";
  }
}
