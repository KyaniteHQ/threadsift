# Quarto brand kit

This page draws Quarto, the brand direction of the Brand Brief, as a whole component kit on synthetic Items. [The design system](../../../DESIGN.md), Brand Brief, is its spec and the source of its values: the kit's tokens copy the values of the Quarto table there, so a change starts in the design system and the kit follows it. The kit is a mockup, not app code: the app takes its values from [the design system tokens](../../system/tokens.css) and builds its own components.

## Viewing

Serve the prototype folder as [the prototype README](../README.md) says, then open:

- http://127.0.0.1:8000/kits/ for the kit. `screen` takes `list`, `grid`, `reader`, `components` or `covers`, and `theme` takes `light`, `dark` or `sepia`, such as http://127.0.0.1:8000/kits/?screen=covers&theme=dark. The bar at the top switches both.

The kit draws a Read state mark, a Read state filter and a Mark read button, and the app has none of them; [the prototype README](../README.md) says what else differs.

## How the kit is built

The kit's tokens hold the custom properties a Style may set, the lightness steps of the app's Themes and the 4 Font pairs. The component styles read those properties and draw every other part of Quarto with fixed values, because no Style may change it.

## Interface text

Where the app already has a text for the same state, the kit uses the app's text. The other texts are mockup text that exists only in the kit. A text that moves into the app is rewritten to follow the Interface voice before it moves ([Changing code](../../../docs/agents/changing-code.md), Interface text).

## Synthetic Items

The kit's Items are made up: authors, communities, handles, repositories, domains and text are invented, and no picture is downloaded. Every Item holds its link as text that no page loads: a Reddit, X or GitHub link uses that Source's own host, because a Reddit link is how a Link-only Item gets its community, and every other domain ends in `.example`.

## Fonts

The kit loads its faces from their own fonts folder and from no other host. The font files are the Latin subsets of the Fontsource packages below, as published on npm. Every face is under the SIL Open Font License 1.1. Beside each face's files is the licence file of its upstream repository, at the commit that the licence address below names. For Schibsted Grotesk, Source Serif 4 and the two Atkinson Hyperlegible faces, that is the commit Google Fonts records as the source of the files Fontsource packages. Commit Mono is not in Google Fonts, and its bullet below names its commit.

| Face | Used by | Fontsource package |
|---|---|---|
| Schibsted Grotesk | the Library and Broadsheet Fonts | `@fontsource-variable/schibsted-grotesk` 5.3.1 |
| Commit Mono | the kept strip and code, and the Workbench Font | `@fontsource/commit-mono` 5.3.1 |
| Source Serif 4 | the reading face of the Broadsheet Font | `@fontsource-variable/source-serif-4` 5.3.2 |
| Atkinson Hyperlegible Next | the fourth Font, and the kit's own bar | `@fontsource-variable/atkinson-hyperlegible-next` 5.3.1 |
| Atkinson Hyperlegible Mono | the fourth Font | `@fontsource-variable/atkinson-hyperlegible-mono` 5.3.1 |

Upstream licence of each face:

- Schibsted Grotesk: https://github.com/schibsted/schibsted-grotesk/blob/d485f61f105e1b3935f4d21dfb4d371359798603/OFL.txt (release 1.100)
- Commit Mono: https://github.com/eigilnikolajsen/commit-mono/blob/bba066d124f00247fd8ea584c846c68b0cb48a58/LICENSE-FONT. Fontsource packages release 1.132, whose licence text, https://github.com/eigilnikolajsen/commit-mono/blob/1.132/src/txt/license.txt, carries no copyright line; the upstream font licence file adds the copyright line to the same licence.
- Source Serif 4: https://github.com/adobe-fonts/source-serif/blob/b3980ade53bb3d023a0006076d05349236b309b1/LICENSE.md
- Atkinson Hyperlegible Next: https://github.com/googlefonts/atkinson-hyperlegible-next/blob/7925f50f649b3813257faf2f4c0b381011f434f1/OFL.txt
- Atkinson Hyperlegible Mono: https://github.com/googlefonts/atkinson-hyperlegible-next-mono/blob/154d50362016cc3e873eb21d242cd0772384c8f9/OFL.txt
