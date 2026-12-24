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

Threadsift is a reading library, and the saved text leads. Six Styles draw the same pages in six materials: type, colour, corners, lines and shadows. Each Style also places the frame and the parts of a page in its own way, over one markup. The reading column holds post and comment text at one size and one line length. The metadata, controls and lists around it are smaller and greyer than that text.

This file describes the app as built. Its last section, Brand Brief, holds the brand's visual rules and names the places where the app differs from them.

Every Look setting is a `data-*` attribute on the app root, and each option swaps a set of tokens; Theme is an attribute on the same root. The sizes worked out from those tokens (the body, title, reading and display sizes, and the reading column, `--measure` and `--measure-read`) are declared again on every element where an input can change, because a custom property takes the values of the element that declares it. The tokens in this file record the default look on a wide window: the Marker Style, Light theme, Medium text size and Medium text width. The front matter gives the Title line height for rows. A Related Item title in the Reader takes a face, a size and a weight of its own (`--f-rel`, `--t-rel`, `--w-rel`).

## Colors

Each Style sets every colour in Light, Dark and Sepia. The names below mean the same in all six. The accent carries every selected, focused and linked state.

### Primary
- **Accent** (`accent`, `--acc`): the fill of the main button.
- **Accent ink** (`accent-ink`, `--acc-ink`): the accent as text and outline (links, the focus ring, the focused field's border), because it holds 4.5:1 as text. The accent fill does not in every Style: Desk's is orange.
- **Accent soft** (`accent-soft`, `--acc-soft`): the pale tint of selected areas, such as the current entry of the Menu.
- **On accent** (`on-accent`): text and icons on a full accent fill.

### Neutral
- **Page** (`bg`), **Surface** (`surface`) and **Sunk surface** (`surface-2`): the app background; controls, cards and boxes; and hover fills, code and the ground of a picture that is still loading.
- **Press fill** (`press`): the fill of a control while it is pressed, one step past the hover fill.
- **Hairline** (`line`) and **Strong hairline** (`line-2`): container edges; the heavier lines (the Look panel, the Menu and the paste card).
- **Control line** (`ctl-line`): the edge of buttons, fields and selects, and the outline of a field.
- **Ink** (`text`) and **Muted ink** (`muted`): primary text; metadata, counts, labels, hints and placeholders.
- **Status** (`ok`, `warn`): the paste card's done and failed tones, used as text colour only. A saved Item that carries a note, such as a missing title, uses the warn tone and icon instead of the done check.

Sepia is the one warm Theme. Every Style draws it on warm paper.

### Named Rules
**The Topic Name Rule.** Two Topics can share a colour, so where the colour has to tell Topics apart, the Topic's name stands with it.

**The One Accent Rule.** The accent is the one colour that marks selection, action and state. The tag hues, the Topic colours, the paste card's status tones, the `warn` colour of field errors, time-limit warnings, delete buttons and the failure mark on an Item row, and the Style tiles in the Look panel are the only other colours in the chrome. A full accent fill covers nothing larger than a control, a dot or a bar. A larger selected area takes the soft tint.

## Typography

Each Style brings its own faces, sizes, weights and line heights. The names and what each is for are the same in all six.

### Hierarchy
- **Wordmark** (`--t-brand`): "Threadsift" in the Style's own face, size and weight.
- **Display** (`--t-display`): the Reader title, the largest heading in the Reader in every Style. The title of the Item to continue on the Shelf (`--t-lead`) is as large.
- **Page heading** (`--t-page`, and `--t-topic-title` on a Topic page): the one heading at the top of a page, in the display face. The names on the Index take `--t-index`.
- **Title** (`--t-title`): Item titles in rows, at `--lh-title`.
- **Body** (`--t-read`): post and comment text in the reading column, up to the measure that the Text width setting gives. At Medium the measure holds about 74 characters, at Narrow 62 and at Wide 86.
- **Lede** (`--t-lede`, `--t-points`): the Summary and the Key points in the Reader. The Style sets the face and size of each.
- **Body list**: the interface text of fields, dialogs and pages.
- **Meta** (`--t-meta`): the app's default UI size, for the Kept strip, other metadata, buttons and filters.
- **Label** (`--t-label`): names of controls, filter groups, settings groups and data fields such as Stars and Language, in sentence case and at weight 600. No text is set in capitals.
- **Quote** (`--t-quote`, `--f-quote`): a Highlight on the Highlights page. The quote marks around it come from the page, not from the saved text.
- **Code** (`--t-code`): code blocks. Inline code keeps the size of the text around it.

Type sizes are in rem, so the browser's own font size scales them, and the pixel values above are the ones at its default of 16px. Reading text and Headline never go under 16px (`--t-floor`), at Small too. Label and meta text never scale with Text size, and every text size keeps a 12px floor (`--t-floor-ui`), so no text is under 12px at any browser font. Under 480px the text of the paste field and selects is at least 16px, because iOS Safari zooms the page when a focused field's text is smaller.

### Named Rules
**The One Reading Size Rule.** Post text takes `--t-read`, and everything drawn with it takes a fixed share of that size: a comment 0.92, a quotation in a post 1.12, a heading in a post 1.25 or 1.08. They grow together with Text size, and a heading in a post stays under the Reader's section headings (`--t-h2`), so the page reads in outline order.

**The Own Tile Rule.** A Style tile carries its own `data-style`, so it shows that Style's ground, ink and display face in the Theme on show. The rest of the Look panel follows the selected Style.

**The Open Word Rule.** Display, page and section headings and item titles take the Style's display letter and word spacing (`--display-tracking`, `--display-word-spacing`), so a tight title still reads as separate words.

## Layout

The masthead is one row at the top of every page: the wordmark, the links to the Library, the Index and the Highlights, and at its end the notice of open Proposals, the Look button and the Menu. Settings has no Look button, because its Look section holds the same choices. Each Style places the parts. Ink centres a large wordmark between the links and the end, Field draws the row on its dark band, and Gallery puts the wordmark on a wall that also holds the page heading. The parts of a row never move while a page loads: the notice stands before the Look button, so its late arrival takes free room.

Under `--bp-narrow` the three links stand in a bar at the bottom of the window, `--tabs-h` tall, and the row keeps the wordmark and the Menu. The same happens at any wider width where the row does not fit, because the row is measured and not given a pixel width. The Look button stays there while the app is wider than `--bp-narrow`.

The Library fills the window and scrolls as one page, and its content starts and ends `--edge` from the window as on every other page. It opens with the Shelf. Under it stand the search field, the Views and the Sort order, then the filters and the Items. Each Style places the filters and the Items in its own way ([Library](DESIGN.md#library-signature)). Under `--bp-single` every Style draws one column.

The Reader is one page over the library at every width. Its parts keep one order in the document, and from 860px (`--bp-single`) each Style places them in columns of its own ([Reader](DESIGN.md#reader-signature)). Under 860px every Style draws one column.

Every page but the Reader starts and ends `--edge` from the window, the same line as the wordmark and the Menu. `--edge` grows on a wide window, so that the content is never wider than 1320px. Gallery fills the window instead, because its wall reaches the start edge.

A page takes the whole room between its edges, and Settings stops at `--page-settings`. A sentence of help or of a reason keeps the reading measure. In Gallery the page heading stands on the wall at the start edge and stays in view while the page scrolls beside it. Under `--bp-narrow` the wall becomes a band at the top.

A scrollbar moves none of this. The edges are the same on a short page and a long one, with and without a classic scrollbar, and they follow a change between classic and overlay scrollbars at once.

Layout follows the width of the app, not of the window, so a preview can draw the phone form inside a wide window.

### Named Rules
**The Still Root Rule.** The app root never scrolls. The page under the masthead scrolls itself, and keeping an Item in view scrolls only that page.

**The Own Width Rule.** Layout responds to the app's width through `data-bp` or a container query.

## Elevation & Depth

The system is flat with tonal layering, plus soft ambient shadows on things that sit above the page. Rows and regions are flat and separated by space and tone. The focused skip button carries the low shadow (`--shadow`). The Look panel, the Menu, the dialogs and the floating paste card carry the high shadow (`--shadow-lg`), over a dimming scrim where they cover the page. The masthead has no shadow. Only Ink draws a hairline under it.

The paste card floats under the paste field at every width, so no row moves when it opens or closes. It covers whatever sits under the field while it shows. An open Reader covers the card. The card is no taller than the window under the masthead and scrolls inside.

### Named Rules
**The Lifted Only Rule.** A shadow means the element sits above the page: a floating layer. Rows and the parts of the Reader stay flat. Two Styles draw a material that has depth: Desk lays a saved Item, the Item to continue and the Reader's text on paper (`--card-shadow`), and Gallery hangs its picture on a wall (`--pic-shadow`).

## Shapes

Corners follow size: `r1` for small parts, `r2` for controls and `r3` for large containers. The Style sets all three. Edges are hairlines of the Style's weight (`--hw`), and dashed hairlines mark placeholders and items still being processed.

## Components

### Buttons
The accent button is for a main action, such as Continue reading on the Shelf, the main button of a paste card or of a form, the button that closes the filter dialog and the Save button in the Reader's Note box. A page has one accent button at most. Add in the masthead is a quiet button, and it is the accent button only in a Library with no Item yet, where no Shelf shows. Its other actions are neutral buttons, or a quiet button: bold text with an underline and a 44px target. On Proposals no choice weighs more than another, so each Proposal has a neutral and a quiet button and the page has no accent button. On the pages and the doors every control is at least 44px tall. Changing Theme switches the fill together with the text so the label keeps its contrast. A press fills a neutral button with the press fill; an accent-filled button and a checked segment keep their fill and show a 1px inner ring in the text colour of the fill. The danger button keeps the hover fill and shows a 1px inner ring, because its mark loses contrast on the press fill. In forced colours, a checked segment draws `Highlight` with `HighlightText` and turns forced-colour adjustment off, because Chromium otherwise draws a backplate in the page colour behind its text, and keyboard focus on it draws its ring in `CanvasText`. Disabled buttons show no press. The names ending in pressed in the front matter mean the toggled state, and button-press means the moment of the press.

### Chips
- **Filter chips:** where the filters stand in a dialog, each chosen Source, Topic and Tag shows as a chip under the search field. A press removes it, and the focus moves to the next chip or to Filter.
- **Tags:** a long name wraps beside its mark in the Reader. The Tag filter is a native select, because a library can hold hundreds of Tags.

### Inputs / Fields
- **Help:** help stands in a tooltip behind an info button beside the label or the heading it explains, and a press opens it too, because touch has no hover. The text is also the description of the field or button for a screen reader. A cost, a limit, a state that a person must know before a press, or the only way to get the value of a field stays in sight.
- **Required:** in a form that mixes required and optional fields, a required field's label ends with `*` and one line above the fields says what it means. A form whose fields are all required, or that has one field, keeps plain labels. A form with a field that is optional in only some of its states, such as the AI section's Effort and optional API key, keeps the marks in every state, so no field moves when the state changes.
- **Focus:** in Marker, Desk and Gallery the link field and the search field are a line. Focus draws that line thicker and in the text colour, and the ring shows only in forced colours. A field that is a box keeps the ring.
- **One-time value:** a new owner key or agent token replaces the form that made it until the owner closes it; the key's **Activate key** and the setup's **Continue** stay blocked until the owner ticks **This key is saved**, a checkbox in the control style of the scope boxes. A row of Agent tokens that may come from a failed creation carries one note line, and its Revoke button is described by it.
- **Sending:** a form that sends its own request makes its fields read-only, with no change of look, size or focus.
- **Message line:** in Settings and in the Grok Bot step of Bot setup, a field that shows validation feedback keeps one line under it for its error or required line, so the buttons below stay where they are when that message appears or clears. The Scopes of Create token and the Model list keep the same line for their errors. A message that wraps takes more lines. A status under the field takes that place, so the field keeps no line while it shows one: the API key's notice that it was cleared, and the Model box's loading and stopped boxes. The Effort list keeps the line too, although it shows no error, because it takes the place of a field that has one. The model search field keeps none, because it has a count line.
- **Choice list:** a long list of choices such as the models of a Provider is a `radiogroup` of native radio inputs. A name wraps and is never cut. The chosen row is the one whose radio input is set. A long list has a filter field above it, and a line under the filter holds the count of matches.
- **Invalid:** once a person has used a field and the browser holds its value invalid, the field's edge thickens with a 1px ring in the control line colour. An empty required field also gets a line in the `warn` tone that says it is required, and a screen reader hears that line with the field's label when the field is left empty. The edge never turns `warn`.

### Navigation
- **Filters:** three groups in one order: Source, Topic and Tag. No group has a box, a separator or a count. Reddit, X and GitHub are their logos, with the name in a tooltip. A chosen Source or Topic is underlined, and a press on it takes it off again. A choice that no Item of the list on show fits is faint and cannot be pressed. The first 5 Topics show, and More topics shows the rest. The Topic filter says its colour with a square in Marker.
- **Filters on the Highlights page:** the parts of the Library, with the same words. Where the Library opens the filters in a dialog, this page does too. In the other widths they stand in one row under the search field, without the names of the groups. The page has no Topic covers, so in Reading room the Topics are words.
- **Views:** To read, Started and All are plain links after the search field, with no count and no box. The current one takes the text colour and an accent line under it. Each link is a 44px target. A list never says how much is left to read.
- **Sort order:** a select at the end of the row that holds the search field and the Views. In one column it stands in the filter dialog, whose name is then Filter and sort. Only a screen reader hears how many Items the list holds.
- **Masthead:** the current page's link carries an underline, or a pen stroke in Marker, and keeps that mark in forced-colours mode. The bar at the bottom of a phone marks it the same way.
- **Menu:** it holds the pages that are not in the masthead and the sign-out. A Demo visitor sees neither the owner's pages nor the sign-out. When a sign-out would remove unsaved Notes, the entry gives way to one sentence with the number and two entries, Sign out and Cancel; the focus moves to Cancel and returns to Sign out after it. The sentence is plain text that describes both entries, and the pressed Sign out reads Signing out until the answer. The entry of the page on show carries an accent-ink line at its start as well as the accent tint and weight 600, because the tint alone measures under 3:1 against the surface. Where the row keeps no notice, a dot on the Menu button says that Proposals are open, and the button's accessible name gives their number.
- **Look panel:** it holds no page links. The masthead popover stays where it opened until it closes, so a Style that moves the button does not move the choices under the pointer. An open popover stays inside the window, and where the room under its bar cannot hold its footer and one row of controls, it opens as the sheet instead. The Menu opens under its button at every width and scrolls inside when the window is shorter than it. Look in Settings holds the same choices in the same rows of words, each beside its label. Only a Style differs: a small tile in the panel, and a picture of a page in that Style in Settings. When the browser could not keep a choice and the Instance did not take it, a line under that setting says so. A focused control that a shorter panel would hide scrolls back into view, and it keeps focus when the panel changes between popover and sheet.
- **Settings list:** the settings in five short groups, each with a mark or a neutral icon and its name. The setting on show keeps its weight and is marked as the Style marks an open page: the marker stroke in Marker, an underline in the others. It carries `aria-current="page"`. The end of a row stays empty until a setting needs the owner, and then says what is wrong in two or three words in the warning colour. Under `--bp-narrow` the list is a page of its own.
- **Setting:** one heading, then fields with their name above them, with no box round a group. One button per form is filled and the rest are words with an underline. Help sits in a tooltip beside the name it explains. A fact that needs the owner is a line of text in the form, in the warning colour.
- **Command:** a copyable command is a code box that wraps and never scrolls sideways.
- **Message:** a card in the text colour, or in the accent colour in Ink and Field, at the bottom of the window, above the page links of a phone and above every page and panel, with one sentence, at most one action and a Close button. A title in it takes two lines at most and is whole for a screen reader. Messages that do not fit the window scroll in their stack, the newest in view. A message covers no more than it needs and moves nothing. Escape closes the newest one from anywhere on the page, unless a menu, a dialog, a panel, a tooltip or a field takes the key, and Escape with the focus in a message closes that one. The message about a deleted Item holds Undo and no Close button while the Item can still come back, and Escape is Undo there.
- **Page head:** the heading of a page or of a setting takes focus when it opens, and draws no focus ring, as the Reader's title. A page that could not load, an Item or Topic that is not there and an Instance that does not answer each show one heading and one action in place of the page.
- **Reader bar:** one row that sticks to the top of the Reader, the same at every width: the back control with the name of the page it leads to, Previous and Next, Look settings, the logo of the Source as the link to the original, and More. More holds the mark as read or unread, Delete, and Comments while no Contents lists them. Previous or Next is absent when no Item is left in that direction. A control without a word shows its name in a tooltip on hover or keyboard focus. Escape hides it until the pointer or focus enters the control again. The line along the bar's lower edge fills with the Reading progress.

### Library (signature)
The Library holds the Shelf, the search field, the Views, the Sort order, the filters and the Items, in one markup for the six Styles. Under Newest saved the Items stand in groups by age, and under another Sort order they stand in one list. Each Style places the parts in a file of its own, such as `web/src/library-marker.css`, and `web/src/library-layouts.css` holds what several Styles share. From 860px:

| Style | Shelf | Filters | Items |
|---|---|---|---|
| Marker | A band in the Topic's colour with the picture beside it, New today at its end, From further back in a row under both | A row under the search field | Rows with the origin before the title, and the title over a pen stroke |
| Desk | One sheet of paper on the desk, New today and From further back beside it | A column before the Items | Cards of paper in columns |
| Ink | Three columns: New today, the Item to continue, From further back | A row under the search field | Columns of pictures in one ink |
| Field | The dark band, with a ruler for the Reading progress | A column after the Items | Rows with the origin after the title |
| Gallery | A dark wall that stays in view with the Item to continue | A dialog | A list of titles; the picture of a title under the pointer or the focus takes the wall's place |
| Reading room | A panel in the Topic's colour, then a row of Topics in their colours | A row under the search field, without the Topics | Cards in the Topic's colour |

Between 860px and 1199px, and in one column, Filter opens a dialog with the filters. A Style that reads its parts in another order than Marker changes the order in the page too, so the keyboard and a screen reader follow what the eye sees.

While the Items load, grey blocks stand where the Shelf and the first Items come. A search with no match, a view with nothing in it and a failed read each say so in one heading with what helps, in the place of the Items.

### Shelf (signature)
The Shelf opens the Library, at the start of its scroll. The Item to continue leads: its title in the display size, its Summary, a line of its Reading progress, its picture, and Continue reading, the one filled button of the page. New today and From further back stand beside it or under it. A title there longer than 90 characters ends at a word with an ellipsis. A place with nothing to show leaves no heading behind, and the other places take its room. From further back keeps only Another when its Item already leads the Shelf. The Shelf holds no count and no reading time.

### List row (signature)
An Item shows its dot, its title, its Kept strip, its Summary, its newest Highlight, its Topic and its picture. Each Style places them. The whole Item opens the Reader. Its title stands out as the link, and it is underlined under the pointer.

The dot is full while the Item is Unread, half full while it is Started and a ring once it is Read, and pressing it marks the Item. Its target is 44px. The title of a Read Item is muted. The line of the Reading progress stands with the Kept strip, or along the edge of a card.

The Kept strip names the place first: the community of a Reddit Item, the author of an X post, the repository, or the domain. It breaks at a dot or an underscore when it is too long, and it is never cut, except in the head of a card in Desk. An Item without a title is named by its link, which breaks after a slash. The facts on it stand apart by space, never by a separator.

A stored picture up to 600px on its longer side appears whole and centred on the sunk surface, and never grows beyond its original size. A larger picture fills its room from the top left. The room has a fixed size, so nothing moves when the picture arrives. While it loads, only the sunk surface shows. An Item without a picture shows its [cover](DESIGN.md#covers).

A focused title draws its ring round the whole Item.

### Reader (signature)
For an X Item with a stored author, the meta line under the title names that author and no place, so a handle in the link that differs from the author, or an `x.com/i/status` link, never shows. A long unbroken word in the Topic, the Summary or a Key point wraps inside the column.

The X byline is one profile link for the picture, the display name and the @handle. The official X logo uses `--x-logo`, black on Light and Sepia and white on Dark.

The head holds the title, the line with the Source, the author, the date and the comment counts, then the Topic and the Tags, and the picture. The facts on a line stand apart by space, never by a separator. An Item with no picture gets no cover in the Reader, and its head closes up. When an article's text opens with the picture in the head, the text leaves it out, and the one in the head is a link to the whole picture, because the head crops it. The text keeps a picture that has a caption, carries a Highlight or stands later, and the first one too when the head cannot load it.

While an Item's first Digest is being written and no retry is offered, the Summary section holds the pending message and the waiting line. In every other pending case, such as a later Digest, the pending message is a note with no waiting line, after the earlier Digest when there is one. Reader notes are upright, never italic.

A section that has nothing to show is absent, its heading included. No part has a box, a hairline round it or a coloured line down its side.

From 860px a Style gives the Reader its own layout, in `web/src/reader-layouts.css`:

| Style | Head | Columns from 1200px |
|---|---|---|
| Marker | A band in the Topic's colour across the page, the picture at its end | Contents, the text, Highlights and Note |
| Desk | On the sheet, a small picture beside the title | Contents on the desk, the sheet, Highlights and Note on the desk |
| Ink | Centred, the picture in one ink under it | Summary, the text between two rules, Contents with Highlights and Note |
| Field | A dark band with a ruler, the picture at its end | The text, then Summary, Contents, Highlights and Note |
| Gallery | A dark wall that stays in view, the picture hung on it, Contents at its foot | The wall, then everything else |
| Reading room | A rounded panel in the Topic's colour | The text, then Contents, Highlights and Note |

From 860px to 1199px no Contents shows, because its column would take the width the text needs. In one column the order is head, Summary, text, comments, Highlights, Note, Related Items.

Contents underlines the entry being read and keeps its weight. In Field and Gallery a short Contents is a row that wraps. From 8 entries, or as soon as one entry stands under another, every entry has a line of its own, as in the other Styles. In Gallery that list scrolls at the foot of the wall, so the wall keeps the title and the picture in view. Where a side part stays in view under the Reader bar, it scrolls in its own box when it is taller than the visible area, and Contents keeps the marked entry in view. A column keeps its track while the Item loads, so the title never moves.

The Reader's title takes the focus when an Item opens and draws no focus ring, because the owner did not move there by keyboard. Every control keeps its ring, except a field that is a line.

Selecting text opens a small dark menu with Highlight and Copy, above the selection, or along the lower edge on a phone, where the browser's own selection menu takes the place above. A press on a Highlight opens the same menu with Remove highlight.

### Pages
The Topic page, the Index, the Log, the Highlights page, the Proposals page, Settings, Import and Bot setup share one shell: the masthead, then the page heading over one column.

Only a saved Item is a card, so the Items of a Topic page and the groups of the Highlights page are cards in Desk and Reading room, and plain rows or columns in the other Styles. Lists and filters have no boxes, no lines between entries and no counts. A whole row leads to its page, and its name is underlined on hover.

The head of a Topic page takes the colour of the Topic in Marker and Reading room, the band in Field and the wall in Gallery. The Index gives each Topic that colour too: a pen stroke behind the name in Marker, and the row itself in Reading room. There are eight Topic colours, given to the Topics in the order they were made, so two Topics can share one from the ninth on, and sooner in a library that an earlier release began.

On the Highlights page the Highlights and the Note of one Item that follow each other stand in one group, and the Item is named once under them. A group takes the colour of its Item's Topic, in the stroke of Marker and the card of Reading room, and an Item without a Topic stays neutral.

With Card images On, an Item of a Topic page and a group of the Highlights page show the picture that the Library shows for the Item. Its room has a fixed size, so nothing moves when it loads. An Item without a picture gets no box and no cover, because its title stands beside it. Ink prints the pictures in two colours. Above `--bp-narrow` the Items of a Topic page are a list of names in Gallery, and its wall shows the picture of the first Item that has one, or of the Item under the pointer or the keyboard focus. On the Index a Topic shows the picture of its newest Item that has one, or else the cover of its newest Item. Reading room shows neither, because there the row itself carries the Topic's colour.

The Source of an Item is the logo of Reddit, X or GitHub, with no word beside it, also in the Reader. An Article and Other keep the word, because they have no logo. In Ink the logo has the blue of the title beside it.

The title of the Log, the Proposals page and Bot setup has more room under it than two entries have between them.

### Log
Lines stand under the day they happened on, which reads Today, Yesterday or a date. A line holds the change and the name of what changed. Under `--bp-narrow` the name goes under the change.

### Import
Import links stays on the screen as an unavailable button while the list holds no link, while the list is checked and while a file is read, and a line after the buttons says which. The line is the last part of the row, so its text can change without moving a button.

### Empty state
An empty state is one heading at Headline size, one line and, where a place helps, one link. It is left-aligned on its column's start edge, with no icon and no centring. A Library with no Item yet holds the paste field itself, with its one filled button, and a link to Import, so the masthead holds none.

### Doors
Sign-in, first setup, the owner key reset and the page for an Instance that does not answer have no masthead. They share one layout: the wordmark, one heading, one form and one main button. The page is drawn on the band of the Style, except in Gallery, where the wall holds the wordmark and the form stands beside it. Reading room draws a shelf of Topic colours beside the form. A field keeps the room for its error, so the button does not move when a key is refused.

### Comment tree (signature)
A reply sits one indent (`--ind`) deeper than its parent, up to 4 levels, so deep threads stay readable. The indent alone shows the depth: no guide lines and no boxes. The author's name opens a comment, with "Author" after the name of the post's author. A comment with replies has a control at its end that folds them to one line of the comment and their count. Context stubs are muted and one line.

### Motion
Opening an Item grows its row into the Reader over `--dur-move` with `--ease-move`, and closing runs it back into the same place. Fades and small turns take `--dur-fade`. Under reduced motion the views cross-fade in place, the spinner and shimmer stop, and the filter chevron stops turning.

## Do's and Don'ts

### Do:
- **Do** take every colour, face, text size and corner from a token in `design/system/tokens.css` or in the [file of a Style](DESIGN.md#styles). The only literals are the [literal values](DESIGN.md#literal-values).
- **Do** add a new Look option as a `data-*` rule on the app root that lists only the tokens it changes, add the option id to `LOOK_SETTINGS` in `src/core/contract/look-contract.ts`, and add its label to the settings table in `design/system/settings-table.ts`.
- **Do** keep every text and background pair at 4.5:1 or more, and every mark, icon and border a person needs to see a control or its state at 3:1 or more, in every theme with every Style.
- **Do** draw the edge in the control line colour (`--ctl-line`) when the edge is what shows the control, such as a field. `pnpm run check:styles` holds it to 3:1 or more. The hairline colours (`--line`, `--line-2`) are fainter in most Styles, so they only separate regions or edge a control that shows visible text.
- **Do** make every target at least 44px under 480px, except the width of a link or a Highlight mark in the text of a rendered post or comment (`.md`), a code block included. Each keeps the width of its text, so two marks side by side never share a tap area, and `--link-pad` sets its height. A mark that wraps a picture has the picture's size (WCAG 2.2 SC 2.5.8, [Inline exception](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)).
- **Do** give every animation a reduced-motion form.
- **Do** keep the reading column at the Text width setting's measure, and keep the Kept strip text-only, never on a picture.

### Don't:
- **Don't** set any text under 12px.
- **Don't** build a social feed's chrome: vote arrows, avatars ahead of an item's title in the list, or engagement counts as the loudest thing on a row.
- **Don't** build a SaaS dashboard: gradient hero cards, number tiles, or icons in coloured circles.
- **Don't** scroll the app root, and don't use media queries for width. Read `data-bp` or query the app container.

### Literal values

These values stay as literals in the component styles, on purpose. A value that two screens must share is a token.

- **Layout.** The column tracks, gaps, picture and cover sizes of a Style or a page, and the steps between the text sizes of one card. Only the layout that sets them reads them.
- **Edges.** The width and the offset of focus rings and outlines, the 1px ring of a focused, invalid, pressed or disabled control, the lines under a current link, and the offset of an underline.
- **Sizes that follow the text.** The `em` and `lh` values that keep a mark, an indent or a margin in step with the text beside it, such as the space between the blocks of a post.
- **Shares.** Percentages of the box around a part, such as the lines of a loading placeholder, the height of a phone panel and the fade at the end of folded text.
- **Strengths.** SVG stroke widths, opacity, brightness, and the share of each colour in a `color-mix()`. The two mixes in the panels of Reading room take black and its own dark ink, so that a control on a Topic colour keeps its contrast.
- **Hidden text.** The 1px box that hides text kept for screen readers.

## Brand Brief

[The product brief](PRODUCT.md#brand-brief) owns the idea, the signature element (the Kept strip), the voice and what a Style is.

The app differs from this section in these places:

- **Selected state.** The current entry of the Menu carries a 2px accent-ink line at its start (Components, Navigation).
- **Agent work.** An Item that is processing says what happens beside a spinner under its title: reading the link, making the Digest, or what it waits for. A failure takes the same place, with Try again.

Where the app and this section differ, a change to the app follows the earlier sections.

### Shape language

- Corners belong to the Style: square in Marker, Ink and Gallery, and round in Reading room.
- Space and tone (page, surface, band, sunk surface) separate regions. A hairline stays only where a Style has one as its material, as between the columns of Ink's Shelf.
- A Tag's colour mark is an 8px square in the Tag's hue before the name, and the name is in muted ink.
- A selected row, card or box never shows that state with a bar down one side. It uses its fill, its text weight, an underline or an edge round the whole part. The newest Highlight of an Item stands on the Highlight colour. In the Reader a quote is set in and larger, with no line.

### Colour world

- Each Style owns its ground and its ink in Light, Dark and Sepia. Sepia is the one warm Theme, as a reading choice.
- The One Accent Rule (Colors, above) applies.

### Faces

- Three roles: a UI face for titles, labels and controls; a reading face for post, comment and summary text, which may be the UI face; and a monospaced face for code.
- Every bundled font is served from the Instance, so its licence must allow self-hosting: each bundled face is under the SIL Open Font License 1.1 and is published on Fontsource, where the app takes its faces from. The monospaced face is the device's own.
- Marker, the default Style, takes Atkinson Hyperlegible Next for its interface text, from [Google Fonts](https://github.com/google/fonts).

### Motion

- One orchestrated move: a Reader that covers the library grows out of the Item's row, as Components, Motion, says.
- Fades and small turns take `--dur-fade`. Lists never enter in a staggered cascade. Agent work shows as a status word and a hairline, never as a glow or a sparkle.
- Every move has the reduced-motion form the Motion rule above describes.

### Covers

- With Card images On, an Item in the Library with no stored picture, or with one that fails to load, shows a cover in the place and size of the picture, and so does a Topic on the Index. A Related Item, a Topic page, the Highlights page and the Reader show none.
- A cover holds the Item's own words in the display face, in quotation marks: the first sentence of its text, else of its description, else of its first Kept comment. It takes at most 40 characters and ends at a word. Words that repeat the title are passed over, and an Item with no other words shows the mark of its Source: its logo, a page for an Article or a link for Other.
- The cover takes the colour of the Item's Topic, and a neutral one while it has none. In Ink every cover has the Style's one ink, and in Desk it is the grey of the page on a card, and the paper of a card on the page itself.
- Covers are hidden from assistive technology. The Item's link names the Item.

### What no Style may change

This is the one list of what makes the brand:

- The name in the wordmark, and the icon
- The Kept strip
- Where a cover sits and how it is drawn, wherever Card images shows one
- What each page holds, in which order, and what each control does. A Style may place the parts of the frame and of a page, but it never adds, hides or reorders a control
- The parts of every component (a List row, the Reader's head, the Summary, the comment tree, a button, a field, a Tag)
- The One Reading Size Rule and the 12px floor
- How a Tag is marked and how a selected or open row, card or box shows its state
- The contrast floor
- The motion
- The voice

A setting still changes what it names. With Card images Off, the Library draws no cover and loads no picture, and the Items close up.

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
