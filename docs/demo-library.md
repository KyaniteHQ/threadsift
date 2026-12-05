# Demo library

The public demo starts with an empty library. The owner chooses each link and approves the list in its pull request, and looks at the seeded Items before the demo's address becomes public.

## Which links qualify

- **GitHub.** The repository must be unarchived and offer its README text under MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause, ISC, CC0-1.0 or Unlicense. Check the repository with `gh api repos/<owner>/<name> --jq '.license.spdx_id, .archived'` and its licence file with `gh api repos/<owner>/<name>/license --jq .license.spdx_id`. Both must return a listed licence and the archive flag must be `false`. Read the README for separate terms.
- **Articles.** The owner wrote the article, or its own page states CC BY, CC BY-SA or CC0 for the text. An NC or ND licence rules it out.
- **X.** Only the owner's posts qualify. Omit anyone else's replies and quoted posts. X requires the author's permission for promotional use and has given no public answer on showing other authors' posts in a product demo. [X developer terms](architecture/decisions-and-evidence.md#x-developer-terms)
- **Reddit.** The [Reddit User Agreement](https://redditinc.com/policies/user-agreement) requires a written agreement to host Reddit content. The demo's sample thread is written for the demo with invented handles, marked as a sample in its title and listed here once it exists.

## Credits in the Reader

A GitHub Item holds the description, topics, star count, primary language, last push, licence name and README text. Its Note carries the applicable copyright, licence and other required notices for that text. Social cards, avatars and README pictures are not stored. Check their rights separately before storing any. The code licence gives no permission to use project logos or trademarks as branding.

Each Wikipedia article footer says, “Text is available under the Creative Commons Attribution-ShareAlike 4.0 License; additional terms may apply.” The demo follows the article-link attribution option in the [Wikimedia Terms of Use, section 7](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use#7._Licensing_of_Content).

Use one Note per Wikipedia Item. Credit the article to its Wikipedia contributors, link its checked revision and link the [CC BY-SA 4.0 licence](https://creativecommons.org/licenses/by-sa/4.0/). In the same Note, mark the clean title, Summary, Key points and Topic page overview that follow the article as adaptations and offer them under CC BY-SA 4.0. Include any Related Item reason or Known disagreement that adapts the article.

### Article pictures

Keep only pictures with a documented free licence or public-domain basis. Drop every other picture, including one whose rights are unknown. Each picture kept needs its own row here. In the Item's Note, give its file link, author, licence link and any changes. Keep any adaptation of a ShareAlike picture under its applicable licence.

| Article | File and rights statement | Author | Licence or public-domain basis |
|---|---|---|---|
| Small multiple | [Smallmult.png](https://en.wikipedia.org/wiki/File:Smallmult.png) | Chris Pounds (Chrispounds) | Public domain, released by the author |
| Small multiple | [The Horse in Motion.jpg](https://commons.wikimedia.org/wiki/File:The_Horse_in_Motion.jpg) | Eadweard Muybridge | Public domain, expired copyright |
| Small multiple | [Persons With Gainful Occupations and Attending School in 1870.jpg](https://commons.wikimedia.org/wiki/File:Persons_With_Gainful_Occupations_and_Attending_School_in_1870.jpg) | Francis A. Walker | Public domain in the United States, published in 1874 |
| Small multiple | [Utah elections.png](https://commons.wikimedia.org/wiki/File:Utah_elections.png) | Bplewe | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Static site generator | [ServerSideTemplates.gif](https://commons.wikimedia.org/wiki/File:ServerSideTemplates.gif) | Krauss | [CC BY-SA 2.5](https://creativecommons.org/licenses/by-sa/2.5/) |

The headings from Command-line tools to Personal publishing give each link's expected Topic. The repository archive flags, licence files, article revisions, footer statements and picture credits were checked on 2026-12-04.

## Command-line tools

| Link | Source | Licence |
|---|---|---|
| [Filter (software)](https://en.wikipedia.org/wiki/Filter_%28software%29) | Article | [CC BY-SA 4.0](https://en.wikipedia.org/w/index.php?oldid=1345681944#footer-info-copyright) · [oldid 1345681944](https://en.wikipedia.org/w/index.php?oldid=1345681944) |
| [junegunn/fzf](https://github.com/junegunn/fzf) | GitHub | [MIT](https://github.com/junegunn/fzf/blob/4ed1e6e8ce1d92845c2639cd7a6c7d8246f46238/LICENSE) |
| [sharkdp/bat](https://github.com/sharkdp/bat) | GitHub | [Apache-2.0](https://github.com/sharkdp/bat/blob/7e4ff135231fff188e09624aa19b24d6aaffea9d/LICENSE-APACHE) OR [MIT](https://github.com/sharkdp/bat/blob/7e4ff135231fff188e09624aa19b24d6aaffea9d/LICENSE-MIT) |
| [sharkdp/fd](https://github.com/sharkdp/fd) | GitHub | [Apache-2.0](https://github.com/sharkdp/fd/blob/e6d20995b0a95f1133649c71d4f40e018bb9172f/LICENSE-APACHE) OR [MIT](https://github.com/sharkdp/fd/blob/e6d20995b0a95f1133649c71d4f40e018bb9172f/LICENSE-MIT) |
| [dandavison/delta](https://github.com/dandavison/delta) | GitHub | [MIT](https://github.com/dandavison/delta/blob/38f5f5c09f7100c5d3aa9d38209a47a6c307ebd8/LICENSE) |
| [ajeetdsouza/zoxide](https://github.com/ajeetdsouza/zoxide) | GitHub | [MIT](https://github.com/ajeetdsouza/zoxide/blob/155acd3c836306a662b02983e4b77bcfe3a5e9dd/LICENSE) |

## Backups

| Link | Source | Licence |
|---|---|---|
| [Incremental backup](https://en.wikipedia.org/wiki/Incremental_backup) | Article | [CC BY-SA 4.0](https://en.wikipedia.org/w/index.php?oldid=1353016033#footer-info-copyright) · [oldid 1353016033](https://en.wikipedia.org/w/index.php?oldid=1353016033) |
| [restic/restic](https://github.com/restic/restic) | GitHub | [BSD-2-Clause](https://github.com/restic/restic/blob/f6b8187e1065245e3fb86c652e5aae0cb7880dde/LICENSE) |
| [kopia/kopia](https://github.com/kopia/kopia) | GitHub | [Apache-2.0](https://github.com/kopia/kopia/blob/f607a350f502c0d061f4cacd8f9b6dd8b6af166f/LICENSE) |
| [rustic-rs/rustic](https://github.com/rustic-rs/rustic) | GitHub | [Apache-2.0](https://github.com/rustic-rs/rustic/blob/cbd0c5efa3e3168b4efaf78e945379761ed690c0/LICENSE-APACHE) OR [MIT](https://github.com/rustic-rs/rustic/blob/cbd0c5efa3e3168b4efaf78e945379761ed690c0/LICENSE-MIT) |
| [rclone/rclone](https://github.com/rclone/rclone) | GitHub | [MIT](https://github.com/rclone/rclone/blob/2884f218a14ffca51dee2b29eca395b1e4c0d020/COPYING) |

## Maps

| Link | Source | Licence |
|---|---|---|
| [Vector tiles](https://en.wikipedia.org/wiki/Vector_tiles) | Article | [CC BY-SA 4.0](https://en.wikipedia.org/w/index.php?oldid=1380604001#footer-info-copyright) · [oldid 1380604001](https://en.wikipedia.org/w/index.php?oldid=1380604001) |
| [Leaflet/Leaflet](https://github.com/Leaflet/Leaflet) | GitHub | [BSD-2-Clause](https://github.com/Leaflet/Leaflet/blob/e62cd1ecdca3db112ed52fb129e158ec5bd33be6/LICENSE) |
| [felt/tippecanoe](https://github.com/felt/tippecanoe) | GitHub | [BSD-2-Clause](https://github.com/felt/tippecanoe/blob/a888304b19cf1ed144341a8218a9421f47248d4e/LICENSE.md) |
| [openlayers/openlayers](https://github.com/openlayers/openlayers) | GitHub | [BSD-2-Clause](https://github.com/openlayers/openlayers/blob/66b4b56eb03722378e4fd13218bae7a24386639a/LICENSE.md) |
| [maplibre/martin](https://github.com/maplibre/martin) | GitHub | [Apache-2.0](https://github.com/maplibre/martin/blob/0c163a1e55a0afc41661456be70889880050f2ff/LICENSE-APACHE) OR [MIT](https://github.com/maplibre/martin/blob/0c163a1e55a0afc41661456be70889880050f2ff/LICENSE-MIT) |
| [Turfjs/turf](https://github.com/Turfjs/turf) | GitHub | [MIT](https://github.com/Turfjs/turf/blob/a7d3727b49d8cdb9d0ad87fb66dcab6f66abfa12/LICENSE) |

## Data visualization

| Link | Source | Licence |
|---|---|---|
| [Small multiple](https://en.wikipedia.org/wiki/Small_multiple) | Article | [CC BY-SA 4.0](https://en.wikipedia.org/w/index.php?oldid=1385324752#footer-info-copyright) · [oldid 1385324752](https://en.wikipedia.org/w/index.php?oldid=1385324752) |
| [d3/d3](https://github.com/d3/d3) | GitHub | [ISC](https://github.com/d3/d3/blob/7b634fc81455388e8ac4c2f7fbf79b20e16b94a8/LICENSE) |
| [observablehq/plot](https://github.com/observablehq/plot) | GitHub | [ISC](https://github.com/observablehq/plot/blob/62218fd24dfecf1378ce91862eff9c29c5f829aa/LICENSE) |
| [vega/vega](https://github.com/vega/vega) | GitHub | [BSD-3-Clause](https://github.com/vega/vega/blob/7b68cff474e1cc516cedf465bcdb6b0a70b2367f/LICENSE) |
| [vega/vega-lite](https://github.com/vega/vega-lite) | GitHub | [BSD-3-Clause](https://github.com/vega/vega-lite/blob/2e892a15c227f72022c2d7c04135e375a1bdae04/LICENSE) |
| [chartjs/Chart.js](https://github.com/chartjs/Chart.js) | GitHub | [MIT](https://github.com/chartjs/Chart.js/blob/a896869e8a29e47f187fd099eb27a34051c1cc8b/LICENSE.md) |

## Personal publishing

| Link | Source | Licence |
|---|---|---|
| [Static site generator](https://en.wikipedia.org/wiki/Static_site_generator) | Article | [CC BY-SA 4.0](https://en.wikipedia.org/w/index.php?oldid=1383204342#footer-info-copyright) · [oldid 1383204342](https://en.wikipedia.org/w/index.php?oldid=1383204342) |
| [jekyll/jekyll](https://github.com/jekyll/jekyll) | GitHub | [MIT](https://github.com/jekyll/jekyll/blob/97c3bdc822df9d5bea4c269b29a28de5a5e29d70/LICENSE) |
| [11ty/buildawesome](https://github.com/11ty/buildawesome) | GitHub | [MIT](https://github.com/11ty/buildawesome/blob/84e37a4a5d32b105dda27f3b082ff28aad281445/LICENSE) |
| [gohugoio/hugo](https://github.com/gohugoio/hugo) | GitHub | [Apache-2.0](https://github.com/gohugoio/hugo/blob/52d351d0f8becd504a13248f0567b0ccb6244550/LICENSE) |
| [TryGhost/Ghost](https://github.com/TryGhost/Ghost) | GitHub | [MIT](https://github.com/TryGhost/Ghost/blob/365d12b00eb2ee183c41f5b3f8b55029de794cfa/LICENSE) |
| [hexojs/hexo](https://github.com/hexojs/hexo) | GitHub | [MIT](https://github.com/hexojs/hexo/blob/36e6a73058cef7502291a69171f052b83eae42dd/LICENSE) |

## The owner's own posts and writing

The owner wrote each post below on their own X account. Neither is a reply, and neither quotes another post: the data X serves to its embed widget for each post was read on 2026-12-05 and names no reply target and no quoted post.

| Link | Source | Rights |
|---|---|---|
| [Post of 2026-11-12 on Secure Boot for NixOS beside Windows](https://x.com/orcsrise/status/2120951899411111936) | X | The owner's own post |
| [Post of 2026-02-11, “I Built a Free Gemini 3 Pro 4K Image Studio — Here's How”](https://x.com/orcsrise/status/2021688219184538011) | X | The owner's own long-form post (X calls it an Article) |
