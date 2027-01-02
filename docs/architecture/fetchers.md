# Fetchers

## Private addresses

- Every request to a pasted or redirected address goes through `guardedFetch`, or the Instance could store and publish a page of its own network. Only a plug-in's own calls skip it.
- A deployed Worker checks literal addresses and `localhost` only, because it cannot see what a name resolves to. It cannot reach the owner's network either. `cf dev` runs on the owner's machine with the same gap, so paste no unknown link there.
- Keep the flag `global_fetch_strictly_public`, so a fetch of a host in the owner's own Cloudflare account passes that zone's security like any request from outside.

## Before a link is saved

- A link that the library does not hold is opened first, with one GET, and becomes an Item only when something is there (`openedLinks`). A link that comes with a page or a thread is not opened, because its sender has already read it. A link that a plug-in claims within 5 seconds is not opened either.
- Only a sure answer refuses a link: no website has the address, or the page answers 404 or 410. A 403, a login page or a bot check counts as there. No connection, a timeout and the errors of a gateway (502, 504 and Cloudflare's 520 to 527 and 530) say nothing about the page, so the link waits.
- On Cloudflare a name that does not exist answers 530 with the text `error code: 1016`. Not proven on a deployed Worker. The local runtime throws one error for every failed connection, so there such a link waits instead.
- An X post and a Reddit post are asked at the company's embed service, because their pages tell a server nothing. When that service fails, the link is saved.
- Before the Grok Bot gets a post, X’s embed service is asked again (`goneOnX`), because the bot can say no more than `unavailable`. It answers 404 for a deleted post, and 403 with one error text for a post of a suspended and of a protected account alike (measured on 2027-01-01), so the Item names both. Any other answer leaves the post to the bot.
- GitHub answers 404 for a private repository, and for every page inside one. The API is then asked for the repository with the saved token. A page inside a private repository is saved with the kind of a repository and without a text, because nothing of a private repository is stored. A page that is missing in a public one is a Waiting link.
- A link that does not open becomes a Waiting link, also when nobody looks at the screen, such as a link that the Grok Bot or a phone sent. A link to a private address is refused and stored nowhere, except when a stored one leads there on a later try.

## Article

- Defuddle gets a `fetch` that refuses everything, because some of its extractors call the global `fetch` outside the guard.
- The Worker build points `turndown` and `domino` at their Node builds, or workerd returns raw HTML.
- `patches/defuddle@0.19.13.patch` makes Defuddle keep the Markdown of each piece of HTML it has converted. Without it a table inside a table is converted twice at each level, so 16 levels, as in the family trees of Wikipedia's article on dinosaurs, take a minute, and a page of 2 KB can hold a thread for hours. For an update of Defuddle, make the patch again with `pnpm patch`. Its change to `markdown.js` can go when the nested tables in `long-pages.test.ts` pass without it. The Extension uses another build of Defuddle, which the patch does not reach. The patch also exports `createMarkdownContent` from `defuddle/node`, as the build for the Extension does, and the fetch needs that until Defuddle does it itself.
- A link around several blocks, such as the picture, title and date of a teaser, is no link in Markdown. `joinTeaserLinks` joins its parts into one line after Defuddle chose the article and before it becomes Markdown, in the fetch and in the Extension. Defuddle does not run a second time for it, because a second run can drop pictures. A link that holds a list, a table, a quote or a block of code stays as it is.
- Markdown has no merged cells, so Defuddle leaves a table that has one as HTML, and the Reader shows HTML as text. `fillTableSpans` splits such cells before Defuddle writes the Markdown, in the fetch and in the Extension's copy of the page. A table that is too large for it stays HTML, with all its words. Before it, `unwrapTableForms` takes a `<form>` out from between the rows, as a browser does for the Extension, or Defuddle drops those rows.
- Defuddle removes an element whose id or class looks like the name of clutter, such as `comments`, `next-` or `ref`, and a short section whose heading holds a word such as “comments” or “header”. Documentation tools make the id of a section from its heading, so real sections, terms and links inside the page went with it. `renameContentParts` gives such parts an id that starts with `entry`, which Defuddle reads as content, in the fetch and in the Extension's copy of the page. It trusts a heading with a section number, or one that its id repeats and that stands among other sections. A section keeps some id, because Defuddle ends a footnote at the next element with one and would store the text after it twice. In an RFC the number and the title of a heading are links to it, which Defuddle removes, so the step takes their address away. It adds and removes no element, because Defuddle pairs the copy with the live page by position when the page has shadow roots. The target of a footnote mark keeps its name, because Defuddle finds the note by it. A part that usually follows an article, such as related articles, an advert or a last “Comments” section without a number, keeps its name too and goes as before.
- Defuddle stores a box as `> [!kind] Title` only when it knows its form, and drops nearly every other `aside`. `nameBoxes` gives the boxes of RFCs, the W3C, Google, Cloudflare, GitHub Docs and Starlight the class `admonition` and a kind, in the fetch and in the Extension's copy of the page. An `aside` is mostly clutter, so a common class such as `note` or an id alone is not enough: a box of Google must stand in `devsite-content`, one of an RFC needs the numbered ids of its paragraph and no class, and one of the W3C its title. A plain `aside` of the W3C looks like the “Most read” of a news site, so it is still lost. A hidden box stays hidden. A bold label becomes the title only at the start of the first paragraph, and nothing else in the box changes. In a table cell a box becomes plain words, because a cell holds no quotation. A long box before a short last section stays out: Defuddle removes a short end that follows a long part, and the section would go in its place. Like `renameContentParts` it adds and removes no element.
- Repair a page in its HTML, before it becomes Markdown. Editing the finished Markdown changed links, numbers and lists in each of four reviews (#1545).
- An Instance renders no pages. A page that needs JavaScript or a sign-in comes through the Extension.
- A supplied page is never taken for Reddit, X, GitHub or a short link.

## URLs and short links

- A short link is opened to its end before it is saved, so no new Item stands under a short link. An Item saved before its host was in `SHORT_LINK_HOSTS` keeps its key. One that does not open, answers itself or leads to no web address waits under its own address.
- A redirect to Reddit or X stops without a request there, because each has its own reader.
- A refresh through a Short-link alias fetches the alias's stored address, never the short link, because the short link may point elsewhere by now. An alias never moves one Item's content to another. When the link ends on another spelling of a held Item's address, the alias stores the address of the Item.
- Two addresses are never compared after a redirect, because a site can send many pages to one, such as its login page.
- Only `github.com/owner/name` is a repository. An issue, a file or another page inside a public one is read as an article. So is a page under a name of `GITHUB_READ_SECTIONS`, such as an advisory: check that no account has a name before you add it. When such a page has a path of two parts, its saved address has the form of a repository's, in lower case and without a query, so an Item saved as a repository before is found again and gets its text. An Item that was read as the repository before loses its facts and their search part in the batch that stores its own text, and keeps both while the page gives no better text.
- `withGithubLinks` writes the relative links of a README as the address of the file on GitHub, counted from the folder of the README, before the text is stored. So they open in the Reader and in an Export. `HEAD` stands for the default branch. The shown text stays the same, so Highlights keep their place. A picture without a description keeps its relative address: the Reader shows nothing for it, and would show a full address as text. Links in raw HTML stay as they are. The README is parsed in pieces of whole blocks, because parsing 460 KB at once took more than the 128 MB of a Worker. A single block with more than 5,000 lines, brackets and table bars ends the work, and the links from there on stay relative.

## Reddit

- Nothing reads the text or the comments of a Reddit post: Reddit's User Agreement forbids scraping without written consent, anonymous `.json` answers 403, and Reddit gives no new API keys. The title, author and community come from its embed service, `oembed`. A plug-in is never asked for a Reddit link.
- For a deleted post the embed service answers with the title `[deleted by user]`. It counts as no title, so a refresh keeps the saved title, author and community. With a real title, `[account deleted]` still clears the author.
- The owner can paste the text by hand. A pasted text is as untrusted as a fetched one, and the read of the title never touches it. A new text, or none, ends the Digest of the old one, also one that still runs.

## X API

- Only a read that surely cost nothing is tried again by itself: one that X refused, or whose connection never opened. After a read that X may have billed, the Item has to wait for the owner.
- No paid call is sent twice by itself. The row of a call in `x_api_answers` is written in the batch that reserves its cost, and the answer is stored in the batch that settles it. The next attempt of the job takes the stored answers and sends only the calls after them. A call without an answer counts as lost: a lost first call ends with the note `api-not-repeated`, and a later one ends the thread with every stored answer, also those after the lost one, and `api-replies-unanswered`. Only the owner reads again. An answer over 1.5 MB is not stored, because D1 allows 2 MB a row, and counts as lost for a later attempt.
- A trigger deletes the rows when the job is `done`, because they hold content of X that a check may have to remove.
- The counter of an Item is not in an Export. An X Item without its post that was paid for gets the note `api-not-repeated` there, so a restored library does not pay for it by itself.
- A refresh never replaces a thread with one that holds fewer replies. A paid read that did not reach the author's first posts, or whose follow-ups do not all fit in the text, also never replaces a thread whose follow-ups it does not hold (`missesFollowUps`). A read of all the author's posts may hold fewer, or a follow-up that is gone would block every refresh; the counts still have to hold. The Grok Bot does not say whether its answer is whole, so only the count of replies guards there.

### Spend limits and the counter

X bills each post, each user and each picture, GIF or video that an answer returns (`x-api-contract.ts` holds the prices), and once more on another UTC day. X's price page names each distinct media object in `includes` a Media: Read; no bill of ours has shown it yet. X calls its own once-a-day rule a soft guarantee, so the Instance counts every request at its worst case. A post holds up to 4 media objects, and X does not say whether it also sends those of a quoted post, so the worst case counts 4 for each. The search for replies of others asks for no media, because their pictures are not saved. X does not price a balance read, so it counts at the highest price on X's list. [What the X API counter counts](decisions-and-evidence.md#what-the-x-api-counter-counts) says how a failed request counts.

Measured on 2026-11-26:

- The users and quoted posts in `includes` are billed.
- A lookup of a deleted, protected or suspended post answers 200 with an `errors` entry, never 404, and costs nothing. A deleted post has `resource-not-found`; a protected and a suspended one both have `not-authorized-for-resource`.
- The balance lags by up to 60 s and has 2 decimals, so a spend is exact only to 0.01 USD.

### Replies kept

Only replies by other people count toward `X_REPLIES_MIN` and `X_REPLIES_KEPT_MAX`. The Author thread is always kept (owner's decision). X answers a search newest first and the follow-ups are mostly the oldest posts, so every read asks for the author's posts first, page after page until X names no next one, and for the replies of others with what is then left of the limit. A page can be short or empty and still have a next one. When the limit, a token that comes back or `AUTHOR_PAGES_MAX` ends it earlier, the Item says so. The stored reply count never falls below what the Item holds.

A comment with a Highlight is kept whatever its likes, as a Kept comment is, and never becomes a part of the Author thread, because the Highlight belongs to the comment. A stored comment by the author also stays when the post above it is gone. A Highlight can be made after the replies were chosen. The X API path then chooses again from the same answers, at no cost. The Grok Bot path holds only the chosen replies while it checks them, so it keeps the list of Highlights that the choice was made with (`chosenWith`), checks those replies as comments to the end, also when their Highlight is removed meanwhile, and declines the refresh when a newer Highlight would lose its comment.

A deleted post breaks the chain of replies that makes the Author thread. When a whole read of the author's posts lacks the post that a later one replies to, and `in_reply_to_user_id` names the author, the thread goes on with that later post (`acrossGaps`), and the text ends with the same note as after a removal by the Daily check. What the Item holds decides first: a saved follow-up stays one, and a saved comment or a comment that the Digest keeps never becomes one. For any other post this is a guess, because X gives no sign of where the deleted post belonged. A post that starts with an `@` name counts as an answer to a reader, so a part that starts with a name is left out after a gap, and an answer to a reader without the name is taken in. X does not document what it sends for a reply to a deleted post; without these fields the thread ends at the gap. It also ends there in an answer of the Grok Bot, which does not hold the field, and when X counts no reply to the first post, because then nothing is searched.

### The check against X

The check of a caller's X thread compares by exact rules, with no measure of similarity. It does not cover a Paste's own `content`, the tail of a post that X cut, or media.

## The official boxes of X and Reddit

- The Reader frames `platform.twitter.com/embed/Tweet.html` and `embed.reddit.com`, and loads no script of either company in the app. Neither address is documented. What the box posts to the page was read from the boxes themselves in December 2026: X sends `twttr.private.resize` or `twttr.private.no_results`, Reddit sends `resize.embed` and nothing for a missing post. When no height comes within 10 seconds, the Reader shows a link and hides the frame but keeps it, because one real post took longer.
- The frame has `allow-same-origin`, or both boxes stay empty. That is safe only while its address is another origin, so `officialPostOf` builds it from two constant origins and a checked post id or path, never from a stored address.
- A link inside the box opens in a new tab (`allow-popups`). That tab leaves the sandbox (`allow-popups-to-escape-sandbox`), or the website in it would run as a stranger to itself, without its own sign-in and cookies. The link above the box opens the post.
- X and Reddit see the reader's network address and which post it is, not the address of the Instance. Reddit's box also sets a cookie on reddit.com and loads an advertising partner. Whoever runs Threadsift for others must check the rules of both companies first.
- Reddit's box refuses a browser without a window, so no screenshot tool or screen check may open a Reddit Item.

## Plug-ins

A plug-in is the operator's own code and runs with no sandbox. A failure ends the fetch with no fallback: as `timeout` when the time is up, as `refused` when the host has only addresses that the Instance may not reach, and otherwise as `unreadable`. The deadline ends only the wait, not the plug-in.
