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
    fontFamily: "ui-monospace, Menlo, monospace"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.5
  strip:
    fontFamily: "ui-monospace, Menlo, monospace"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.4
rounded:
  r1: "0px"
  r2: "0px"
  r3: "0px"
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
  filter-chip:
    backgroundColor: "transparent"
    textColor: "{colors.text}"
    rounded: "{rounded.r2}"
    padding: "0 12px"
    height: "34px"
  filter-chip-pressed:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.on-accent}"
  segment-pressed:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.on-accent}"
    rounded: "{rounded.r1}"
    height: "30px"
  filter-row-pressed:
    backgroundColor: "{colors.accent-soft}"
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
    backgroundColor: "{colors.accent-soft}"
  grid-card:
    backgroundColor: "{colors.surface}"
    rounded: "0px"
  grid-card-open:
    backgroundColor: "{colors.accent-soft}"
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

Threadsift is a reading library, and the saved text leads. Six Styles draw the same pages in six materials: type, colour, corners, lines and shadows. Each Style also places the frame and the parts of a page in its own way, over one markup. The reading column holds post and comment text at one size and one line length. The metadata, controls and lists around it are smaller and greyer than that text.

This file describes the app as built. Its last section, Brand Brief, holds the brand's visual rules and names the places where the app differs from them.

Every Look setting is a `data-*` attribute on the app root, and each option swaps a set of tokens; Theme and Layout are attributes on the same root. The sizes worked out from those tokens (the body, title, reading and display sizes, and the reading column, `--measure` and `--measure-read`) are declared again on every element where an input can change, because a custom property takes the values of the element that declares it. The tokens in this file record the default look on a wide window: the Marker Style, Light theme, Medium text size, Medium text width and the List layout. The front matter gives the Title line height for rows and cards. Related Item titles in the Reader use the text line height.

## Colors

Each Style sets every colour in Light, Dark and Sepia. The names below mean the same in all six. The accent carries every selected, focused and linked state.

### Primary
- **Accent** (`accent`, `--acc`): the fill of the main button, a checked segment and a pressed chip.
- **Accent ink** (`accent-ink`, `--acc-ink`): the accent as text and outline (links, the focus ring, the focused field's border), because it holds 4.5:1 as text. The accent fill does not in every Style: Desk's is orange.
- **Accent soft** (`accent-soft`, `--acc-soft`): the pale tint of selected areas, such as the open row and the selected filter row.
- **On accent** (`on-accent`): text and icons on a full accent fill.

### Neutral
- **Page** (`bg`), **Surface** (`surface`) and **Sunk surface** (`surface-2`): the app background; controls, cards and boxes, and the List pane; and hover fills, the List sidebar, and code.
- **Press fill** (`press`): the fill of a control while it is pressed, one step past the hover fill. Outside forced colours, a pressed selected filter row or List row mixes the same step into the accent tint.
- **Hairline** (`line`) and **Strong hairline** (`line-2`): row dividers and container edges; the heavier lines (comment indent guides, segmented control frames, the Look panel, the Menu and the paste card).
- **Control line** (`ctl-line`): the edge of buttons, fields and selects, and the outline of a field.
- **Ink** (`text`) and **Muted ink** (`muted`): primary text; metadata, counts, labels, hints and placeholders.
- **Status** (`ok`, `warn`): the paste card's done and failed tones, used as text colour only. A saved Item that carries a note, such as a missing title, uses the warn tone and icon instead of the done check.

Sepia is the one warm Theme. Every Style draws it on warm paper.

### Named Rules
**The One Accent Rule.** The accent is the one colour that marks selection, action and state. The tag hues, the Topic colours, the paste card's status tones, the `warn` colour of field errors, time-limit warnings, delete buttons and the failure mark on an Item row, and the Style tiles in the Look panel are the only other colours in the chrome. A full accent fill covers nothing larger than a control, a dot or a bar. A larger selected area, such as the open row, takes the soft tint.

## Typography

Each Style brings its own faces, sizes, weights and line heights. The names and what each is for are the same in all six.

### Hierarchy
- **Wordmark** (`--t-brand`): "Threadsift" in the Style's own face, size and weight.
- **Display** (`--t-display`): the Reader title. It never goes under `--rd-title-min` times Headline, so it stays the largest heading in the Reader in every Style.
- **Page heading** (`--t-page`, and `--t-topic-title` on a Topic page): the one heading at the top of a page, in the display face. The names on the Index take `--t-index`.
- **Headline** (`--t-h2`): Reader section headings such as Original post, Comments and README, the heading of an empty state, a Proposal and a step of Bot setup.
- **Title** (`--t-title`): Item titles in rows and cards use `--lh-title`. Related Item titles in the Reader use the same Title role with `--lh-text` so longer titles have room to wrap.
- **Body** (`--t-read`): post and comment text in the reading column, up to the measure that the Text width setting gives. The Reader's summary and key points use the same size at `--lh-text`.
- **Body list**: the interface text of fields, dialogs and pages.
- **Meta** (`--t-meta`): the app's default UI size, for metadata, buttons, filters and bylines.
- **Label** (`--t-label`): names of controls, filter groups, settings groups and data fields such as Stars and Language, in sentence case and at weight 600. No text is set in capitals.
- **Quote** (`--t-quote`, `--f-quote`): a Highlight on the Highlights page. The quote marks around it come from the page, not from the saved text.
- **Code** (`--t-code`): code blocks. Inline code keeps the size of the text around it.
- **Strip** (`--f-mono` at `--t-label`): the Kept strip, every chip, segment and row count of the Library's filters, and the metadata line of a Today page row.

Type sizes are in rem, so the browser's own font size scales them, and the pixel values above are the ones at its default of 16px. Reading text and Headline never go under 16px (`--t-floor`), at Small too. Label and meta text never scale with Text size, and every text size keeps a 12px floor (`--t-floor-ui`), so no text is under 12px at any browser font. Under 480px the text of the paste field and selects is at least 16px, because iOS Safari zooms the page when a focused field's text is smaller.

### Named Rules
**The One Reading Size Rule.** Post, comment and summary text share one size (`--t-read`). Headings inside a post render at that same size, but never over `--post-h-cap` (0.95) times Headline, so the Reader's section headings (`--t-h2`) always outrank them, at a Large Text size too, and the page reads in outline order.

**The Own Tile Rule.** A Style tile carries its own `data-style`, so it shows that Style's ground, ink and display face in the Theme on show. The rest of the Look panel follows the selected Style.

**The Open Word Rule.** Display, page and section headings and item titles take the Style's display letter and word spacing (`--display-tracking`, `--display-word-spacing`), so a tight title still reads as separate words. The headings of the Reader's side column are the one exception: they are labels in the label style, as the Reader's summary box draws them.

## Layout

The masthead is one row at the top of every page: the wordmark, the links to the Library, the Index and the Highlights, and at its end the notice of open Proposals, the Look button and the Menu. Settings has no Look button, because its Look section holds the same choices. Each Style places the parts. Ink centres a large wordmark between the links and the end, Field draws the row on its dark band, and Gallery puts the wordmark on a wall that also holds the page heading. The parts of a row never move while a page loads: the notice stands before the Look button, so its late arrival takes free room.

Under `--bp-narrow` the three links stand in a bar at the bottom of the window, `--tabs-h` tall, and the row keeps the wordmark and the Menu. The same happens at any wider width where the row does not fit, because the row is measured and not given a pixel width. The Look button stays there while the app is wider than `--bp-narrow`.

The List fills the window: its three panes have no cap, and the Reader takes the room the other two leave, with its reading column, or its reading column and side column together, centred. The List scrolls in its panes: its box reaches the window's end, and each pane shows its own scrollbar at its edge only when its content outgrows it, as the Reader and the Look panel do.

The Grid keeps a box `--frame-w` wide, centred in the app. Every other page starts and ends `--edge` from the window, the same line as the wordmark and the Menu. `--edge` grows on a wide window, so that the content is never wider than 1320px.

A page takes the whole room between its edges, and Settings stops at `--page-settings`. A sentence of help or of a reason keeps the reading measure. In Gallery the page heading stands on the wall at the start edge and stays in view while the page scrolls beside it. Under `--bp-narrow` the wall becomes a band at the top.

A scrollbar moves none of this. The edges are the same on a short page and a long one, with and without a classic scrollbar, and they follow a change between classic and overlay scrollbars at once.

Layout follows the width of the app, not of the window, so a preview can draw the phone form inside a wide window.

### Named Rules
**The Still Root Rule.** The app root never scrolls. Each pane scrolls itself, and keeping an item in view scrolls only its own pane.

**The Own Width Rule.** Layout responds to the app's width through `data-bp` or a container query.

## Elevation & Depth

The system is flat with tonal layering, plus soft ambient shadows on things that sit above the page. List rows, Grid cards, panes, the summary box and the repository block are flat and separated by hairlines and the sunk surface; a Grid card answers hover by darkening its edge, never by lifting. The sheet's side buttons and the focused skip button carry the low shadow (`--shadow`). The Look panel, the Menu, the Reader sheet and the floating paste card carry the high shadow (`--shadow-lg`), over a dimming scrim where they cover the page. A strong hairline outlines the Reader sheet in every Theme. The masthead has no shadow. Only Ink draws a hairline under it.

The paste card floats under the paste box at every width, in List and in Grid, so no row or card moves when it opens or closes. It covers whatever sits under the paste box while it shows: the filters in List's sidebar, the search field and the first rows in List under `--bp-medium` (1080px), and the search field or the first cards in Grid. In Grid, the Sheet keeps the card above the Reader, aligned with the paste box. At 1080px the card can cover the end of the Reader title. In List's sidebar, from 1080px up, the card adds to the sidebar's scroll height, so a window shorter than the card scrolls the sidebar. In List from 760px to 1079px nothing scrolls under the card, so the card is no taller than the room under the paste box and scrolls inside.

### Named Rules
**The Lifted Only Rule.** A shadow means the element sits above the page: a floating layer. Rows, Grid cards, panes and boxes inside the Reader stay flat.

## Shapes

Corners follow size: `r1` for small parts, `r4` for marks (Tag marks and the sheet's side buttons), `r2` for controls and `r3` for large containers. The Style sets all four. Edges are hairlines of the Style's weight (`--hw`), and dashed hairlines mark placeholders and items still being processed.

## Components

### Buttons
The accent button is for a main action, such as the Add button beside the paste box, the main button of a paste card or of a form and the Save button in the Reader's Note box. A page has one accent button at most. Its other actions are neutral buttons, or a quiet button: bold text with an underline and a 44px target. On Proposals no choice weighs more than another, so each Proposal has a neutral and a quiet button and the page has no accent button. On the pages and the doors every control is at least 44px tall. Changing Theme switches the fill together with the text so the label keeps its contrast. A press fills a neutral button with the press fill; an accent-filled button, a checked segment and a pressed chip keep their fill and show a 1px inner ring in the text colour of the fill. The danger button keeps the hover fill and shows a 1px inner ring, because its mark loses contrast on the press fill. In forced colours, a pressed filter and a checked segment draw `Highlight` with `HighlightText` and turn forced-colour adjustment off, because Chromium otherwise draws a backplate in the page colour behind their text, and keyboard focus on them draws its ring in `CanvasText`; open Grid cards keep their system border while pressed. Disabled buttons show no press. The names ending in pressed in the front matter mean the toggled state, and button-press and list-row-press mean the moment of the press.

### Chips
- **Filter chips:** the count keeps the room of two digits (`--count-w`), so a chip keeps its width while its count changes below 100.
- **Tags:** A long name wraps beside its mark in List, Grid and the Reader. In the filter rail the name wraps and the count stays at the end. The Grid and Highlights filter bars use a native select that clips long names.

### Inputs / Fields
- **Help:** outside Settings, help stands in a tooltip behind an info button beside the label or the heading it explains, and a press opens it too, because touch has no hover. The text is also the description of the field or button for a screen reader. A cost, a limit or a state that a person must know before a press stays in sight.
- **Hint:** in Settings and in the webhook form of Bot setup, a field's hint sits between its label and the field, so the browser's suggestion list does not cover it, and it stays while an error shows.
- **Required:** in a form that mixes required and optional fields, a required field's label ends with `*` and one line above the fields says what it means. A form whose fields are all required, or that has one field, keeps plain labels. A form with a field that is optional in only some of its states, such as the AI section's Effort and optional API key, keeps the marks in every state, so no field moves when the state changes.
- **Message line:** in Settings and in the Grok Bot step of Bot setup, a field that shows validation feedback keeps one line under it for its error or required line, so the buttons below stay where they are when that message appears or clears. The Scopes of Create token and the Model list keep the same line for their errors. A message that wraps takes more lines. A status under the field takes that place, so the field keeps no line while it shows one: the API key's notice that it was cleared, and the Model box's loading and stopped boxes. The Effort list, which shows no error, keeps no line, and neither does the model search field, which has a count line.
- **Choice list:** a long list of choices such as the models of a Provider is a `radiogroup` of native radio inputs. A name wraps and is never cut. The chosen row is drawn as the open List row is. A long list has a filter field above it, and a line under the filter holds the count of matches.
- **Invalid:** once a person has used a field and the browser holds its value invalid, the field's edge thickens with a 1px ring in the control line colour. An empty required field also gets a line in the `warn` tone that says it is required, and a screen reader hears that line with the field's label when the field is left empty. The edge never turns `warn`.

### Navigation
- **Filter rail (List):** three groups in one order: Source, Topic and Tag. A selected row takes the soft accent tint and weight 600. The tint measures under 3:1 against the rail, so the change to weight 600 is what shows the state. The group headers of Topic and Tag have the height of a control, as every group label of the rail does.
- **Filter bar (Grid and the Highlights page):** the groups are in the rail's order. On the Highlights page the bar has no boxes, separators or counts: a chosen Source is underlined, and a select has one line under it. Above `--bp-narrow` a Topic or Tag select has one width (`--sel-w`), so a long name is clipped and never widens the bar, and the three groups of Grid fit one line at `--grid-max` with counts of up to three digits. The bar clips its start edge 8px out, past the focus ring and short of the hairline, so a group that starts a line shows no separator.
- **Sort control (List and Grid):** a select at the end of the list head, after the item count. The list head holds two lines for the count, which then ends in an ellipsis, so a longer count moves neither the control nor the list. Where the count would get less than `--sel-w` beside the control, as on a 320px phone or with enlarged text, the count takes the whole first row and the control sits under it.
- **Masthead:** the current page's link carries an underline, or a pen stroke in Marker, and keeps that mark in forced-colours mode. The bar at the bottom of a phone marks it the same way.
- **Menu:** it holds the pages that are not in the masthead and the sign-out. A Demo visitor sees neither the owner's pages nor the sign-out. The entry of the page on show carries an accent-ink line at its start as well as the accent tint and weight 600, because the tint alone measures under 3:1 against the surface. Where the row keeps no notice, a dot on the Menu button says that Proposals are open, and the button's accessible name gives their number.
- **Look panel:** it holds no page links. The masthead popover stays where it opened until it closes, so a Style that moves the button does not move the choices under the pointer. An open popover stays inside the window, and where the room under its bar cannot hold its footer and one row of controls, it opens as the sheet instead. The Menu opens under its button at every width and scrolls inside when the window is shorter than it. The Look section of Settings holds the same rows, and there each Style tile has a place for a picture of a page in that Style. Until those pictures exist, the place shows the Style's "Aa". When the browser could not keep a choice and the Instance did not take it, a line under that setting says so. A focused control that a shorter panel would hide scrolls back into view, and it keeps focus when the panel changes between popover and sheet.
- **Layout toggle:** under `--bp-narrow` the segments show the icon alone, and hover or keyboard focus shows the word in a tooltip. Escape hides it, also while the search field has focus, until the pointer or focus returns to a segment. The control stays while the library is empty.
- **Settings rail:** the section in view is marked as the open List row is, and carries `aria-current="location"`. The rows hang into the frame's padding, so their text starts on the page's content line.
- **Command:** a copyable command is a code box that wraps and never scrolls sideways.
- **Page head:** a page's heading takes focus when the page opens. A page that could not load, an Item or Topic that is not there and an Instance that does not answer each show one heading and one action in place of the page.
- **Reader bar:** one row that sticks to the top of the Reader. As it narrows it drops, in order, the button labels, the comments total and the word on Back. While the labels are dropped, Open and Delete show their word in the Layout toggle's tooltip, one at a time. Escape hides it until the pointer or focus enters a control again. The bar leaves out the Comments button while Contents shows and lists the comments.

### Pane handle
A handle parts the filter rail from the list pane, and the list pane from the Reader, in List from `--bp-medium` (1080px) up. It stays on screen at every width from 1080px up, also when its pane cannot move, and there is none under 1080px.

At rest it draws a grip in the control line colour (3:1 or more against the page and both surfaces) on the divider. Keyboard focus and a drag draw the grip and a line the height of the pane in accent ink; focus has no other ring, because the line is its mark.

On a touch device (`pointer: coarse`) the hit area spans only the padding of the two panes beside the divider, so it covers no row control or picture and no row content moves. That is under `--target` (44px) and over the 24px that WCAG 2.5.8 asks for.

The rail never goes under its smallest width: the widest Source row on one line at two count digits, measured by the layout, plus the rail's padding, edge and a classic scrollbar's room, so no Source row wraps in any Style, Text size or count. A pane the owner never moved is at its default, `--rail-w` or `--list-w`, which follows the window; a reset returns to it, and a moved pane keeps its width through a resize. When the room is short the list pane shrinks first, then the rail, and the Reader shrinks below `--reader-min` only when both are at their smallest width. At the list pane's smallest width the search field's placeholder ends in an ellipsis; no other field has one.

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
The Topic page, the Today page, the Index, the Log, the Highlights page, the Proposals page, Settings, Import and Bot setup share one shell: the masthead, then the page heading over one column.

Only a saved Item is a card, so the Items of a Topic page and the groups of the Highlights page are cards in Desk and Reading room, and plain rows or columns in the other Styles. Lists and filters have no boxes, no lines between entries and no counts. A whole row leads to its page, and its name is underlined on hover.

The head of a Topic page takes the colour of the Topic in Marker and Reading room, the band in Field and the wall in Gallery. The Index gives each Topic that colour too: a pen stroke behind the name in Marker, and the row itself in Reading room.

On the Highlights page the Highlights and the Note of one Item that follow each other stand in one group, and the Item is named once under them. While one Topic is chosen, the groups take its colour, in the stroke of Marker and the card of Reading room. Otherwise they are neutral, because an entry does not carry its Topic.


On the Today page the older Item comes first, so a long day of saves never pushes it below the fold.

### Log
Lines stand under the day they happened on, which reads Today, Yesterday or a date. A line holds the change and the name of what changed. Under `--bp-narrow` the name goes under the change.

### Import
Import links stays on the screen as an unavailable button while the list holds no link, while the list is checked and while a file is read, and a line after the buttons says which. The line is the last part of the row, so its text can change without moving a button.

### Empty state
An empty state is one heading at Headline size, one line and, where a place helps, one link. It is left-aligned on its column's start edge, with no icon and no centring.

### Doors
Sign-in, first setup, the owner key reset and the page for an Instance that does not answer have no masthead. They share one layout: the wordmark, one heading, one form and one main button. The page is drawn on the band of the Style, except in Gallery, where the wall holds the wordmark and the form stands beside it. Reading room draws a shelf of Topic colours beside the form. A field keeps the room for its error, so the button does not move when a key is refused.

### Comment tree (signature)
Kept comments nest with an indent per level that is capped, so deep threads stay readable. Context stubs are muted, one line, and dashed when they have a box.

### Motion
Opening an Item in a Reader that covers the library (every Reader in Grid, and every layout under `--bp-narrow`) grows its card or row into the Reader over `--dur-move` with `--ease-move`, and closing runs it back into the same place. In Grid, the card's picture or Cover fades into the Reader surface while its title moves into the Reader title. The List's Reader pane runs no move. Fades and small turns take `--dur-fade`. Under reduced motion the views cross-fade in place, the spinner and shimmer stop, and the filter chevron stops turning.

## Do's and Don'ts

### Do:
- **Do** take every value from a token in `design/system/tokens.css` or in the [file of a Style](DESIGN.md#styles). The only literals are the [literal values](DESIGN.md#literal-values).
- **Do** add a new Look option as a `data-*` rule on the app root that lists only the tokens it changes, add the option id to `LOOK_SETTINGS` in `src/core/contract/look-contract.ts`, and add its label to the settings table in `design/system/settings-table.ts`.
- **Do** keep every text and background pair at 4.5:1 or more, and every mark, icon and border a person needs to see a control or its state at 3:1 or more, in every theme with every Style.
- **Do** draw the edge in the control line colour (`--ctl-line`) when the edge is what shows the control, such as a field. `pnpm run check:styles` holds it to 3:1 or more. The hairline colours (`--line`, `--line-2`) are fainter in most Styles, so they only separate regions or edge a control that shows visible text.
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

- The 1px rings (a box-shadow) of a focused, invalid, pressed or disabled control and of an open List row and Grid card, the 1px forced-colours outline of an open List row, the 1px comment indent guides and phone reply rail, the gaps between filter segments and rows, the 3px forced-colours borders of an open Grid card and of a phone reply rail, and the 2px focus ring, its offset, the 2px and 3px offsets of the read mark's hover and focus rings, the progress line, the line at the start of the Menu's current entry, and the segmented controls' inset.
- The 1.5 step between a row's title and its byline (one and a half `--s1`, times `--k`).
- The 2px inner ring of the chosen Style tile and its 3px double border under forced colours, the 16:10 box of its picture, the 1.15 step from Meta to the "Aa" of the Look button, and the 24rem panel width under which the Look panel stacks each label above its control, plus the Grid's 1440px threshold for four columns (a container query's size cannot read a custom property).
- Font weights (400 to 700), SVG stroke widths (1.8, and 1.4 on the large empty-state icons), opacity and brightness steps (0.45, 0.9).
- Geometry: 100%, 50%, -50%, rotations, grid line numbers, the 85% height of a phone panel sheet and the fade-out stops of folded text.
- Text-relative sizes in em: the Markdown rhythm in post text (0.2em to 1.8em), list indents (1.2em, 1.3em), the position text's width (4.6em), the settings label column (6em), the empty-state width (34em), the filter rail's column minimum (15em), the 14em flex basis of a text block that wraps under its neighbour (the settings footnote, a token row's name, the revealed token).
- 1lh, the height of one line of text: the cover's mask and height rounding, a ghost row's line, the list header's height, the margin that centres the read mark on the kept strip and the room the strip keeps for it, the offset that centres the square before a strip or byline part on the part's first line, the padding that centres the revealed token in a field-high box, the margin that centres a tag's dot on the first line of its name.
- 100vw in the maximum width of the Look panel, the Menu and a confirmation dialog.
- The 2px underline offset of links and text buttons, and the 1px side padding of a highlighted match.
- Percentage widths of loading placeholders: 60% for the second line of a skeleton, 40% and 70% for a ghost row's lines, and the 30% accent part of the line under a Summary that is being written.
- The 1px box that visually hides text kept for screen readers, and the 2px side padding of the reader bar's phone position text.

## Brand Brief

[The product brief](PRODUCT.md#brand-brief) owns the idea, the signature element (the Kept strip), the voice and what a Style is.

The app differs from this section in these places:

- **Selected state.** The current entry of the Menu carries a 2px accent-ink line at its start (Components, Navigation).
- **Agent work.** A processing List row or Grid card shows an indeterminate progress line at its foot. The line sits outside the row's flow, so it never changes the row's height, and it sits above the Item's reading progress bar, never over it. A processing Item with no title and no wait, of any Source but X, also shows its status words beside a spinner, with the geometry of the failure line for "Couldn’t reach the website", so that the network failure replaces it in place. Other processing rows keep their status words hidden unless the Item is waiting. A Digest, a refresh and an X success keep the row's height too when the content stays the same. A longer failure message, the GitHub token refusal and every X failure take their own height.

Where the app and this section differ, a change to the app follows the earlier sections.

### Shape language

- Corners belong to the Style: square in Marker, Ink and Gallery, and round in Reading room.
- Hairlines draw the structure of the Library and the Reader: a row divider, a card edge. A page has none. Tone (page, surface, sunk surface) separates regions where a line would be noise.
- A Tag's colour mark is an 8px square in the Tag's hue before the name, and the name is in muted ink.
- A selected or open row, card or box never shows that state with a bar down one side. It uses its fill, its text weight or an edge round the whole part. A rule that marks content stays: beside a quote, beside the newest Highlight on a row or card, and beside a deep reply on a phone.

### Colour world

- Each Style owns its ground and its ink in Light, Dark and Sepia. Sepia is the one warm Theme, as a reading choice.
- List and Grid share one ground, and neither tilts it its own way.
- The One Accent Rule (Colors, above) applies.

### Faces

- Three roles: a UI face for titles, labels and controls; a reading face for post, comment and summary text, which may be the UI face; and a monospaced face for the Kept strip and code.
- Every bundled font is served from the Instance, so its licence must allow self-hosting: each bundled face is under the SIL Open Font License 1.1 and is published on Fontsource, where the app takes its faces from. The monospaced face is the device's own.
- Marker, the default Style, takes Atkinson Hyperlegible Next for its interface text, from [Google Fonts](https://github.com/google/fonts).

### Motion

- One orchestrated move: a Reader that covers the library grows out of the Item's row or card, as Components, Motion, says.
- Fades and small turns take `--dur-fade`. A card stays still on hover: its edge darkens instead of lifting. Lists never enter in a staggered cascade. Agent work shows as a status word and a hairline, never as a glow or a sparkle.
- Every move has the reduced-motion form the Motion rule above describes.

### Covers

- With Card images On, an Item with no stored picture, or with one that fails to load, gets a cover in the Grid card, in the same 16:10 box as a stored picture. Its List row shows a 40px tile in place of the picture, with the Topic tint and the Source mark and no text.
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

- The name in the wordmark, and the icon
- The Kept strip
- Where a cover sits and how it is drawn, wherever Card images shows one
- What each page holds, in which order, and what each control does. A Style may place the parts of the frame and of a page, but it never adds, hides or reorders a control
- The parts of every component (a List row, a Grid card, the Reader header, the summary box, the comment tree, a button, a field, a Tag)
- The One Reading Size Rule and the 12px floor
- How a Tag is marked and how a selected or open row, card or box shows its state
- The contrast floor
- The motion
- The voice

A setting still changes what it names. With Card images Off, a List row and a Grid card draw no cover and load none, and the Kept strip stays: it opens the row, and it opens the card above the title.

### Icon

The icon is a square with an ink bracket that gathers two lines of a kept passage. The whole drawing fits inside the maskable icon's safe circle, so the favicon, manifest icons, Apple touch icon and Extension icons use the same drawing at every size. Its colours belong to no Style, so the icon stays the same when the Style changes.

### Styles

Marker, Desk, Ink, Field, Gallery and Reading room each have a file in `design/system/styles/`. Marker is the default, so its values also stand on `:root`, and a page without a chosen Style, such as each Extension page, draws Marker. A Style sets every colour in Light, Dark and Sepia, its own wordmark, faces, type sizes, weights, corners, line weights and shadows.

All six set the same names, so a component picks a name by its meaning and never asks which Style is on. Among them are these, which the design system adds for the pages of the Styles:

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
