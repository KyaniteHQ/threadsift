import { parseArgs } from "node:util";

import { cloudflare } from "@cloudflare/vite-plugin";
import { preview } from "vite";
import { z } from "zod";

const { values } = parseArgs({ options: { port: { type: "string" }, state: { type: "string" } } });
const { port, state } = z
  .object({ port: z.string().regex(/^\d+$/u).transform(Number), state: z.string() })
  .parse(values);

await preview({
  configFile: false,
  envDir: state,
  plugins: [
    cloudflare({ persistState: { path: state }, inspectorPort: false, remoteBindings: false }),
  ],
  preview: { host: "127.0.0.1", port, strictPort: true },
});
