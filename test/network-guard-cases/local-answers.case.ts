import { expect, it } from "vitest";

import { listening } from "../loopback-server.ts";

it("reaches a server of this machine", async () => {
  const server = await listening(() => new Response("here"));

  try {
    const answer = await fetch(server.url);

    expect(answer.status).toBe(200);
    expect(await answer.text()).toBe("here");
  } finally {
    await server.stop();
  }
});

it("finds no host behind a reserved name", async () => {
  await expect(fetch("http://nobody.test/")).rejects.toMatchObject({
    cause: { code: "ENOTFOUND" },
  });
});
