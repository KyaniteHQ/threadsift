import { once } from "node:events";
import { connect } from "node:net";
import type { LookupFunction } from "node:net";

import { expect, it } from "vitest";

const elsewhere: LookupFunction = (_name, _options, found) => {
  found(null, [{ address: "198.51.100.9", family: 4 }]);
};

it("handles the refusal and passes on its own", async () => {
  const socket = connect({ host: "localhost", port: 80, lookup: elsewhere });
  const attempted: Array<string> = [];

  socket.on("connectionAttempt", (address: string) => {
    attempted.push(address);
  });

  const errors: ReadonlyArray<unknown> = await once(socket, "error");

  expect(String(errors[0])).toContain("asked 198.51.100.9");
  expect(attempted).toEqual([]);
});
