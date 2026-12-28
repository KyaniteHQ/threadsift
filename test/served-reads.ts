import assert from "node:assert/strict";

import type { Client } from "@modelcontextprotocol/client";
import { z } from "zod";

import { DATABASE_HEADER } from "../src/core/contract/access-contract.ts";
import { selectorIn } from "./highlight-selector.ts";
import type { Answer, Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { connectBoth, createAgentToken } from "./mcp-client.ts";

const ParameterSchema = z.object({
  in: z.string(),
  name: z.string(),
  schema: z.looseObject({ type: z.unknown().optional(), enum: z.array(z.string()).optional() }),
});

const DocumentSchema = z.looseObject({
  paths: z.record(
    z.string(),
    z.looseObject({
      get: z.looseObject({ parameters: z.array(ParameterSchema).default([]) }).optional(),
    }),
  ),
});

const ToolInputSchema = z.looseObject({
  properties: z.record(z.string(), z.looseObject({ type: z.unknown().optional() })).default({}),
  required: z.array(z.string()).default([]),
});

export const SAVED_PAGE = "https://example.com/related/pages";

const SEEDED: Readonly<Record<string, string>> = {
  id: "1",
  key: "databases",
  topic: "databases",
  tag: "backups",
  name: "x",
  url: SAVED_PAGE,
  reading: "1",
  without: "1",
};

export interface ServedRead {
  readonly name: string;
  readonly path: string | null;
  readonly answer: () => Promise<Answer>;
}

export async function seededLibrary(instance: Instance, words: string): Promise<void> {
  await paste(instance, "thread", {
    url: "https://www.reddit.com/r/science/comments/q1/a_thread/",
    content: JSON.stringify([
      {
        kind: "Listing",
        data: {
          children: [
            {
              kind: "t3",
              data: {
                id: "q1",
                title: "Copying a database",
                author: "asker",
                subreddit: "science",
                selftext: "A plain copy of a live database can tear.",
                created_utc: 1_700_000_000,
                num_comments: 0,
              },
            },
          ],
        },
      },
      { kind: "Listing", data: { children: [] } },
    ]),
    title: `${words} title`,
    topic: "Databases",
    tags: ["backups"],
    summary: `${words} summary`,
  });
  await paste(instance, "pages", { title: "Pages", topic: "Databases", tags: ["backups"] });

  const reader = await instance.detail(1);
  const highlighted = await instance.send("POST", "/api/items/1/highlights", {
    target: { kind: "post" },
    revision: reader.highlights.revisions.post,
    selector: selectorIn(reader.postText ?? "", "live database"),
  });

  assert.equal(highlighted.status, 201, highlighted.body);

  const noted = await instance.send("PUT", "/api/items/1/note", { body: "Kept.", revision: 0 });

  assert.equal(noted.status, 200, noted.body);
}

function valuesOf(
  name: string,
  { type, enum: listed }: z.infer<typeof ParameterSchema>["schema"],
  words: string,
): ReadonlyArray<string> {
  if (name === "q") return [words];
  if (listed !== undefined) return listed;

  return [SEEDED[name] ?? (type === "integer" ? "1" : "a")];
}

async function routeReads(instance: Instance, words: string): Promise<ReadonlyArray<ServedRead>> {
  const served = await instance.send("GET", "/api/openapi.json");

  assert.equal(served.status, 200, served.body);

  const { paths } = DocumentSchema.parse(JSON.parse(served.body));
  const library = { [DATABASE_HEADER]: instance.database.libraryName() };

  return Object.entries(paths).flatMap(([path, { get }]) => {
    if (get === undefined) return [];

    const filled = path.replaceAll(/\{(\w+)\}/gu, (_, name: string) => SEEDED[name] ?? "1");
    const asked = get.parameters
      .filter((parameter) => parameter.in === "query" && parameter.name !== "cursor")
      .flatMap(({ name, schema }) =>
        valuesOf(name, schema, words).map(
          (value) => `${filled}?${String(new URLSearchParams({ [name]: value }))}`,
        ),
      );

    return [filled, ...asked].map((url) => ({
      name: `GET ${url}`,
      path,
      answer: () => instance.send("GET", url, null, library),
    }));
  });
}

async function toolReads(client: Client, words: string): Promise<ReadonlyArray<ServedRead>> {
  const { tools } = await client.listTools();

  return tools.flatMap(({ name, annotations, inputSchema }) => {
    if (annotations?.readOnlyHint !== true) return [];

    const { properties, required } = ToolInputSchema.parse(inputSchema);
    const valueOf = (property: string) => {
      if (property === "q") return words;
      if (properties[property]?.type === "integer") return 1;

      return SEEDED[property] ?? "a";
    };
    const needed = Object.fromEntries(required.map((each) => [each, valueOf(each)]));
    const optional = Object.keys(properties).filter(
      (each) => !required.includes(each) && each !== "cursor",
    );

    const widened = optional.map((each) =>
      Object.fromEntries([...Object.entries(needed), [each, valueOf(each)]]),
    );

    return [needed, ...widened].map((given) => ({
      name: `MCP ${name} ${JSON.stringify(given)}`,
      path: null,
      answer: async () => ({
        status: 200,
        body: JSON.stringify(await client.callTool({ name, arguments: given })),
      }),
    }));
  });
}

export async function servedReads(
  instance: Instance,
  words: string,
): Promise<ReadonlyArray<ServedRead>> {
  const token = await createAgentToken(instance, `reader of ${words}`);
  const { modern } = await connectBoth(instance, token);

  return [...(await routeReads(instance, words)), ...(await toolReads(modern, words))];
}
