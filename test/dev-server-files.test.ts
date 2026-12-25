import { mkdirSync, mkdtempDisposableSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { createServer } from "vite";
import { expect, test } from "vitest";
import { z } from "zod";

const WEB_CONFIG = fileURLToPath(new URL("../vite.web.config.ts", import.meta.url));

const PRIVATE = [
  ".env",
  ".dev.vars",
  ".data/threadsift.db",
  ".cloudflare/state/v3/d1/library.sqlite",
  "docs/private/instances.md",
  "design/prototype/data.json",
];

test("a dev server of the checkout serves no secret and no saved data", async (t) => {
  using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-dev-server-"));

  for (const file of [...PRIVATE, "shown.txt"]) {
    mkdirSync(dirname(join(folder.path, file)), { recursive: true });
    writeFileSync(join(folder.path, file), "private");
  }

  const server = await createServer({
    configFile: WEB_CONFIG,
    root: folder.path,
    logLevel: "silent",
    server: { host: "127.0.0.1", port: 0, ws: false },
  });
  t.onTestFinished(() => server.close());
  await server.listen();

  const { port } = z.object({ port: z.number() }).parse(server.httpServer?.address());
  const statusOf = async (path: string) =>
    (await fetch(`http://127.0.0.1:${String(port)}${path}`)).status;

  await expect(statusOf("/shown.txt")).resolves.toBe(200);

  const answers = await Promise.all(
    PRIVATE.flatMap((file) => [`/${file}`, `/@fs${join(folder.path, file)}`]).map(
      async (path) => [path, await statusOf(path)] as const,
    ),
  );

  expect(answers.filter(([, status]) => status !== 403)).toStrictEqual([]);
});
