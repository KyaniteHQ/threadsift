import type { Ports } from "../../../core/kernel/ports.ts";
import { requireCheckLease } from "./x-check-lease.ts";
import type { CheckLease } from "./x-check-lease.ts";
import type { Wire } from "./x-check-wire.ts";

export type CheckPorts = Pick<Ports, "db" | "secrets" | "config" | "files" | "jobs" | "network">;

const SEND_DEADLINE_MS = 60_000;

export function wireOf(
  ports: Readonly<CheckPorts>,
  token: string,
  lease: Readonly<CheckLease>,
  deadlineMs: number = SEND_DEADLINE_MS,
): Wire {
  return {
    request: ports.network.request,
    origin: ports.config.xApiOrigin,
    token,
    signal: AbortSignal.timeout(deadlineMs),
    held: () => requireCheckLease(ports.db, lease),
  };
}
