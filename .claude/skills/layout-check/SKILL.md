---
name: layout-check
description: "Threadsift's layout rules and the inspection of the rendered screens. Use before the first edit of any change that a person can see in the web app: a new or changed page, component, stylesheet, Style or design token, also a small one such as a gap, a button or a text size, and when a screen looks crowded, misaligned or broken on a phone."
---

# Layout check

The build, the lint and most checks stay green on a crooked page, so the change is done when you have looked at it as drawn. The `impeccable` skill decides how a new page or a redesign should look. This skill holds the rules every change keeps, and the proof.

## 1. Read the rules first

Read `DESIGN.md` from Typography to Literal values, and the names in `design/system/theme.css`. `DESIGN.md` wins over any other design advice. Then write down which screens draw what you will change. A `*-class.ts` module, a part in `web/src/kit/` or a value in `theme.css` touches every screen that uses it. A `*-class.ts` module of `web/src/kit/` and `theme.css` also reach the popup and the options page of the Extension, which `shoot.ts` does not draw: build the Extension and open both by hand.

Done when you can name, for each distance you will write, the step and the row of the spacing table it comes from.

## 2. Start a seeded Instance

Run these in the checkout, through `direnv exec .` when Node is not on the path:

```sh
node tools/screenshots/serve.ts <scratch>/info.json   # runs until stopped, so start it in the background
node tools/screenshots/shoot.ts --info <scratch>/info.json --out <scratch>/before --only '^(library|highlights)$'
```

The Instance is ready when the info file exists. It holds made-up Items, needs no login, and serves `dist/web`, so after an edit run `pnpm run build:web` and shoot again without a restart. The info file holds a session cookie: leave it in scratch. Give each server its own info file: a server deletes the file when it stops, also when a newer server wrote it.

`--only` is a regular expression over the names in `SCREENS` of `shoot.ts`. Leave it out when every screen is touched; that takes about 30 seconds. Add a page that has no entry there, and give an entry an `open` step for a state behind a press, such as a dialog.

- To add data to the running Instance, send the header `cookie: <name>=<value>` made from the `cookie` of the info file, an `origin` header with its `base`, and the `database` value of `/api/session` in the header that `DATABASE_HEADER` names. In a browser script, sign in with `signedInWith` of `tools/screenshots/session.ts`.
- The Instance shares the Style across windows, so take pictures of two Styles one after the other.
- Put no Reddit Item and no X Item without a reader into the sample library: opening it loads the company's box from the internet.
- After a change of the sample library, run `node tools/readme-images/build.ts` and `node tools/social-preview/build.ts`, and check that the alt texts in the README still describe the pictures.

## 3. Shoot after the change and look

Shoot the same screens into another folder. The default is phone and desktop in all four Styles. Add `--widths tablet` when columns change, and `--theme dark` when a colour or an edge changes. `--styles marker` leaves the other Styles out, for a change to a state that all four draw alike.

Open every `sheet-<screen>-<width>.png`: it holds the four Styles side by side at full height. Then open `<screen>-<width>-<style>.png` at real size for each part you changed. Judge each picture:

| Look at | It fails when |
|---|---|
| Alignment | two things that should share a left or right edge are a few pixels apart; an icon, label or button sits above or below the text beside it; columns start at different heights |
| Whitespace | a heading is as close to the part above as to its own; one gap in a list differs from the others; a two-line case touches what follows; a card's padding differs from side to side |
| Hierarchy | the first thing you see is not what the page is for; two heading levels look alike; two buttons both look like the main one |
| Phone | text or a control is cut or leaves the edge; a row wraps into a lone word or icon; the page starts with more frame than content |

The tool also prints what it measured: `sideways`, `smallTargets`, `smallText` and `cutText` are faults to fix. `notDrawn` says that a page is too tall for one picture, so scroll to the rest yourself. `nearEdges` lists starts 2 to 5px apart, and is a fault only where the two belong on one line; words that follow each other in a wrapped line are not.

In a full-height sheet, a grey box below the first screen can be a picture that loads on scrolling. Scroll to it in the running app and check.

To prove that a change moved nothing, build the old code too and shoot both builds on one server, two or three times each. For a difference that comes and goes, look whether the old build shows it too.

## 4. Fix and repeat

Fix the cause in the shared rule when more than one screen shows the fault. Rebuild, shoot, and look at every touched screen again, because a shared fix moves others. When a fix would change the value of a token that exists or replace a Style's look, show the owner both pictures and leave it out until he answers.

Done when a full round over the touched screens finds nothing new, and `pnpm run check:screens` passes. It opens every page and sees an error, a missing landmark, a sideways scroll and what axe finds, so it does not replace looking. No check measures contrast outside Marker with Light, literal values or focus marks: compare those with `DESIGN.md` yourself.

## 5. Finish

Stop the server you started. In the pull request say which screens, widths and Styles you looked at, what you fixed and what you left. When you cannot run a browser, say that the change was not looked at, and do not call it done.
