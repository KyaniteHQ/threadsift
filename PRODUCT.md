# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

People with a large pile of saved threads, posts, repos and articles they rarely reread. The screens assume no technical skill, because a hosted product comes later.

## Product Purpose

Success is a saved thread that someone reads, and a library that gets more useful as it grows.

## Positioning

- Sifted threads: a comment stays only when it adds something.
- The agent links related Items as they arrive.

There are no customers, testimonials, usage numbers or prices. Claim none.

## Capabilities and Constraints

- A Reddit link brings its title, author and community, and no post text and no comments, because Reddit's User Agreement forbids scraping without written consent. The Reader shows the post in Reddit's own box, and the owner can paste its text by hand.

## Brand Commitments

The name is Threadsift. The [design system](DESIGN.md#brand-brief) holds the visual rules.

### Interface voice

For every text a person reads: web app, Extension, Threadsift bot, landing page and store listings. The voice is plain, exact and quiet, like a catalogue note.

1. **Use the glossary's word every time,** lowercase in the middle of a sentence ("Search items", not "Search saved posts"). Never show a term's Avoid word or an internal term, such as "context stub".
2. **Name a count, a state or the next action** ("6 items").
3. **Never cheer, hurry or claim.** No exclamation marks, emoji or praise, no "just", "simply", "instantly" or "seamless", and no promised time or result.
4. **An error says what failed, why when known, and what to do next,** unless a button beside it already says that. It never blames the person and shows no error code or raw message: "GitHub rejected the saved token. Replace or remove it in Settings." One exception: a refused batch of many links shows the HTTP status, so the owner can find the fault, except while a restore holds the library.
5. **A control names its result or destination:** "Clear filters", "Open on Reddit", never "OK" or "Click here". A label names what goes in the field. A placeholder gives a short example and never replaces the label. An instruction says “press” for a button and “choose” for an option.
6. **Say each fact once,** one idea to a sentence. Do not repeat the heading or button beside the text.
7. **Threadsift speaks in the third person,** never "we" or "I" ("Couldn’t reach the website."). Only the bot says "I", because it speaks in chat as itself. Use "you" for an instruction or to show whose thing it is.
8. **Sentence case.** Only a full sentence ends with a period. Use ’ for an apostrophe, … after an action that still runs, and · only between the parts of an inline metadata line.
9. **Plain words that work in every layout.** No jargon, unless the person must enter that value. Never refer to a colour, a screen position or an input device ("green", "above", "click").
10. **A destructive action says what goes and whether it can come back.** When it can, act at once and offer Undo. When it cannot: "Revoke 1 token? Programs using it will lose access. This can’t be undone."

## Product Principles

- The saved content leads.
- Keep only what adds something, in comments and on screen.
- The owner's library, Instance and Provider stay the owner's.

## Accessibility & Inclusion

The [design system](DESIGN.md#dos-and-donts) holds the accessibility floor.
