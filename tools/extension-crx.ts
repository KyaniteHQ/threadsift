import {
  createHash,
  createPrivateKey,
  createPublicKey,
  createSign,
  createVerify,
  type KeyObject,
} from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  CRX_OUTPUT,
  PUBLIC_KEY_FILE,
  type Release,
  crxName,
  storeFile,
} from "./extension-files.ts";
import { ReleaseError } from "./release-versions.ts";

const CRX_KEY_NAME = "CHROME_CRX_SIGNING_KEY";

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

interface Field {
  readonly number: number;
  readonly payload: Uint8Array;
}

interface ParsedCrx {
  readonly publicKey: Uint8Array;
  readonly zip: Uint8Array;
}

function asBuffer(data: Uint8Array): Buffer {
  return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
}

function varint(value: number): Buffer {
  const digits: number[] = [];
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

function readVarint(data: Uint8Array, from: number) {
  let value = 0;
  let scale = 1;
  for (let at = from; at < data.length; at += 1) {
    const byte = asBuffer(data).readUInt8(at);
    value += (byte % 0x80) * scale;
    if (byte < 0x80) return { value, next: at + 1 };
    scale *= 0x80;
  }
  throw new ReleaseError("the CRX header ends inside a number");
}

function fieldsOf(data: Uint8Array): readonly Field[] {
  const buffer = asBuffer(data);
  const found: Field[] = [];
  let at = 0;
  while (at < buffer.length) {
    const tag = readVarint(buffer, at);
    if (tag.value % 8 !== LENGTH_DELIMITED) {
      throw new ReleaseError("the CRX header holds a field that is not length-delimited");
    }
    const length = readVarint(buffer, tag.next);
    const end = length.next + length.value;
    if (end > buffer.length) throw new ReleaseError("the CRX header ends inside a field");
    found.push({ number: Math.floor(tag.value / 8), payload: buffer.subarray(length.next, end) });
    at = end;
  }
  return found;
}

function only(fields: readonly Field[], number: number, what: string): Uint8Array {
  const matching = fields.filter((candidate) => candidate.number === number);
  const [first] = matching;
  if (first === undefined || matching.length !== 1) {
    throw new ReleaseError(`the CRX header holds ${String(matching.length)} ${what}, not 1`);
  }
  return first.payload;
}

function lengthOf(data: Uint8Array): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32LE(data.length);
  return length;
}

function signedPayload(signedData: Uint8Array, zip: Uint8Array): Buffer {
  return Buffer.concat([SIGNATURE_CONTEXT, lengthOf(signedData), signedData, zip]);
}

interface Signer {
  readonly publicKey: Uint8Array;
  readonly sign: (data: Uint8Array) => Buffer;
}

function publicKeySha256(publicKey: Uint8Array): string {
  return createHash("sha256").update(publicKey).digest("hex");
}

function signingKey(pem: string | undefined): Signer {
  if (pem === undefined || pem.trim() === "") {
    throw new ReleaseError(
      `the extension-stores environment does not give ${CRX_KEY_NAME}, the PEM private key that signs the Chrome CRX`,
    );
  }
  let key: KeyObject;
  try {
    key = createPrivateKey(pem);
  } catch {
    throw new ReleaseError(`${CRX_KEY_NAME} is not a PEM private key`);
  }
  if (key.asymmetricKeyType !== "rsa" || key.asymmetricKeyDetails?.modulusLength !== KEY_BITS) {
    throw new ReleaseError(`${CRX_KEY_NAME} is not a ${String(KEY_BITS)}-bit RSA key`);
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
  const signature = signer.sign(signedPayload(signedData, zip));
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

function readCrx(file: Uint8Array): ParsedCrx {
  const crx = asBuffer(file);
  if (!crx.subarray(0, MAGIC.length).equals(MAGIC) || crx.length < PREAMBLE_BYTES) {
    throw new ReleaseError("the file is not a CRX: it does not start with Cr24");
  }
  const version = crx.readUInt32LE(MAGIC.length);
  if (version !== CRX_VERSION) {
    throw new ReleaseError(`the CRX is version ${String(version)}, not ${String(CRX_VERSION)}`);
  }
  const headerEnd = PREAMBLE_BYTES + crx.readUInt32LE(MAGIC.length + 4);
  if (headerEnd > crx.length) throw new ReleaseError("the CRX ends inside its header");
  const header = fieldsOf(crx.subarray(PREAMBLE_BYTES, headerEnd));
  const proof = fieldsOf(only(header, RSA_PROOF_FIELD, "RSA key proofs"));
  const publicKey = only(proof, PUBLIC_KEY_FIELD, "public keys in its proof");
  const signature = only(proof, SIGNATURE_FIELD, "signatures in its proof");
  const signedData = only(header, SIGNED_DATA_FIELD, "signed header data blocks");
  const id = only(fieldsOf(signedData), CRX_ID_FIELD, "ids in its signed header data");
  const zip = crx.subarray(headerEnd);
  const expectedId = createHash("sha256").update(publicKey).digest().subarray(0, CRX_ID_BYTES);
  if (!asBuffer(id).equals(expectedId)) {
    throw new ReleaseError("the CRX id is not the first 16 bytes of the SHA-256 of its public key");
  }
  const verified = createVerify("RSA-SHA256")
    .update(signedPayload(signedData, zip))
    .verify(createPublicKey({ key: publicKey, format: "der", type: "spki" }), signature);
  if (!verified) throw new ReleaseError("the CRX signature does not verify against its public key");
  return { publicKey, zip };
}

function committedPublicKey(): Buffer {
  let pem: string;
  try {
    pem = readFileSync(PUBLIC_KEY_FILE, "utf8");
  } catch {
    throw new ReleaseError(
      `the public key file ${PUBLIC_KEY_FILE} is missing; commit the public key that the store's Verified CRX uploads form holds`,
    );
  }
  return createPublicKey(pem).export({ type: "spki", format: "der" });
}

function announce(text: string): void {
  process.stdout.write(text);
  const summary = process.env["GITHUB_STEP_SUMMARY"];
  if (summary !== undefined && summary !== "") appendFileSync(summary, text);
}

export function signChromeZip(release: Readonly<Release>): string {
  const signer = signingKey(process.env[CRX_KEY_NAME]);
  const hash = publicKeySha256(signer.publicKey);
  if (!committedPublicKey().equals(signer.publicKey)) {
    throw new ReleaseError(
      `${CRX_KEY_NAME} is not the key behind ${PUBLIC_KEY_FILE}: its public key has SHA-256 ${hash}; nothing was uploaded`,
    );
  }
  const crx = packCrx(readFileSync(storeFile(release, "chrome")), signer);
  if (!asBuffer(readCrx(crx).publicKey).equals(signer.publicKey)) {
    throw new ReleaseError("the packed CRX does not read back with the signing key's public key");
  }
  mkdirSync(CRX_OUTPUT, { recursive: true });
  const file = join(CRX_OUTPUT, crxName(release));
  const publicKeyFile = join(CRX_OUTPUT, "store-public-key.pem");
  writeFileSync(file, crx);
  const pem = createPublicKey({ key: signer.publicKey, format: "der", type: "spki" }).export({
    type: "spki",
    format: "pem",
  });
  writeFileSync(publicKeyFile, pem);
  announce(
    `Signed ${crxName(release)} (${String(crx.length)} bytes) with the key whose public key has SHA-256 ${hash}; the signature verifies against it.\n\n${pem}\n`,
  );
  return file;
}
