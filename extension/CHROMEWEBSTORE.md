# Chrome Web Store and Firefox Add-ons listings

The texts the owner enters in the Chrome Web Store Developer Dashboard and in the Firefox Add-ons Developer Hub when uploading the Extension. Every text in a `text` block follows the Interface voice of [the product brief](../PRODUCT.md). Copy each block as it is. Give each permission, optional permission, data collection permission, required host permission (of `host_permissions` or a content script's `matches`) and the optional host permissions of a store's built manifest a `####` heading with a text block right under it, in Permission justifications for Chrome and in Description for Firefox, where each text also starts with the heading's name and a colon. A required host permission needs a heading `` Required host permission `<pattern>` `` of its own. No check compares this page with the manifest, so compare them when a permission changes.

Both stores take the name, the summary line and the version from the manifest in the zip, so this page holds none of them. The summary line is `manifestDescription` in the Extension's text module, and the manifest's `description` reads it. Firefox Add-ons takes it from the first upload only, so when the line changes, change Summary by hand in the Developer Hub, under Describe Add-on.

## Listing fields of the Chrome Web Store

"Dashboard only" means that the value is set in the Developer Dashboard and nobody has written it down here yet. When you open the dashboard, copy the value into this table, except the contact address: it stays out of the repository.

| Field | Value |
| --- | --- |
| Name | Threadsift, from the manifest |
| Short description | `manifestDescription` in the Extension's text module, from the manifest, 132 characters at most |
| Detailed description | Under Both stores below |
| Category | Dashboard only |
| Primary language | English, the only language of the Extension |
| Single purpose | Under Chrome Web Store, Privacy practices |
| Privacy policy link | Dashboard only. The text is under Data disclosure |
| Visibility and regions | Dashboard only |
| Publisher, contact address | Dashboard only |
| Homepage | https://github.com/KyaniteHQ/threadsift |
| Support | https://github.com/KyaniteHQ/threadsift/issues |

### Graphics

| Asset | Size | State |
| --- | --- | --- |
| Store icon | 128 × 128 PNG | `public/icon/128.png`, in the zip |
| Screenshots, 1 to 5 | 1280 × 800 or 640 × 400 | Dashboard only. None is in the repository |
| Small promo tile | 440 × 280 | Dashboard only. None is in the repository |
| Marquee promo tile | 1400 × 560 | Dashboard only. None is in the repository |

A screenshot shows the Extension at work on made-up pages, and the settings page without an address or token of a real Instance.

### Versions sent to the stores

Add a line for each upload, newest first. The state is the one seen on that day.

| Version | Sent | Change | State |
| --- | --- | --- | --- |
| 0.9.2 | 2026-12-31 | Saves only the link of a Reddit tab and sends no page capture, which Instances refuse now | Chrome: pending review. Firefox: not reviewed yet (2026-12-31) |
| 0.9.1 | 2026-12-27 | First update sent by the release workflow | Public in both stores (2026-12-31) |
| 0.9.0 | Before 2026-12-27 | First listing, uploaded by hand | Replaced |

No rejection is on record. Write each one here with its reason and what was changed.

## Both stores

### Detailed description

Chrome: Store listing, Detailed description. Firefox: Description.

```text
This extension saves the page in your current tab to your Threadsift instance when you press its toolbar button. Because it reads from your tab, a page you’re signed in to saves what you see. In a Reddit tab, it saves only the link.

The extension needs a running Threadsift instance and does nothing on its own. Threadsift is an open source reading library you run as one instance, in a container on your own server or on your Cloudflare account.

In the extension’s settings, enter your instance address (HTTPS, or HTTP only for localhost or 127.0.0.1) and an agent token created under Agent tokens in Threadsift’s Settings with the Read and Add scopes.

The extension never crawls and never reads a page in the background; it saves one page per press. Saved pages go only to the address you enter. It has no developer account, no analytics and no ads.

License: AGPL-3.0
Source: https://github.com/KyaniteHQ/threadsift
```

### Data disclosure

The privacy text of the Extension. Chrome asks for a privacy policy link on the Privacy practices tab, and Firefox takes a privacy policy on the listing.

```text
The extension sends data to the Threadsift address you enter in settings: your own instance on your server or Cloudflare account. The developer runs no server and receives nothing. There are no analytics, ads or third parties, and nothing is sold or used except to save to your library.

The extension reads no page in the background. What it reads and sends:
- Website content: when you press the toolbar button, it sends the page’s address, readable text, image, video and embedded media addresses, and the title, author and publication date when the page names them. In a Reddit tab, it sends only the address and reads nothing else.
- Authentication information: your agent token goes with each request to your instance, and to no other address.

Local extension storage holds your Threadsift address and agent token. While a save runs, it also holds that page’s address, until the save ends or the popup has named a save that was cut off. Removing the extension removes them. You control what your instance does with saved data. The instance is open source at https://github.com/KyaniteHQ/threadsift.
```

## Chrome Web Store, Package

Verified CRX uploads. The release workflow uploads every Chrome update as a CRX signed with the private key in the secret `CHROME_CRX_SIGNING_KEY` of the environment `extension-stores`, and a copy of that key is in the owner's secret store. The key is in no repository and not in the owner's Google account. [The Extension's public key file](store-public-key.pem) holds the public key. Since 2026-12-07 the item is opted in under Package, Verified CRX Uploads in the Developer Dashboard with that public key. If the key is lost, Chrome Web Store support replaces it, which takes up to one week ([CI, releases and rollback](../docs/architecture/ci-releases-and-rollback.md#verified-crx-uploads)).

## Chrome Web Store, Privacy practices

### Single purpose description

```text
This extension saves the page in the current tab to your Threadsift instance when you press its toolbar button.
```

### Permission justifications

The tab lists each permission of the manifest. The tab shows no field for optional host permissions (seen 2026-12-27), so the text under Optional host permissions is entered only if Chrome adds one.

#### `activeTab`

```text
The extension uses activeTab only after the user presses the toolbar button and only on the current tab. Its own script runs there to read the title, text and image addresses. In a Reddit tab, no script runs, and the extension uses only the address of the tab.
```

#### `scripting`

```text
A toolbar press runs the extension’s own script in the current tab to read its title, text and image addresses. It runs in no Reddit tab and in no background tab. It runs no code from outside the extension.
```

#### `storage`

```text
The extension keeps the Threadsift address and the agent token in the browser’s local extension storage. While a save runs it also keeps the address of that page there, so that it can name a save that the browser cut off. It removes the address when the save ends or once the popup has named it, and keeps none from a private window. It stores nothing else, and only its background worker reads the token.
```

#### `webRequest`

```text
The browser reports requests only for hosts the extension holds, which is the Threadsift host. While calling the instance for a save or the address check, the extension listens only to Fetch, XMLHttpRequest and EventSource requests to the Threadsift host on every port. It stops when the call ends. The browser reports those requests when sent by the extension or a page of that host. The extension reads the address, method, tab and request id of each request, and the request id and error of each failed request. It keeps the error only for its own call, to report why it could not reach the instance: address not found, connection refused or timed out, or no secure connection. It does not block, change or read the content of any request.
```

#### Optional host permissions

```text
All host permissions are optional and grant nothing at install: any https host for a self-hosted instance, and http only on localhost and 127.0.0.1. At Save settings, the extension requests the host of the person’s Threadsift address. One grant covers every port of that host. The browser shows its prompt, which names the host, when the extension does not hold it yet. Saving a host the extension already holds, on any port, shows no prompt. It requests no other host and removes every other host it holds. If the browser refuses a removal, that host stays granted and the extension logs it.
```

### Remote code

Select "No, I am not using remote code". The Extension runs only the scripts in its zip.

### Data usage

Tick Website content and Authentication information. The Firefox manifest declares the same two as required in `data_collection_permissions`. Tick the three certifications: no sale or transfer of the data to third parties outside the approved uses, no use or transfer for purposes unrelated to the single purpose, and no use or transfer to determine creditworthiness or for lending.

## Firefox Add-ons

### Description

Mozilla advises each add-on to describe why it requests its permissions in its description ([Request the right permissions](https://extensionworkshop.com/documentation/develop/request-the-right-permissions/)), and the Developer Hub has no field per permission. Enter the Detailed description, then the heading line below and the text under each permission heading, in this order, each as its own paragraph. Firefox Add-ons keeps the `description` of an add-on to 15,000 characters ([addons-server add-on model](https://github.com/mozilla/addons-server/blob/a2900ac9c4fef3c99ba06849f3754e930c2d6894/src/olympia/addons/models.py#L486)), and the Detailed description with every text below holds 3,615 characters.

```text
Reasons for each permission
```

#### `activeTab`

```text
activeTab: When you press the toolbar button, the extension gets one-time access to the current tab to save its title, text and image addresses to your Threadsift instance. In a Reddit tab, it uses only the address. It does not hold the tabs permission, and activeTab itself gives no access to other tabs.
```

#### `scripting`

```text
scripting: A toolbar press runs the extension’s own script in the current tab to read its title, text and image addresses. It runs in no Reddit tab and in no background tab. It runs no code from outside the extension.
```

#### `storage`

```text
storage: Local extension storage holds your Threadsift address and your agent token. While a save runs, it also holds that page’s address, until the save ends or the popup has named a save that was cut off. It keeps no address from a private window and nothing else. Only the background worker reads the token; the popup and the page script never see it. Removing the extension deletes these values.
```

#### `webRequest`

```text
webRequest: Firefox reports requests only for hosts you granted. While calling your instance for a save or the address check, the extension listens only to Fetch, XMLHttpRequest and EventSource requests to your Threadsift host on every port, whether the extension or a page of that host sent them. It stops when the call ends. For each request it reads the address, method, tab and request id, and for each failed one the request id and error. It keeps the error only for its own call to explain why it could not reach your instance: address not found, connection refused or timed out, or no secure connection. It does not block, change or read the content of any request. Firefox shows no prompt for this permission.
```

#### Optional host permissions

```text
Optional host permissions: They grant nothing at install and cover any https host for a self-hosted instance, and http only on localhost and 127.0.0.1. At Save settings, the extension requests your Threadsift host. One grant covers every port of that host. The browser shows its prompt, which names the host, when the extension does not hold it yet. Saving a host it already holds, on any port, shows no prompt. It requests no other host and removes every other host it holds. If the browser refuses a removal, that host stays granted and the extension logs it.
```

#### `websiteContent`

```text
websiteContent: A toolbar press sends the page’s address, readable text, image, video and embedded media addresses, and the title, author and publication date when the page names them. In a Reddit tab, it sends only the address. Page content goes only to your Threadsift address.
```

#### `authenticationInfo`

```text
authenticationInfo: Each request to your Threadsift address includes the agent token you create in Threadsift’s Settings. The extension sends that token to no other address.
```

### Notes to reviewer

The release workflow does not send these notes. After each upload, enter them in the Developer Hub under Manage Status & Versions, on the page of that version. When you upload by hand, upload the source archive that the package command writes, with the Firefox zip. Firefox Add-ons keeps the notes to the reviewer to 3,000 characters ([addons-server version model](https://github.com/mozilla/addons-server/blob/a2900ac9c4fef3c99ba06849f3754e930c2d6894/src/olympia/versions/models.py#L311)), and the text holds 1,337 characters.

```text
WXT’s production build bundles and minifies the extension’s code without obfuscation. The source upload is a git archive of the repository with the readable code. SOURCE_CODE_REVIEW.md at its root gives the build environment (Node.js 26, pnpm 12.31.0), commands and how to compare the build with the upload. It explains web-ext lint warnings from two libraries: DANGEROUS_EVAL from zod and UNSAFE_VAR_ASSIGNMENT from defuddle.

To use the extension, run a Threadsift instance (the README shows how in a container). Enter its address and an agent token with Read and Add scopes in the extension’s settings.

For webRequest, when calling the instance, the extension listens only to Fetch, XMLHttpRequest and EventSource requests on every port of the Threadsift host until the call ends. Firefox reports those sent by the extension or a page of that host. The extension reads each request’s id, address, method and tab, and id and error on failure. It keeps the error only for its own call and never blocks, changes or reads request content. All host permissions are optional. The extension requests the Threadsift host at each Save settings. One grant covers every port, and the browser prompts only when the host is not yet held.

The Description gives the reason for every permission and every data collection permission in the manifest.
```
