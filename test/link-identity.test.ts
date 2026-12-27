import assert from "node:assert/strict";

import { it } from "vitest";

import type { Kind } from "../src/core/contract/item-contract.ts";
import { parseLink } from "../src/core/contract/links.ts";

const PAGE = "https://example.com/guide?page=2";

const REPOSITORY = "https://github.com/owner/mirror";

const WRITTEN: Readonly<Record<Kind, ReadonlyArray<string>>> = {
  "reddit-post": [
    "https://www.reddit.com/r/homelab/comments/1abc2d/a_quiet_rack/",
    "https://old.reddit.com/r/homelab/comments/1abc2d",
    "https://reddit.com/user/ada/comments/1ABC2D/a_quiet_rack/",
    "https://www.reddit.com/comments/1abc2d/",
  ],
  "reddit-comment": [
    "https://www.reddit.com/r/homelab/comments/1abc2d/a_quiet_rack/kx7z9/",
    "https://new.reddit.com/r/homelab/comments/1abc2d/another_slug/KX7Z9?context=3",
  ],
  "x-post": [
    "https://x.com/ada/status/1234567890123456789",
    "https://twitter.com/Ada/status/1234567890123456789/photo/1",
    "https://x.com/i/web/status/01234567890123456789",
    "https://mobile.twitter.com/someone/status/1234567890123456789",
  ],
  "github-repo": [
    REPOSITORY,
    REPOSITORY + "/",
    REPOSITORY + ".git",
    "https://github.com/Owner/Mirror.GIT",
    REPOSITORY + "?tab=readme-ov-file",
  ],
  article: [],
  link: [PAGE, PAGE + "&UTM_SOURCE=letter&FBCLID=1"],
};

const HOST_FORMS: ReadonlyArray<(host: string) => string> = [
  (host) => host,
  (host) => host.toUpperCase(),
  (host) => host + ".",
  (host) => (host.split(".").length === 2 ? "www." + host : host),
  (host) => (host.startsWith("www.") ? "www." + host : host),
];

const ADDRESS_FORMS: ReadonlyArray<(address: string) => string> = [
  (address) => address,
  (address) => address + "#part",
  (address) => address.replace("https://", "https://owner:secret@"),
  (address) => address + (address.includes("?") ? "&" : "?") + "utm_source=letter",
];

function spellingsOf(address: string): ReadonlyArray<string> {
  const { hostname } = new URL(address);

  return HOST_FORMS.flatMap((hostForm) =>
    ADDRESS_FORMS.map((form) => form(address.replace(hostname, hostForm(hostname)))),
  );
}

const OPEN_ENDED = [
  "https://www.www.example.com/a",
  REPOSITORY + ".git.git",
  "https://x.com../ada",
];

it("gives every way to write the address of one thing one saved address, for every kind of link", () => {
  const faults: Array<string> = [];

  for (const [kind, addresses] of Object.entries(WRITTEN)) {
    const saved = addresses.slice(0, 1).map((address) => parseLink(address))[0];

    if (saved === undefined) continue;
    if (saved.kind !== kind) faults.push(addresses[0] + " is a " + saved.kind + ", not a " + kind);

    for (const written of addresses.flatMap((address) => spellingsOf(address))) {
      const { normalizedUrl } = parseLink(written);

      if (normalizedUrl !== saved.normalizedUrl) {
        faults.push(written + " is saved as " + normalizedUrl + ", not as " + saved.normalizedUrl);
      }
    }
  }

  assert.deepEqual(faults, []);
});

it("reads a saved address as itself, however often it is read", () => {
  const written = [
    ...Object.values(WRITTEN)
      .flat()
      .flatMap((address) => spellingsOf(address)),
    ...OPEN_ENDED.filter((address) => URL.canParse(address)),
  ];
  const faults = written.flatMap((address) => {
    const { normalizedUrl } = parseLink(address);
    const again = parseLink(normalizedUrl).normalizedUrl;

    return again === normalizedUrl
      ? []
      : [address + " is saved as " + normalizedUrl + ", which reads as " + again];
  });

  assert.deepEqual(faults, []);
});
