import assert from "node:assert/strict";

import type { Client } from "@modelcontextprotocol/client";
import { z } from "zod";

import { DATABASE_HEADER } from "../src/core/contract/access-contract.ts";
import { proposeDisagreement } from "./disagreement-fixtures.ts";
import { acceptStatus } from "./disagreement-pin-fixtures.ts";
import { selectorIn } from "./highlight-selector.ts";
import type { Answer, Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { keepPassage, repaste, textHolding } from "./lost-highlight-fixtures.ts";
import { connectBoth, createAgentToken } from "./mcp-client.ts";
import { storePage } from "./overview-gap-fixtures.ts";
import { seedProposal } from "./proposal-seed.ts";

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
  properties: z.record(z.string(), ParameterSchema.shape.schema).default({}),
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
  readonly answer: () => Promise<Answer>;
}

const PASSAGE = "a passage that the next paste drops";

async function seededWiki(instance: Instance, words: string): Promise<void> {
  await paste(instance, "third", { title: "Third", topic: "Databases" });
  await paste(instance, "second", {
    title: `${words} second`,
    topic: "Databases",
    summary: `${words} second summary`,
  });

  for (const pinned of [
    [1, 2],
    [3, 4],
  ] as const) {
    const [status] = await acceptStatus(instance, proposeDisagreement(instance, pinned));

    assert.equal(status, 200, `Items ${pinned.join(" and ")} are pinned`);
  }

  instance.database.exec(
    "insert into related_items (item_id, related_id, position, reason) values (1, 4, 0, 'The same copy.')",
  );
  proposeDisagreement(instance, [1, 3]);
  proposeDisagreement(instance, [2, 4]);
  storePage(instance, "Databases", { builtFrom: "all", overview: "A copy can tear. [1][4]" });

  const lost = await paste(instance, "lost", {
    title: `${words} lost`,
    postText: textHolding(PASSAGE),
  });
  const highlightId = await keepPassage(instance, lost, PASSAGE);

  await repaste(instance, "lost", textHolding("something else"), `${words} lost`);
  seedProposal(instance, "highlight-lost", { highlightId });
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
  await seededWiki(instance, words);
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
      answer: () => instance.send("GET", url, null, library),
    }));
  });
}

async function toolReads(client: Client, words: string): Promise<ReadonlyArray<ServedRead>> {
  const { tools } = await client.listTools();

  return tools.flatMap(({ name, annotations, inputSchema }) => {
    if (annotations?.readOnlyHint !== true) return [];

    const { properties, required } = ToolInputSchema.parse(inputSchema);
    const valuesFor = (property: string) => {
      const values = valuesOf(property, properties[property] ?? {}, words);

      return properties[property]?.type === "integer" ? values.map(Number) : values;
    };
    const needed = Object.fromEntries(required.map((each) => [each, valuesFor(each)[0]]));
    const widened = Object.keys(properties)
      .filter((each) => !required.includes(each) && each !== "cursor")
      .flatMap((each) =>
        valuesFor(each).map((value) =>
          Object.fromEntries([...Object.entries(needed), [each, value]]),
        ),
      );

    return [needed, ...widened].map((given) => ({
      name: `MCP ${name} ${JSON.stringify(given)}`,
      answer: async () => {
        const result = await client.callTool({ name, arguments: given });

        return { status: result.isError === true ? 400 : 200, body: JSON.stringify(result) };
      },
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
