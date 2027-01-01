import type { z } from "zod";

import { passkeyDevice } from "../passkey-device.ts";
import type { BotTask } from "./outside.ts";
import type { Snapshot } from "./world.ts";

export type Json = z.core.util.JSONType;

export interface Facts {
  readonly key: string;
  readonly library: string;
  readonly token: string;
  readonly signIn: Json;
  readonly body: Json;
  readonly second: Json;
  readonly limits: Readonly<Record<string, number>>;
  readonly device: ReturnType<typeof passkeyDevice>;
  readonly zip: Uint8Array;
  readonly passkey: number;
  readonly one: number;
  readonly two: number;
  readonly shrinks: number;
  readonly reddit: number;
  readonly four: number;
  readonly revision: number;
  readonly highlight: number;
  readonly tokenId: number;
  readonly spareId: number;
  readonly tidying: number;
  readonly exportId: number;
  readonly restore: number;
  readonly job: number;
  readonly task: BotTask;
  readonly answer: Json;
  readonly answerPath: string;
  readonly late: BotTask;
  readonly claim: string | null;
}

const NO_TASK: BotTask = { taskId: 0, kind: "", callbackToken: "" };

export const NO_FACTS: Facts = {
  key: "",
  library: "",
  token: "",
  signIn: null,
  body: null,
  second: null,
  limits: {},
  device: passkeyDevice(),
  zip: new Uint8Array(),
  passkey: 0,
  one: 0,
  two: 0,
  shrinks: 0,
  reddit: 0,
  four: 0,
  revision: 0,
  highlight: 0,
  tokenId: 0,
  spareId: 0,
  tidying: 0,
  exportId: 0,
  restore: 0,
  job: 0,
  task: NO_TASK,
  answer: null,
  answerPath: "",
  late: NO_TASK,
  claim: null,
};

export interface Start {
  readonly snapshot: Snapshot;
  readonly facts: Facts;
  readonly others: Facts;
}
