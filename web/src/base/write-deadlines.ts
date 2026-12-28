import { AI_DEADLINE_MS } from "../../../src/core/contract/ai-contract.ts";
import { MODEL_LIST_PAGES } from "../../../src/core/contract/ai-settings-contract.ts";
import { VERIFY_DEADLINE_MS } from "../../../src/core/contract/grok-bot-contract.ts";
import {
  FETCH_DEADLINE_MS,
  HOP_DEADLINE_MS,
  PROBE_MS,
  REQUEST_DEADLINE_MS,
} from "../../../src/core/contract/request-waits.ts";
import { RESTORE_UNIT_DEADLINE_MS } from "../../../src/core/contract/restore-contract.ts";
import { VAULT_DEADLINE_MS } from "../../../src/core/contract/vault-contract.ts";
import { READ_DEADLINE_MS, WriteDeadline } from "./calls.ts";

export const DATABASE_WRITE_DEADLINE = new WriteDeadline(0);

const LINK_WAIT_MS = FETCH_DEADLINE_MS;

export const PASTE_DEADLINE = new WriteDeadline(LINK_WAIT_MS);

export const IMPORT_BATCH_DEADLINE = PASTE_DEADLINE;

const SHORT_LINK_FETCHES = 2;

export const IMPORT_BATCH_RESOLVED = Math.floor(
  LINK_WAIT_MS / (SHORT_LINK_FETCHES * HOP_DEADLINE_MS),
);

export const IMPORT_BATCH_PATIENCE_MS = IMPORT_BATCH_RESOLVED * LINK_WAIT_MS + READ_DEADLINE_MS;

export const HOP_WRITE_DEADLINE = new WriteDeadline(HOP_DEADLINE_MS);

export const REQUEST_WRITE_DEADLINE = new WriteDeadline(REQUEST_DEADLINE_MS);

export const PROBED_WRITE_DEADLINE = new WriteDeadline(PROBE_MS);

export const AI_SAVE_DEADLINE = new WriteDeadline(2 * PROBE_MS);

export const AI_VERIFY_DEADLINE = new WriteDeadline(Math.max(AI_DEADLINE_MS, VERIFY_DEADLINE_MS));

export const MODEL_LIST_DEADLINE = new WriteDeadline(MODEL_LIST_PAGES * HOP_DEADLINE_MS);

export const VAULT_VERIFY_DEADLINE = new WriteDeadline(VAULT_DEADLINE_MS);

export const RESTORE_START_DEADLINE = new WriteDeadline(RESTORE_UNIT_DEADLINE_MS);

const SLOWEST_UPLOAD_BYTES_PER_MS = 32;

export function uploadDeadline(bytes: number): WriteDeadline {
  return new WriteDeadline(Math.ceil(bytes / SLOWEST_UPLOAD_BYTES_PER_MS));
}
