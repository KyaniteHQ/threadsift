import { appendFileSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { z } from "zod";

import { errnoCodeOf } from "../src/core/kernel/failure-log.ts";
import { ReleaseError } from "./release-versions.ts";

export const ROOT = resolve(import.meta.dirname, "..");
export const EXTENSION = "extension";
export const WXT_OUTPUT = join(EXTENSION, ".output");

export const BROWSERS = ["chrome", "firefox"] as const;

export type Browser = (typeof BROWSERS)[number];

export type StoreFile = Browser | "sources";

export const STORE_FILES: ReadonlyArray<StoreFile> = ["chrome", "firefox", "sources"];

const PackageSchema = z.object({ name: z.string().min(1), version: z.string().min(1) });

export const ManifestSchema = z.object({ version: z.string().min(1) });

export type Release = Readonly<z.infer<typeof PackageSchema>>;

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function extensionRelease(): Release {
  return PackageSchema.parse(
    JSON.parse(readFileSync(join(ROOT, EXTENSION, "package.json"), "utf8")),
  );
}

export const PUBLIC_KEY_FILE = join(ROOT, EXTENSION, "store-public-key.pem");
const PRIVATE_KEY_PEM = /-----BEGIN [A-Z ]*PRIVATE KEY-----/u;

export function committedPublicKey(): string {
  let pem: string;
  try {
    pem = readFileSync(PUBLIC_KEY_FILE, "utf8");
  } catch (error) {
    if (errnoCodeOf(error) !== "ENOENT") throw error;

    throw new ReleaseError(
      `the public key file ${PUBLIC_KEY_FILE} is missing; commit the public key that the store's Verified CRX uploads form holds`,
    );
  }
  if (PRIVATE_KEY_PEM.test(pem)) {
    throw new ReleaseError(
      `${PUBLIC_KEY_FILE} holds a private key; it must hold the public key only`,
    );
  }
  return pem;
}

export function toRunFile(name: "GITHUB_STEP_SUMMARY" | "GITHUB_OUTPUT", text: string): void {
  const file = process.env[name];
  if (file !== undefined && file !== "") appendFileSync(file, text);
}

export function toRunSummary(text: string): void {
  process.stdout.write(text);
  toRunFile("GITHUB_STEP_SUMMARY", text);
}

export function crxFile({ name, version }: Release): string {
  return join(ROOT, WXT_OUTPUT, `${name}-${version}-chrome.crx`);
}

export function zipName({ name, version }: Release, kind: StoreFile): string {
  return `${name}-${version}-${kind}.zip`;
}

export function storeFile(release: Release, kind: StoreFile): string {
  return join(ROOT, WXT_OUTPUT, zipName(release, kind));
}
