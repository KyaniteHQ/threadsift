import { join } from "node:path";

import type { HttpBindings } from "@hono/node-server";
import { Hono } from "hono";
import { compress } from "hono/compress";

import { createApp, servedPath } from "../../http/app.ts";
import { openDatabase } from "./database.ts";
import { REPOSITORY_ROOT, nodeEnvironment } from "./environment.ts";
import { serveContainer } from "./http-server.ts";
import { startNode } from "./ports.ts";
import { answerAfterBody } from "./unread-body.ts";
import { webRoutes } from "./web-routes.ts";

const environment = nodeEnvironment();

const database = openDatabase(
  join(environment.dataDir, "threadsift.db"),
  join(REPOSITORY_ROOT, "migrations"),
);

const app = new Hono<{ Bindings: HttpBindings }>({ getPath: servedPath });

app.use("*", compress());

app.use("*", answerAfterBody);

const node = await startNode(database, environment);

app.route("/", createApp(node.ports, node.logRecovery));

app.route("/", webRoutes(join(REPOSITORY_ROOT, "dist", "web")));

const server = serveContainer(app.fetch, environment);

const shutdown = async (): Promise<void> => {
  const drained = new Promise<void>((finishDrain) => {
    server.close(() => {
      finishDrain();
    });
  });
  const deadline = setTimeout(() => {
    server.closeAllConnections();
  }, node.stopBudgetMs);
  try {
    await Promise.all([drained, node.stop()]);
  } finally {
    clearTimeout(deadline);
  }
  database.close();
  process.exit(0);
};

function once(work: () => Promise<void>): () => void {
  let started = false;

  return () => {
    if (started) return;

    started = true;
    void work();
  };
}

function stopOnSignals(): void {
  const shutdownOnce = once(shutdown);

  process.once("SIGTERM", shutdownOnce);
  process.once("SIGINT", shutdownOnce);
}

stopOnSignals();
