import { existsSync, globSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { z } from "zod";

import { declarationRulesOf } from "./check-font-faces-css.ts";
import { BROWSERS, EXTENSION, ROOT } from "./extension-files.ts";
import type { Browser } from "./extension-files.ts";
import { lineOf, moduleAt, modules, nodesIn, valueAt } from "./extension-modules.ts";
import type { Module } from "./extension-modules.ts";

const CONFIG = `${EXTENSION}/wxt.config.ts`;
const LISTING = `${EXTENSION}/store-listing.md`;
const PAGES = `${EXTENSION}/entrypoints/**/*.html`;
const SOURCES = `${EXTENSION}/{lib,entrypoints}/**/*.ts`;
const TEXTS = `${EXTENSION}/lib/text.ts`;
const SPOKEN = /\b(?:aria-label|aria-description|title|alt|placeholder)="(?<text>[^"]*)"/gu;
const DESCRIBES = /\b(?:name|property)="[^"]*(?:description|title|application-name)"/u;
const PHRASE = /\p{L}{2,}[,.]? \p{L}+/u;
const CONSENT_FROM = { gecko: 140, gecko_android: 142 } as const;
const SHEETS = ["design/system/*.css", `${EXTENSION}/entrypoints/**/*.css`];

const REASONS: Readonly<Record<Browser, string>> = {
  chrome: "Chrome Web Store, Privacy practices",
  firefox: "Firefox Add-ons",
};

const Names = z.array(z.string()).default([]);

const ManifestSchema = z.object({
  permissions: Names,
  optional_permissions: Names,
  host_permissions: Names,
  optional_host_permissions: Names,
  browser_specific_settings: z
    .object({
      gecko: z.object({
        strict_min_version: z.string().optional(),
        data_collection_permissions: z.object({ required: Names, optional: Names }).optional(),
      }),
      gecko_android: z.object({ strict_min_version: z.string().optional() }).optional(),
    })
    .optional(),
});

type Manifest = z.infer<typeof ManifestSchema>;

const ConfigSchema = z.object({
  default: z.object({
    manifest: z.function({
      input: [z.object({ browser: z.enum(BROWSERS) })],
      output: ManifestSchema,
    }),
  }),
});

function read(path: string): string {
  return readFileSync(join(ROOT, path), "utf8");
}

function filesAt(patterns: string | ReadonlyArray<string>): ReadonlyArray<string> {
  return globSync(patterns, { cwd: ROOT }).toSorted();
}

function shownByPage(html: string): ReadonlyArray<string> {
  const page = html.replaceAll(/<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script>/gu, "");
  const attributes = [...page.matchAll(SPOKEN)].map(({ groups }) => groups?.["text"] ?? "");
  const described = [...page.matchAll(/<meta\b[^>]*>/gu)].flatMap(([tag]) =>
    DESCRIBES.test(tag) ? [/\bcontent="(?<text>[^"]*)"/u.exec(tag)?.groups?.["text"] ?? ""] : [],
  );

  return [...page.replaceAll(/<[^>]*>/gu, "\n").split("\n"), ...attributes, ...described].flatMap(
    (text) => (/\p{L}/u.test(text) ? [text.trim()] : []),
  );
}

function literalsIn(module: Module): ReadonlyArray<Readonly<{ text: string; line: number }>> {
  return nodesIn(module.program).flatMap((node) => {
    const text = node.type === "Literal" ? valueAt(node, "value") : null;

    return typeof text === "string" ? [{ text, line: lineOf(module, node) }] : [];
  });
}

function copiedTexts(): Array<string> {
  const texts = modules.get(TEXTS);
  const owned = new Set((texts === undefined ? [] : literalsIn(texts)).map(({ text }) => text));
  const inPages = filesAt(PAGES).flatMap((path) =>
    shownByPage(read(path)).map((text) => ({ place: path, text })),
  );
  const inCode = [...modules.values(), moduleAt(CONFIG)].flatMap((module) =>
    literalsIn(module).flatMap(({ text, line }) =>
      module !== texts && PHRASE.test(text) && (owned.has(text) || module.path === CONFIG)
        ? [{ place: `${module.path}:${String(line)}`, text }]
        : [],
    ),
  );

  return [...inPages, ...inCode].map(
    ({ place, text }) =>
      `${place}: this holds the text "${text}", a second copy that stays behind when ${TEXTS} changes. Take it from TEXT, in the page's module, in the manifest or in PAGE_TITLES of ${CONFIG}.`,
  );
}

function classesOf(attributes: string): ReadonlyArray<string> {
  return /\bclass: "(?<names>[^"]+)"/u.exec(attributes)?.groups?.["names"]?.split(" ") ?? [];
}

function hiddenClasses(source: string): ReadonlyArray<string> {
  const marked = [...source.matchAll(/\{[^{}]*\bhidden\b[^{}]*\}/gu)].flatMap(([attributes]) =>
    classesOf(attributes),
  );
  const switched = [...source.matchAll(/\b(?<name>\w+)\.hidden = /gu)].flatMap(({ groups }) => {
    const made = new RegExp(
      String.raw`\b${groups?.["name"] ?? ""} = element\(\s*"\w+",\s*(?<attributes>\{[^{}]*\})`,
      "u",
    ).exec(source);

    return classesOf(made?.groups?.["attributes"] ?? "");
  });

  return [...marked, ...switched];
}

function shownThoughHidden(): Array<string> {
  const rules = filesAt(SHEETS).flatMap((path) =>
    declarationRulesOf(read(path)).flatMap(({ selectors, declarations }) => {
      const display = declarations.findLast(([name]) => name === "display")?.[1];

      return display === undefined
        ? []
        : selectors.map((selector) => ({ path, selector, display }));
    }),
  );
  const hides = (selector: string, display: RegExp): boolean =>
    rules.some((rule) => rule.selector === selector && display.test(rule.display));

  if (hides("[hidden]", /^none !important$/u)) return [];

  const hidden = new Set(filesAt(SOURCES).flatMap((path) => hiddenClasses(read(path))));

  return [...hidden].flatMap((name) =>
    rules
      .filter(({ selector, display }) => selector === `.${name}` && display !== "none")
      .filter(() => !hides(`.${name}[hidden]`, /^none\b/u))
      .map(
        ({ path, display }) =>
          `${path}: .${name} sets display: ${display}, which shows an element that the Extension marks hidden. Add .${name}[hidden] { display: none; }.`,
      ),
  );
}

function listedReasons(part: string): ReadonlySet<string> {
  const listing = existsSync(join(ROOT, LISTING)) ? read(LISTING) : "";
  const from = listing.split(`\n## ${part}\n`)[1]?.split(/\n## /u)[0] ?? "";

  return new Set(
    [...from.matchAll(/^#### (?<name>.+)\n+```text\n(?<reason>(?:(?!```).*\n)*)```$/gmu)].flatMap(
      ({ groups }) => ((groups?.["reason"] ?? "").trim() === "" ? [] : (groups?.["name"] ?? [])),
    ),
  );
}

function unexplained(browser: Browser, manifest: Readonly<Manifest>): Array<string> {
  const data = manifest.browser_specific_settings?.gecko.data_collection_permissions;
  const listed = listedReasons(REASONS[browser]);
  const names = [
    ...manifest.permissions,
    ...manifest.optional_permissions,
    ...(data?.required ?? []),
    ...(data?.optional ?? []),
  ];
  const needed = new Set([
    ...names.map((name) => `\`${name}\``),
    ...manifest.host_permissions.map((pattern) => `Required host permission \`${pattern}\``),
    ...(manifest.optional_host_permissions.length === 0 ? [] : ["Optional host permissions"]),
  ]);

  return [
    ...[...needed].flatMap((heading) =>
      listed.has(heading)
        ? []
        : [
            `${LISTING}: "${REASONS[browser]}" gives no reason for a permission of the ${browser} manifest. Add the heading #### ${heading} with a text block right under it.`,
          ],
    ),
    ...[...listed].flatMap((heading) =>
      needed.has(heading)
        ? []
        : [
            `${LISTING}: "${REASONS[browser]}" gives a reason for ${heading}, which the ${browser} manifest does not ask for. Remove the heading and its text.`,
          ],
    ),
  ];
}

function withoutMinimum(manifest: Readonly<Manifest>): Array<string> {
  const settings = manifest.browser_specific_settings;

  return (["gecko", "gecko_android"] as const).flatMap((target) => {
    const asked = settings?.[target];
    const first = CONSENT_FROM[target];

    return asked === undefined || Number(asked.strict_min_version?.split(".")[0] ?? 0) >= first
      ? []
      : [
          `${CONFIG}: ${target} of the Firefox manifest accepts versions before ${String(first)}, which ignore data_collection_permissions and so install the Extension without asking for consent. Set strict_min_version to ${String(first)}.0 or later.`,
        ];
  });
}

function manifestProblems(browser: Browser, manifest: Readonly<Manifest>): Array<string> {
  return [...unexplained(browser, manifest), ...withoutMinimum(manifest)];
}

const config = ConfigSchema.parse(await import(`../${CONFIG}`));
const problems = [
  ...copiedTexts(),
  ...shownThoughHidden(),
  ...BROWSERS.flatMap((browser) => manifestProblems(browser, config.default.manifest({ browser }))),
];

if (problems.length > 0) {
  process.stderr.write(`${problems.join("\n")}\n`);
  process.exit(1);
}
