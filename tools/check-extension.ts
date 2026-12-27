import { existsSync, globSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { z } from "zod";

import { declarationRulesOf } from "./check-font-faces-css.ts";
import { BROWSERS, EXTENSION, ROOT } from "./extension-files.ts";
import type { Browser } from "./extension-files.ts";

const CONFIG = `${EXTENSION}/wxt.config.ts`;
const LISTING = `${EXTENSION}/store-listing.md`;
const PAGES = `${EXTENSION}/entrypoints/**/*.html`;
const SOURCES = `${EXTENSION}/{lib,entrypoints}/**/*.ts`;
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

function copiedTexts(): Array<string> {
  return filesAt(PAGES).flatMap((path) => {
    const words = read(path)
      .replaceAll(/<script\b[^>]*>[\s\S]*?<\/script>/gu, "")
      .replaceAll(/<[^>]*>/gu, "\n")
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "");

    return words.map(
      (text) =>
        `${path}: the page holds the text "${text}", a second copy that stays behind when extension/lib/text.ts changes. Take it from TEXT, in the page's module or in PAGE_TITLES of ${CONFIG}.`,
    );
  });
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
  const gecko = manifest.browser_specific_settings?.gecko;

  return gecko !== undefined && gecko.strict_min_version === undefined
    ? [
        `${CONFIG}: the Firefox manifest names no strict_min_version, so a Firefox that ignores one of its keys still installs the Extension. Set the first version that knows every key.`,
      ]
    : [];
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
