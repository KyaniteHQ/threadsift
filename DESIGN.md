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
    lineHeight: 1.2
    letterSpacing: "-0.025em"
  title:
    fontFamily: "'Besley Variable', 'Besley Fallback', serif"
    fontSize: "23px"
    fontWeight: 800
    lineHeight: 1.4
    letterSpacing: "-0.022em"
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
    fontSize: "16px"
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
  s0-5: "2px"
  s1: "4px"
  s1-5: "6px"
  s2: "8px"
  s3: "12px"
  s4: "16px"
  s4-5: "20px"
  s5: "24px"
  s6: "32px"
  s7: "40px"
  s8: "48px"
  s9: "64px"
  s10: "80px"
components:
  button:
    backgroundColor: "transparent"
    textColor: "{colors.text}"
    rounded: "{rounded.r2}"
    padding: "0 20px"
    height: "44px"
  button-hover:
    backgroundColor: "{colors.surface-2}"
  button-press:
    backgroundColor: "{colors.press}"
  button-accent:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.on-accent}"
    rounded: "{rounded.r2}"
    padding: "0 20px"
    height: "44px"
  button-plain:
    backgroundColor: "transparent"
    textColor: "{colors.text}"
    rounded: "{rounded.r2}"
    height: "44px"
  field:
    backgroundColor: "transparent"
    textColor: "{colors.text}"
    rounded: "{rounded.r2}"
    padding: "0 12px"
    height: "44px"
  kept-strip:
    textColor: "{colors.text}"
    typography: "{typography.meta}"
---

# Design System: Threadsift

## Overview

The saved text leads, and everything around it is smaller and quieter. Four Styles draw the same pages over one markup. A Style changes type, colour, corners, lines, shadows and placement. It never changes what a page holds, its reading or keyboard order, the parts of a component, or what a control does.

Each Look setting is a `data-*` attribute on the app root that swaps tokens. A size derived from a token that a setting changes is declared again on every element whose input can change, because a custom property takes the values of the element that declares it. The front matter records the default look: Marker in Light, from `design/system/styles/marker.css`, as a desktop page draws it.

## Colors

- **The One Accent Rule.** The accent marks selection, action and state only, and an accent fill never covers more than a control. A larger selected area takes the soft tint. Geist Markdown draws ticked boxes and code in the Note field in colours of its own.
- Accent as text or as an outline uses `--acc-ink`, because the accent fill fails the contrast floor in Desk.
- Use `--ctl-line` where the edge is what shows the control. The hairlines are fainter, so they only separate.
- **The Topic Name Rule.** Topic colours repeat after eight, so where a colour must tell Topics apart, show the name too.
- Sepia is the one warm Theme.
- Code in the Reader takes four colours of the Style: `--code-keyword` for words of the language, `--code-string` for quoted text and added lines, `--code-type` for types, numbers and constants, and `--code-name` for properties and calls. Comments take `--muted` and removed lines `--warn`. All hold 4.5:1 on `--surface-2`. Highlighted words leave them for `--on-highlight`.
- The boxes Note, Tip, Important, Warning and Caution take `--callout-*`, which reuse these colours and hold 4.5:1 on `--reader-bg`. An icon and a name say the same, so no box depends on its colour.

## Typography

- **The One Reading Size Rule.** Post and comment text scale together from `--t-read`. A heading inside a post stays smaller than the Reader's section headings, so the page reads in outline order.
- No text is under 12px, and reading text is never under 16px, apart from raised and lowered words (`sup` and `sub`). Nothing is set in capitals. Reader notes are upright, not italic.
- Fields and selects take at least 16px text in the `phone` band, or iOS Safari zooms the page on focus.

## Layout

The rules for distance, grouping and rank come from the [Atlassian Design System](https://atlassian.design/foundations/spacing/), because it is made for web apps, its spacing scale already held ours, and it has one grid for reading and one for lists. They are fitted to the Styles here. Where the two differ, this file wins.

- **The Spacing Step Rule.** Every margin, padding, gap and offset is a step of the scale, or a sum of steps. The step says how close two things are:

| Steps | Distance | Between |
|---|---|---|
| `--s0-5` to `--s2` | 2 to 8px | the parts of one thing: an icon and its text, a title and its line, a label and its field |
| `--s3` to `--s5` | 12 to 24px | things side by side in a group, and the padding of a card, a field or a panel |
| `--s6` to `--s10` | 32 to 80px | sections, columns and the edges of a page |

One token is off the scale: `--link-pad`, which fills a link up to the size of a target. Do not take it as a model.

- **The Nearest Belongs Rule.** The space inside a group is smaller than the space around it, and a heading sits closer to what it names than to what it follows. The same relation takes the same step on every page of a Style.
- **The One Edge Rule.** In a column, plain text, pictures, fields and text buttons start on one line. A filled or outlined button, a field and a card put their box on that line. A touch area wider than its label reaches out on both sides and moves nothing.
- Things side by side line up on the first line of their text. Rows of one line each line up on their middle.
- **The Rank Rule.** Size ranks first, then weight, then the space around a thing, and colour last. Two heading levels on a page never look alike. Separate with space before you add a line or a box.
- A page keeps within `--page-max`, and saved text within `--measure-read`. The default is 74 characters a line, inside Atlassian's 60 to 80. Only the reader's own Wide setting goes past it. Each Style draws its own columns, except in the [Reader](DESIGN.md#reader-signature), so Atlassian's twelve are not used. A dialog, a menu and a message sit outside the columns.
- Nothing reaches past the page's edge or scrolls the page sideways. Text that is cut short can be read whole somewhere.
- A display face whose capitals sit off the middle of their line gets corrected metrics in `design/system/faces/`, or every row it shares looks crooked.
- **The Still Root Rule.** The app root never scrolls. Only the page under the masthead does.
- In the `narrow` band the bar at the top and the tabs at the bottom lie over the page. They slide away while a person scrolls down and return on the first scroll up. They stay while the keyboard focus, an open menu or a Paste card is in the bar.
- **The Own Width Rule.** Layout follows the app's width through `data-bp` or a container query, never a media query for width, so a preview can draw the phone form in a wide window. The bands are the `--bp-*` tokens, in `rem`, so a person who asks the browser or the system for larger text gets the narrower form sooner; smaller text than the default changes no band. Order their rules from the widest to the narrowest, because a narrow app is in every wider band too.
- Nothing moves when a picture, a notice, a message or a scrollbar arrives late. Reserve its room.

## Elevation & Depth

**The Lifted Only Rule.** A shadow means the element floats above the page. Only Desk's paper and Gallery's hung picture are raised too.

## Components

### Controls

- A page has at most one accent button.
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
- An opened Item keeps its colours and its picture. Lighter text and a hollow mark tell it from a new one, in Desk also a darker card.
- The facts on the Kept strip stand apart by space, never by a separator. The strip is text only and never sits on a picture.

### Reader (signature)

- **The Middle Rule.** The text column stands in the middle of the page in every Style and at every Text width, as on Medium. The two sides take equal room, and when the window is small the text gives way before they do. All Styles share these columns, because people know where an article sits. A Style dresses only the head, and Desk also keeps its paper.
- The title, the facts and the picture take the width of the text and start on its edge, and the picture is cut to 50:21, as on dev.to, and lower in a low window, so the first lines show without scrolling. In the `single` band it runs from edge to edge, except in Gallery. Marker lets the picture hang over the lower edge of its band. Field stands it on that edge. Desk puts it across the top of the paper. Gallery hangs it on a wall across the top of the page, above the title, because a wall at the side pushes the text out of the middle.
- Contents stands at the left of the text, and the Highlights and the Note at the right. Both stay in sight while the text scrolls. Entries of Contents other than the current one are muted, so the text leads, and the headings of the post are indented under its entry. In the `medium` band and below there is no room for sides: Contents is absent, the Highlights and the Note follow the text with headings of the section size, and **More** leads to them. After a jump from **More**, its first entry leads back to the place in the text.
- A section with nothing to show is absent, its heading included.
- Only the indent shows the depth of a comment.
- The line above a code block holds its language, **Wrap lines** and **Copy**, and never hides them behind a hover. A block that names no language shows none, and **Wrap lines** shows only where a line is too long. Above a drawn diagram stands **Show code** in place of **Wrap lines**.
- The meta line of an X Item names its stored author, never the handle in the link, which can be another one.

### Motion

- Every animation has a reduced-motion form.
- The one orchestrated move is the row that grows into the Reader. Lists never enter one after another. Agent work shows as a status word, never as a glow or a sparkle.

## Do's and Don'ts

### Do:

- **Do** take every colour, face, text size, distance and corner from a token in `design/system/tokens.css` or in the file of a [Style](DESIGN.md#styles), except the [literal values](DESIGN.md#literal-values).
- **Do** add a Look option as a `data-*` rule that lists only the tokens it changes, with its id in `LOOK_SETTINGS` and its label in the design system's settings table.
- **Do** hold text at 4.5:1, and control edges and state marks at 3:1, in every Style and Theme. No check measures it, so measure the pairs you change.
- **Do** make every target at least 44px in the `phone` band, the fields and buttons of a form 48px, and every control on a page or a sign-in screen 44px at any width. A link or a Highlight mark inside saved text keeps the width of its text.

### Don't:

- **Don't** show selection with a bar down one side. Use the fill, the weight, an underline or an edge round the whole part.
- **Don't** build a social feed: vote arrows, avatars before titles, or loud engagement counts.
- **Don't** build a dashboard: gradient heroes, number tiles, or icons in coloured circles.

### Literal values

Only these stay literal: tracks and box sizes of one layout, widths of edges and focus rings, `em` and `lh` sizes, percentages, a share of the window's height or of a container's width, opacity and stroke widths, and the 1px box of hidden text. A gap takes no share, because it is a distance between two things. A local variable may hold a box size, and an offset may then add it to line up with that box. A value two screens share is a token.

## Brand Brief

- Keep the wordmark, and the icon: a bracket that gathers two lines, inside the safe circle of a maskable icon and the same in every Style.
- Every bundled font is under the SIL Open Font License, because the Instance serves it itself. The faces of the Styles come from Fontsource, and three faces from [smart-fonts](https://github.com/blakecyze/smart-fonts).
- The smart-fonts faces draw what the text says, in every Style, and never change the text. In the Reader, code blocks take Geist Hex, which draws the `#` of a hex colour as a dot of that colour. Inline code, at 0.88 times the size of the text around it, takes Geist Hex Shortcuts, which draws the dot too and draws a shortcut such as `Ctrl+Shift+P` as keys. The Note field takes Geist Markdown, which formats Markdown as the owner types. Every other place shows a Note as plain text.
- Code outside the Reader takes the device's own monospaced face. Forced colours put the device's face and the UI face back in the Reader too.

### Covers

- A cover shows only in the Library, and only with Card images on.
- It holds the Item's own words, at most 40 characters and never the title again, else the mark of its Source.
- It is hidden from assistive technology, because the link already names the Item.

### Styles

Marker, Desk, Field and Gallery each have a file in `design/system/styles/`. All four set the same token names, so a component picks a name by its meaning and never asks which Style is on. Put `data-topic` on an element that uses `--topic` or `--stroke`: the Item's `digestTopicColor`, or `none`.
