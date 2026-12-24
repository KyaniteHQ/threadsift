import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  addressesOf,
  drawn,
  followFragment,
  leave,
  open,
  openTab,
  refreshed,
  send,
  travel,
} from "./route-history.ts";
import type { Tab } from "./route-history.ts";

const LINK = "/?link=https%3A%2F%2Fexample.test";

const here = ({ state }: Tab): string => state.address;

describe("an Item keeps the address its reading started from", () => {
  it("goes back to the page and filters where the reading started, past Related Items", () => {
    const reading = open(open(openTab("/highlights?q=red"), "/items/3?highlight=1"), "/items/4");

    assert.deepEqual(addressesOf(leave(reading)), [
      "/highlights?q=red",
      "/items/3?highlight=1",
      "/items/4",
      "/highlights?q=red",
    ]);
    assert.equal(here(travel(leave(reading), -1)), "/items/4");
    assert.equal(here(leave(drawn(travel(leave(reading), -1)))), "/highlights?q=red");
  });

  it("replaces the entry for Previous and Next and keeps the return address", () => {
    const stepped = drawn(
      send(open(openTab("/log"), "/items/3"), { kind: "step", to: "/items/8" }),
    );

    assert.deepEqual(addressesOf(stepped), ["/log", "/items/8"]);
    assert.equal(here(leave(stepped)), "/log");
  });

  it("replaces the first Item when a second press lands before it is drawn", () => {
    const pressed = send(openTab("/log"), { kind: "open", to: "/items/3" });
    const twice = send(pressed, { kind: "open", to: "/items/4" });

    assert.deepEqual(addressesOf(twice), ["/log", "/items/4"]);
    assert.equal(here(leave(twice)), "/log");
  });

  it("remembers the link that opened the reading until the owner opens another page", () => {
    const opener = { page: "/highlights?q=red", link: "/items/3?highlight=1" };
    const reading = open(open(openTab("/highlights?q=red"), "/items/3?highlight=1"), "/items/4");
    const left = leave(reading);

    assert.deepEqual(reading.state.opener, opener);
    assert.deepEqual(left.state.opener, opener);
    assert.deepEqual(leave(drawn(travel(left, -1))).state.opener, opener);
    assert.equal(open(left, "/log").state.opener, null);
    assert.equal(openTab("/items/4").state.opener, null);
  });

  it("remembers for each entry which link opened it, also when the same Item is opened from another link", () => {
    const first = { page: "/highlights", link: "/items/1?highlight=1" };
    const other = { page: "/highlights", link: "/items/1?highlight=2" };
    const once = leave(open(open(openTab("/highlights"), first.link), "/items/2"));
    const twice = open(once, other.link);

    assert.deepEqual(twice.state.opener, other);
    assert.deepEqual(leave(drawn(travel(twice, -3))).state.opener, first);
    assert.deepEqual(leave(drawn(travel(twice, -2))).state.opener, first);
    assert.deepEqual(leave(drawn(travel(travel(twice, -3), 3))).state.opener, other);
    assert.equal(travel(refreshed(twice), -3).state.opener, null);
  });

  it("keeps the way back and the visit when the owner follows a link to a part of the text", () => {
    const reading = open(openTab("/?topic=x"), "/items/7?highlight=2");
    const inText = drawn(followFragment(drawn(followFragment(reading, "#part")), "#"));

    assert.deepEqual(addressesOf(inText), [
      "/?topic=x",
      "/items/7?highlight=2",
      "/items/7?highlight=2",
      "/items/7?highlight=2",
    ]);
    assert.equal(inText.state.visit, reading.state.visit);
    assert.deepEqual(inText.state.opener, reading.state.opener);
    assert.equal(here(leave(inText)), "/?topic=x");
    assert.equal(here(leave(drawn(travel(travel(inText, -1), 1)))), "/?topic=x");
  });

  it("keeps the Item that Back reached when a link on the page still on screen is pressed", () => {
    const topic = open(open(openTab("/?topic=x"), "/items/7"), "/topics/a");
    const pressed = open(travel(topic, -1), "/items/9");

    assert.deepEqual(addressesOf(pressed), ["/?topic=x", "/items/7", "/items/9"]);
    assert.deepEqual(pressed.state.opener, { page: "/topics/a", link: "/items/9" });
    assert.equal(here(leave(pressed)), "/topics/a");
  });

  it("opens the Item that Back reached from the page still on screen when its link is pressed there", () => {
    const topic = open(open(openTab("/?topic=x"), "/items/7"), "/topics/a");
    const pressed = open(travel(topic, -1), "/items/7");

    assert.deepEqual(addressesOf(pressed), ["/?topic=x", "/items/7", "/items/7"]);
    assert.deepEqual(pressed.state.opener, { page: "/topics/a", link: "/items/7" });
    assert.equal(here(leave(pressed)), "/topics/a");
  });

  it("ignores the back control and a step between Back and the drawing of the entry it reached", () => {
    const reading = open(open(openTab("/?topic=x"), "/items/7"), "/topics/a");
    const back = travel(open(reading, "/items/9"), -2);

    assert.deepEqual(send(back, { kind: "leave" }), back);
    assert.deepEqual(send(back, { kind: "step", to: "/items/10" }), back);
    assert.equal(here(leave(drawn(back))), "/?topic=x");
  });

  it("leads to the Library from a direct link and from an entry of an older release", () => {
    assert.equal(here(leave(openTab("/items/4"))), "/");
    assert.equal(here(leave(openTab("/?refreshed=4"))), "/");
    assert.equal(here(leave(openTab("/items/4", "/items/2"))), "/");
    assert.equal(here(leave(openTab("/items/4", "//evil.example"))), "/");
  });

  it("ignores the back control and a step once the Item is left", () => {
    const left = send(open(openTab("/log"), "/items/3"), { kind: "leave" });

    assert.deepEqual(send(left, { kind: "leave" }), left);
    assert.deepEqual(send(left, { kind: "step", to: "/items/4" }), left);
  });
});

describe("work of an older visit changes no address", () => {
  const late = [
    { name: "a gone Item", to: (visit: number) => ({ kind: "gone", visit }) as const },
    {
      name: "a replaced address",
      to: (visit: number) => ({ kind: "replace", to: "/log", visit }) as const,
    },
    { name: "a delivered share", to: (visit: number) => ({ kind: "deliver", visit }) as const },
  ];

  const moves: ReadonlyArray<readonly [name: string, move: (tab: Tab) => Tab]> = [
    ["another page", (tab) => send(tab, { kind: "open", to: "/topics" })],
    ["Back, before the page is drawn", (tab) => travel(tab, -1)],
    ["Back and Forward to the same entry", (tab) => travel(travel(tab, -1), 1)],
    ["a sign-in", (tab) => send(tab, { kind: "renew" })],
  ];

  for (const { name, to } of late) {
    for (const [moved, move] of moves) {
      it(name + " after " + moved, () => {
        const start = open(openTab("/?saved=7"), "/items/3");
        const after = move(start);

        assert.deepEqual(send(after, to(start.state.visit)), after);
      });
    }
  }

  it("replaces a gone Item by its return address in its own visit", () => {
    const start = open(openTab("/log"), "/items/3");
    const gone = send(start, { kind: "gone", visit: start.state.visit });

    assert.deepEqual(addressesOf(gone), ["/log", "/log"]);
  });

  it("counts Back to an equal address as a new visit", () => {
    const first = open(open(openTab("/log"), "/topics"), "/log");
    const back = travel(first, -2);

    assert.equal(here(back), here(first));
    assert.notEqual(back.state.visit, first.state.visit);
  });

  it("starts no visit for a link to the address on screen", () => {
    const start = openTab("/log");

    assert.deepEqual(send(start, { kind: "open", to: "/log/" }), start);
  });
});

describe("a search changes the entry it was typed on", () => {
  it("replaces the address and starts a visit", () => {
    const start = open(openTab("/log"), "/?topic=a");
    const searched = send(start, {
      kind: "refine",
      to: "/?q=red&topic=a",
      visit: start.state.visit,
    });

    assert.deepEqual(addressesOf(searched), ["/log", "/?q=red&topic=a"]);
    assert.notEqual(searched.state.visit, start.state.visit);
    assert.equal(here(travel(searched, -1)), "/log");
  });

  it("changes nothing once Back was pressed, also before the page is drawn", () => {
    const start = open(openTab("/?q=red"), "/?q=red&source=x");
    const back = travel(start, -1);

    assert.deepEqual(
      send(back, { kind: "refine", to: "/?q=redd&source=x", visit: start.state.visit }),
      back,
    );
  });

  it("keeps a share that waits on the entry", () => {
    const waiting = openTab(LINK);
    const searched = send(waiting, { kind: "refine", to: "/?q=red", visit: waiting.state.visit });

    assert.equal(here(searched), LINK.replace("/?", "/?q=red&"));
  });
});

describe("a share belongs to the entry it arrived on", () => {
  it("stays there and is copied into no return address and no new entry", () => {
    const left = leave(open(openTab("/?saved=7&topic=a"), "/items/3"));

    assert.deepEqual(addressesOf(left), ["/?topic=a&saved=7", "/items/3", "/?topic=a"]);

    assert.equal(left.entries[1]?.back, "/?topic=a");

    const mine = travel(left, -2);
    const shown = send(mine, { kind: "deliver", visit: mine.state.visit });

    assert.equal(here(mine), "/?topic=a&saved=7");
    assert.deepEqual(addressesOf(shown), ["/?topic=a", "/items/3", "/?topic=a"]);
    assert.equal(shown.state.visit, mine.state.visit);
  });

  it("is delivered when the owner opens a page while the field holds the link", () => {
    const waiting = openTab(LINK);
    const held = send(waiting, { kind: "hold", visit: waiting.state.visit });

    assert.deepEqual(addressesOf(open(held, "/items/3")), ["/", "/items/3"]);
    assert.deepEqual(addressesOf(open(waiting, "/reset")), [LINK, "/reset"]);
  });

  it("reaches the Library from another page of the app and leaves the entry once it is shown", () => {
    const sent = open(openTab("/topics"), "/?saved=7");

    assert.equal(here(sent), "/?saved=7");

    const shown = send(sent, { kind: "deliver", visit: sent.state.visit });

    assert.deepEqual(addressesOf(shown), ["/topics", "/"]);
    assert.equal(shown.state.visit, sent.state.visit);
  });

  it("waits through a refresh, a sign-in and a link to its own page", () => {
    const waiting = openTab(LINK);

    assert.equal(here(refreshed(waiting)), LINK);
    assert.equal(here(send(waiting, { kind: "renew" })), LINK);
    assert.equal(here(open(waiting, "/")), LINK);
  });
});
