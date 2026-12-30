import type { OpenAPIHono } from "@hono/zod-openapi";

import { refreshedOf } from "../../../core/contract/fetch-results.ts";
import { SaveItemRequestSchema } from "../../../core/contract/save-wire.ts";
import { SHARE_PATH, prefillOf, shareAddress } from "../../../core/contract/share-address.ts";
import type { ShareArrival } from "../../../core/contract/share-address.ts";
import { sharedContentOf } from "../../../core/contract/shared-link.ts";
import type { SharedContent } from "../../../core/contract/shared-link.ts";
import { unsavedCodeOf } from "../../../core/contract/waiting-contract.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { access } from "../../../http/access.ts";
import { pasteLink } from "../core/paste.ts";
import { fieldsOf } from "./share-fields.ts";
import { isTrustedShare } from "./share-trust.ts";

async function savedFrom(ports: Ports, link: string): Promise<ShareArrival> {
  const request = SaveItemRequestSchema.safeParse({ url: link });

  if (!request.success) {
    return prefillOf(link, "invalid");
  }

  const saved = await pasteLink(ports, request.data.url);

  switch (saved.kind) {
    case "refused": {
      return prefillOf(link, "private");
    }

    case "unsaved": {
      return prefillOf(link, unsavedCodeOf(saved.state));
    }

    case "overtaken": {
      return prefillOf(link, null);
    }

    case "restoring": {
      return prefillOf(link, "restoring");
    }

    case "saved": {
      return {
        kind: "saved",
        id: saved.item.id,
        refreshed: refreshedOf(!saved.created, saved.item.fetch),
      };
    }

    default: {
      return saved satisfies never;
    }
  }
}

function arrivalFor(
  ports: Ports,
  content: Readonly<SharedContent>,
  trusted: boolean,
): Promise<ShareArrival> | ShareArrival {
  switch (content.kind) {
    case "link": {
      return trusted ? savedFrom(ports, content.url) : prefillOf(content.url, null);
    }

    case "text": {
      return prefillOf(content.text, "invalid");
    }

    case "empty": {
      return prefillOf("", "empty");
    }

    default:
      return content satisfies never;
  }
}

export function registerShareRoutes(app: OpenAPIHono, ports: Ports): void {
  app.on(["GET", "POST"], SHARE_PATH, access("self", { cache: "no-store" }), async (c) => {
    const fields = await fieldsOf(c);

    const arrival =
      fields === null
        ? prefillOf("", "invalid")
        : await arrivalFor(ports, sharedContentOf(fields), await isTrustedShare(c, ports));

    return c.redirect(shareAddress(arrival), 303);
  });
}
