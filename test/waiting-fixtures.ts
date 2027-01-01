import { vi } from "vitest";
import type { TestContext } from "vitest";

import { WaitingLinksSchema } from "../src/core/contract/waiting-contract.ts";
import { sweepWaitingLinks } from "../src/features/paste/core/waiting-sweep.ts";
import { atClock } from "./clock-fixtures.ts";
import { Instance } from "./instance.ts";
import { outsideServer } from "./outside-server.ts";

type Site = (url: string) => Promise<Response> | Response;

export const page = () => new Response("The words of a page.");

export const answers = (status: number) => new Response(null, { status });

export const leadsTo = (location: string) =>
  new Response(null, { status: 302, headers: { location } });

export async function instanceBefore(t: TestContext, hosts: ReadonlyArray<string>, site: Site) {
  const outside = await outsideServer(site, hosts);
  const instance = await Instance.start();

  t.onTestFinished(async () => {
    vi.restoreAllMocks();
    await instance.close();
    await outside.stop();
  });
  await instance.setUp();

  vi.spyOn(instance.core.network, "get").mockImplementation(outside.network.get);

  const asked = () => outside.asked.map(({ url }) => url);

  return { instance, asked };
}

export const save = (instance: Instance, url: string, replaces?: string) =>
  instance.send("POST", "/api/v1/items", replaces === undefined ? { url } : { url, replaces });

export const waitingLinks = async (instance: Instance) =>
  (await instance.read("GET", "/api/waiting-links", WaitingLinksSchema)).links;

export const removed = async (instance: Instance, url: string) => {
  const link = (await waitingLinks(instance)).find((each) => each.url === url);

  return instance.send("DELETE", "/api/waiting-links", { url, claim: link?.claim ?? null });
};

export const sweepAt = (instance: Instance, now: number) =>
  atClock(
    () => now,
    () => sweepWaitingLinks(instance.core, now),
  );
