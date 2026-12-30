import { AI_DEADLINE_MS } from "../../../src/core/contract/ai-contract.ts";
import { VERIFY_DEADLINE_MS } from "../../../src/core/contract/grok-bot-contract.ts";
import {
  HOP_DEADLINE_MS,
  LINK_OPENING_MS,
  OPENING_DEADLINE_MS,
  PROBE_MS,
  REQUEST_DEADLINE_MS,
} from "../../../src/core/contract/request-waits.ts";
import { RESTORE_UNIT_DEADLINE_MS } from "../../../src/core/contract/restore-contract.ts";
import { READ_DEADLINE_MS, WriteDeadline } from "./calls.ts";

export const DATABASE_WRITE_DEADLINE = new WriteDeadline(0);

export const PASTE_DEADLINE = new WriteDeadline(LINK_OPENING_MS);

export const BATCH_DEADLINE = new WriteDeadline(OPENING_DEADLINE_MS);

export const BATCH_PATIENCE_MS = OPENING_DEADLINE_MS + READ_DEADLINE_MS;

export const HOP_WRITE_DEADLINE = new WriteDeadline(HOP_DEADLINE_MS);

export const REQUEST_WRITE_DEADLINE = new WriteDeadline(REQUEST_DEADLINE_MS);

export const PROBED_WRITE_DEADLINE = new WriteDeadline(PROBE_MS);

export const AI_SAVE_DEADLINE = new WriteDeadline(2 * PROBE_MS);

export const AI_VERIFY_DEADLINE = new WriteDeadline(Math.max(AI_DEADLINE_MS, VERIFY_DEADLINE_MS));

export const RESTORE_START_DEADLINE = new WriteDeadline(RESTORE_UNIT_DEADLINE_MS);

const SLOWEST_UPLOAD_BYTES_PER_MS = 32;

export function uploadDeadline(bytes: number): WriteDeadline {
  return new WriteDeadline(Math.ceil(bytes / SLOWEST_UPLOAD_BYTES_PER_MS));
}
