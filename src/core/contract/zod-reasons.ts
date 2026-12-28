import { z } from "zod";

function alternativesAt(error: z.ZodError, index: number): ReadonlyArray<z.ZodError> {
  const issue = error.issues[index];

  if (issue?.code !== "invalid_union") return [];

  return issue.errors.map(
    (alternative) =>
      new z.ZodError(
        alternative.map((nested) => ({ ...nested, path: [...issue.path, ...nested.path] })),
      ),
  );
}

export function reasonsOf(error: z.ZodError): string {
  return error.issues
    .map((issue, index) => {
      const where = issue.path.join(".") || "body";
      const alternatives = alternativesAt(error, index);

      if (alternatives.length === 0) return `${where}: ${issue.message}`;

      // oxlint-disable-next-line threadsift/outside-text -- The depth is that of the unions in our own schemas.
      const reasons = alternatives.map((nested) => `[${reasonsOf(nested)}]`);

      return `${where}: no accepted form fits, ${reasons.join(" or ")}`;
    })
    .join("; ");
}

interface SchemaNode {
  readonly properties?: Readonly<Record<string, SchemaNode>> | undefined;
  readonly items?: SchemaNode | undefined;
  readonly anyOf?: ReadonlyArray<SchemaNode> | undefined;
}

// oxlint-disable-next-line threadsift/outside-text -- The input is the JSON Schema that zod writes for our own contracts.
const SchemaNodeSchema: z.ZodType<SchemaNode> = z.lazy(() =>
  z.looseObject({
    properties: z.record(z.string(), SchemaNodeSchema).optional(),
    items: SchemaNodeSchema.optional(),
    anyOf: z.array(SchemaNodeSchema).optional(),
  }),
);

function namesIn(node: Readonly<SchemaNode>): ReadonlyArray<string> {
  const nested = [...Object.values(node.properties ?? {}), ...(node.anyOf ?? [])];

  if (node.items !== undefined) nested.push(node.items);

  // oxlint-disable-next-line threadsift/outside-text -- The depth is that of our own schemas.
  return Object.keys(node.properties ?? {}).concat(nested.flatMap((child) => namesIn(child)));
}

export function fieldNamesOf(...schemas: ReadonlyArray<z.ZodType>): ReadonlyArray<string> {
  return schemas.flatMap((schema) =>
    namesIn(
      SchemaNodeSchema.parse(z.toJSONSchema(schema, { io: "input", unrepresentable: "any" })),
    ),
  );
}

function shown(key: string, known: ReadonlySet<string>): string {
  if (/^\d+$/u.test(key)) return "#";

  return known.has(key) ? key : "*";
}

export function issueCodesOf(error: z.ZodError, known: ReadonlySet<string>): string {
  return error.issues
    .map((issue, index) => {
      const where = issue.path.map((key) => shown(String(key), known)).join(".");
      const alternatives = alternativesAt(error, index);

      if (alternatives.length === 0) return `${issue.code}@${where}`;

      // oxlint-disable-next-line threadsift/outside-text -- The depth is that of the unions in our own schemas.
      const codes = alternatives.map((nested) => issueCodesOf(nested, known));

      return `${issue.code}@${where}[${codes.join("|")}]`;
    })
    .join(" ");
}
