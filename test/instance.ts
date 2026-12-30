import { join } from "node:path";

import type { z } from "zod";

import { tick } from "../src/core/compose/tick.ts";
import { OwnerKeyResponseSchema } from "../src/core/contract/access-wire.ts";
import {
  ItemDetailResponseSchema,
  ItemListResponseSchema,
  ItemResponseSchema,
} from "../src/core/contract/item-route-wire.ts";
import type { Database } from "../src/core/kernel/database.ts";
import type { Network } from "../src/core/kernel/network.ts";
import { createApp } from "../src/http/app.ts";
import { nodeEnvironment } from "../src/targets/node/environment.ts";
import { startNode } from "../src/targets/node/ports.ts";
import { writeFakeClaude } from "../tools/sample-instance/fake-claude.ts";
import { checkAnswers } from "./declared-answers.ts";
import {
  databaseOf,
  instanceDatabase,
  snapshotDatabase,
  untilStoredFilesClosed,
} from "./instance-database.ts";
import { libraryHeader, ownerSessionCookie, sessionPair } from "./instance-session.ts";
import { until } from "./library-fixtures.ts";

export const SETUP_CODE = "s".repeat(32);

type Ports = Parameters<typeof createApp>[0];

interface StartOptions {
  readonly fresh?: boolean;
  readonly snapshot?: Uint8Array;
  readonly demo?: boolean;
  readonly publicOrigin?: string | undefined;
  readonly fetchers?: string | undefined;
  readonly secretKey?: string | undefined;
  readonly resetCode?: string | undefined;
  readonly resetCodeInLog?: boolean;
  readonly xApiOrigin?: string;
  readonly variables?: Readonly<Record<string, string>>;
  readonly wrapDatabase?: (db: Database) => Database;
  readonly network?: Network;
  readonly fakeAiAddress?: string;
}

const UNSENT_X_API_ORIGIN = "http://127.0.0.1:9";
const UNSENT_BOT_RELEASE_ORIGIN = "https://bot-release.invalid";

interface OwnerTemplate {
  readonly snapshot: Uint8Array;
  readonly key: string;
}

let ownerTemplate: Promise<OwnerTemplate> | undefined;

function templateDatabase(): Promise<OwnerTemplate> {
  ownerTemplate ??= buildOwnerTemplate().catch((cause: unknown) => {
    ownerTemplate = undefined;
    throw cause;
  });

  return ownerTemplate;
}

export const ORIGIN = "http://localhost";
export const SECRET_KEY = "0".repeat(64);

export type Json =
  | string
  | number
  | boolean
  | null
  | ReadonlyArray<Json>
  | { readonly [key: string]: Json };

export interface Answer {
  readonly status: number;
  readonly body: string;
}

function requestOf(method: string, headers: Headers, body: Json): RequestInit {
  if (body === null) return { method, headers };

  headers.set("content-type", "application/json");

  return { method, headers, body: JSON.stringify(body) };
}

export class Instance {
  private cookie: string | null = null;
  private needsOwnerSession: boolean;
  readonly app: ReturnType<typeof createApp>;
  private readonly shutdown: () => Promise<void>;

  readonly databaseFile: string;
  readonly database: ReturnType<typeof databaseOf>;
  readonly expectFault: () => void;
  private readonly ports: Ports;

  private constructor(
    app: ReturnType<typeof createApp>,
    ports: Ports,
    file: string,
    needsOwnerSession: boolean,
    shutdown: () => Promise<void>,
    expectFault: () => void,
  ) {
    this.app = app;
    this.ports = ports;
    this.databaseFile = file;
    this.database = databaseOf(file);
    this.needsOwnerSession = needsOwnerSession;
    this.shutdown = shutdown;
    this.expectFault = expectFault;
  }

  static async start({
    fresh = false,
    snapshot,
    demo,
    publicOrigin,
    fetchers,
    secretKey,
    resetCode,
    resetCodeInLog,
    xApiOrigin = UNSENT_X_API_ORIGIN,
    variables = {},
    wrapDatabase = (db) => db,
    network,
    fakeAiAddress,
  }: StartOptions = {}): Promise<Instance> {
    const owned = fresh || snapshot !== undefined ? undefined : await templateDatabase();
    await using cleanup = new AsyncDisposableStack();
    const database = cleanup.use(instanceDatabase(snapshot ?? owned?.snapshot));

    const programs = join(database.dataDir, "programs");

    if (fakeAiAddress !== undefined) writeFakeClaude(programs, fakeAiAddress);

    const environment = nodeEnvironment({
      DATA_DIR: database.dataDir,
      PATH: programs,
      THREADSIFT_DEMO_MODE: demo === true ? "true" : undefined,
      SETUP_CODE,
      OWNER_RESET_CODE: resetCode,
      THREADSIFT_RESET_CODE_IN_LOG: resetCodeInLog === true ? "true" : undefined,
      THREADSIFT_SECRET_KEY: secretKey,
      THREADSIFT_PUBLIC_ORIGIN: publicOrigin,
      THREADSIFT_FETCHERS: fetchers,
      THREADSIFT_X_API_ORIGIN: xApiOrigin,
      THREADSIFT_BOT_RELEASE_ORIGIN: UNSENT_BOT_RELEASE_ORIGIN,
      ...variables,
    });

    const node = await startNode(
      { db: wrapDatabase(database.db), jobsDb: wrapDatabase(database.jobsDb) },
      environment,
    );
    cleanup.defer(() => node.stop());
    const app = createApp(
      network === undefined ? node.ports : { ...node.ports, network },
      node.logRecovery,
    );
    const expectFault = checkAnswers(app, demo === true);
    const resources = cleanup.move();
    const signedUp = !fresh;
    const shutdown = () => resources.disposeAsync();
    return new Instance(app, node.ports, database.file, signedUp, shutdown, expectFault);
  }

  fetch(input: Request | string, init?: RequestInit): Promise<Response> {
    return Promise.resolve(this.app.request(input, init));
  }

  get ownerCookie(): string {
    if (this.cookie === null) throw new Error("The Instance holds no session");

    return this.cookie;
  }

  private ownerHeaders(extra: HeadersInit = {}, method = "GET"): Headers {
    const headers = new Headers({
      origin: ORIGIN,
      ...libraryHeader(method, () => this.database.libraryName()),
    });

    for (const [name, value] of new Headers(extra)) headers.set(name, value);

    if (this.cookie !== null) headers.set("cookie", this.cookie);

    return headers;
  }

  request(path: string, init: RequestInit = {}): Promise<Response> {
    return this.fetch(path, { ...init, headers: this.ownerHeaders(init.headers, init.method) });
  }

  async headThenGet(path: string) {
    const head = await this.request(path, { method: "HEAD" });
    const get = await this.request(path);
    const bytes = new Uint8Array(await get.arrayBuffer());

    await untilStoredFilesClosed(this.databaseFile);

    return { head, get, bytes };
  }

  get core(): Ports {
    return this.ports;
  }

  tick(): Promise<void> {
    return tick(this.ports);
  }

  close(): Promise<void> {
    return this.shutdown();
  }

  async send(
    method: string,
    path: string,
    body: Json = null,
    extraHeaders: Readonly<Record<string, string>> = {},
  ): Promise<Answer> {
    const response = await this.app.request(
      path,
      requestOf(method, this.ownerHeaders(extraHeaders, method), body),
    );

    const session = sessionPair(response);

    if (session !== undefined) this.cookie = session;

    return { status: response.status, body: await response.text() };
  }

  async sendWithToken(
    token: string,
    method: string,
    path: string,
    body: Json = null,
  ): Promise<Answer> {
    const headers = new Headers({ origin: ORIGIN, authorization: `Bearer ${token}` });

    const response = await this.app.request(path, requestOf(method, headers, body));

    return { status: response.status, body: await response.text() };
  }

  async read<Schema extends z.ZodType>(
    method: string,
    path: string,
    schema: Schema,
    body: Json = null,
  ): Promise<z.infer<Schema>> {
    const answer = await this.send(method, path, body);

    if (answer.status < 200 || answer.status > 299) {
      throw new Error(`${method} ${path} answered ${String(answer.status)}: ${answer.body}`);
    }

    return schema.parse(JSON.parse(answer.body));
  }

  async setUp(): Promise<string> {
    if (this.needsOwnerSession) {
      this.cookie = await ownerSessionCookie(this.ports);
      this.needsOwnerSession = false;
      return (await templateDatabase()).key;
    }

    const { ownerKey } = await this.read("POST", "/api/setup", OwnerKeyResponseSchema, {
      code: SETUP_CODE,
    });
    const activated = await this.send("POST", "/api/owner-key/activate", { key: ownerKey });
    if (activated.status !== 204) {
      throw new Error(`Activation answered ${String(activated.status)}`);
    }
    return ownerKey;
  }

  async settledItem(id: number, deadlineMs?: number) {
    const { item } = await until(
      `Item ${String(id)} has finished processing`,
      () => this.read("GET", `/api/items/${String(id)}/status`, ItemResponseSchema),
      ({ item: current }) => current.status !== "processing",
      deadlineMs,
    );

    return item;
  }

  async itemTotal(): Promise<number> {
    return (await this.read("GET", "/api/v1/items", ItemListResponseSchema)).counts.total;
  }

  async detail(id: number) {
    const { item } = await this.read(
      "GET",
      `/api/v1/items/${String(id)}`,
      ItemDetailResponseSchema,
    );

    return item;
  }
}

export async function preparedInstance(
  options: Readonly<StartOptions>,
  prepare: (instance: Instance) => Promise<void>,
): Promise<Instance> {
  await using cleanup = new AsyncDisposableStack();
  const instance = await Instance.start(options);
  cleanup.defer(() => instance.close());
  await prepare(instance);
  cleanup.move();

  return instance;
}

export function signedInInstance(): Promise<Instance> {
  return preparedInstance({ secretKey: SECRET_KEY }, async (instance) => {
    await instance.setUp();
  });
}

async function buildOwnerTemplate(): Promise<OwnerTemplate> {
  await using cleanup = new AsyncDisposableStack();
  const seed = await Instance.start({ fresh: true });
  cleanup.defer(() => seed.close());
  const key = await seed.setUp();

  if ((await seed.send("POST", "/api/logout")).status !== 204) {
    throw new Error("Owner setup did not produce a signed-in owner");
  }

  return { snapshot: await snapshotDatabase(seed.databaseFile), key };
}
