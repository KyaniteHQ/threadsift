export interface InstanceConfig {
  readonly demoMode: boolean;
  readonly setupCode: string | undefined;
  readonly resetCode: string | undefined;
  readonly publicOrigin: string | null;
  readonly xApiOrigin: string;
  readonly botReleaseOrigin: string;
}
