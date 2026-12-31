import { INSTANCE_CALL_DEADLINE_MS } from "../../src/core/contract/request-waits.ts";
import { ERROR_EVENT_WAIT_MS } from "./state.ts";

export const CHECK_DEADLINE_MS = 10_000;

export const SEND_DEADLINE_MS =
  INSTANCE_CALL_DEADLINE_MS + CHECK_DEADLINE_MS + 2 * ERROR_EVENT_WAIT_MS;
