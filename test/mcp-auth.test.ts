import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { SavedItemResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { Instance } from "./instance.ts";
import type { Json } from "./instance.ts";
import { bearer, connectBoth, createAgentToken, mcpRequest } from "./mcp-client.ts";
import type { AgentToken, Agents } from "./mcp-client.ts";

describe("/mcp admits only a valid agent token sent in the Authorization header, and checks it on every request", () => {
  let instance: Instance;
  let token: AgentToken;
  let ownerKey: string;

  const status = async (headers: Readonly<Record<string, string>>, url?: string) =>
    (await mcpRequest(instance, url === undefined ? { headers } : { headers, url })).status;

  const cookie = () => ({ cookie: instance.ownerCookie });

  beforeAll(async () => {
    instance = await Instance.start({ fresh: true });
    ownerKey = await instance.setUp();
    token = await createAgentToken(instance, "mcp access");
  });

  afterAll(() => instance.close());

  it("answers 401 to an unknown token or the owner key, even with the owner's cookie", async () => {
    const unknown = { authorization: "Bearer tsa_unknownunknownunknownunknownunknown" };

    assert.equal(await status(unknown), 401);
    assert.equal(await status({ ...unknown, ...cookie() }), 401);
    const ownerBearer = { authorization: `Bearer ${ownerKey}` };
    assert.equal(await status(ownerBearer), 401);
    assert.equal(await status({ ...ownerBearer, ...cookie() }), 401);
  });

  it("refuses a token the owner revoked on the next request of a client that is already connected", async () => {
    const revocable = await createAgentToken(instance, "revoked while connected");
    const agents = await connectBoth(instance, revocable);
    const clients = [agents.legacy, agents.modern];

    await Promise.all(
      clients.map(async (client) => {
        assert.notEqual((await client.listTools()).tools.length, 0);
      }),
    );

    assert.equal(
      (await instance.send("DELETE", `/api/tokens/${String(revocable.id)}`)).status,
      204,
    );

    await Promise.all(
      clients.flatMap((client) => [
        assert.rejects(client.listTools(), /Unknown or revoked agent token/u),
        assert.rejects(
          client.callTool({ name: "search", arguments: {} }),
          /Unknown or revoked agent token/u,
        ),
      ]),
    );

    assert.equal(await status({ ...bearer(revocable), ...cookie() }), 401);
    assert.equal(await status(bearer(token)), 200);
  });
});

describe("an agent token calls an /mcp tool only with the scope the tool needs", () => {
  let instance: Instance;
  let itemId: number;
  const connected: Array<Agents> = [];

  const connect = async (scopes: ReadonlyArray<string>) => {
    const agents = await connectBoth(
      instance,
      await createAgentToken(instance, "mcp scopes", scopes),
    );

    connected.push(agents);

    return [agents.legacy, agents.modern];
  };

  const call = (
    clients: Awaited<ReturnType<typeof connect>>,
    name: string,
    args: Readonly<Record<string, Json>>,
  ) => clients.map((client) => client.callTool({ name, arguments: args }));

  const answered = async (answers: ReturnType<typeof call>) =>
    (await Promise.all(answers)).map(({ isError }) => isError === true);

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
    itemId = (
      await instance.read("POST", "/api/items", SavedItemResponseSchema, {
        url: "https://x.com/someone/status/6000000001",
      })
    ).item.id;
  });

  afterAll(async () => {
    await Promise.all(connected.flatMap(({ legacy, modern }) => [legacy.close(), modern.close()]));
    await instance.close();
  });

  it("lets a token with read search and read, and refuses its add without saving the link", async () => {
    const clients = await connect(["read"]);
    const itemsBefore = await instance.itemTotal();
    const link = { url: "https://x.com/someone/status/6000000002" };

    assert.deepEqual(await answered(call(clients, "search", {})), [false, false]);
    assert.deepEqual(await answered(call(clients, "read", { id: itemId })), [false, false]);
    await Promise.all(
      call(clients, "add", link).map((each) => assert.rejects(each, /required "add"/u)),
    );
    assert.equal(await instance.itemTotal(), itemsBefore);
  });

  it("lets a token with add alone add a link, and refuses its search and read", async () => {
    const clients = await connect(["add"]);

    assert.deepEqual(
      await answered(call(clients, "add", { url: "https://x.com/someone/status/6000000003" })),
      [false, false],
    );
    await Promise.all(
      [call(clients, "search", {}), call(clients, "read", { id: itemId })]
        .flat()
        .map((each) => assert.rejects(each, /required "read"/u)),
    );
  });
});
