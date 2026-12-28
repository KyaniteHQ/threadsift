# Store listing texts

The texts the owner enters in the Chrome Web Store Developer Dashboard and in the Firefox Add-ons Developer Hub when uploading the Extension. Every text in a `text` block follows the Interface voice of [the product brief](../PRODUCT.md). Copy each block as it is. Give each permission, optional permission, data collection permission, required host permission (of `host_permissions` or a content script's `matches`) and the optional host permissions of a store's built manifest a `####` heading with a text block right under it, in Permission justifications for Chrome and in Description for Firefox, where each text also starts with the heading's name and a colon. A required host permission needs a heading `` Required host permission `<pattern>` `` of its own. `pnpm run check:store-listing` finds a permission of the manifest without its heading or text, and a heading whose permission is gone. It does not see the `matches` of a content script, and no check reads the words, so compare both with the code when a permission changes.

Both stores take the name, the summary line and the version from the manifest in the zip, so this page holds none of them. The summary line is `manifestDescription` in the Extension's text module, and the manifest's `description` reads it.

## Both stores

### Detailed description

Chrome: Store listing, Detailed description. Firefox: Description.

```text
This extension saves the page in your current tab to your Threadsift instance when you press its toolbar button. Because it reads from your tab, a page you’re signed in to saves what you see. In a Reddit tab, it saves the post with its visible comments and, within Reddit’s request limit, the replies behind its “more” links.

The extension needs a running Threadsift instance and does nothing on its own unless you turn on Fill saved Reddit items. Threadsift is an open source reading library you run as one instance, in a container on your own server or on your Cloudflare account.

In the extension’s settings, enter your instance address (HTTPS, or HTTP only for localhost or 127.0.0.1) and an agent token created under Agent tokens in Threadsift’s Settings with the Read and Add scopes.

Optional features:
- Fill saved Reddit items (off by default): when on, a script runs on all HTTPS reddit.com and subdomain pages (including background tabs, with no toolbar press) and reads only the address; open tabs need a reload. On post or comment pages, it asks your instance whether that link is saved without its thread, and reads and sends the thread only then. It ignores other pages. Firefox asks for your consent to send that browsing activity. When off, no Reddit page is read in the background; the only background script runs on your Threadsift host and reads no page content.
- Connect Reddit (self-hosted instances only): sends your Reddit session to your instance so it can read Reddit threads for you. Needs the Reddit scope on the agent token.

The extension never crawls; apart from optional Fill saved Reddit items, it saves one page per press. Saved pages go only to the address you enter. To read a Reddit thread, it requests reddit.com from your tab with your Reddit session. It has no developer account, no analytics and no ads.

License: AGPL-3.0
Source: https://github.com/KyaniteHQ/threadsift
```

### Data disclosure

The privacy text of the Extension. Chrome asks for a privacy policy link on the Privacy practices tab, and Firefox takes a privacy policy on the listing.

```text
The extension sends data to the Threadsift address you enter in settings: your own instance on your server or Cloudflare account. To read a Reddit thread, it requests reddit.com from your Reddit tab with your browser’s Reddit session, as the page would; those requests only read the thread and send nothing from Threadsift. The developer runs no server and receives nothing. There are no analytics, ads or third parties, and nothing is sold or used except to save to your library.

With “Fill saved Reddit items” off, the extension reads no Reddit page in the background (its only background script runs on your Threadsift host and reads no page content). While on, a script runs on every HTTPS page of reddit.com and its subdomains, including background tabs. It reads only the page’s address, checks post or comment pages with your instance and does nothing on other Reddit pages. What it reads and sends:
- Website content: when you press the toolbar button, it sends the page’s address, readable text, image, video and embedded media addresses, and the title, author and publication date when the page names them. With “Fill saved Reddit items” on, when a Reddit tab (including a background tab) loads or navigates to a post or comment your instance holds without its thread, it reads and sends the thread with your Reddit session without a press. In a Reddit tab, it sends the post and comments as Reddit returns them, with authors’ usernames.
- Web browsing activity: a Reddit tab that loads or navigates to a post or comment (including a background tab) sends its address only while Fill saved Reddit items is on (Firefox asks for your consent when you turn it on). It asks your instance if that link is saved without its thread, and reads and sends the thread only then. With the setting off, it sends no address of unsaved pages.
- Authentication information: your agent token goes with each request to your instance, never to reddit.com. The extension reads reddit.com’s reddit_session cookie only when you press Connect Reddit or Reconnect, sends it to your instance and doesn’t store it.

Settings pages ask your instance for the Reddit account’s state when they open. Local extension storage holds your Threadsift address, agent token and Fill saved Reddit items setting; removing the extension removes them. You control what your instance does with saved data. The instance is open source at https://github.com/KyaniteHQ/threadsift.
```

## Chrome Web Store, Package

Verified CRX uploads. The release workflow uploads every Chrome update as a CRX signed with the private key in the secret `CHROME_CRX_SIGNING_KEY` of the environment `extension-stores`, and a copy of that key is in the owner's secret store. The key is in no repository and not in the owner's Google account. [The Extension's public key file](store-public-key.pem) holds the public key. Since 2026-12-07 the item is opted in under Package, Verified CRX Uploads in the Developer Dashboard with that public key. If the key is lost, Chrome Web Store support replaces it, which takes up to one week ([CI, releases and rollback](../docs/architecture/ci-releases-and-rollback.md#verified-crx-uploads)).

## Chrome Web Store, Privacy practices

### Single purpose description

```text
This extension saves the page in the current tab to your Threadsift instance when you press its toolbar button. In a Reddit tab, it saves the post with its visible comments and, within Reddit’s request limit, the replies behind its “more” links.
```

### Permission justifications

The tab lists each permission of the manifest. `cookies` is an optional permission. The tab shows no field for optional host permissions (seen 2026-12-27), so the text under Optional host permissions is entered only if Chrome adds one.

#### `activeTab`

```text
The extension uses activeTab only after the user presses the toolbar button and only on the current tab. On most pages, its own script runs there to read the title, text and image addresses. In a Reddit post or comment tab, its own code uses the user’s Reddit session to send reddit.com one request for the thread and one per group of hidden replies, up to Reddit’s limit. If that fails, it reads the tab like other pages. Background Reddit tab reads use scripting and the optional host permission for reddit.com and its subdomains, never activeTab, and only while “Fill saved Reddit items” is on.
```

#### `scripting`

```text
A toolbar press runs the extension’s own script in the current tab to read its title, text and image addresses. On a Reddit post or comment tab, it instead asks reddit.com for the thread with the user’s session: one request for the thread and one per group of hidden replies, up to Reddit’s request limit, or reads the tab like any other page if that fails. Only while “Fill saved Reddit items” is on, a script loads on every https page of reddit.com and its subdomains, background tabs included. It reads only the address, asks the instance on post or comment pages if the link is saved without its thread, reads and sends the thread only then, and does nothing on other pages. With Fill on or off, another script loads on every page of every port of the Threadsift host, reads no page content and passes only a request to reconnect Reddit. The extension answers it only for the top-level page of the saved origin (scheme, host and port). It runs no code from outside the extension.
```

#### `storage`

```text
The extension keeps the Threadsift address, the agent token, and whether “Fill saved Reddit items” is on in the browser’s local extension storage. It stores nothing else, and only its background worker reads the token.
```

#### `webRequest`

```text
The browser reports requests only for hosts the extension holds: the Threadsift host and, when the user connects Reddit or turns on “Fill saved Reddit items”, reddit.com and its subdomains. While calling the instance for a save, the address check, the Reddit account state or Fill saved Reddit items, the extension listens only to Fetch, XMLHttpRequest and EventSource requests to the Threadsift host on every port. It stops when the call ends. The browser reports those requests when sent by the extension or a page of a host it holds. The extension reads the address, method, tab and request id of each request, and the request id and error of each failed request. It keeps the error only for its own call, to report why it could not reach the instance: address not found, connection refused or timed out, or no secure connection. It does not block, change or read the content of any request.
```

#### `cookies`

```text
Only Connect Reddit and Reconnect ask for this optional permission. The permission lets the extension read the cookies of every host it holds, the Threadsift host included. The extension uses it only to read reddit.com’s reddit_session cookie, sends that cookie to the saved Threadsift origin so the person’s instance can read Reddit threads as them, and never stores it or sends it elsewhere. Disconnect asks the instance to delete the session and removes the permission only when it reports no session. If the instance can’t be reached, the request fails or the browser refuses, the permission stays and the settings page says so.
```

#### Optional host permissions

```text
All host permissions are optional and grant nothing at install: any https host for a self-hosted instance, and http only on localhost and 127.0.0.1. At Save settings, the extension requests the host of the person’s Threadsift address. One grant covers every port of that host. The browser shows its prompt, which names the host, when the extension does not hold it yet. Saving a host the extension already holds, on any port, shows no prompt. The extension requests reddit.com and its subdomains only when the person turns on “Fill saved Reddit items” or presses Connect Reddit or Reconnect. It removes every other host it holds. If the browser refuses a removal, that host stays granted and the extension logs it.
```

### Remote code

Select "No, I am not using remote code". The Extension runs only the scripts in its zip.

### Data usage

Tick Website content, Web history and Authentication information. Web history covers the addresses of the Reddit threads the owner opens while Fill is on. The Firefox manifest declares the same three in `data_collection_permissions`: Website content and Authentication information as required, and browsing activity as optional, which Firefox asks for when the owner turns Fill on. Tick the three certifications: no sale or transfer of the data to third parties outside the approved uses, no use or transfer for purposes unrelated to the single purpose, and no use or transfer to determine creditworthiness or for lending.

## Firefox Add-ons

### Description

Mozilla advises each add-on to describe why it requests its permissions in its description ([Request the right permissions](https://extensionworkshop.com/documentation/develop/request-the-right-permissions/)), and the Developer Hub has no field per permission. Enter the Detailed description, then the heading line below and the text under each permission heading, in this order, each as its own paragraph. Firefox Add-ons keeps the `description` of an add-on to 15,000 characters ([addons-server add-on model](https://github.com/mozilla/addons-server/blob/a2900ac9c4fef3c99ba06849f3754e930c2d6894/src/olympia/addons/models.py#L486)), and the Detailed description with every text below holds 7,411 characters.

```text
Reasons for each permission
```

#### `activeTab`

```text
activeTab: When you press the toolbar button, the extension gets one-time access to the current tab to save its title, text and image addresses, or the thread on a Reddit post or comment page, to your Threadsift instance. It does not hold the tabs permission, and activeTab itself gives no access to other tabs. Background reads of Reddit tabs happen under the optional host permission for reddit.com and its subdomains and the scripting permission, never under activeTab, and only while “Fill saved Reddit items” is on.
```

#### `scripting`

```text
scripting: A toolbar press runs the extension’s own script in the current tab to read its title, text and image addresses. On a Reddit post or comment tab, it instead asks reddit.com for the thread with your session: one request for it and one per group of hidden replies, up to Reddit’s limit, or reads the tab like any other page if that fails. Only while “Fill saved Reddit items” is on, a script loads on every https page of reddit.com and its subdomains, background tabs included. It reads only the address, asks your instance on post or comment pages if the link is saved without its thread, reads and sends the thread only then, and does nothing on other pages. With Fill on or off, another script loads on every page of every port of your Threadsift host, reads no page content and passes only a Reddit reconnect request. The extension answers only a top-level page of the Threadsift address you saved (scheme, host and port). It runs no code from outside the extension.
```

#### `storage`

```text
storage: Local extension storage holds your Threadsift address, your agent token and whether “Fill saved Reddit items” is on, and nothing else. Only the background worker reads the token; the popup and the page script never see it. Removing the extension deletes these values.
```

#### `webRequest`

```text
webRequest: Firefox reports requests only for hosts you granted. While calling your instance, the extension listens only to Fetch, XMLHttpRequest and EventSource requests to your Threadsift host on every port, whether the extension or a page of a host it holds sent them. It stops when the call ends. The calls are a save, the address check, the Reddit account state and Fill saved Reddit items. For each request it reads the address, method, tab and request id, and for each failed one the request id and error. It keeps the error only for its own call to explain why it could not reach your instance: address not found, connection refused or timed out, or no secure connection. It does not block, change or read the content of any request. Firefox shows no prompt for this permission.
```

#### `cookies`

```text
cookies: Only Connect Reddit and Reconnect ask for this optional permission (self-hosted). The permission lets the extension read the cookies of every host it holds, your Threadsift host included. The extension uses it only to read reddit.com’s reddit_session cookie, sends that cookie to the Threadsift address you saved so your instance can read Reddit threads as you, and never stores it or sends it elsewhere. Disconnect asks your instance to delete the session and removes the permission only when it reports no session. If your instance can’t be reached, the request fails or Firefox refuses, the permission stays and the settings page says so.
```

#### Optional host permissions

```text
Optional host permissions: They grant nothing at install and cover any https host for a self-hosted instance, and http only on localhost and 127.0.0.1. At Save settings, the extension requests your Threadsift host. One grant covers every port of that host. The browser shows its prompt, which names the host, when the extension does not hold it yet. Saving a host it already holds, on any port, shows no prompt. The extension requests reddit.com and its subdomains only when you turn on “Fill saved Reddit items” or press Connect Reddit or Reconnect. It removes every other host it holds. If the browser refuses a removal, that host stays granted and the extension logs it.
```

#### `websiteContent`

```text
websiteContent: A toolbar press sends the page’s address, readable text, image, video and embedded media addresses, and the title, author and publication date when the page names them. With “Fill saved Reddit items” on, when a tab loads a Reddit link your instance holds without its thread, the extension reads and sends it with your Reddit session without a press. In a Reddit tab, it sends the post and comments as Reddit returns them, with authors’ usernames. Page content goes only to your Threadsift address.
```

#### `authenticationInfo`

```text
authenticationInfo: Each request to your Threadsift address includes the agent token you create in Threadsift’s Settings, and the extension never sends that token to reddit.com. Only when you press Connect Reddit or Reconnect does it read reddit.com’s reddit_session cookie and send it to your Threadsift instance. It does not store the cookie or send either one anywhere else.
```

#### `browsingActivity`

```text
browsingActivity: Turning on “Fill saved Reddit items” opens one Firefox prompt for this optional permission and, when not already held, for access to reddit.com and its subdomains. Deny leaves it off. While on, a script loads on every https page of reddit.com and its subdomains, background tabs included, with no toolbar press. It reads only the address. On a post or comment page, the extension sends that address to your Threadsift instance to ask if the link is saved without its thread, and reads and sends the thread only then. On other Reddit pages it does nothing. Turning it off removes the permission, and while off, the extension sends no address of pages you open.
```

### Notes to reviewer

The release workflow does not send these notes. After each upload, enter them in the Developer Hub under Manage Status & Versions, on the page of that version. When you upload by hand, upload the source archive that the package command writes, with the Firefox zip. Firefox Add-ons keeps the notes to the reviewer to 3,000 characters ([addons-server version model](https://github.com/mozilla/addons-server/blob/a2900ac9c4fef3c99ba06849f3754e930c2d6894/src/olympia/versions/models.py#L311)), and the text holds 1,802 characters.

```text
WXT’s production build bundles and minifies the extension’s code without obfuscation. The source upload is a git archive of the repository with the readable code. SOURCE_CODE_REVIEW.md at its root gives the build environment (Node.js 26, pnpm 12.30.1), commands and how to compare the build with the upload. It explains web-ext lint warnings from two libraries: DANGEROUS_EVAL from zod and UNSAFE_VAR_ASSIGNMENT from defuddle.

To use the extension, run a Threadsift instance (the README shows how in a container). Enter its address and an agent token with Read and Add scopes in the extension’s settings, plus the Reddit scope for Connect Reddit.

For webRequest, when calling the instance, the extension listens only to Fetch, XMLHttpRequest and EventSource requests on every port of the Threadsift host until the call ends. Firefox reports those sent by the extension or a page of a held host. The extension reads each request’s id, address, method and tab, and id and error on failure. It keeps the error only for its own call and never blocks, changes or reads request content. Only Connect Reddit and Reconnect ask for the optional cookies permission, which covers every held host, Threadsift included. The extension reads only reddit.com’s reddit_session cookie and sends it only to the saved Threadsift origin. In Firefox, turning on Fill saved Reddit items opens one prompt for optional browsing activity data and, if not yet held, access to reddit.com and its subdomains. Deny leaves Fill off. All host permissions are optional. The extension requests the Threadsift host at each Save settings. One grant covers every port, and the browser prompts only when the host is not yet held.

The Description gives the reason for every permission and every data collection permission in the manifest.
```
