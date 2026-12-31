---
name: Threadsift
description: A reading library where saved threads, posts, repos and articles read as their useful part.
colors:
  bg: "#fdfcff"
  surface: "#ffffff"
  tint: "#eeecf0"
  press: "#e5e3e7"
  line: "#ddd7e6"
  edge: "#7d7488"
  text: "#241e2b"
  muted: "#5f5767"
  acc: "#241e2b"
  acc-hover: "#3c344b"
  on-acc: "#ffffff"
  warn: "#a8202f"
  hl: "#d9eb68"
  on-hl: "#241e2b"
  ghost: "#e9e4f0"
typography:
  display:
    fontFamily: "'Besley Variable', 'Besley Fallback', serif"
    fontSize: "clamp(29px, 21.6px + 1.95vw, 46px)"
    fontWeight: 850
    lineHeight: 1.1
    letterSpacing: "-0.036em"
  brand:
    fontFamily: "'Besley Variable', 'Besley Fallback', serif"
    fontSize: "26px"
    fontWeight: 850
    lineHeight: 1.1
    letterSpacing: "-0.036em"
  h2:
    fontFamily: "'Besley Variable', 'Besley Fallback', serif"
    fontSize: "26px"
    fontWeight: 850
    lineHeight: 1.36
    letterSpacing: "-0.022em"
  h3:
    fontFamily: "'Besley Variable', 'Besley Fallback', serif"
    fontSize: "19px"
    fontWeight: 850
    lineHeight: 1.36
    letterSpacing: "-0.022em"
  row:
    fontFamily: "'Besley Variable', 'Besley Fallback', serif"
    fontSize: "clamp(20px, 17.3px + 0.7vw, 26px)"
    fontWeight: 800
    lineHeight: 1.36
    letterSpacing: "-0.022em"
  points:
    fontFamily: "'Besley Variable', 'Besley Fallback', serif"
    fontSize: "18px"
    fontWeight: 400
    lineHeight: 1.68
  read:
    fontFamily: "'Besley Variable', 'Besley Fallback', serif"
    fontSize: "17px"
    fontWeight: 400
    lineHeight: 1.68
  body:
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
    fontWeight: 400
    lineHeight: 1.5
  code:
    fontFamily: "'Geist Hex', 'Geist Mono Fallback', ui-monospace, Menlo, monospace"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.5
  code-inline:
    fontFamily: "'Geist Hex Shortcuts', 'Geist Mono Fallback', ui-monospace, Menlo, monospace"
    fontSize: "0.92em"
    fontWeight: 400
  note:
    fontFamily: "'Geist Markdown', 'Geist Fallback', 'Atkinson Hyperlegible Next Variable', 'Atkinson Hyperlegible Next Fallback', sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.5
rounded:
  ctl: "0px"
  panel: "0px"
spacing:
  "0_5": "2px"
  "1": "4px"
  "1_5": "6px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "5": "20px"
  "6": "24px"
  "8": "32px"
  "10": "40px"
  "11": "44px"
  "12": "48px"
  "14": "56px"
  "16": "64px"
  "20": "80px"
components:
  button-main:
    backgroundColor: "{colors.acc}"
    textColor: "{colors.on-acc}"
    rounded: "{rounded.ctl}"
    padding: "8px 16px"
    height: "44px"
  button-main-hover:
    backgroundColor: "{colors.acc-hover}"
  button-plain:
    backgroundColor: "transparent"
    textColor: "{colors.text}"
    rounded: "{rounded.ctl}"
    padding: "8px 16px"
    height: "44px"
  button-plain-hover:
    backgroundColor: "{colors.tint}"
  button-plain-press:
    backgroundColor: "{colors.press}"
  button-danger:
    backgroundColor: "transparent"
    textColor: "{colors.warn}"
    rounded: "{rounded.ctl}"
    padding: "8px 16px"
    height: "44px"
  button-text:
    backgroundColor: "transparent"
    textColor: "{colors.text}"
    height: "44px"
  field:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.ctl}"
    padding: "0 12px"
    height: "44px"
  notice:
    backgroundColor: "{colors.tint}"
    textColor: "{colors.text}"
    rounded: "{rounded.panel}"
    padding: "0 20px"
---

# Design System: Threadsift

## Overview

The saved text leads, and everything around it is smaller and quieter. Four Styles draw the same pages over one markup and one layout. A Style changes type, colour, corners and the mark of a Topic, and nothing else: what a page holds, where it stands and what a control does stay the same.

Every value is in `design/system/theme.css`. Tailwind makes the classes from it, so `p-4`, `text-meta` and `bg-tint` name a step of this file, and a class that names no step draws nothing. Each Look setting is a `data-*` attribute on the `html` element that gives the same names other values. The front matter records the default look.

## Colors

- **The One Accent Rule.** `acc` fills the one main button of a page, and nothing else. A selected area takes `tint`, and a chosen word takes the weight, an underline or a mark.
- Text never takes `acc`, because the accent of Desk fails the contrast floor as text. Links, state marks and focus rings use `text`.
- Use `edge` where the edge is what shows the control. `line` is fainter, so it only separates.
- **The Topic Name Rule.** Topic colours repeat after eight, so where a colour must tell Topics apart, show the name too.
- `hl` marks the words a person chose or searched for, with `on-hl` as the text on it.
- Sepia is the one warm Theme.

## Typography

- **The One Reading Size Rule.** Post and comment text take `text-read`, which the Text size setting scales. A heading inside a post stays smaller than the Reader's section headings, so the page reads in outline order.
- No text is under 14px, and reading text is never under 16px. Nothing is set in capitals. Text the agent wrote is upright, not italic.
- A field takes `text-body`, which is 16px or more, or iOS Safari zooms the page on focus.

## Layout

The rules for distance, grouping and rank come from the [Atlassian Design System](https://atlassian.design/foundations/spacing/), because it is made for web apps, its spacing scale already held ours, and it has one grid for reading and one for lists. Where the two differ, this file wins.

- **The Spacing Step Rule.** Every margin, padding, gap and offset is a step of the scale. The step says how close two things are:

| Steps | Distance | Between |
|---|---|---|
| `0_5` to `2` | 2 to 8px | the parts of one thing: an icon and its text, a title and its line, a label and its field |
| `3` to `6` | 12 to 24px | things side by side in a group, and the padding of a field, a notice or a floating part |
| `8` to `20` | 32 to 80px | sections, columns and the edges of a page |

`11` is the size of a target, 44px, and not a distance.

- **The Nearest Belongs Rule.** The space inside a group is smaller than the space around it, and a heading sits closer to what it names than to what it follows. The same relation takes the same step on every page.
- **The One Edge Rule.** In a column, plain text, pictures, fields and text buttons start on one line. A filled or outlined button, a field and a notice put their box on that line. A touch area wider than its label reaches out on both sides and moves nothing.
- Things side by side line up on the first line of their text. Rows of one line each line up on their middle.
- **The Rank Rule.** Size ranks first, then weight, then the space around a thing, and colour last. Two heading levels on a page never look alike. Separate with space before you add a line or a box.
- A page keeps within `max-w-page`, and saved text within `--measure`. The default is 74 characters a line, inside Atlassian's 60 to 80. Only the reader's own Wide setting goes past it.
- **The Two Widths Rule.** The phone form is the base. From 768px (`md:`) the parts of a bar or a row stand side by side and a menu opens beside its button. From 1024px (`lg:`) a page has two columns. The parts of a page stand in the order of the DOM. The box is the one exception: on a phone it stands under the Menu that follows it.
- Nothing reaches past the page's edge or scrolls the page sideways. Text that is cut short can be read whole somewhere.
- **The Still Body Rule.** The body never scrolls. Each page scrolls in its own pane, and its bar stays in sight.
- A display face whose capitals sit off the middle of their line gets corrected metrics in `design/system/faces/`, or every row it shares looks crooked.
- Nothing moves when a picture, a notice, a message or a scrollbar arrives late. Reserve its room.

## Elevation & Depth

**The Lifted Only Rule.** `shadow-float` means that a part floats above the page: a menu, a tip or a message. Nothing on the page has a shadow.

## Components

### Controls

- A page has at most one main button. A choice beside it is a plain or a text button.
- An action that cannot work says why beside the control, tied with `aria-describedby`.
- A part that shows its state only by a fill needs its own rule in forced colours, because Chromium replaces the fill.

### Forms

- Help sits in the tooltip of an info button that a press opens too, because touch has no hover. A cost, a limit or a state the person must know first stays in sight.
- A label stands above its field, and an error under it. The mark of a required field does not change with the state of the form.

### Messages

- A value that changes on a timer is not a live region, because a screen reader reads each tick aloud. Announce a change once, through the page's announcer.
- A page heading takes the focus when its page opens and draws no focus ring.

### Library (signature)

- An Item is a plain row: its title, one line with its Source and Topic, and its own picture when it has one. An Item without a picture leaves no gap for one.
- Lists and filters have no boxes, no lines between entries and no counts, and no list says how much is left to read.
- The facts in a line stand apart by space, never by a separator, and never sit on a picture.

### Reader (signature)

- A section with nothing to show is absent, its heading included.
- Only the indent shows the depth of a comment.
- The line of an X Item names its stored author, never the handle in the link, which can be another one.
- An X post, a comment on it and a quoted post each keep the author, the day, the link to the post and the X logo, because [X's display requirements](https://docs.x.com/developer-terms/display-requirements) ask for them.

### Settings (signature)

- One page holds every setting as a row: its name, its state in words and one arrow. The row opens in place, and a state that needs the owner says so in words.

### Motion

- Every animation has a reduced-motion form.
- A menu and a tip fade in, and a message appears at once. Lists never enter one after another. Agent work shows as a status word, never as a glow or a sparkle.

## Do's and Don'ts

### Do:

- **Do** take every colour, face, text size, distance and corner from `design/system/theme.css`, except the [literal values](DESIGN.md#literal-values).
- **Do** add a Look option as a `data-*` rule that lists only the names it changes, with its id in `LOOK_SETTINGS` and its label in the design system's settings table.
- **Do** hold text at 4.5:1, and control edges and state marks at 3:1, in every Style and Theme. The screen check measures text in Marker with Light, so measure the other pairs you change.
- **Do** make every target at least 44px at any width. A link or a Highlight mark inside saved text keeps the width of its text.

### Don't:

- **Don't** show selection with a bar down one side. Use the fill, the weight, an underline or an edge round the whole part.
- **Don't** build a social feed: vote arrows, avatars before titles, or loud engagement counts.
- **Don't** build a dashboard: gradient heroes, number tiles, or icons in coloured circles.
- **Don't** put a list or a setting in a card.

### Literal values

Only these stay literal: tracks and box sizes of one layout, widths of edges and focus rings, `em` and `lh` sizes, percentages, a share of the window's height, the length of a fade, opacity and stroke widths. A gap takes no share, because it is a distance between two things. A value two screens share is a name in `theme.css`.

## Brand Brief

- Keep the wordmark, and the icon: a bracket that gathers two lines, inside the safe circle of a maskable icon and the same in every Style.
- Every bundled font is under the SIL Open Font License, because the Instance serves it itself. The faces of the Styles come from Fontsource, and three faces from [smart-fonts](https://github.com/blakecyze/smart-fonts).
- The smart-fonts faces draw what the text says, in every Style, and never change the text. Code takes Geist Hex, which draws the `#` of a hex colour as a dot of that colour. Inline code in the Reader, at 0.92 times the size of the text around it, takes Geist Hex Shortcuts, which draws the dot too and draws a shortcut such as `Ctrl+Shift+P` as keys. A Note, a note on a Highlight and the fields for them take Geist Markdown, which formats Markdown as the owner types. Forced colours put the device's own faces back.

### Styles

Marker is the default in the `@theme` block of `theme.css`. Desk, Field and Gallery are blocks that list only the names they change, so a change to a default also reaches each Style that does not set that name. A component picks a name by its meaning and never asks which Style is on. The Extension always draws Marker. Put `data-topic` on an element that uses `bg-topic`, `bg-dot` or `--stroke`: the `digestTopicColor` of the Item, or `none`.
