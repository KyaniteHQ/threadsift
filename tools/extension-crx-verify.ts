import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { PUBLIC_KEY_FILE, committedPublicKey, crxFile, storeFile } from "./extension-files.ts";
import type { Release } from "./extension-files.ts";
import { ReleaseError } from "./release-versions.ts";

const OPENSSL_DEADLINE_MS = 30_000;

interface Entry {
  readonly id: number;
  readonly payload: Uint8Array;
}

function parseMessage(bytes: Uint8Array): ReadonlyArray<Entry> {
  const wire = Buffer.from(bytes);
  const entries: Array<Entry> = [];
  let at = 0;
  const number = (): number => {
    let value = 0;
    for (let shift = 0; ; shift += 7) {
      const byte = wire.readUInt8(at);
      at += 1;
      value += (byte & 0x7f) * 2 ** shift;
      if (byte < 0x80) return value;
    }
  };
  while (at < wire.length) {
    const tag = number();
    if (tag % 8 !== 2) throw new ReleaseError(`the CRX header holds wire type ${String(tag % 8)}`);
    const size = number();
    const payload = wire.subarray(at, at + size);
    if (payload.length !== size) throw new ReleaseError("the CRX header ends inside a field");
    at += size;
    entries.push({ id: Math.floor(tag / 8), payload });
  }
  return entries;
}

function single(message: ReadonlyArray<Entry>, id: number, what: string): Uint8Array {
  const found = message.filter((entry) => entry.id === id);
  const [first] = found;
  if (first === undefined || found.length !== 1) {
    throw new ReleaseError(`the CRX header holds ${String(found.length)} ${what}, not 1`);
  }
  return first.payload;
}

function openssl(args: ReadonlyArray<string>, input?: Uint8Array): Buffer {
  const run = spawnSync("openssl", args, {
    input,
    timeout: OPENSSL_DEADLINE_MS,
    maxBuffer: 16 * 1024 ** 2,
  });
  if (run.status !== 0) {
    throw new ReleaseError(
      `openssl ${args.slice(0, 2).join(" ")} ${run.error?.message ?? `exited ${String(run.status)}: ${run.stderr.toString().trim()}`}`,
    );
  }
  return run.stdout;
}

function sha256(data: Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

export function verifyCrx(release: Readonly<Release>): void {
  const crx = readFileSync(crxFile(release));
  const zip = readFileSync(storeFile(release, "chrome"));
  committedPublicKey();
  const committed = openssl(["pkey", "-pubin", "-in", PUBLIC_KEY_FILE, "-outform", "DER"]);
  if (!crx.subarray(0, 4).equals(Buffer.from("Cr24")) || crx.readUInt32LE(4) !== 3) {
    throw new ReleaseError("the file is not a CRX3");
  }
  const headerEnd = 12 + crx.readUInt32LE(8);
  const header = parseMessage(crx.subarray(12, headerEnd));
  const proof = parseMessage(single(header, 2, "RSA key proofs"));
  const publicKey = single(proof, 1, "public keys in its proof");
  const signedData = single(header, 10_000, "signed header data blocks");
  const crxId = single(parseMessage(signedData), 1, "ids in its signed header data");
  if (!committed.equals(publicKey)) {
    throw new ReleaseError(
      `the CRX is signed with a key that is not the committed public key; its SHA-256 is ${sha256(publicKey)}`,
    );
  }
  if (!createHash("sha256").update(publicKey).digest().subarray(0, 16).equals(crxId)) {
    throw new ReleaseError("the CRX id is not the first 16 bytes of the SHA-256 of its public key");
  }
  if (!zip.equals(crx.subarray(headerEnd))) {
    throw new ReleaseError("the CRX holds other bytes than the Chrome zip");
  }
  const size = Buffer.alloc(4);
  size.writeUInt32LE(signedData.length);
  const signed = Buffer.concat([Buffer.from("CRX3 SignedData\0"), size, signedData, zip]);
  const work = mkdtempSync(join(tmpdir(), "threadsift-crx-verify-"));
  try {
    writeFileSync(join(work, "signature"), single(proof, 2, "signatures in its proof"));
    openssl(
      ["dgst", "-sha256", "-verify", PUBLIC_KEY_FILE, "-signature", join(work, "signature")],
      signed,
    );
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  const text = `Verified the signed Chrome package of ${release.version}: CRX SHA-256 ${sha256(crx)}, public key SHA-256 ${sha256(committed)}, signature checked by openssl against the committed public key, payload identical to the Chrome zip.\n`;
  process.stdout.write(text);
  const summary = process.env["GITHUB_STEP_SUMMARY"];
  if (summary !== undefined && summary !== "") appendFileSync(summary, `${text}\n`);
}
