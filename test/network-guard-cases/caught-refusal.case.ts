import { it } from "vitest";

it("handles the refusal and passes on its own", async () => {
  await fetch("http://198.51.100.7/").catch(() => null);
});
