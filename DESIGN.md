---
name: Threadsift
description: A reading library where saved threads, posts, repos and articles read as their useful part.
colors:
  moss: "oklch(0.50 0.14 145)"
  moss-ink: "oklch(0.47 0.14 145)"
  moss-soft: "oklch(0.935 0.035 145)"
  on-accent: "oklch(0.99 0 0)"
  bg: "oklch(0.976 0.005 180)"
  surface: "oklch(0.995 0.0025 180)"
  surface-2: "oklch(0.948 0.005 180)"
  press: "oklch(0.919 0.005 180)"
  line: "oklch(0.89 0.005 180)"
  line-2: "oklch(0.80 0.005 180)"
  ctl-line: "oklch(0.60 0.005 180)"
  text: "oklch(0.22 0.005 180)"
  muted: "oklch(0.46 0.005 180)"
  ok: "oklch(0.47 0.12 150)"
  warn: "oklch(0.50 0.16 35)"
typography:
  display:
    fontFamily: "'Schibsted Grotesk Variable', 'Schibsted Grotesk', system-ui, sans-serif"
    fontSize: "24px"
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: "-0.015em"
  wordmark:
    fontFamily: "'Schibsted Grotesk Variable', 'Schibsted Grotesk', 'Schibsted Grotesk Fallback', system-ui, sans-serif"
    fontSize: "24px"
    fontWeight: 750
    lineHeight: 1.15
    letterSpacing: "-0.045em"
  headline:
    fontFamily: "'Schibsted Grotesk Variable', 'Schibsted Grotesk', system-ui, sans-serif"
    fontSize: "20px"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.015em"
  title:
    fontFamily: "'Schibsted Grotesk Variable', 'Schibsted Grotesk', system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 560
    lineHeight: 1.25
    letterSpacing: "-0.015em"
  body:
    fontFamily: "'Schibsted Grotesk Variable', 'Schibsted Grotesk', system-ui, sans-serif"
    fontSize: "17px"
    fontWeight: 400
    lineHeight: 1.6
  body-broadsheet:
    fontFamily: "'Source Serif 4 Variable', 'Source Serif 4', 'Source Serif 4 Fallback', Georgia, serif"
    fontSize: "17.68px"
    fontWeight: 400
    lineHeight: 1.6
  body-list:
    fontFamily: "'Schibsted Grotesk Variable', 'Schibsted Grotesk', system-ui, sans-serif"
    fontSize: "13.5px"
    fontWeight: 400
    lineHeight: 1.45
  meta:
    fontFamily: "'Schibsted Grotesk Variable', 'Schibsted Grotesk', system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: "'Schibsted Grotesk Variable', 'Schibsted Grotesk', system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: "0.06em"
  code:
    fontFamily: "'Commit Mono', 'Mono Fallback', 'Courier New', ui-monospace, monospace"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.5
  strip:
    fontFamily: "'Commit Mono', 'Mono Fallback', 'Courier New', ui-monospace, monospace"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.4
rounded:
  r1: "2px"
  r2: "2px"
  r3: "2px"
  r4: "2px"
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
    backgroundColor: "{colors.moss}"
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
  filter-chip:
    backgroundColor: "transparent"
    textColor: "{colors.text}"
    rounded: "{rounded.r2}"
    padding: "0 12px"
    height: "34px"
  filter-chip-pressed:
    backgroundColor: "{colors.moss}"
    textColor: "{colors.on-accent}"
  segment-pressed:
    backgroundColor: "{colors.moss}"
    textColor: "{colors.on-accent}"
    rounded: "{rounded.r1}"
    height: "30px"
  filter-row-pressed:
    backgroundColor: "{colors.moss-soft}"
    textColor: "{colors.text}"
    rounded: "{rounded.r2}"
    height: "32px"
  list-row:
    textColor: "{colors.text}"
    padding: "0 16px 9px"
  list-row-hover:
    backgroundColor: "{colors.surface-2}"
  list-row-press:
    backgroundColor: "{colors.press}"
  list-row-open:
    backgroundColor: "{colors.moss-soft}"
  grid-card:
    backgroundColor: "{colors.surface}"
    rounded: "0px"
  grid-card-open:
    backgroundColor: "{colors.moss-soft}"
  kept-strip:
    textColor: "{colors.muted}"
    typography: "{typography.strip}"
  summary-box:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.r3}"
    padding: "16px 24px"
---

# Design System: Threadsift

## Overview

**Creative North Star: "The Reading Room"**

Threadsift is a quiet library room. The saved text leads, and the interface stays in the background. Chrome is drawn in near-white surfaces, cool greys and hairlines, and one accent hue marks state. The reading column holds post and comment text at one size and one line length. The metadata, controls and lists around it are smaller and greyer than that text.

This file describes the app as built. Its last section, Brand Brief, holds the brand's visual rules and names the places where the app differs from them.

The look is not one preset. Every Look setting is a `data-*` attribute on the app root, and each option swaps a set of tokens; Theme and Layout are attributes on the same root. The sizes worked out from those tokens (the body, title, reading and display sizes, and the reading column, `--measure` and `--measure-read`) are declared again on every element where an input can change, because a custom property takes the values of the element that declares it. `design/system/tokens.css` is the source every value is read from, except the [literal values](DESIGN.md#literal-values), and `design/system/settings-table.ts` owns the list of settings and their labels, while `LOOK_SETTINGS` in `src/core/contract/look-contract.ts` owns each setting's options, in display order, and which option is the default. The tokens in this file record the default look: the Library Style, Light theme, the Library font pair (Schibsted Grotesk and Commit Mono), Moss accent, Medium text size, Medium text width, Compact density and the List layout. The front matter gives the Title line height for rows and cards. Related Item titles in the Reader use the text line height.

Density is compact by default, because a library with hundreds of saves needs many rows on screen, but the reading column never gets denser with it. Two looks are rejected. One is a social feed: Reddit's or X's own chrome, with vote arrows, avatars ahead of the item title, and engagement counts as the loudest thing on a row. The other is a SaaS dashboard: gradient hero cards, number tiles and icons in coloured circles.

**Key Characteristics:**
- One accent hue on neutrals with almost no colour, the same in List and Grid; Sepia is the one warm Theme. The theme sets the accent's lightness and chroma.
- One reading size and one capped line length for post, comment and summary text.
- Flat hairline structure in List and Grid: Compact Grid cards share rules and Comfortable cards have a rule on each edge. Soft shadows sit only on floating layers.
- Every value is a token, except the [literal values](DESIGN.md#literal-values), and every Look option is a token swap on the app root.
- The app answers to its own width, through `data-bp` and a Grid container query.

## Colors

The palette is near-white surfaces with almost no colour, ink-dark text, and a single accent that carries every selected, focused and linked state.

### Primary
- **Moss** (`moss`): the default accent. Cobalt, Rust, Iris and Teal are the other four accents. Each changes only the hue (`--accent-hue`).
- **Moss ink** (`moss-ink`): the accent as text and outline (links, the focus ring, the focused field's border), because it holds 4.5:1 as text. It is darker than the fill in Light and Sepia and lighter than it in Dark.
- **Moss soft** (`moss-soft`): the accent's pale tint, for selected areas such as the open row and the selected filter row. In Sepia this tint is mixed into the paper colour, so it reads as a warm grey, a cream or a faint sage, never a blue block.
- **On accent** (`on-accent`): text and icons on a full accent fill.

### Neutral
- **Page** (`bg`), **Surface** (`surface`) and **Sunk surface** (`surface-2`): the app background; controls, cards and boxes, and the List pane; and hover fills, the List sidebar, and code.
- **Press fill** (`press`): the fill of a control while it is pressed, one step past the hover fill. Outside forced colours, a pressed selected filter row or List row mixes the same step into the accent tint.
- **Hairline** (`line`) and **Strong hairline** (`line-2`): row dividers and container edges; the heavier lines (comment indent guides, segmented control frames, the Look panel, the Instance menu and the paste card).
- **Control line** (`ctl-line`): the edge of buttons, fields and selects, and the outline of a field.
- **Ink** (`text`) and **Muted ink** (`muted`): primary text; metadata, counts, labels, hints and placeholders.
- **Status** (`ok`, `warn`): the paste card's done and failed tones, used as text colour only. A saved Item that carries a note, such as a missing title, uses the warn tone and icon instead of the done check.

Dark and Sepia redefine every neutral and the accent's lightness and chroma in `design/system/tokens.css`. The Style sets the hue and chroma of the Light and Dark neutrals (`--nh`, `--nc`; 180 and 0.005 in Library and Broadsheet, with chroma 0 in Workbench), so List and Grid share one neutral world, and Sepia ignores them. Tags take one of eight hues at a fixed chroma (`--tag-c`), shown as a square before the name.

### Named Rules
**The One Accent Rule.** The accent is the one colour that marks selection, action and state. The tag hues, the paste card's status tones, the `warn` colour of field errors, time-limit warnings, delete buttons and the failure mark on an Item row, and the accent swatches in the Look panel are the only other colours in the chrome. A full accent fill covers nothing larger than a control, a dot or a bar. A larger selected area, such as the open row, takes the soft tint.

**The Theme Owns Lightness Rule.** An accent sets hue only. Each theme sets the accent's lightness and chroma (`--accent-lightness`, `--accent-chroma`, `--acc-ink`), so every accent meets the contrast floor in every theme without its own per-theme values.

## Typography

Schibsted Grotesk sets titles, lists, labels and reading text, and Commit Mono sets code. The Font setting also offers the Broadsheet, Workbench and Atkinson Hyperlegible pairs. Until Commit Mono loads, a local Menlo or DejaVu Sans Mono, scaled to the same character width, stands in (`Mono Fallback`), so the Kept strip and code keep their width when the face arrives. A device with neither font draws Courier New, which has the same character width, before the system's mono face. The wordmark keeps Schibsted Grotesk, the brand's face, under every Font and Style.

### Hierarchy
- **Wordmark** (`--t-brand`): "Threadsift" in ink with an accent-ink rule under "sift", in the masthead and on the sign-in screen, in Schibsted Grotesk at weight 750 and -0.045em tracking (`--f-brand`, `--brand-w`, `--brand-ls`). The rule takes its thickness from `--brand-rule`. The masthead reserves at least the width of the previous lettering (115.75px at 24px) with `--brand-width`. The Aa button has its own weight and tracking (`--look-mark-w` and `--look-mark-ls`). The wordmark uses the Display size of the layout with the 0.85 scale under 760px (`--display-x`) and without the Font's display factor, so no Font or Style changes the wordmark. It has no minimum against Headline; only the 12px text floor holds it. Until Schibsted Grotesk loads, a local Arial Bold stands in (`Schibsted Grotesk Fallback`).
- **Display** (`--t-display`): the Reader title and the page headings such as Settings and Import. It scales to 0.85 under 760px, except that the Reader title and the page headings never go under `--rd-title-min` (1.12) times Headline, 22.4px at the default 16px browser font, so the Reader title stays the largest heading in the Reader and a page heading stays above the section headings on its page, in every Font and Style.
- **Headline** (`--t-h2`): Reader section headings such as Original post, Comments and README, the heading of an empty state, and the heading of each sign-in and setup screen. It is never under the 16px reading floor divided by `--post-h-cap`, about 16.84px, so a heading inside a post keeps the floor too.
- **Title** (`--t-title`): Item titles in rows and cards use `--lh-title` (1.25). Related Item titles in the Reader use the same Title role with `--lh-text` (1.5) so longer titles have room to wrap. An item's title takes `--dw-soft` (560 in the default Library pair). A row with no title shows its link in the title slot on one line with an end ellipsis; the paste card shows the pasted link in full, wrapped.
- **Body** (`--t-read`): post and comment text in the reading column, up to 62 average characters a line at Medium text width (56 Narrow, 68 Wide). The Reader's summary and key points use the same size at line height 1.5 (`--lh-text`).
- **Body list**: the interface text of fields, dialogs, page sections and the Highlights and Proposals lists. Comfortable density raises it.
- **Meta** (`--t-meta`): the app's default UI size, for metadata, buttons, filters and bylines.
- **Label** (`--t-label`, uppercase): names of controls, filter groups, settings groups and data fields such as Stars and Language.
- **Code** (`--t-code`): code blocks. Inline code keeps the size of the text around it.
- **Strip** (`--f-mono` at `--t-label`): the Kept strip, and the counts and times on the pages around it: every chip, segment and row count of the filters, the Index's Item counts, the metadata line of a Topic page row and a Highlights page entry, the time of a Highlights page entry and of a Log entry, and a Proposal's counts. The counts inside a Topic or Tag select's options are the select's own text.

Type sizes are in rem, so the browser's own font size scales them, and the pixel values above are the ones at its default of 16px. Text size (`--tz`) multiplies the title, list body and reading sizes. Reading text keeps its 16px floor (`--t-floor`) at Small, and Headline keeps the floor divided by `--post-h-cap` (about 16.84px), so a heading inside a post is never under 16px; the minimum only takes effect at a browser font under about 13.5px. Label and meta text never scale with Text size, and every text size (`--t-label`, `--t-meta`, `--t-code`, `--t-body`, `--t-title` and `--t-display`) keeps a 12px floor (`--t-floor-ui`), so no text is under 12px at any browser font. Under 480px the text of the paste field and selects is at least 16px, because iOS Safari zooms the page when a focused field's text is smaller.

### Named Rules
**The One Reading Size Rule.** Post, comment and summary text share one size (`--t-read`). Headings inside a post render at that same size, but never over `--post-h-cap` (0.95) times Headline, so the Reader's section headings (`--t-h2`) always outrank them, at a Large Text size too, and the page reads in outline order.

**The Plain Panel Rule.** The Look panel controls keep the Library pair. Each Style tile shows its own type, and the sample follows the selected Font.

**The Open Word Rule.** Display, page and section headings and item titles take the Font's display letter and word spacing (`--display-tracking`, `--display-word-spacing`). The Library pair tightens the letters by 0.015em and opens each word space by 0.05em, so a tight grotesque title still reads as separate words. The headings of the Reader's side column are the one exception: they are labels in the label style, as the Reader's summary box draws them.

## Layout

Spacing runs on six steps (`s1` to `s6`). Density multiplies the vertical spacing of list rows and cards (`--k`) and changes list text size. In Grid it also sets the column count and the space between cards. It never changes the Reader's post, comment and summary text (`--t-read`). The Highlights list and the Note box in the Reader, and the Highlights page, follow it.

Every signed-in screen opens with the masthead, a row `--mast-h` (48px) tall, and the screen under it scrolls in its own panes. List is three panes: the sidebar (paste box and filter rail) on the sunk surface, the list pane (search with the Layout toggle, list head and rows), and the Reader pane on the page. The list pane sits on the surface. Under `--bp-medium` the sidebar becomes a header above the list. Under `--bp-narrow` everything stacks into one column. A full-page Reader (List under `--bp-narrow`, Grid under `--bp-medium`, or an expanded Grid Sheet) covers the masthead. Grid is a paste box and a search row (the search field, at most `--search-w` wide, and the Layout toggle), then a filter bar and a card grid. Under `--bp-medium` the paste box sits above the search row. The Grid uses `--grid-columns` tracks. From 760px Density sets the count with `--grid-wide`, then `--grid-full` from 1440px.

The masthead never moves: on every screen and at every width its row spans the window, the wordmark starts `--frame-pad` from the window's left edge (`--s5`, and `--s4` under `--bp-narrow`) and the last button ends `--frame-pad` before the right edge, less the room of a classic scrollbar.

The List fills the window: its three panes have no cap, the sidebar's surface starts at the window's left edge, the Reader pane ends at the right edge, and the sidebar's content starts on the wordmark's line. The pane widths follow the window: the sidebar `--rail-w` is 264px up to 2112px wide and grows to 320px at 2560px, the list pane `--list-w` is 420px up to 1909px wide and grows to 560px at 2546px, each held to the room the Reader keeps (`--reader-min`), so the list pane is 336px at 1080px wide and 356px at 1100px, and the Reader takes the rest, with its reading column, or its reading column and side column together, centred. The List's filter rail and list pane are resizable from `--bp-medium` up, as Components, Pane handle describes. The List scrolls in its panes: its box reaches the window's end, and each pane shows its own scrollbar at its edge only when its content outgrows it, as the Reader and the Look panel do.

In every Style the Compact Grid is one ruled table: the cards share their hairlines, with no gap and no corner (`--grid-gap`, `--grid-rule`, `--card-hw`, `--card-r`), and the cards of a row stretch to one height (`--grid-align`). Comfortable Grid leaves `--s2` between cards in both directions. From `--bp-medium` up, Grid opens a Sheet with Previous and Next buttons outside it and an expand button in its Reader bar.

The Grid and every page keep a box `--frame-w` wide, centred in the app, made of the width cap `--grid-max` and `--frame-pad` at each side. `--grid-max` is 1,920px plus one Style hairline, 1,921px in Library and Workbench and 1,922px in Broadsheet. The content of the Grid and of every page starts on one line, and that line is the wordmark's whenever the room left of a classic scrollbar's gutter is not wider than the box; when it is wider, the content is centred in the box and the wordmark stays at the window's edge. Every page puts its heading, its Back link and its first field on that line.

A page's column keeps its own width, `--page-col` (880px), or `--page-settings` (1120px) on Settings, and starts at that edge instead of being centred; its prose and its form fields keep the reading measure.

A scrollbar moves none of this. The frame reserves the room of a classic scrollbar at the window's end whether or not the screen scrolls, and the Grid, every page and the sign-in screens, which scroll as a whole, reserve the same room inside it (`scrollbar-gutter: stable`). So the edges are the same on a short page and a long one, with and without a classic scrollbar, and they follow a change between classic and overlay scrollbars at once.

The app writes the bands it is under to `data-bp` (`--bp-phone`, `--bp-narrow` and `--bp-medium`). A container query on the app sets the Grid column count at 1440px. Both use the width of the app so a preview can draw the phone form inside a wide window. Under 480px every control grows to the 44px target (`--target`), with the exceptions the target rule under Do's and Don'ts lists.

### Named Rules
**The Still Root Rule.** The app root never scrolls. Each pane scrolls itself, and keeping an item in view scrolls only its own pane.

**The Own Width Rule.** Layout responds to the app's width through `data-bp` or a container query.

## Elevation & Depth

The system is flat with tonal layering, plus soft ambient shadows on things that sit above the page. List rows, Grid cards, panes, the summary box and the repository block are flat and separated by hairlines and the sunk surface; a Grid card answers hover by darkening its edge, never by lifting. The sheet's side buttons and the focused skip button carry the low shadow (`--shadow`). The Look panel, the Instance menu, the Reader sheet and the floating paste card carry the high shadow (`--shadow-lg`), over a dimming scrim where they cover the page. A strong hairline outlines the Reader sheet in every Theme. Broadsheet's floating layers have a single 1px edge and no shadow. The masthead has no shadow: a hairline parts it from the screen.

The paste card floats under the paste box at every width, in List and in Grid, so no row or card moves when it opens or closes. It covers whatever sits under the paste box while it shows: the filters in List's sidebar, the search field and the first rows in List under `--bp-medium` (1080px), and the search field or the first cards in Grid. In Grid, the Sheet keeps the card above the Reader, aligned with the paste box. At 1080px the card can cover the end of the Reader title. The cards of a saved Item and the failure cards close themselves or with Dismiss, and the reading card ends with the read. In List's sidebar, from 1080px up, the card adds to the sidebar's scroll height, so a window shorter than the card scrolls the sidebar. In List from 760px to 1079px nothing scrolls under the card, so the card is no taller than the room under the paste box and scrolls inside.

### Named Rules
**The Lifted Only Rule.** A shadow means the element sits above the page: a floating layer. Rows, Grid cards, panes and boxes inside the Reader stay flat.

## Shapes

Corners follow size: `r1` for small parts, `r4` for marks (swatches and the sheet's side buttons), `r2` for controls and `r3` for large containers. The Style sets all four, 2px in Library, so no control, mark or swatch is a pill; Grid cards have square corners at both Densities (`--card-r`). Edges are hairlines of the Style's weight (`--hw`, 1px in Library), and dashed hairlines mark placeholders and items still being processed.

## Components

### Buttons
A neutral button has no fill and a hairline outline in the control line colour, and takes the sunk fill on hover; `--btn-bg` holds the fill. The accent button (a full accent fill with on-accent text) is for a main action, such as the Add button beside the paste box, the main button of a paste card or of a form, Accept on a Proposal and the Save button in the Reader's Note box. On hover it mixes 10% of the ink into its fill (`--acc-hover`). A disabled or busy button draws its outline dashed (`--off-edge`) in the strong hairline colour, with muted text. The hover fill and edge change over `--dur-fade`, and at once under reduced motion. Changing Theme switches the fill together with the text so the label keeps its contrast. Focus draws a 2px accent-ink ring 2px outside the button. A press fills a neutral button with the press fill; an accent-filled button, a checked segment and a pressed chip keep their fill and show a 1px inner ring in the text colour of the fill. The danger button keeps the hover fill and shows a 1px inner ring, because its mark loses contrast on the press fill. In forced colours, a pressed filter and a checked segment draw `Highlight` with `HighlightText` and turn forced-colour adjustment off, because Chromium otherwise draws a backplate in the page colour behind their text, and keyboard focus on them draws its ring in `CanvasText`; open Grid cards keep their system border while pressed. Disabled buttons show no press. The names ending in pressed in the front matter mean the toggled state, and button-press and list-row-press mean the moment of the press.

### Chips
- **Filter chips:** the filter bar of Grid and the Highlights page draws each choice as a neutral button with its count; a pressed chip takes the full accent fill with on-accent text. The count keeps the room of two digits (`--count-w`) and ends at the chip's edge, so a chip keeps its width while its count changes below 100.
- **Tags:** a square colour swatch precedes the name. A long name wraps beside the swatch in List, Grid, the Reader and the Log. In the filter rail the name wraps and the count stays at the end. The Grid and Highlights filter bars use a native select that clips long names.

### Inputs / Fields
- **Hint:** a field's hint sits between its label and the field, so the browser's suggestion list does not cover it, and it stays while an error shows.
- **Required:** in a form that mixes required and optional fields, a required field's label ends with `*` and one line above the fields says what it means. A form whose fields are all required, or that has one field, keeps plain labels. A form with a field that is optional in only some of its states, such as the AI section's Effort and optional API key, keeps the marks in every state, so no field moves when the state changes.
- **Message line:** in Settings and in the Grok Bot step of Bot setup, a field that shows validation feedback keeps one line under it for its error or required line, so the buttons below stay where they are when that message appears or clears. The Scopes of Create token and the Model list keep the same line for their errors. A message that wraps takes more lines. A status under the field takes that place, so the field keeps no line while it shows one: the API key's notice that it was cleared, and the Model box's loading and stopped boxes. The Effort list, which shows no error, keeps no line, and neither does the model search field, which has a count line.
- **Focus:** the field's edge turns accent-ink and thickens with a 1px ring outside the border.
- **Choice list:** a long list of choices such as the models of a Provider is a `radiogroup` of native radio inputs in a box with the control line edge, one row per choice, at most seven `--target` rows tall before it scrolls. A row holds the name and, under it, a second line in the mono face and muted ink (the id beside a display name). A row is `--row-h` tall, which is `--target` under `--bp-phone`, and `--target` tall on a touch device; a name wraps and is never cut. The chosen row takes the soft accent tint, weight 600 and a 1px accent-ink edge, as the open List row does. A list over 20 choices has a filter field above it, and a line under the filter holds the count of matches, or says that only the first 100 show, or that none match. The help line above the list says when the names come from a documentation page. The reason a list is missing is a hairline box on the surface below the text box that replaces it, with the shared waiting line under the text while it loads.
- **Invalid:** once a person has used a field and the browser holds its value invalid, the field's edge thickens with a 1px ring in the control line colour. An empty required field also gets a line in the `warn` tone that says it is required, and a screen reader hears that line with the field's label when the field is left empty. The edge never turns `warn`.

### Navigation
- **Filter rail (List):** three groups in one order, each under its label: Source, Topic and Tag as rows that end in their count. Each row reserves two count digits (`--count-w`). At 100 its width can grow. A selected row takes the soft accent tint and weight 600. The tint measures under 3:1 against the rail, so the change to weight 600 is what shows the state. Topic and Tag collapse, and their headers have the height of a control, as every group label of the rail does.
- **Filter bar (Grid and the Highlights page):** the groups in the rail's order, each led by its label: Source as filter chips, then Topic and Tag. The Highlights page has the same three. Above `--bp-narrow` a Topic or Tag select has one width (`--sel-w`), so a long name is clipped and never widens the bar, and the three groups of Grid fit one line at `--grid-max` with counts of up to three digits. Under `--bp-narrow` each label sits on its own line, and a select fills the row under its label. A hairline parts two groups on one line, and a group that starts a line shows none, because the bar clips its start edge 8px out: past the focus ring and short of the hairline.
- **Sort control (List and Grid):** a native select at the end of the list head, after the item count, labelled "Sort order" for assistive technology and showing the chosen order: Newest saved, Oldest saved or Newest posted. It is a filter-bar select (`fl-sel`) at the row height, so it keeps the control line edge and the focus ring. Choosing an order starts a new read of the list and scrolls it to the top. The list head holds two lines for the count, which then ends in an ellipsis, so a longer count moves neither the control nor the list. The first line of the count sits level with the text of the control. Where the count would get less than `--sel-w` beside the control, as on a 320px phone or with enlarged text, the count takes the whole first row and the control sits under it. The Highlights page lays out its static "Newest first" label the same way, but holds the two lines only under `--bp-narrow`: on a wider screen a very long search can add a line and move its list.
- **Segmented controls:** a hairline frame in the strong hairline colour on the surface; a segment takes the sunk fill on hover, and the checked one the full accent fill with on-accent text.
- **Masthead:** the wordmark, then the page links Library, Today, Index, Highlights, Proposals and Log in muted Meta text at weight 500 (a demo Instance leaves Today out, because only the owner opens it), then the Look button and the Instance button at the row's end, on the page ground with a hairline under it. The wordmark starts `--frame-pad` from the window's left edge and the last button ends `--frame-pad` before its right edge, less a classic scrollbar's room, on every screen and at every width. A link turns ink on hover; the current page's link (`aria-current="page"`) is ink at weight 600 with a 2px accent-ink line on the bar's bottom edge. On the library the wordmark is the page's `h1`; elsewhere it is a link to the library. The Look button shows "Aa" in the wordmark's face. The Instance button reads "Instance" with a chevron and never shows the address. Under `--bp-narrow`, and at any wider width where the row does not fit (a larger browser font size, a wider Font), the links leave and a Menu button (three lines) takes the Instance button's place; the row is measured, not given a pixel width. The current page's link keeps its mark (weight 600 and the line) in forced-colours mode, where the line is drawn in the system text colour.
- **Instance menu:** a panel `--menu-w` wide, aligned to the Instance button's right edge, on the surface with `--r3` corners: a muted line that names the address the owner is signed in to, the links Instance settings, Agent tokens, Backup, Import and Bot setup, a hairline, and Sign out. Each row spans the panel, is `--ctl-h` tall (`--target`, 44px, under `--bp-narrow`, where the menu is a sheet), and takes the sunk fill on hover and the focus ring inside its edge. The entry of the screen on show, and in the sheet the page link of the current page, takes the accent tint, weight 600 and a 2px accent-ink line at its start, because the tint alone measures under 3:1 against the surface. Under `--bp-narrow` the Menu opens it as a sheet from the bottom with the page links first.
- **Look panel:** three Style tiles, a sample Item row and paragraph, and the remaining appearance controls, with Reset look in its footer. It holds no page links. From 760px it is a popover under the masthead Look button or centred in the Reader bar. The masthead popover stays where it opened until it closes, so a Font or a Style that moves the button does not move the choices under the pointer. With a larger browser font, a Font that switches the masthead to or from its Menu button can leave Aa up to 100px (a 28px font) to either side of the open panel. An open popover, the Instance menu's too, stays inside the window: it starts at least `--s4` in from the left edge and ends at least `--s4` above the bottom edge, and its body scrolls. Where the room under its bar cannot hold its footer and one row of controls, it opens as the sheet instead. Under 760px the panel is a sheet from the bottom. At a 16px root font in Chromium and WebKit (Firefox within 0.08px at 320 and 360px wide), the Style tiles and the Font select keep their places in the panel while the owner picks a Style, a Font or a Text size: a tile's letter keeps one line height, and the sample keeps room (`--sample-h`) for its tallest setting, so a shorter sample leaves space under its text. At a 12px root the select can still move by up to 15px (320px wide, and 800px and up), and at a 20px root by up to 59px (320px wide) or 29px (360px). Each is less than without the room. A focused control that a shorter panel would hide scrolls back into view, and it keeps focus when the panel changes between popover and sheet.
- **Layout toggle:** a segmented control of two radio segments, an icon (rows for List, a grid for Grid) with the word List or Grid from `--bp-narrow` up, beside the search field. The segments are `--ctl-h` squares with the icon alone under `--bp-narrow` (44px on a phone), so the control is `--ctl-h` plus its frame tall. Hover or keyboard focus opens a tooltip with the word below the segment, on the surface with the strong hairline and the high shadow. Escape hides it, also while the search field has focus, until the pointer or focus returns to a segment. The control stays while the library is empty.
- **Settings rail:** one link per section of Settings, in muted Meta text at weight 500, each a whole row `--row-h` tall, and `--target` (44px) tall on a touch device. The section in view takes the accent tint, weight 600 and a 1px accent-ink edge round the whole row, as the open List row does, and `aria-current="location"`. The rows hang `--s3` into the frame's padding, so their text starts on the page's content line, which is the wordmark's left edge unless the room left of the scrollbar's gutter is wider than the frame. Under `--bp-narrow` the rail is a button, "Jump to section", pinned under the masthead, that opens the list as a panel of 44px rows on the surface with the strong hairline and the high shadow.
- **Command:** a copyable command is a code box that wraps and never scrolls sideways, with a Copy button at its end (under it below `--bp-narrow`).
- **Page head:** a page's `h1` at Display size, left-aligned, with `--s6` above and `--s5` below and no bar; a Topic page puts a link back to the Index above it. The heading takes focus when the page opens.
- **Reader bar:** one row that sticks to the top of the Reader. In the List's Reader pane its controls stay within `--reader-bar-w` (960px), centred in the pane, and its bottom rule and progress line span the pane. As it narrows it drops, in order, the key hint, the button labels, the comments total and the word on Back. A 2px accent line along its bottom edge shows reading progress. Aa is the outlined button in the bar; Comments, Open and Delete are plain buttons that take the sunk fill on hover. While the labels are dropped, Open and Delete show their word in the Layout toggle's tooltip, below the control on hover and keyboard focus, one tooltip at a time, aligned to the control's right edge so it stays in the bar. Escape hides it until the pointer or focus enters a control again, without closing the Reader. The bar leaves out the Comments button while Contents shows and lists the comments.

### Pane handle
A handle parts the filter rail from the list pane, and the list pane from the Reader, in List from `--bp-medium` (1080px) up. It is a separator: a person drags it, steps it with the arrow keys (`Home` and `End` go to the pane's smallest and largest width) and resets it with a double press or `Enter`; `Escape` during a drag puts the pane back where the drag began. It stays on screen at every width from 1080px up, also when its pane cannot move, and there is none under 1080px. The filters handle waits only while the rail shows no Source row (loading, an empty library).

At rest it draws a grip of `--grip-dot` squares parted by `--grip-gap`, in the control line colour (3:1 or more against the page and both surfaces), on the divider and vertically centred. Hover turns the grip to ink (`--text`) and draws a `--split-line` line the height of the pane in the control line colour. Keyboard focus and a drag draw the grip and the line in accent ink; focus has no other ring, because the line is its mark, and forced colours draw it in `Highlight`, with a `CanvasText` outline while focused. The grip and the line stay on the divider on every pointer type.

With a mouse the hit area is the divider's own width and `--split-ahead` (8px) into the pane after it. On a touch device (`pointer: coarse`) it spans only the padding of the two panes beside the divider, so it covers no row control or picture and no row content moves: 41px at the filters handle (25px over the rail's padding and edge, 16px over the list pane's padding before a row's content) and 40px at the item list handle (16px over the list pane's padding, 24px over the Reader's). That is under `--target` (44px) and over the 24px that WCAG 2.5.8 asks for.

The rail never goes under its smallest width: the widest Source row on one line at two count digits, measured by the layout, plus the rail's padding, edge and a classic scrollbar's room, so no Source row wraps in any Style, Font, Text size, Density or count. The rail is at most `--rail-max`, the list pane `--list-min` to `--list-max`, and the Reader keeps `--reader-min`. A pane the owner never moved is at its default, `--rail-w` or `--list-w`, which follows the window; a reset returns to it, and a moved pane keeps its width through a resize. When the room is short the list pane shrinks first, then the rail, and the Reader shrinks below `--reader-min` only when both are at their smallest width. The widths are saved in the browser and are no Look setting. The app has no `dir="rtl"`, so the widths are measured from the left. At the list pane's smallest width the search field's placeholder ends in an ellipsis; no other field has one.

### List row (signature)
A List row opens with the kept bar and the Kept strip. The kept bar is a 3px line of accent along the row's top edge, as wide as the ratio the Kept strip's count reads once a Digest covers the thread (`--kept`; 100 comments · 5 kept draws a 5% bar), and empty before that or on an Item without comments. The Kept strip follows: the Source, the place (a community, a handle, a repository or a domain) and the comment count, in the mono face at the label size in muted ink, parted by small squares. A Reddit Item whose community is known names the community without the Source. The strip wraps between its parts and is never cut, and no wrapped line of the strip or the byline starts with a square: each square sits in the gap before its part, out of the text flow, and the line's start edge clips it (`overflow-x: clip`). The title follows. When the Items list supplies `highlightLine`, its text follows the title in muted body type with an accent rule at the leading edge. It uses its own text direction and ends in an ellipsis when it exceeds one line. Next come the Tags and the byline: the author (not when the strip already names it: an X post whose link names its author), the saved time, or under Newest posted the posted time of an Item that has one, the reading time for an Article with a known word count, the Topic and a repository's stars. For a repository the strip shows GitHub and the language when present, and the byline shows owner/name. Beside the title and byline sits the 40px stored picture, or, with no stored picture and Card images On, a tile of the Topic tint (`--tint` of the Topic's hue in the sunk surface; the hue comes from the Tag hues, hashed from the Topic's name, at the Tag chroma) with the Source mark and no text, at every Density. The thumbnail uses the same picture fit and loading state as the Grid card.

An Item the owner has read into carries the reading-progress line, a 2px accent line along the row's bottom edge, as wide as the share the owner scrolled through the Reader (`--progress`, 0 to 1; a Reader scrolled to half draws a half-width line), drawn like the Reader bar's progress line. An Item never opened has no line, and an Item that fits on one screen draws a full line once the Reader has opened it. Under forced colours it is `CanvasText`. A screen reader gets the text "Reached 50%" in place of the picture of the line.

The open row takes the soft accent tint and a 1px accent-ink edge round the whole row, so shape tells it apart from hover. A focused row draws its 2px accent-ink ring inside its own edge, because the pane that scrolls the list clips anything drawn outside a row; on the open row the ring sits just in from the edge, so both stay visible. Under forced colours the open row keeps a 1px Highlight edge and its focus ring sits inside that edge, and the open Grid card takes a 3px Highlight border.

### Grid card
A Grid card holds the same parts as a List row in a column: the kept bar, the reading-progress line along the card's bottom edge, and the Kept strip, the stored picture in a 16:10 box, the title, the newest Highlight when present, the Tags and the byline. With Card images Off, the Summary sits between the Tags and the byline. Cards in one row align their Kept strips, pictures, title cells, Tags, Summaries and bylines. The title cell includes the optional Highlight. A card without one can have space below its title beside a card with a Highlight. With Card images On, a card with no stored picture shows its cover in the same box. The title shows up to two lines. In List and Grid, the first line of the newest Highlight sits directly under the title with an accent rule at its leading edge. Tags follow with the same swatches as the Reader. The Summary shows up to two lines. Bylines align at the bottom, above a shared line for a status message or a retry button when present. On hover its edge darkens to the control line; the open card takes the soft accent tint and the 1px accent-ink edge, like the open row, and keyboard focus draws the 2px ring inside the card. A stored picture up to 600px on its longer side appears whole and centred on the sunk surface. It shrinks to fit and never grows beyond its original size. Larger pictures fill the box from the top left. While a new picture loads, only the sunk surface shows. Even a large picture appears in one piece when it finishes loading.

### Reader (signature)
The Reader header opens with the kept bar's rule: a hairline as wide as the column, holding the 3px accent part as wide as the share the Kept strip reads (`--kept`), so the List row and the Reader draw the same ratio. The title follows. Under it one meta line holds the Kept strip's parts in the mono face at the label size, then the author, the posted time and the saved time in the UI face, all in muted ink and parted by the strip's small squares, with the same clipped start edge so no wrapped line starts with a square. For an X Item with a stored author, the line names that author and no place, so a handle in the link that differs from the author, or an `x.com/i/status` link, never shows. The X byline repeats the handle below the Original post heading. The Topic link and the Tags sit on their own line under it, and the link a Reddit link post points at follows in the mono face in accent ink; on a phone its tap area keeps the 44px target. A long unbroken word in the Topic, the Summary or a Key point wraps inside the column. Under forced colours the squares and the waiting line turn `CanvasText`, and the kept rule is a full line with no share, because forced colours drop the gradient that draws the share; the strip's count still says it.

The X byline groups the author picture, display name and @handle in one ink-coloured profile link. The picture uses `--avatar` and sits before the name in the direction of the post text. A neutral person tile takes its place when unavailable. The official X logo uses `--x-logo`, black on Light and Sepia and white on Dark, at the upper right. The timestamp and "View on X" link to the post. All three links have a 44px phone target.


The summary box is a flat surface box with a hairline edge and the large corner, padded 16px by 24px. "Summary" and "Key points" label its two parts in the label style, and each key point opens with a 6px accent square (`--bullet`). While an Item's first Digest is being written and no retry is offered, the box is dashed and holds the "Summary" label, the pending message and the waiting line: a line of the Style's hairline weight (`--hw`: 1px, and 2px in Broadsheet) with a 30% accent part that sweeps across it and stays still under reduced motion. In every other pending case, such as a later Digest, the pending message is a note with no waiting line, after the box of an earlier Digest when there is one. In the sheet both boxes lose their edge and keep a rule below. The note that opens the comments, such as the one for a thread that no Digest covers, sits in a hairline box on the surface. Section counts such as "64 comments · 5 kept" are muted and regular weight beside the heading. Reader notes are upright, never italic. A quote in post text has a 1px rule at its start and upright text.

A Reader at least as wide as the measure, `--s6`, the side column (`--side-w`, 320px) and the side padding together puts the side column beside the reading column, and the two columns are centred together. The side column holds Contents, the Highlights list and the Note box, top to bottom, and keeps its `--side-w` track while the Item loads, so the title never moves. Their headings take the label style of "Summary" and "Key points" in the summary box: muted ink, the interface font at label size, weight 600, uppercase, with the label's letter spacing and normal word spacing. Contents shows with 2 or more entries. It lists the Item's sections, and under the post text's entry the post text's own headings, each deeper level indented one step (`--s3`). The entries are muted at weight 500, and the one being read is marked as the masthead marks the current page: ink at weight 600 with a 2px accent-ink line under it, the only entry in ink. A list taller than the room scrolls in its own box, with room for at least `--contents-rows` (4) rows under its heading, and keeps the marked entry in view, so the Highlights list and the Note box stay on screen. Hovering another entry underlines it and leaves it muted, so the marked entry stays the only one in ink. A Highlights row clamps its quote to 3 lines beside a plain Remove in muted ink, and with no Highlight on an Item that has text to select, the list holds one muted line on how to keep one. An empty Note field is one line tall and takes `--note-lines` (3) lines while it has focus and while it holds unsaved text. A saved Note keeps the 3-line box. The field keeps the control line edge, which is 3:1 against the page, and grows with its text where the browser supports `field-sizing`. The side column sticks under the Reader bar, `--s5` below it, and scrolls on its own when it is taller than the visible area. The Sheet always shows one column, in which the Highlights list and the Note box follow the comments, as in a narrow Reader. The Related Items come before the comments.

### Pages
The Topic page, the Today page, the Index, the Log, the Highlights page, the Proposals page, Settings, Import and Bot setup share one shell: the masthead, then the page heading over one column that starts on the Grid's content line (`--page-col`, `--page-settings` on Settings). On Settings a hairline rule parts each section from the next, so the page reads as one ruled ledger, and a rail (`--settings-rail`, 200px) at the start lists the sections beside it. Each section is two columns: its heading and description (`--sec-head-w`, 280px) at the start, its controls at the end, and under `--bp-medium` they stack. A term and its value in the X posts status sit in two columns, the term `--sec-name-w` (140px) wide. Topic overview and Known disagreements paragraphs and each help line wrap at `--measure-help`, `--help-chars` (75) average characters at `--char-width`, which holds about 75 characters of the default Font. The rows of the Topic page, the Today page, the Index and the Highlights page are parted by hairlines; their metadata is in the strip face, and the summary of a Topic page row and the overview line of an Index row are at the list body size, under the title. The title link of a Highlights page entry is `--row-h` tall, and `--target` (44px) tall on a touch device. A notice on a page, such as the one that asks for a Provider on Import, and the list of skipped rows on Import are hairline boxes on the surface, never a bar down one side. A quoted Highlight on the Highlights and Proposals pages has a rule on its start edge: the Style's hairline. The sign-in, setup and owner key reset screens hold one box under the wordmark.

The Today page has two sections under its heading, each a list head over the rows of a Topic page: the Source, the saved time, the title and, when a Digest wrote one, the Summary. The older Item comes first, under "One older item", so a long day of saves never pushes it below the fold. The Items saved since 00:00 UTC follow under their count, with Load more past one page. A section with nothing to list is an empty state in its place, so the page can show two empty states in a row.

### Log table
The Log is a table under its list head, with the columns Time, Change, Subject and Details and a hairline under each row. Each local date has one table body under its day heading, set in `--f-mono` at Meta size and weight 600. The Time cell is in the strip face. The first column's text starts on the page column's start edge, the Grid's content line.

A link in a cell, a subject or a name in Details, takes `--lg-link-w` (600) and the rest of the table takes `--lg-w` (400), in every Style and Font, so a linked and an unlinked subject differ at rest; these two do not follow `--dw-soft`, which the Font sets. A link takes accent ink and an underline on hover and keyboard focus. At rest no link is underlined. A link is `--row-h` tall, and `--target` (44px) tall and wide on a phone or a touch device, so a press lands. A long name breaks inside its cell and never widens the table. Under `--bp-narrow` the header row is hidden from sight and stays in the page for assistive technology, and each entry stacks: the time and the change on one line, then the subject, then the details.

### Import
Import has two labelled parts in one column of `--measure-help`: the Links field, with Start import under it, and a file choice below a hairline rule. Start import stays on the screen as an unavailable button while the list holds no link, while the list is checked and while a file is read. A help line beside it says which, and counts the ready links once the list is checked. On a phone the help line takes `--import-help-w`, so the button keeps its width while the text changes. The skipped lines show in hairline notices at the end of the page, after the run's result and the other notices, where they move no control. The cost is that they can sit well below the Links field.

### Empty state
The AI section of Settings shows the same hairline notice as Import while no Provider is saved, above the Provider control.

An empty state is one heading at Headline size, one line and, where a place helps, one link. It is left-aligned on its column's start edge, with no icon and no centring. The library in List and in Grid, the Index, the Log, the Proposals page, the Highlights page, the Today page and a Topic page all draw it. With no Provider, the empty library keeps its Paste guidance and adds the Provider explanation in the same paragraph, followed by the AI settings link. In a library with Items, a paragraph and link follow the list on the same start edge as an empty state and span the Grid.

### Comment tree (signature)
Kept comments nest with an indent per level that is capped, so deep threads stay readable. Context stubs, dropped parent comments shown as one line so a kept reply under them still reads correctly, are muted, one line, and dashed when they have a box; the stub's label, such as "Not shown", is in the mono face, and its preview text is upright. A long unbroken commenter name wraps inside the comment's head. When a comment's author also wrote the post, an OP mark follows the name: the label size at weight 700, on the accent's soft tint, with `--r1` corners.

### Motion
Opening an Item in a Reader that covers the library (every Reader in Grid, and every layout under `--bp-narrow`) grows its card or row into the Reader over `--dur-move` with `--ease-move`, and closing runs it back into the same place. In Grid, the card's picture or Cover fades into the Reader surface while its title moves into the Reader title. The List's Reader pane runs no move. Fades and small turns take `--dur-fade`. Under reduced motion the views cross-fade in place, the spinner and shimmer stop, and the filter chevron stops turning.

## Do's and Don'ts

### Do:
- **Do** take every value from a token in `design/system/tokens.css`. The only literals are the [literal values](DESIGN.md#literal-values).
- **Do** add a new Look option as a `data-*` rule on the app root that lists only the tokens it changes, add the option id to `LOOK_SETTINGS` in `src/core/contract/look-contract.ts`, and add its label to the settings table in `design/system/settings-table.ts`.
- **Do** keep every text and background pair at 4.5:1 or more, and every mark, icon and border a person needs to see a control or its state at 3:1 or more, in every theme with every accent and Style.
- **Do** draw the edge in the control line colour (`--ctl-line`) when the edge is what shows the control, such as a field. It measures 3:1 or more against the page, the surfaces and the open row's tint, in every theme with every accent. The hairline colours (`--line`, `--line-2`) measure 1.2 to 2.1:1 against the page and both surfaces, so they only separate regions or edge a control that shows visible text. Both figures are WCAG relative-luminance ratios computed from the OKLCH values in `tokens.css`.
- **Do** make every target at least 44px under 480px, except the width of a link or a Highlight mark in the text of a rendered post or comment (`.md`), a code block included. Each keeps the width of its text, so two marks side by side never share a tap area, and `--link-pad` sets its height. A mark that wraps a picture has the picture's size (WCAG 2.2 SC 2.5.8, [Inline exception](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)).
- **Do** mark the open row and the open Grid card with their accent-ink edge as well as their tint.
- **Do** give every animation a reduced-motion form.
- **Do** keep the reading column at the Text width setting's measure, and keep the Kept strip text-only, never on a picture.

### Don't:
- **Don't** set any text under 12px.
- **Don't** build a social feed's chrome: vote arrows, avatars ahead of an item's title in the list, or engagement counts as the loudest thing on a row.
- **Don't** build a SaaS dashboard: gradient hero cards, number tiles, or icons in coloured circles.
- **Don't** fill an area larger than a control with the full accent. Use the soft tint.
- **Don't** scroll the app root, and don't use media queries for width. Read `data-bp` or query the app container.
- **Don't** give List rows, Grid cards, panes or Reader boxes an elevation shadow.

### Literal values

These literal values stay in the component styles, on purpose:

- The 1px rings (a box-shadow) of a focused, invalid, pressed or disabled control and of an open List row and Grid card, the 1px forced-colours outline of an open List row, the 1px comment indent guides and phone reply rail, the gaps between filter segments and rows, the 3px swatch inner ring, the 3px forced-colours borders of an open Grid card and of a phone reply rail, and the 2px focus ring, its offset, the 2px and 3px offsets of the read mark's hover and focus rings, the progress line, the line under the masthead's current page link and at the start of the Instance menu's current entry, and the segmented controls' inset.
- The 1.5 step between a row's title and its byline (one and a half `--s1`, times `--k`).
- The swatch's 2px border and the 2px overlay that covers it, the 2px outline that marks the chosen swatch under forced colours, and the 24rem panel width under which the Look panel stacks each label above its control, plus the Grid's 1440px threshold for four columns (a container query's size cannot read a custom property).
- Font weights (400 to 700), SVG stroke widths (1.8, and 1.4 on the large empty-state icons), opacity and brightness steps (0.45, 0.9).
- Geometry: 100%, 50%, -50%, rotations, grid line numbers, the 85% height of a phone panel sheet and the fade-out stops of folded text.
- Text-relative sizes in em: the Markdown rhythm in post text (0.2em to 1.8em), list indents (1.2em, 1.3em), the position text's width (4.6em), the settings label column (7.5em), the empty-state width (34em), the filter rail's column minimum (15em), the 14em flex basis of a text block that wraps under its neighbour (the settings footnote, a token row's name, the revealed token).
- 1lh, the height of one line of text: the cover's mask and height rounding, a ghost row's line, the list header's height, the margin that centres the read mark on the kept strip and the room the strip keeps for it, the offset that centres the square before a strip or byline part on the part's first line, the padding that centres the revealed token in a field-high box, the margin that centres a tag's dot on the first line of its name.
- 100vw in the maximum width of the Look panel, the Instance menu and a confirmation dialog.
- The 2px underline offset of links and text buttons, and the 1px side padding of a highlighted match.
- Percentage widths of loading placeholders: 60% for the second line of a skeleton, 40% and 70% for a ghost row's lines, and the 30% accent part of the line under a Summary that is being written.
- The 1px box that visually hides text kept for screen readers, and the 2px side padding of the reader bar's phone position text.

## Brand Brief

[The product brief](PRODUCT.md#brand-brief) owns the idea, the signature element (the Kept strip), the voice and what a Style is.

Chosen direction: Quarto. Its default accent, Moss, is one of the five Accent hues, so the brand needs no new hue. It reads in a grotesque because a serif brand would leave Broadsheet no reading face of its own, and the Font setting would hold 3 choices instead of 4.

The app differs from this section in these places:

- **Contrast check.** No check measures every combination of Style, Theme, Accent and Font ([Testing](docs/testing.md#what-no-check-covers)). That check is still a target.
- **Selected state.** The current entry of the Instance menu, and in the phone sheet the current page's link, carry a 2px accent-ink line at their start (Components, Navigation).
- **Agent work.** A processing List row or Grid card shows an indeterminate progress line at its foot: a 3px hairline (`--kept-h`) whose track is the line colour and whose accent-ink part, 30% of the track, sweeps along it over `--loop-pulse`, as the Reader's waiting line does. Under reduced motion the accent-ink part stays still at the start, and under forced colours the line is `CanvasText`. The line sits outside the row's flow, so it never changes the row's height, and it sits above the Item's reading progress bar, never over it, in compact and comfortable List, in Grid with Card images on and off, and under forced colours, with a gap of 1px in compact and 3px in comfortable. In Grid it starts the note track, above the pending or waiting line. Measured on 15 December 2026 from the resolved tokens across all 3 Themes, 3 Styles and 5 Accents, accent ink measures 4.2:1 or more against the track and 4.8:1 or more against the page, the surface, the sunk surface and the selected-row tint. A row that is processing with no title and no wait, of any Source but X, which is a first read or Try again on a saved Item that still has no title, also draws a status line with a spinner beside the status words. The line has the geometry of the failure line for "Couldn’t reach the website": the same message box and a hidden Try again, so that the network failure replaces it in place at every width, Style, Font and Text size. A Digest, a refresh and an X success keep the row's height too when the content stays the same. A longer failure message, the GitHub token refusal and every X failure take their own height. Every other processing row (one that already shows its title, a waiting row, an X row) adds no processing reservation: it draws nothing that takes room while it processes, though its waiting or failure line can still change its height, and its status words stay hidden from sight unless the Item is waiting. A waiting row drops its waiting line when it ends, as it did before. The first read of an Item changes the row height by the content that arrives. The paste card shows a spinner beside its status words, whether they name the read, the Digest or a wait. The Reader draws a waiting line only in the case that Components, Reader, states.

Where the app and this section differ, a change to the app follows the earlier sections.

Quarto's neutral hue and chroma, faces, default accent, corners, hairlines, shadows, button fill and Tag drawing make up the Library Style and the brand's components. Quarto's table below is built on the lightness steps of the Light and Dark Themes. Sepia keeps its own warm paper and ink and its own accent lightness and chroma, so it ignores Quarto's neutral hue and chroma. It takes the rest of Quarto: the faces, the default accent's hue, the corners, the hairlines, the shadows, the button fill and the Tag drawing.

### Shape language

- Controls, fields, cards, boxes and panels are square or nearly square: every corner is 0 to 4px (`--r1` to `--r3`). No control, Tag, mark or swatch is a stadium, a shape whose corner is half its height, so the brand draws no pills.
- Hairlines draw the structure: a row divider, a card edge, the rule above the Kept strip. Tone (page, surface, sunk surface) separates regions where a line would be noise.
- Marks are squares: the Accent swatch and a Tag's colour mark.
- A selected or open row, card or box never shows that state with a bar down one side. It uses its fill, its text weight or an edge round the whole part. A rule that marks content stays: beside a quote, beside the newest Highlight on a row or card, and beside a deep reply on a phone.

### Colour world

- The page is cool or neutral. The brand names one neutral hue and chroma (`--nh`, `--nc`), and a Style keeps the chroma at 0.008 or less. Every neutral of Light and Dark is the Theme's lightness step at that hue and chroma, and the Light surface takes half the chroma. Sepia stays the one warm Theme, as a reading choice.
- List and Grid share one neutral world, and neither tilts the greys its own way.
- The One Accent Rule and the Theme Owns Lightness Rule (Colors, above) apply. The brand names its default accent hue, and the Theme sets the accent's lightness and chroma for every hue.

### Faces

- Three roles: a UI face for titles, labels and controls; a reading face for post, comment and summary text, which may be the UI face; and a monospaced face for the Kept strip and code.
- Every bundled font is served from the Instance, so its licence must allow self-hosting: each face named in the Brand Brief is under the SIL Open Font License 1.1 and is published on Fontsource, where the app takes its faces from. `pnpm run check:faces` checks that every Font stack in the tokens, and the wordmark's, starts with a face the app loads.
- The Font setting offers four pairs. Three are the pairs of the three Styles, and choosing a Style writes its pair into the setting. The fourth is chosen for legibility: Atkinson Hyperlegible Next for the UI and reading text, and Atkinson Hyperlegible Mono for the Kept strip and code. Both are under the SIL OFL 1.1, from [Google Fonts](https://github.com/google/fonts), and on Fontsource as variable fonts with weights 200 to 800 and an italic. The owner can choose any of the four under any Style. The Plain Panel Rule (Typography, above) applies.

### Motion

- One orchestrated move: a Reader that covers the library grows out of the Item's row or card, as Components, Motion, says.
- Fades and small turns take `--dur-fade`. A card stays still on hover: its edge darkens instead of lifting. Lists never enter in a staggered cascade. Agent work shows as a status word and a hairline, never as a glow or a sparkle.
- Every move has the reduced-motion form the Motion rule above describes.

### Covers

- With Card images On, an Item with no stored picture, or with one that fails to load, gets a cover in the Grid card, in the same 16:10 box as a stored picture. Its List row shows a 40px tile in place of the picture, with the Topic tint and the Source mark and no text, at every Density.
- A cover holds text, the Source mark and, once the Item has a Topic, the Topic tint, and nothing else. The text starts at the top left and fades out at the bottom. Each paragraph follows its own text direction beside the Source mark.
- The cover's text is the first of these that the Item has:
  1. A repository's description and the opening lines of the post text, in that order. Either one can show alone. An Article's cover shows its first paragraph.
  2. For a Reddit Item without post text, the first Kept comment of the published Digest, under its author's name.
  3. The host and pathname of the link. Until a Digest selects a comment, a Reddit Item without post text shows these.
- An X Item's cover leaves out the Quote chain: its text stops where the quoted posts start.
- The description, the post text and the comment lose an opening that repeats the title, and when nothing is left, the next step applies. The host and pathname stay even when they repeat the fallback title of a Link-only Item.
- The text takes three faces: the reading face for the description, the post text and the comment, the UI face for the comment's author, and the monospaced face for the host and pathname.
- A cover draws no strip of its own. The Kept strip of the card already names the community or the Source, the handle, the language or the domain, and counts a thread's comments.
- A repository's stars and an Article's reading time sit on the card's line under the title, with the author and the date.
- Covers omit query strings, vote arrows and like counts. Cover text stays at least 12px.
- Covers are hidden from assistive technology. The card link names the Item and the Reader supplies the full text and comments.

### What no Style may change

This is the one list of what makes the brand:

- The wordmark and the icon
- The Kept strip
- Where a cover sits and how it is drawn, wherever Card images shows one
- Where every pane, bar and control sits in List, Grid and the Reader
- The parts of every component (a List row, a Grid card, the Reader header, the summary box, the comment tree, a button, a field, a Tag)
- The type scale, the One Reading Size Rule and the 12px floor
- The shape language above
- The Theme's lightness steps and the contrast floor
- The motion
- The voice

A setting still changes what it names. With Card images Off, a List row and a Grid card draw no cover and load none, and the Kept strip stays: it opens the row, and it opens the card above the title.

### Tokens a Style may set

| Token | What it sets | Allowed values |
|---|---|---|
| `--nh`, `--nc` | hue and chroma of the neutrals in Light and Dark | chroma 0 to 0.008 |
| `--r1`, `--r2`, `--r3`, `--r4` | corners of small parts, controls, containers and marks | 0 to 4px |
| `--hw` | the weight of row dividers, card edges and rules | 1px or 2px |
| `--shadow`, `--shadow-lg` | a shadow, or none | the brand's soft shadow, or none with a 1px strong-hairline edge on floating layers |
| `--btn-bg`, `--chip-edge`, `--chip-hover`, `--chip-w`, `--off-edge` | how a neutral button and a filter chip are drawn | outline, sunk fill or surface fill; a dashed or solid disabled outline |
| `--acc-hover`, `--acc-lift` | how the accent button answers hover | its fill mixed toward the ink, or a brightness lift; the label keeps 4.5:1 |
| `--seg-bg`, `--seg-lift` | the ground and hover fill of segmented controls | the surface or the sunk fill |

A Style also writes a Font and an Accent into the settings. These are setting values, not tokens. Every other token belongs to the brand or to a Theme, and the lightness of every neutral and of the accent belongs to the Theme. The contrast floor applies to every combination of Style, Theme, Accent and Font.

### Quarto

A technical monograph: one grotesque family, a ruled matrix of hairlines, and a green ink.

Quarto is drawn as a whole component kit on synthetic Items in the prototype ([the kits README](design/prototype/kits/README.md)): buttons, fields, chips, the List row, the Grid card with a cover, the Reader header, the summary box, the comment tree and the Settings panel, in List, Grid and the Reader, in every Theme. It also says what the two other Styles set on it; the app implements them as Broadsheet and Workbench. Quarto copies no reference: it takes techniques, and its Sources line names the public page each came from.

The table below is the Theme's lightness steps at Quarto's neutral hue and chroma and default accent hue. Each contrast figure is a WCAG 2 ratio of relative luminance, computed from the OKLCH value converted to sRGB. In Light and Dark, ink measures 10.8:1 or more and muted ink 5.6:1 or more on the page, the surface, the sunk surface and the accent soft tint. Accent ink measures 5.3:1 or more on those four, the control line 3.2:1 or more against them, text on the accent fill 5.4:1 or more, and the accent fill 4.8:1 or more as a mark on the page and both surfaces. Every value in the table lies inside sRGB. Across all five accents and the neutrals of all three Styles, the same pairs in Light and Dark have these lower bounds: 10.8:1 for ink, 5.5:1 for muted ink, 4.9:1 for accent ink, 3.2:1 for the control line, 5.0:1 for text on the accent fill and 4.4:1 for the accent fill as a mark. These are token colours at rest, not rendered components. [Decisions and evidence](docs/architecture/decisions-and-evidence.md#contrast-of-the-palette-tokens) records the method and the results.

| Token | Light | Dark |
|---|---|---|
| Page (`--bg`) | `oklch(0.976 0.005 180)` | `oklch(0.175 0.005 180)` |
| Surface | `oklch(0.995 0.0025 180)` | `oklch(0.215 0.005 180)` |
| Sunk surface | `oklch(0.948 0.005 180)` | `oklch(0.25 0.005 180)` |
| Hairline | `oklch(0.89 0.005 180)` | `oklch(0.31 0.005 180)` |
| Strong hairline | `oklch(0.80 0.005 180)` | `oklch(0.40 0.005 180)` |
| Control line | `oklch(0.60 0.005 180)` | `oklch(0.60 0.005 180)` |
| Ink | `oklch(0.22 0.005 180)` | `oklch(0.94 0.005 180)` |
| Muted ink | `oklch(0.46 0.005 180)` | `oklch(0.74 0.005 180)` |
| Accent fill | `oklch(0.50 0.14 145)` | `oklch(0.75 0.12 145)` |
| Accent ink | `oklch(0.47 0.14 145)` | `oklch(0.79 0.11 145)` |
| Accent soft | `oklch(0.935 0.035 145)` | `oklch(0.31 0.05 145)` |
| On accent | `oklch(0.99 0 0)` | `oklch(0.19 0.02 145)` |

- **Neutral world:** cool limestone, a grey with almost no colour: `--nh` 180, `--nc` 0.005.
- **Accent:** Moss, hue 145, one of the five accents, read here as a pine-green ink.
- **Wordmark and icon:** the Margin cut wordmark sets "Threadsift" in Schibsted Grotesk with an accent-ink rule under "sift". The icon is a square in the Light Theme's soft Moss tint. An ink bracket gathers two lines of a kept passage. The whole drawing fits inside the maskable icon's safe circle, so the favicon, manifest icons, Apple touch icon and Extension icons use the same drawing at every size. `pnpm run build:icons` renders them from the design system's icon source and tokens.
- **Faces:** Schibsted Grotesk for display, UI, titles and reading text, and Commit Mono for the Kept strip and code. Schibsted Grotesk: SIL OFL 1.1, from [Google Fonts](https://github.com/google/fonts), on Fontsource as a variable font. Commit Mono: SIL OFL 1.1, from [the Commit Mono repository](https://github.com/eigilnikolajsen/commit-mono), on Fontsource in static weights 200 to 700.
- **Corners:** 2px on controls and small parts. Grid cards use `--card-r`, 0 at both Densities.
- **Hairlines:** 1px everywhere. Compact Grid cards share their rules, with no gap between cells, so the grid reads as one ruled table.
- **Shadows:** none on the page. The Look panel, the Instance menu and the Reader sheet keep a 1px strong-hairline edge and the brand's soft high shadow.
- **Buttons:** a neutral button has no fill and a 1px control-line outline, and takes the sunk fill on hover. The main action is a solid accent fill.
- **Tags:** an 8px square in the Tag's hue before the name, in muted ink.
- **Kept strip:** Commit Mono at 12px in muted ink. It opens a List row and a Grid card, under a top rule that holds a 3px bar. Once a Digest covers the thread, the accent part of the bar is the ratio the strip's count reads (Kept comments over total, where total is the larger of the count the source reports and the comments saved), and the rest is hairline. Before that, and on an Item without comments, the rule is all hairline. In the Reader the header opens with the same rule and then the title, and the strip sits under the title, at the start of the line with the author and the date, because the `impeccable` craft floor bans a label above a heading and the design check would otherwise need an exception.
- **Covers:** the cover of the Covers section above, with the Topic tint mixed at 9% into the sunk surface.
- **Room for the other Styles:** Broadsheet sets 0 corners, the 2px hairline, no shadow on floating layers and a serif reading face, Source Serif 4. Workbench sets Commit Mono for the UI face and chroma 0.
- **Sources:** the grey 1px line that organizes the whole page comes from [Exhibition Magazine](https://styles.refero.design/style/597355de-6167-4f37-8f14-b3897919a94c). Depth from tonal steps instead of shadows, and small mono metadata, come from [Vercel](https://styles.refero.design/style/f24daf3a-d43f-4dec-85a9-8ac1d5148a03). Small squared buttons with a hairline outline variant come from [Stripe](https://styles.refero.design/style/48e5de76-05d5-4c4e-a269-c7c245b291ec). Cards with no radius and thin borders come from [Nofilter.space](https://styles.refero.design/style/4235ebdc-a070-46ef-abbf-692151449bea).
- **Risk:** it can read as austere and close to developer tools, and a reader who wants warmth finds none in Light.
