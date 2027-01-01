import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";

const USER_PRESENT = 0x01;
const USER_VERIFIED = 0x04;
const HAS_KEY = 0x40;

interface Asked {
  readonly challenge: string;
  readonly origin: string;
  readonly host: string;
  readonly present?: boolean;
  readonly verified?: boolean;
  readonly userHandle?: string;
  readonly counter?: number;
}

const encoded = (bytes: Uint8Array | string) => Buffer.from(bytes).toString("base64url");

const clientData = (type: string, { challenge, origin }: Asked) =>
  Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));

function authenticatorData(
  { host, present = true, verified = true, counter = 0 }: Asked,
  attested?: Buffer,
) {
  const flags =
    (present ? USER_PRESENT : 0) |
    (verified ? USER_VERIFIED : 0) |
    (attested === undefined ? 0 : HAS_KEY);
  const count = Buffer.alloc(4);
  count.writeUInt32BE(counter);

  return Buffer.concat([
    createHash("sha256").update(host).digest(),
    Buffer.from([flags]),
    count,
    attested ?? Buffer.alloc(0),
  ]);
}

export function passkeyDevice() {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const { x = "", y = "" } = publicKey.export({ format: "jwk" });
  const rawId = randomBytes(16);
  const id = encoded(rawId);
  const fields = { id, rawId: id, type: "public-key", clientExtensionResults: {} } as const;
  const coseKey = Buffer.concat([
    Buffer.from("a5010203262001215820", "hex"),
    Buffer.from(x, "base64url"),
    Buffer.from("225820", "hex"),
    Buffer.from(y, "base64url"),
  ]);

  return {
    id,
    created: (asked: Asked) => {
      const attested = Buffer.concat([
        Buffer.alloc(16),
        Buffer.from([0, rawId.length]),
        rawId,
        coseKey,
      ]);
      const data = authenticatorData(asked, attested);
      const attestationObject = Buffer.concat([
        Buffer.from("a363666d74646e6f6e656761747453746d74a068617574684461746158", "hex"),
        Buffer.from([data.length]),
        data,
      ]);

      return {
        ...fields,
        response: {
          clientDataJSON: encoded(clientData("webauthn.create", asked)),
          attestationObject: encoded(attestationObject),
          transports: ["internal"],
        },
      };
    },
    signed: (asked: Asked) => {
      const client = clientData("webauthn.get", asked);
      const data = authenticatorData(asked);
      const signature = sign(
        "sha256",
        Buffer.concat([data, createHash("sha256").update(client).digest()]),
        privateKey,
      );

      return {
        ...fields,
        response: {
          clientDataJSON: encoded(client),
          authenticatorData: encoded(data),
          signature: encoded(signature),
          ...(asked.userHandle === undefined ? null : { userHandle: asked.userHandle }),
        },
      };
    },
  };
}
