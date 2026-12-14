import { utf8Length } from "../../../core/contract/encoding.ts";
import type { ExportFailure, ExportTally } from "../../../core/contract/export-contract.ts";
import { report } from "../../../core/kernel/failure-log.ts";
import { ExportReplacementRefused } from "./export-end-slice.ts";
import { ExportRecordRefused } from "./export-record-line.ts";

const EXPORT_TALLY_BYTES = 1_900_000;

export type Refused = Extract<ExportFailure, "record-refused" | "replacement-refused">;

function refusedReplacement(exportId: number, itemId: number | null, reason: string): Refused {
  report("export-replacement-refused", { exportId, itemId, reason });

  return "replacement-refused";
}

export async function refusing<Built>(
  exportId: number,
  build: () => Promise<Built>,
): Promise<Built | Refused> {
  try {
    return await build();
  } catch (error) {
    if (error instanceof ExportReplacementRefused) {
      return refusedReplacement(exportId, error.itemId, error.reason);
    }

    if (!(error instanceof ExportRecordRefused)) throw error;

    report("export-record-refused", { itemId: error.itemId, reason: error.message });

    return "record-refused";
  }
}

export function tallyFits(tally: Readonly<ExportTally>): boolean {
  return utf8Length(JSON.stringify(tally)) <= EXPORT_TALLY_BYTES;
}

export function tallyRefused(exportId: number, tally: Readonly<ExportTally>): Refused | null {
  if (tallyFits(tally)) return null;

  return refusedReplacement(exportId, null, "tally");
}
