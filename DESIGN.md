---
name: Threadsift
description: A reading library where saved threads, posts, repos and articles read as their useful part.
colors:
  accent: "#241e2b"
  accent-ink: "#241e2b"
  accent-soft: "#eeecf0"
  on-accent: "#ffffff"
  bg: "#fdfcff"
  surface: "#ffffff"
  surface-2: "#eeecf0"
  press: "#e5e3e7"
  line: "#ddd7e6"
  line-2: "#ddd7e6"
  ctl-line: "#7d7488"
  text: "#241e2b"
  muted: "#5f5767"
  ok: "#241e2b"
  warn: "#a8202f"
typography:
  display:
    fontFamily: "'Besley Variable', 'Besley Fallback', serif"
    fontSize: "46px"
    fontWeight: 850
    lineHeight: 1.06
    letterSpacing: "-0.036em"
  wordmark:
    fontFamily: "'Besley Variable', 'Besley Fallback', serif"
    fontSize: "26px"
    fontWeight: 850
    lineHeight: 1.06
    letterSpacing: "-0.03em"
  headline:
    fontFamily: "'Besley Variable', 'Besley Fallback', serif"
    fontSize: "26px"
    fontWeight: 850
    lineHeight: 1.4
    letterSpacing: "-0.036em"
  title:
    fontFamily: "'Besley Variable', 'Besley Fallback', serif"
    fontSize: "23px"
    fontWeight: 800
    lineHeight: 1.4
    letterSpacing: "-0.036em"
  body:
    fontFamily: "'Besley Variable', 'Besley Fallback', serif"
    fontSize: "17px"
    fontWeight: 400
    lineHeight: 1.68
  body-list:
    fontFamily: "'Atkinson Hyperlegible Next Variable', 'Atkinson Hyperlegible Next Fallback', sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.5
  meta:
    fontFamily: "'Atkinson Hyperlegible Next Variable', 'Atkinson Hyperlegible Next Fallback', sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "'Atkinson Hyperlegible Next Variable', 'Atkinson Hyperlegible Next Fallback', sans-serif"
    fontSize: "14px"
    fontWeight: 600
    lineHeight: 1.4
  code:
    fontFamily: "'Geist Hex', 'Geist Mono Fallback', ui-monospace, Menlo, monospace"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.5
  code-inline:
    fontFamily: "'Geist Hex Shortcuts', 'Geist Mono Fallback', ui-monospace, Menlo, monospace"
    fontSize: "0.88em"
    fontWeight: 400
  note:
    fontFamily: "'Geist Markdown', 'Geist Fallback', 'Atkinson Hyperlegible Next Variable', 'Atkinson Hyperlegible Next Fallback', sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.5
rounded:
  r1: "0px"
  r2: "0px"
  r3: "0px"
spacing:
  s1: "4px"
  s2: "8px"
  s3: "12px"
  s4: "16px"
  s5: "24px"
  s6: "32px"
components:
  button:
    backgroundColor: "transparent"
    textColor: "{colors.text}"
    rounded: "{rounded.r2}"
    padding: "0 12px"
    height: "34px"
  button-hover:
    backgroundColor: "{colors.surface-2}"
  button-press:
    backgroundColor: "{colors.press}"
  button-accent:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.on-accent}"
    rounded: "{rounded.r2}"
    padding: "0 12px"
    height: "34px"
  button-plain:
    backgroundColor: "transparent"
    textColor: "{colors.text}"
    rounded: "{rounded.r2}"
    height: "34px"
  field:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.r2}"
    padding: "0 12px"
    height: "40px"
  kept-strip:
    textColor: "{colors.text}"
    typography: "{typography.meta}"
---

# Design System: Threadsift

## Overview

The saved text leads, and everything around it is smaller and quieter. Four Styles draw the same pages over one markup. A Style changes type, colour, corners, lines, shadows and placement. It never changes what a page holds, its reading or keyboard order, the parts of a component, or what a control does.

Each Look setting is a `data-*` attribute on the app root that swaps tokens. A size derived from a token that a setting changes is declared again on every element whose input can change, because a custom property takes the values of the element that declares it. The front matter records the default look.

## Colors

- **The One Accent Rule.** The accent marks selection, action and state only, and an accent fill never covers more than a control. A larger selected area takes the soft tint. Geist Markdown draws ticked boxes and code in the Note field in colours of its own.
- Accent as text or as an outline uses `--acc-ink`, because the accent fill fails the contrast floor in Desk.
- Use `--ctl-line` where the edge is what shows the control. The hairlines are fainter, so they only separate.
- **The Topic Name Rule.** Topic colours repeat after eight, so where a colour must tell Topics apart, show the name too.
- Sepia is the one warm Theme.

## Typography

- **The One Reading Size Rule.** Post and comment text scale together from `--t-read`. A heading inside a post stays smaller than the Reader's section headings, so the page reads in outline order.
- No text is under 12px, and reading text is never under 16px. Nothing is set in capitals. Reader notes are upright, not italic.
- Fields and selects take at least 16px text under 480px, or iOS Safari zooms the page on focus.

## Layout

- **The Still Root Rule.** The app root never scrolls. Only the page under the masthead does.
- **The Own Width Rule.** Layout follows the app's width through `data-bp` or a container query, never a media query for width, so a preview can draw the phone form in a wide window.
- Nothing moves when a picture, a notice, a message or a scrollbar arrives late. Reserve its room.

## Elevation & Depth

**The Lifted Only Rule.** A shadow means the element floats above the page. Only Desk's paper and Gallery's hung picture are raised too.

## Components

### Controls

- A page has at most one accent button. Proposals has none, because no choice there weighs more than another.
- An action that cannot work says why beside the control, tied with `aria-describedby`.
- The danger button shows its press with an inner ring, because its mark loses contrast on the press fill.
- In forced colours a checked segment uses `Highlight` and `HighlightText` with `forced-color-adjust` off, because Chromium otherwise draws a backplate behind its text.
### Forms

- Help sits in the tooltip of an info button that a press opens too, because touch has no hover. A cost, a limit or a state the person must know first stays in sight.
- A field that can show an error keeps a line for it, so the buttons below do not jump. The mark of a required field does not change with the state of the form.

### Messages

- A value that changes on a timer is not a live region, because a screen reader reads each tick aloud. Announce a change once, through the page's announcer.
- A page heading takes the focus when its page opens and draws no focus ring.

### Library (signature)

- Only a saved Item is a card. Lists and filters have no boxes, no lines between entries and no counts, and no list says how much is left to read.
- The facts on the Kept strip stand apart by space, never by a separator. The strip is text only and never sits on a picture.

### Reader (signature)

- A section with nothing to show is absent, its heading included.
- Only the indent shows the depth of a comment.
- The meta line of an X Item names its stored author, never the handle in the link, which can be another one.

### Motion

- Every animation has a reduced-motion form.
- The one orchestrated move is the row that grows into the Reader. Lists never enter one after another. Agent work shows as a status word, never as a glow or a sparkle.

## Do's and Don'ts

### Do:

- **Do** take every colour, face, text size and corner from a token in `design/system/tokens.css` or in the file of a [Style](DESIGN.md#styles), except the [literal values](DESIGN.md#literal-values).
- **Do** add a Look option as a `data-*` rule that lists only the tokens it changes, with its id in `LOOK_SETTINGS` and its label in the design system's settings table.
- **Do** hold text at 4.5:1, and control edges, state marks and the Reading progress line at 3:1, in every Style and Theme. `pnpm run check:styles` measures the token pairs it lists and nothing else.
- **Do** make every target at least 44px under 480px, and every control on a page or a sign-in screen 44px at any width. A link or a Highlight mark inside saved text keeps the width of its text.

### Don't:

- **Don't** show selection with a bar down one side. Use the fill, the weight, an underline or an edge round the whole part.
- **Don't** build a social feed: vote arrows, avatars before titles, or loud engagement counts.
- **Don't** build a dashboard: gradient heroes, number tiles, or icons in coloured circles.

### Literal values

Only these stay literal: tracks and gaps of one layout, widths of edges and focus rings, `em` and `lh` sizes, percentages, opacity and stroke widths, and the 1px box of hidden text. A value two screens share is a token.

## Brand Brief

- Keep the wordmark, and the icon: a bracket that gathers two lines, inside the safe circle of a maskable icon and the same in every Style.
- Every bundled font is under the SIL Open Font License, because the Instance serves it itself. The faces of the Styles come from Fontsource, and three faces from [smart-fonts](https://github.com/blakecyze/smart-fonts).
- The smart-fonts faces draw what the text says, in every Style, and never change the text. In the Reader, code blocks take Geist Hex, which draws the `#` of a hex colour as a dot of that colour. Inline code, at 0.88 times the size of the text around it, takes Geist Hex Shortcuts, which draws the dot too and draws a shortcut such as `Ctrl+Shift+P` as keys. The Note field takes Geist Markdown, which formats Markdown as the owner types. Every other place shows a Note as plain text.
- Code outside the Reader takes the device's own monospaced face. Forced colours put the device's face and the UI face back in the Reader too.

### Covers

- A cover shows only in the Library and on the Index, and only with Card images on.
- It holds the Item's own words, at most 40 characters and never the title again, else the mark of its Source.
- It is hidden from assistive technology, because the link already names the Item.

### Styles

Marker, Desk, Field and Gallery each have a file in `design/system/styles/`. All four set the same token names, so a component picks a name by its meaning and never asks which Style is on. Put `data-topic` on an element that uses `--topic` or `--stroke`: the number `tagHue` gives for the Topic's key, or `none`.
