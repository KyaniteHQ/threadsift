import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

import { APP_PORT, startDevServer } from "../tools/ui-notes/dev-server.ts";

test("the page of the UI notes launcher loads the toolbar's module", async (t) => {
  const base = `http://127.0.0.1:${APP_PORT}`;
  const root = fileURLToPath(new URL("..", import.meta.url));
  const server = await startDevServer(root, { base, cookie: "" }, "localhost");
  t.onTestFinished(() => server.stop());

  const page = await fetch(base, { headers: { accept: "text/html" } }).then((read) => read.text());
  const [, entry = ""] = /mountUiNotes \} from "([^"]+)"/u.exec(page) ?? [];
  const loaded = await fetch(new URL(entry, base));

  expect(entry).not.toBe("");
  expect(loaded.headers.get("content-type")).toBe("text/javascript");
});
