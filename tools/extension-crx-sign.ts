import { createHash, createPrivateKey, createPublicKey, createSign } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

import { errorClassOf } from "../src/core/kernel/failure-log.ts";
import {
  committedPublicKey,
  crxFile,
  extensionRelease,
  messageOf,
  storeFile,
} from "./extension-files.ts";
import type { Release } from "./extension-files.ts";
import { ReleaseError, TAG_PREFIX, parseVersion } from "./release-versions.ts";

const MAGIC = Buffer.from("Cr24");
const CRX_VERSION = 3;
const PREAMBLE_BYTES = 12;
const RSA_PROOF_FIELD = 2;
const SIGNED_DATA_FIELD = 10_000;
const PUBLIC_KEY_FIELD = 1;
const SIGNATURE_FIELD = 2;
const CRX_ID_FIELD = 1;
const CRX_ID_BYTES = 16;
const KEY_BITS = 2048;
const SIGNATURE_CONTEXT = Buffer.from("CRX3 SignedData\0");
const LENGTH_DELIMITED = 2;
const MAIN_REF = "refs/heads/main";

interface Signer {
  readonly publicKey: Uint8Array;
  readonly sign: (data: Uint8Array) => Buffer;
}

function varint(value: number): Buffer {
  const digits: Array<number> = [];
  let rest = value;
  while (rest >= 0x80) {
    digits.push((rest % 0x80) + 0x80);
    rest = Math.floor(rest / 0x80);
  }
  digits.push(rest);
  return Buffer.from(digits);
}

function field(number: number, payload: Uint8Array): Buffer {
  return Buffer.concat([varint(number * 8 + LENGTH_DELIMITED), varint(payload.length), payload]);
}

function lengthOf(data: Uint8Array): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32LE(data.length);
  return length;
}

function signingKey(pem: string): Signer {
  if (pem.trim() === "") {
    throw new ReleaseError("the signing key did not arrive on standard input");
  }
  let key;
  try {
    key = createPrivateKey(pem);
  } catch (error) {
    throw new ReleaseError(
      `standard input does not hold a PEM private key (${errorClassOf(error)})`,
    );
  }
  if (key.asymmetricKeyType !== "rsa" || key.asymmetricKeyDetails?.modulusLength !== KEY_BITS) {
    throw new ReleaseError(`the signing key is not a ${String(KEY_BITS)}-bit RSA key`);
  }
  return {
    publicKey: createPublicKey(key).export({ type: "spki", format: "der" }),
    sign: (data) => createSign("RSA-SHA256").update(data).sign(key),
  };
}

function packCrx(zip: Uint8Array, signer: Readonly<Signer>): Buffer {
  const { publicKey } = signer;
  const signedData = field(
    CRX_ID_FIELD,
    createHash("sha256").update(publicKey).digest().subarray(0, CRX_ID_BYTES),
  );
  const signature = signer.sign(
    Buffer.concat([SIGNATURE_CONTEXT, lengthOf(signedData), signedData, zip]),
  );
  const header = Buffer.concat([
    field(
      RSA_PROOF_FIELD,
      Buffer.concat([field(PUBLIC_KEY_FIELD, publicKey), field(SIGNATURE_FIELD, signature)]),
    ),
    field(SIGNED_DATA_FIELD, signedData),
  ]);
  const preamble = Buffer.alloc(PREAMBLE_BYTES);
  MAGIC.copy(preamble);
  preamble.writeUInt32LE(CRX_VERSION, MAGIC.length);
  preamble.writeUInt32LE(header.length, MAGIC.length + 4);
  return Buffer.concat([preamble, header, zip]);
}

function refuseUnlessReleaseRun(release: Readonly<Release>): void {
  const event = process.env["GITHUB_EVENT_NAME"];
  const ref = process.env["GITHUB_REF"];
  const parsed = parseVersion(release.version);
  const stableTag =
    parsed !== undefined &&
    parsed.rc === undefined &&
    event === "push" &&
    ref === `refs/tags/${TAG_PREFIX}${release.version}`;
  if (!stableTag && !(event === "workflow_dispatch" && ref === MAIN_REF)) {
    throw new ReleaseError(
      `the signing key signs only in the release workflow's run for the pushed stable tag of ${release.version} or its manual run on main, and this run is ${event ?? "no workflow run"} on ${ref ?? "no ref"}`,
    );
  }
}

function main(): void {
  const release = extensionRelease();
  refuseUnlessReleaseRun(release);
  const signer = signingKey(readFileSync(0, "utf8"));
  const publicKeyHash = createHash("sha256").update(signer.publicKey).digest("hex");
  const committed = createPublicKey(committedPublicKey()).export({ type: "spki", format: "der" });
  if (!committed.equals(signer.publicKey)) {
    throw new ReleaseError(
      `the signing key is not the key behind the committed public key: its public key has SHA-256 ${publicKeyHash}; nothing was signed`,
    );
  }
  writeFileSync(crxFile(release), packCrx(readFileSync(storeFile(release, "chrome")), signer));
  process.stdout.write(
    `Signed the Chrome zip of ${release.version} with the key whose public key has SHA-256 ${publicKeyHash}\n`,
  );
}

try {
  main();
} catch (error) {
  process.stderr.write(`${messageOf(error)}\n`);
  process.exitCode = 1;
}
