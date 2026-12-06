import type { Ports } from "../../../core/kernel/ports.ts";
import type { Wire } from "./x-check-wire.ts";

export type CheckPorts = Pick<Ports, "db" | "secrets" | "config" | "files" | "jobs">;

export const SEND_DEADLINE_MS = 60_000;

export function wireOf(
  ports: Readonly<CheckPorts>,
  token: string,
  deadlineMs: number = SEND_DEADLINE_MS,
): Wire {
  return {
    origin: ports.config.xApiOrigin,
    token,
    signal: AbortSignal.timeout(deadlineMs),
  };
}
