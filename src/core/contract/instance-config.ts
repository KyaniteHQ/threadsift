import type { ConfigHome } from "./access-contract.ts";

export interface InstanceConfig {
  readonly configHome: ConfigHome;
  readonly restoreRowLimit: number;
  readonly restoreEntryLimit: number;
  readonly demoMode: boolean;
  readonly setupCode: string | undefined;
  readonly resetCode: string | undefined;
  readonly publicOrigin: string | null;
  readonly xApiOrigin: string;
  readonly botReleaseOrigin: string;
}
