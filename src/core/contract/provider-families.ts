import { z } from "zod";

import { SECRET_INPUT_MAX } from "./secret-input.ts";

export const AI_URL_MAX = 2048;
export const AI_MODEL_MAX = 240;
export const AI_EFFORT_MAX = 32;

const Model = z.string().trim().min(1).max(AI_MODEL_MAX);
const KeyInputSchema = z.string().min(1).max(SECRET_INPUT_MAX).optional();

function blankAsUnset(max: number) {
  return z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value === "" ? undefined : value))
    .optional();
}

const CliModel = blankAsUnset(AI_MODEL_MAX);
const Effort = blankAsUnset(AI_EFFORT_MAX);

export const ANTHROPIC_EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;

export const CLI_CHOICES = ["recommended", "cli-defaults", "custom"] as const;
export const CliChoiceSchema = z.enum(CLI_CHOICES);
export type CliChoice = z.infer<typeof CliChoiceSchema>;

export const CliPreferenceSchema = z.discriminatedUnion("choice", [
  z.strictObject({ choice: z.literal("recommended") }),
  z.strictObject({ choice: z.literal("cli-defaults") }),
  z
    .strictObject({ choice: z.literal("custom"), model: CliModel, effort: Effort })
    .refine(({ model, effort }) => model !== undefined || effort !== undefined, {
      error: "Custom requires a model or effort.",
    }),
]);

type Fields = Readonly<Record<string, z.ZodType>>;

interface FamilyFacts {
  readonly id: string;
  readonly label: string;
  readonly url: string | null;
  readonly fields: Fields;
}

interface HttpFamily extends FamilyFacts {
  readonly kind: "http";
  readonly input: z.ZodType;
  readonly lookup: z.ZodType;
}

interface BindingFamily extends FamilyFacts {
  readonly kind: "binding";
  readonly input: z.ZodType;
}

interface CliFamily extends FamilyFacts {
  readonly kind: "cli";
}

interface BotFamily extends FamilyFacts {
  readonly kind: "bot";
  readonly input: z.ZodType;
}

type Family = HttpFamily | BindingFamily | CliFamily | BotFamily;

function namesOf<const FieldSet extends Fields>(fields: FieldSet) {
  return z.strictObject(fields).keyof().options;
}

function httpFamily<
  const Id extends string,
  const Label extends string,
  const Url extends string | null,
  const FieldSet extends Fields & { readonly model: z.ZodType; readonly effort?: z.ZodType },
>(family: {
  readonly id: Id;
  readonly label: Label;
  readonly url: Url;
  readonly fields: FieldSet;
}) {
  const { model: _model, effort: _effort, ...lookupFields } = family.fields;

  return {
    kind: "http",
    ...family,
    names: namesOf(family.fields),
    input: z.strictObject({ provider: z.literal(family.id), ...family.fields }),
    lookup: z.strictObject({ provider: z.literal(family.id), ...lookupFields }),
  } as const;
}

function keyedFamily<
  const Id extends string,
  const Url extends string,
  const FieldSet extends Fields & { readonly model: z.ZodType; readonly effort?: z.ZodType },
>(id: Id, url: Url, fields: FieldSet) {
  return httpFamily({ id, label: id, url, fields });
}

function cliFamily<const Id extends string, const Label extends string>(id: Id, label: Label) {
  const fields = { model: CliModel, effort: Effort };

  return { kind: "cli", id, label, url: null, names: namesOf(fields), fields } as const;
}

function bindingFamily<const Id extends string, const Label extends string>(id: Id, label: Label) {
  const fields = { model: Model };

  return {
    kind: "binding",
    id,
    label,
    url: null,
    names: namesOf(fields),
    fields,
    input: z.strictObject({ provider: z.literal(id), ...fields }),
  } as const;
}

function botFamily<const Id extends string, const Label extends string>(id: Id, label: Label) {
  const fields = {};

  return {
    kind: "bot",
    id,
    label,
    url: null,
    names: namesOf(fields),
    fields,
    input: z.strictObject({ provider: z.literal(id) }),
  } as const;
}

function described<
  const Families extends { readonly [Id in keyof Families]: Family & { readonly id: Id } },
>(families: Families): Families {
  return families;
}

const KEYED = { key: KeyInputSchema, model: Model } as const;
const LEVELED = { ...KEYED, effort: Effort } as const;

export const PROVIDERS = described({
  "openai-compatible": {
    ...httpFamily({
      id: "openai-compatible",
      label: "compatible",
      url: null,
      fields: { baseUrl: z.url().max(AI_URL_MAX), key: KeyInputSchema, model: Model },
    }),
    optionalKey: true,
  },
  openrouter: keyedFamily("openrouter", "https://openrouter.ai/api/v1", LEVELED),
  anthropic: keyedFamily("anthropic", "https://api.anthropic.com/v1", LEVELED),
  openai: keyedFamily("openai", "https://api.openai.com/v1", KEYED),
  xai: keyedFamily("xai", "https://api.x.ai/v1", LEVELED),
  "workers-ai": bindingFamily("workers-ai", "workersAi"),
  "claude-code": cliFamily("claude-code", "claudeCode"),
  codex: cliFamily("codex", "codex"),
  "grok-bot": botFamily("grok-bot", "grokBot"),
});

const FAMILIES = Object.values(PROVIDERS);

type Kind = Family["kind"];

type FamilyOf<Of extends Kind> = Extract<(typeof FAMILIES)[number], { readonly kind: Of }>;

export type ProviderOf<Of extends Kind> = FamilyOf<Of>["id"];

export function familiesOf<const Of extends Kind>(
  ...kinds: ReadonlyArray<Of>
): ReadonlyArray<FamilyOf<Of>> {
  return FAMILIES.filter((family): family is FamilyOf<Of> =>
    kinds.some((kind) => kind === family.kind),
  );
}

const [firstProvider, ...otherProviders] = FAMILIES.map(({ id }) => id);

if (firstProvider === undefined) throw new Error("No Provider family is defined");

export const PROVIDER_IDS = [firstProvider, ...otherProviders] as const;

export const EFFORT_PROVIDERS = FAMILIES.filter((family) => "effort" in family.fields).map(
  ({ id }) => id,
);

const KEYLESS_PROVIDERS = familiesOf("binding", "cli").map(({ id }) => id);

export const OPTIONAL_KEY_PROVIDERS = FAMILIES.filter((family) => "optionalKey" in family).map(
  ({ id }) => id,
);

export function keyOptional(
  provider: Provider,
): provider is (typeof OPTIONAL_KEY_PROVIDERS)[number] {
  return OPTIONAL_KEY_PROVIDERS.some((id) => id === provider);
}

export function isKeyless(provider: Provider): boolean {
  return KEYLESS_PROVIDERS.some((keyless) => keyless === provider);
}

export const HttpProviderSchema = z.enum(familiesOf("http").map(({ id }) => id));
export const BindingProviderSchema = z.enum(familiesOf("binding").map(({ id }) => id));
export const CliProviderSchema = z.enum(familiesOf("cli").map(({ id }) => id));
export const BotProviderSchema = z.enum(familiesOf("bot").map(({ id }) => id));
export const ProviderSchema = z.enum(PROVIDER_IDS);

export type HttpProvider = z.infer<typeof HttpProviderSchema>;
export type BindingProvider = z.infer<typeof BindingProviderSchema>;
export type CliProvider = z.infer<typeof CliProviderSchema>;
export type Provider = z.infer<typeof ProviderSchema>;

export const GROK_BOT_PROVIDER = PROVIDERS["grok-bot"].id;

export function isCliProvider(provider: string): provider is CliProvider {
  return CliProviderSchema.safeParse(provider).success;
}

export function hasKind<const Of extends Kind, Input extends { readonly provider: Provider }>(
  kind: Of,
  input: Input,
): input is Input & { readonly provider: ProviderOf<Of> } {
  return PROVIDERS[input.provider].kind === kind;
}

export function withoutTrailingSlashes(url: string): string {
  return url.replace(/(?<!\/)\/+$/u, "");
}

interface KeyScope {
  readonly provider: Provider;
  readonly baseUrl: string | null;
}

export function keyApplies(saved: Readonly<KeyScope>, next: Readonly<KeyScope>): boolean {
  return (
    saved.provider === next.provider &&
    saved.baseUrl === (next.baseUrl === null ? null : withoutTrailingSlashes(next.baseUrl))
  );
}
