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

The look is not one preset. Every Look setting is a `data-*` attribute on the app root, and each option swaps a set of tokens; Theme and Layout are attributes on the same root. The sizes worked out from those tokens (the body, title, reading and display sizes, and the reading column, `--measure` and `--measure-read`) are declared again on every element where an input can change, because a custom property takes the values of the element that declares it. The tokens in this file record the default look: the Library Style, Light theme, the Library font pair (Schibsted Grotesk and Commit Mono), Moss accent, Medium text size, Medium text width, Compact density and the List layout. The front matter gives the Title line height for rows and cards. Related Item titles in the Reader use the text line height.

Density is compact by default, because a library with hundreds of saves needs many rows on screen, but the reading column never gets denser with it.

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

Sepia is the one warm Theme, and it ignores the neutral hue and chroma that a Style sets.

### Named Rules
**The One Accent Rule.** The accent is the one colour that marks selection, action and state. The tag hues, the paste card's status tones, the `warn` colour of field errors, time-limit warnings, delete buttons and the failure mark on an Item row, and the accent swatches in the Look panel are the only other colours in the chrome. A full accent fill covers nothing larger than a control, a dot or a bar. A larger selected area, such as the open row, takes the soft tint.

**The Theme Owns Lightness Rule.** An accent sets hue only. Each theme sets the accent's lightness and chroma (`--accent-lightness`, `--accent-chroma`, `--acc-ink`), so every accent meets the contrast floor in every theme without its own per-theme values.

## Typography

Until Commit Mono loads, `Mono Fallback`, a local Menlo or DejaVu Sans Mono, stands in. A device with neither font draws Courier New, which has the same character width as Commit Mono, before the system's mono face.

### Hierarchy
- **Wordmark** (`--t-brand`): "Threadsift" in Schibsted Grotesk. It uses the Display size of the layout without the Font's display factor, so no Font or Style changes the wordmark. It has no minimum against Headline, and only the 12px text floor holds it.
- **Display** (`--t-display`): the Reader title and the page headings such as Settings and Import. The Reader title and the page headings never go under `--rd-title-min` times Headline, so the Reader title stays the largest heading in the Reader and a page heading stays above the section headings on its page, in every Font and Style.
- **Headline** (`--t-h2`): Reader section headings such as Original post, Comments and README, the heading of an empty state, and the heading of each sign-in and setup screen.
- **Title** (`--t-title`): Item titles in rows and cards use `--lh-title` (1.25). Related Item titles in the Reader use the same Title role with `--lh-text` (1.5) so longer titles have room to wrap.
- **Body** (`--t-read`): post and comment text in the reading column, up to the measure that the Text width setting gives. The Reader's summary and key points use the same size at line height 1.5 (`--lh-text`).
- **Body list**: the interface text of fields, dialogs, page sections and the Highlights and Proposals lists. Comfortable density raises it.
- **Meta** (`--t-meta`): the app's default UI size, for metadata, buttons, filters and bylines.
- **Label** (`--t-label`, uppercase): names of controls, filter groups, settings groups and data fields such as Stars and Language.
- **Code** (`--t-code`): code blocks. Inline code keeps the size of the text around it.
- **Strip** (`--f-mono` at `--t-label`): the Kept strip, and the counts and times on the pages around it: every chip, segment and row count of the filters, the Index's Item counts, the metadata line of a Topic page row and a Highlights page entry, the time of a Highlights page entry and of a Log entry, and a Proposal's counts.

Type sizes are in rem, so the browser's own font size scales them, and the pixel values above are the ones at its default of 16px. Reading text keeps its 16px floor (`--t-floor`) at Small, and Headline keeps the floor divided by `--post-h-cap` (about 16.84px), so a heading inside a post is never under 16px; the minimum only takes effect at a browser font under about 13.5px. Label and meta text never scale with Text size, and every text size keeps a 12px floor (`--t-floor-ui`), so no text is under 12px at any browser font. Under 480px the text of the paste field and selects is at least 16px, because iOS Safari zooms the page when a focused field's text is smaller.

### Named Rules
**The One Reading Size Rule.** Post, comment and summary text share one size (`--t-read`). Headings inside a post render at that same size, but never over `--post-h-cap` (0.95) times Headline, so the Reader's section headings (`--t-h2`) always outrank them, at a Large Text size too, and the page reads in outline order.

**The Plain Panel Rule.** The Look panel controls keep the Library pair. Each Style tile shows its own type, and the sample follows the selected Font.

**The Open Word Rule.** Display, page and section headings and item titles take the Font's display letter and word spacing (`--display-tracking`, `--display-word-spacing`). The Library pair tightens the letters by 0.015em and opens each word space by 0.05em, so a tight grotesque title still reads as separate words. The headings of the Reader's side column are the one exception: they are labels in the label style, as the Reader's summary box draws them.

## Layout

Density never changes the Reader's post, comment and summary text (`--t-read`). The Highlights list and the Note box in the Reader, and the Highlights page, follow it.

The masthead never moves: on every screen and at every width its row spans the window, the wordmark starts `--frame-pad` from the window's left edge (`--s5`, and `--s4` under `--bp-narrow`) and the last button ends `--frame-pad` before the right edge, less the room of a classic scrollbar.

The List fills the window: its three panes have no cap, and the Reader takes the room the other two leave, with its reading column, or its reading column and side column together, centred. The List scrolls in its panes: its box reaches the window's end, and each pane shows its own scrollbar at its edge only when its content outgrows it, as the Reader and the Look panel do.

The Grid and every page keep a box `--frame-w` wide, centred in the app. The content of the Grid and of every page starts on one line, and that line is the wordmark's whenever the room left of a classic scrollbar's gutter is not wider than the box; when it is wider, the content is centred in the box and the wordmark stays at the window's edge. Every page puts its heading, its Back link and its first field on that line.

A page's column keeps its own width, `--page-col`, or `--page-settings` on Settings, and starts at that edge instead of being centred; its prose and its form fields keep the reading measure.

A scrollbar moves none of this. The edges are the same on a short page and a long one, with and without a classic scrollbar, and they follow a change between classic and overlay scrollbars at once.

Layout follows the width of the app, not of the window, so a preview can draw the phone form inside a wide window.

### Named Rules
**The Still Root Rule.** The app root never scrolls. Each pane scrolls itself, and keeping an item in view scrolls only its own pane.

**The Own Width Rule.** Layout responds to the app's width through `data-bp` or a container query.

## Elevation & Depth

The system is flat with tonal layering, plus soft ambient shadows on things that sit above the page. List rows, Grid cards, panes, the summary box and the repository block are flat and separated by hairlines and the sunk surface; a Grid card answers hover by darkening its edge, never by lifting. The sheet's side buttons and the focused skip button carry the low shadow (`--shadow`). The Look panel, the Instance menu, the Reader sheet and the floating paste card carry the high shadow (`--shadow-lg`), over a dimming scrim where they cover the page. A strong hairline outlines the Reader sheet in every Theme. The masthead has no shadow: a hairline parts it from the screen.

The paste card floats under the paste box at every width, in List and in Grid, so no row or card moves when it opens or closes. It covers whatever sits under the paste box while it shows: the filters in List's sidebar, the search field and the first rows in List under `--bp-medium` (1080px), and the search field or the first cards in Grid. In Grid, the Sheet keeps the card above the Reader, aligned with the paste box. At 1080px the card can cover the end of the Reader title. In List's sidebar, from 1080px up, the card adds to the sidebar's scroll height, so a window shorter than the card scrolls the sidebar. In List from 760px to 1079px nothing scrolls under the card, so the card is no taller than the room under the paste box and scrolls inside.

### Named Rules
**The Lifted Only Rule.** A shadow means the element sits above the page: a floating layer. Rows, Grid cards, panes and boxes inside the Reader stay flat.

## Shapes

Corners follow size: `r1` for small parts, `r4` for marks (swatches and the sheet's side buttons), `r2` for controls and `r3` for large containers. The Style sets all four. Edges are hairlines of the Style's weight (`--hw`), and dashed hairlines mark placeholders and items still being processed.

## Components

### Buttons
The accent button is for a main action, such as the Add button beside the paste box, the main button of a paste card or of a form, Accept on a Proposal and the Save button in the Reader's Note box. Changing Theme switches the fill together with the text so the label keeps its contrast. A press fills a neutral button with the press fill; an accent-filled button, a checked segment and a pressed chip keep their fill and show a 1px inner ring in the text colour of the fill. The danger button keeps the hover fill and shows a 1px inner ring, because its mark loses contrast on the press fill. In forced colours, a pressed filter and a checked segment draw `Highlight` with `HighlightText` and turn forced-colour adjustment off, because Chromium otherwise draws a backplate in the page colour behind their text, and keyboard focus on them draws its ring in `CanvasText`; open Grid cards keep their system border while pressed. Disabled buttons show no press. The names ending in pressed in the front matter mean the toggled state, and button-press and list-row-press mean the moment of the press.

### Chips
- **Filter chips:** the count keeps the room of two digits (`--count-w`), so a chip keeps its width while its count changes below 100.
- **Tags:** A long name wraps beside the swatch in List, Grid, the Reader and the Log. In the filter rail the name wraps and the count stays at the end. The Grid and Highlights filter bars use a native select that clips long names.

### Inputs / Fields
- **Hint:** a field's hint sits between its label and the field, so the browser's suggestion list does not cover it, and it stays while an error shows.
- **Required:** in a form that mixes required and optional fields, a required field's label ends with `*` and one line above the fields says what it means. A form whose fields are all required, or that has one field, keeps plain labels. A form with a field that is optional in only some of its states, such as the AI section's Effort and optional API key, keeps the marks in every state, so no field moves when the state changes.
- **Message line:** in Settings and in the Grok Bot step of Bot setup, a field that shows validation feedback keeps one line under it for its error or required line, so the buttons below stay where they are when that message appears or clears. The Scopes of Create token and the Model list keep the same line for their errors. A message that wraps takes more lines. A status under the field takes that place, so the field keeps no line while it shows one: the API key's notice that it was cleared, and the Model box's loading and stopped boxes. The Effort list, which shows no error, keeps no line, and neither does the model search field, which has a count line.
- **Choice list:** a long list of choices such as the models of a Provider is a `radiogroup` of native radio inputs. A name wraps and is never cut. The chosen row is drawn as the open List row is. A long list has a filter field above it, and a line under the filter holds the count of matches.
- **Invalid:** once a person has used a field and the browser holds its value invalid, the field's edge thickens with a 1px ring in the control line colour. An empty required field also gets a line in the `warn` tone that says it is required, and a screen reader hears that line with the field's label when the field is left empty. The edge never turns `warn`.

### Navigation
- **Filter rail (List):** three groups in one order: Source, Topic and Tag. A selected row takes the soft accent tint and weight 600. The tint measures under 3:1 against the rail, so the change to weight 600 is what shows the state. The group headers of Topic and Tag have the height of a control, as every group label of the rail does.
- **Filter bar (Grid and the Highlights page):** the groups are in the rail's order. Above `--bp-narrow` a Topic or Tag select has one width (`--sel-w`), so a long name is clipped and never widens the bar, and the three groups of Grid fit one line at `--grid-max` with counts of up to three digits. The bar clips its start edge 8px out, past the focus ring and short of the hairline, so a group that starts a line shows no separator.
- **Sort control (List and Grid):** a select at the end of the list head, after the item count. The list head holds two lines for the count, which then ends in an ellipsis, so a longer count moves neither the control nor the list. Where the count would get less than `--sel-w` beside the control, as on a 320px phone or with enlarged text, the count takes the whole first row and the control sits under it. The Highlights page lays out its static "Newest first" label the same way, but holds the two lines only under `--bp-narrow`: on a wider screen a very long search can add a line and move its list.
- **Masthead:** the Instance button reads "Instance" and never shows the address. Under `--bp-narrow`, and at any wider width where the row does not fit (a larger browser font size, a wider Font), the links leave and a Menu button takes the Instance button's place; the row is measured, not given a pixel width. The current page's link keeps its mark in forced-colours mode.
- **Instance menu:** the entry of the screen on show, and in the Menu button's menu the page link of the current page, carries an accent-ink line at its start as well as the accent tint and weight 600, because the tint alone measures under 3:1 against the surface.
- **Look panel:** it holds no page links. The masthead popover stays where it opened until it closes, so a Font or a Style that moves the button does not move the choices under the pointer. An open popover stays inside the window, and where the room under its bar cannot hold its footer and one row of controls, it opens as the sheet instead. The Instance menu opens under its button at every width and scrolls inside when the window is shorter than it. The sample keeps room (`--sample-h`) so that the controls under it keep their places; [Web app](docs/architecture/web-app.md#masthead-panels) holds the measured moves. A focused control that a shorter panel would hide scrolls back into view, and it keeps focus when the panel changes between popover and sheet.
- **Layout toggle:** under `--bp-narrow` the segments show the icon alone, and hover or keyboard focus shows the word in a tooltip. Escape hides it, also while the search field has focus, until the pointer or focus returns to a segment. The control stays while the library is empty.
- **Settings rail:** the section in view is marked as the open List row is, and carries `aria-current="location"`. The rows hang into the frame's padding, so their text starts on the page's content line.
- **Command:** a copyable command is a code box that wraps and never scrolls sideways.
- **Page head:** a page's heading takes focus when the page opens.
- **Reader bar:** one row that sticks to the top of the Reader. As it narrows it drops, in order, the button labels, the comments total and the word on Back. While the labels are dropped, Open and Delete show their word in the Layout toggle's tooltip, one at a time. Escape hides it until the pointer or focus enters a control again. The bar leaves out the Comments button while Contents shows and lists the comments.

### Pane handle
A handle parts the filter rail from the list pane, and the list pane from the Reader, in List from `--bp-medium` (1080px) up. It stays on screen at every width from 1080px up, also when its pane cannot move, and there is none under 1080px.

At rest it draws a grip in the control line colour (3:1 or more against the page and both surfaces) on the divider. Keyboard focus and a drag draw the grip and a line the height of the pane in accent ink; focus has no other ring, because the line is its mark.

On a touch device (`pointer: coarse`) the hit area spans only the padding of the two panes beside the divider, so it covers no row control or picture and no row content moves. That is under `--target` (44px) and over the 24px that WCAG 2.5.8 asks for.

The rail never goes under its smallest width: the widest Source row on one line at two count digits, measured by the layout, plus the rail's padding, edge and a classic scrollbar's room, so no Source row wraps in any Style, Font, Text size, Density or count. A pane the owner never moved is at its default, `--rail-w` or `--list-w`, which follows the window; a reset returns to it, and a moved pane keeps its width through a resize. When the room is short the list pane shrinks first, then the rail, and the Reader shrinks below `--reader-min` only when both are at their smallest width. At the list pane's smallest width the search field's placeholder ends in an ellipsis; no other field has one.

### List row (signature)
A List row opens with the Kept strip. A Reddit Item whose community is known names the community without the Source. The strip wraps between its parts and is never cut, and no wrapped line of the strip or the byline starts with a square. The byline does not name the author when the strip already names it, as for an X post whose link names its author. With no stored picture and Card images On, the row shows the tile that [Covers](DESIGN.md#covers) describes.

The open row takes the soft accent tint and an accent-ink edge round the whole row, so shape tells it apart from hover. A focused row draws its ring inside its own edge, because the pane that scrolls the list clips anything drawn outside a row; on the open row the ring sits just in from the edge, so both stay visible.

### Grid card
A Grid card holds the same parts as a List row in a column. Cards in one row align their Kept strips, pictures, title cells, Tags, Summaries and bylines. A stored picture up to 600px on its longer side appears whole and centred on the sunk surface. It shrinks to fit and never grows beyond its original size. Larger pictures fill the box from the top left. While a new picture loads, only the sunk surface shows. Even a large picture appears in one piece when it finishes loading.

### Reader (signature)
For an X Item with a stored author, the meta line under the title names that author and no place, so a handle in the link that differs from the author, or an `x.com/i/status` link, never shows. A long unbroken word in the Topic, the Summary or a Key point wraps inside the column.

The X byline is one profile link for the picture, the display name and the @handle. The official X logo uses `--x-logo`, black on Light and Sepia and white on Dark.

While an Item's first Digest is being written and no retry is offered, the summary box is dashed and holds the pending message and the waiting line. In every other pending case, such as a later Digest, the pending message is a note with no waiting line, after the box of an earlier Digest when there is one. Reader notes are upright, never italic.

A Reader wide enough for the reading column and the side column puts them side by side. The side column holds Contents, the Highlights list and the Note box, top to bottom, and keeps its track while the Item loads, so the title never moves. Contents marks the entry being read as the masthead marks the current page. A list taller than the room scrolls in its own box, with room for at least `--contents-rows` rows under its heading, and keeps the marked entry in view, so the Highlights list and the Note box stay on screen. The side column sticks under the Reader bar and scrolls on its own when it is taller than the visible area. The Sheet always shows one column, in which the Highlights list and the Note box follow the comments, as in a narrow Reader. The Related Items come before the comments.

### Pages
The Topic page, the Today page, the Index, the Log, the Highlights page, the Proposals page, Settings, Import and Bot setup share one shell: the masthead, then the page heading over one column that starts on the Grid's content line. Prose and help lines wrap at `--measure-help`, which holds about 75 characters of the default Font. A notice on a page is a hairline box on the surface, never a bar down one side.

On the Today page the older Item comes first, so a long day of saves never pushes it below the fold.

### Log table
The first column's text of the Log table starts on the page column's start edge, the Grid's content line.

A link in a cell, a subject or a name in Details, takes `--lg-link-w` and the rest of the table takes `--lg-w`, in every Style and Font, so a linked and an unlinked subject differ at rest; these two do not follow `--dw-soft`, which the Font sets. A link takes accent ink and an underline on hover and keyboard focus. At rest no link is underlined. A long name breaks inside its cell and never widens the table. Under `--bp-narrow` the header row is hidden from sight and stays in the page for assistive technology, and each entry stacks: the time and the change on one line, then the subject, then the details.

### Import
Start import stays on the screen as an unavailable button while the list holds no link, while the list is checked and while a file is read, and a help line beside it says which. On a phone the help line takes `--import-help-w`, so the button keeps its width while the text changes.

### Empty state
An empty state is one heading at Headline size, one line and, where a place helps, one link. It is left-aligned on its column's start edge, with no icon and no centring.

### Comment tree (signature)
Kept comments nest with an indent per level that is capped, so deep threads stay readable. Context stubs are muted, one line, and dashed when they have a box.

### Motion
Opening an Item in a Reader that covers the library (every Reader in Grid, and every layout under `--bp-narrow`) grows its card or row into the Reader over `--dur-move` with `--ease-move`, and closing runs it back into the same place. In Grid, the card's picture or Cover fades into the Reader surface while its title moves into the Reader title. The List's Reader pane runs no move. Fades and small turns take `--dur-fade`. Under reduced motion the views cross-fade in place, the spinner and shimmer stop, and the filter chevron stops turning.

## Do's and Don'ts

### Do:
- **Do** take every value from a token in `design/system/tokens.css` or in the [file of a Style](DESIGN.md#styles-with-their-own-file). The only literals are the [literal values](DESIGN.md#literal-values).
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
- **Don't** scroll the app root, and don't use media queries for width. Read `data-bp` or query the app container.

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

- **Contrast check.** No check measures every combination of Library, Broadsheet and Workbench with a Theme, Accent and Font ([Testing](docs/testing.md#what-no-check-covers)). That check is still a target.
- **Selected state.** The current entry of the Instance menu, and in the Menu button's menu the current page's link, carry a 2px accent-ink line at their start (Components, Navigation).
- **Agent work.** A processing List row or Grid card shows an indeterminate progress line at its foot. The line sits outside the row's flow, so it never changes the row's height, and it sits above the Item's reading progress bar, never over it. Measured on 15 December 2026 from the resolved tokens across all 3 Themes, 3 Styles and 5 Accents, accent ink measures 4.2:1 or more against the track and 4.8:1 or more against the page, the surface, the sunk surface and the selected-row tint. A processing Item with no title and no wait, of any Source but X, also shows its status words beside a spinner, with the geometry of the failure line for "Couldn’t reach the website", so that the network failure replaces it in place. Other processing rows keep their status words hidden unless the Item is waiting. A Digest, a refresh and an X success keep the row's height too when the content stays the same. A longer failure message, the GitHub token refusal and every X failure take their own height.

Where the app and this section differ, a change to the app follows the earlier sections.

Quarto's neutral hue and chroma, faces, default accent, corners, hairlines, shadows, button fill and Tag drawing make up the Library Style and the brand's components. Quarto's table below is built on the lightness steps of the Light and Dark Themes. Sepia keeps its own warm paper and ink and its own accent lightness and chroma, so it ignores Quarto's neutral hue and chroma. It takes the rest of Quarto: the faces, the default accent's hue, the corners, the hairlines, the shadows, the button fill and the Tag drawing.

### Shape language

- Controls, fields, cards, boxes and panels are square or nearly square: every corner is 0 to 4px (`--r1` to `--r3`). No control, Tag, mark or swatch is a stadium, a shape whose corner is half its height, so the brand draws no pills.
- Hairlines draw the structure: a row divider, a card edge. Tone (page, surface, sunk surface) separates regions where a line would be noise.
- Marks are squares: the Accent swatch and a Tag's colour mark.
- A selected or open row, card or box never shows that state with a bar down one side. It uses its fill, its text weight or an edge round the whole part. A rule that marks content stays: beside a quote, beside the newest Highlight on a row or card, and beside a deep reply on a phone.

### Colour world

- The page is cool or neutral. The brand names one neutral hue and chroma (`--nh`, `--nc`), and a Style keeps the chroma at 0.008 or less. Every neutral of Light and Dark is the Theme's lightness step at that hue and chroma, and the Light surface takes half the chroma. Sepia stays the one warm Theme, as a reading choice.
- List and Grid share one neutral world, and neither tilts the greys its own way.
- The One Accent Rule and the Theme Owns Lightness Rule (Colors, above) apply. The brand names its default accent hue, and the Theme sets the accent's lightness and chroma for every hue.

### Faces

- Three roles: a UI face for titles, labels and controls; a reading face for post, comment and summary text, which may be the UI face; and a monospaced face for the Kept strip and code.
- Every bundled font is served from the Instance, so its licence must allow self-hosting: each face named in the Brand Brief is under the SIL Open Font License 1.1 and is published on Fontsource, where the app takes its faces from.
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
- A repository's stars sit on the card's line under the title, with the author and the date.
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

### Styles with their own file

Marker, Desk, Ink, Field, Gallery and Reading room each have a file in `design/system/styles/`. No setting offers them yet, so they change no page. What no Style may change and the table above hold for Library, Broadsheet and Workbench. Each of the six instead sets every colour in Light, Dark and Sepia, its own wordmark, faces, type sizes, weights, corners, line weights and shadows. The Font and Accent settings change nothing under them.

All six set the same names, so a component picks a name by its meaning and never asks which Style is on. These names exist only there:

| Names | Meaning |
|---|---|
| `--topic`, `--on-topic`, `--on-topic-muted`, `--on-topic-quote` | The colour of a Topic, and the text, small text and quotation on it. Put `data-topic` on the element: the number that `tagHue` gives for the Topic's key, or `none` for an Item without a Topic. |
| `--stroke` | The pen stroke that Marker draws behind a title, in the colour of the same `data-topic`. The other five set `none`. |
| `--band`, `--on-band` and the other `--band-` names | The coloured region that opens a page, and what sits on it. A Style without such a region gives them the page's own colours. |
| `--reading`, `--reading-track`, `--reading-h` | The Reading progress line. `-lead` and `-row` are its heights on the lead Item and on a List row. |
| `--highlight`, `--on-highlight`, `--highlight-flash` | A Highlight, the text on it, and the wash that marks the one the Reader jumps to. |
| `--notice`, `--notice-bg` | A count that waits for the owner, such as open Proposals. |
| `--pic-ink`, `--pic-paper` | The two colours in which Ink prints a picture. The other five set `transparent`. |
| `--f-lede`, `--f-points`, `--f-quote`, `--f-day` | The faces of the Summary, the Key points, a listed Highlight and a day heading. |

`pnpm run check:styles` holds the six to one list of names and to the contrast floor in every Theme: text on the page grounds, on the band and on each Topic colour at 4.5:1, control edges and the Reading progress line at 3:1. It also compares the fill of each pen stroke with its Topic colour, because a stylesheet cannot recolour an SVG image.

### Quarto

A technical monograph: one grotesque family, a ruled matrix of hairlines, and a green ink.

[The kits README](design/prototype/kits/README.md) says how to open the component kit that draws Quarto. Quarto copies no reference: it takes techniques, and its Sources line names the public page each came from.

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
- **Wordmark and icon:** the Margin cut wordmark sets "Threadsift" in Schibsted Grotesk with an accent-ink rule under "sift". The icon is a square in the Light Theme's soft Moss tint. An ink bracket gathers two lines of a kept passage. The whole drawing fits inside the maskable icon's safe circle, so the favicon, manifest icons, Apple touch icon and Extension icons use the same drawing at every size.
- **Faces:** Schibsted Grotesk for display, UI, titles and reading text, and Commit Mono for the Kept strip and code. Schibsted Grotesk: SIL OFL 1.1, from [Google Fonts](https://github.com/google/fonts), on Fontsource as a variable font. Commit Mono: SIL OFL 1.1, from [the Commit Mono repository](https://github.com/eigilnikolajsen/commit-mono), on Fontsource in static weights 200 to 700.
- **Corners:** 2px on controls and small parts. Grid cards use `--card-r`, 0 at both Densities.
- **Hairlines:** 1px everywhere. Compact Grid cards share their rules, with no gap between cells, so the grid reads as one ruled table.
- **Shadows:** none on the page. The Look panel, the Instance menu and the Reader sheet keep a 1px strong-hairline edge and the brand's soft high shadow.
- **Buttons:** a neutral button has no fill and a 1px control-line outline, and takes the sunk fill on hover. The main action is a solid accent fill.
- **Tags:** an 8px square in the Tag's hue before the name, in muted ink.
- **Kept strip:** Commit Mono at 12px in muted ink. It opens a List row and a Grid card. In the Reader the header opens with the title, and the strip sits under it, at the start of the line with the author and the date, because the `impeccable` craft floor bans a label above a heading and the design check would otherwise need an exception.
- **Covers:** the cover of the Covers section above, with the Topic tint mixed at 9% into the sunk surface.
- **Room for the other Styles:** Broadsheet sets 0 corners, the 2px hairline, no shadow on floating layers and a serif reading face, Source Serif 4. Workbench sets Commit Mono for the UI face and chroma 0.
- **Sources:** the grey 1px line that organizes the whole page comes from [Exhibition Magazine](https://styles.refero.design/style/597355de-6167-4f37-8f14-b3897919a94c). Depth from tonal steps instead of shadows, and small mono metadata, come from [Vercel](https://styles.refero.design/style/f24daf3a-d43f-4dec-85a9-8ac1d5148a03). Small squared buttons with a hairline outline variant come from [Stripe](https://styles.refero.design/style/48e5de76-05d5-4c4e-a269-c7c245b291ec). Cards with no radius and thin borders come from [Nofilter.space](https://styles.refero.design/style/4235ebdc-a070-46ef-abbf-692151449bea).
- **Risk:** it can read as austere and close to developer tools, and a reader who wants warmth finds none in Light.
