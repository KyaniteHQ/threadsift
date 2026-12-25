import { AiRedirected } from "../../../core/contract/ai-url.ts";
import type { Fetch } from "../../../core/kernel/network.ts";

export function aiTransport(request: Fetch): Fetch {
  return async (input, init) => {
    const outgoing = new Request(input, init);

    const response = await request(outgoing, { redirect: "manual" });

    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel();
      throw new AiRedirected();
    }

    return response;
  };
}
