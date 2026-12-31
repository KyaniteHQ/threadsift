import type { ConfigHome } from "./access-contract.ts";
import type { CopyDestination } from "./daily-copy-contract.ts";

export interface InstanceConfig {
  readonly configHome: ConfigHome;
  readonly dailyCopy: CopyDestination;
  readonly restoreRowLimit: number;
  readonly restoreEntryLimit: number;
  readonly openingRequestLimit: number;
  readonly startedAt: number;
  readonly demoMode: boolean;
  readonly setupCode: string | undefined;
  readonly resetCode: string | undefined;
  readonly publicOrigin: string | null;
  readonly xApiOrigin: string;
  readonly botReleaseOrigin: string;
}
