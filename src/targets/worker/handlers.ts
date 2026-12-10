import { z } from "zod";

import { runJob } from "../../core/compose/jobs.ts";
import { tick, demoTick } from "../../core/compose/tick.ts";
import type { Ports } from "../../core/kernel/ports.ts";
import { createApp } from "../../http/app.ts";
import { isServerPath } from "../../http/document-path.ts";
import { failedRequest } from "../../http/refusals.ts";
import { portsOf } from "../shared/ports.ts";
import { settingVariablesOf, settingsOf } from "../shared/settings.ts";
import { refusedHost, serveDocument, unindexed } from "./own-answers.ts";
import { workerAdapters } from "./ports.ts";
import type { Env } from "./ports.ts";

interface JobMessage {
  readonly body: unknown;
  readonly ack: () => void;
}

export interface JobBatch {
  readonly messages: ReadonlyArray<JobMessage>;
}

export interface ScheduledController {
  readonly cron: string;
}

const JobBodySchema = z.object({ jobId: z.number().int() });

function build(env: Env): Promise<Ports> {
  return portsOf(settingsOf(settingVariablesOf(env)), workerAdapters(env));
}

async function answerRequest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const { pathname } = url;

  try {
    const refusal = refusedHost(request, env, url.host);

    if (refusal !== null) return refusal;

    return await (isServerPath(pathname)
      ? createApp(await build(env)).fetch(request)
      : serveDocument(request, env));
  } catch (error) {
    return failedRequest(pathname, error);
  }
}

async function runMessage(env: Env, message: Readonly<JobMessage>): Promise<void> {
  const body = JobBodySchema.safeParse(message.body);

  try {
    if (body.success) {
      const ports = await build(env);
      if (!ports.config.demoMode) await runJob(ports, body.data.jobId);
    }
  } finally {
    message.ack();
  }
}

export default {
  fetch: async (request: Request, env: Env): Promise<Response> =>
    unindexed(await answerRequest(request, env)),
  queue: async (batch: Readonly<JobBatch>, env: Env): Promise<void> => {
    await Promise.all(batch.messages.map((message) => runMessage(env, message)));
  },
  scheduled: async (_controller: ScheduledController, env: Env): Promise<void> => {
    const ports = await build(env);
    await (ports.config.demoMode ? demoTick(ports) : tick(ports));
  },
};
