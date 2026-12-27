import { answerHeadersRule } from "../tools/oxlint/threadsift/rules/answer-headers.ts";
import { boundEncryptionRule } from "../tools/oxlint/threadsift/rules/bound-encryption.ts";
import { cacheHeadersRule } from "../tools/oxlint/threadsift/rules/cache-headers.ts";
import { literalReplacementRule } from "../tools/oxlint/threadsift/rules/literal-replacement.ts";
import { outsideTextRule } from "../tools/oxlint/threadsift/rules/outside-text.ts";
import { checkRule } from "./lint-cases.ts";

checkRule("answer-headers", answerHeadersRule, {
  valid: [
    "c.json({ error }, 401, challengeOf('missing'));",
    "new Response(null, { status: 401, headers: { 'WWW-Authenticate': 'Bearer' } });",
    "c.body(null, 405, { Allow: 'GET' });",
    "const refusal = { status: 401, challenge: 'unknown' };",
    "send({ ...REQUEST_HEADERS, 'accept-encoding': 'gzip' });",
    "const zip = ports.sizedBody(stream, size); c.body(zip, 200, { 'content-length': String(size) });",
  ],
  invalid: {
    challenge: [
      "c.text('Sign in', 401);",
      "c.json({ error }, 401, { Vary: 'Origin' });",
      "const REFUSED = 401; c.json({ error }, REFUSED);",
      "new Response('Sign in', { status: 401 });",
      "throw new HTTPException(401, { message });",
      "c.status(401);",
      "const REFUSED = { status: 401, error: 'Wrong token' };",
    ],
    allow: [
      "c.json({ error }, 405);",
      "new Response(null, { status: 405 });",
      "throw new HTTPException(405);",
    ],
    spread: [
      "send({ 'content-type': 'application/json', ...caller });",
      "send({ ...REQUEST_HEADERS, ...options.headers });",
      "send(Object.assign({ Accept: 'text/html' }, caller));",
    ],
    length: [
      "c.body(image, 200, { 'Content-Length': String(size) });",
      "new Response(stream, { headers: { 'content-length': String(size) } });",
      "const headers = { 'content-length': String(size) }; c.body(stream, 200, headers);",
      "c.header('Content-Length', String(size));",
    ],
  },
});

checkRule("cache-headers", cacheHeadersRule, {
  valid: [
    "const ASSET = { 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' };",
    "const ASSET = { 'X-Content-Type-Options': 'nosniff' }; const PAGE = { ...ASSET, 'Cache-Control': 'no-cache' };",
    "const PRIVATE = { 'Cache-Control': 'no-store' };",
    "c.header('Retry-After', '5');",
    "async function step(c, next) { await next(); c.header('Connection', 'close'); }",
  ],
  invalid: {
    guess: [
      "const FEED = { 'Cache-Control': 'public, max-age=60' };",
      "const NAMED = { Vary: 'Origin' }; const FEED = { ...NAMED, 'Cache-Control': 'no-cache' };",
    ],
    byHand: [
      "c.header('cache-control', 'private');",
      "c.res.headers.set('Cache-Control', 'no-store');",
      "c.json(rows, 200, { 'Cache-Control': 'no-store' });",
      "new Response(body, { headers: { 'Cache-Control': 'no-store' } });",
    ],
    tooEarly: [
      "const found = (path, c) => { for (const [name, value] of rules) c.header(name, value); };",
      "async function step(c, next) { c.header('X-Frame-Options', 'DENY'); await next(); }",
      "async function step(c, next) { c.res.headers.set('X-Frame-Options', 'DENY'); return next(); }",
    ],
  },
});

checkRule("outside-text", outsideTextRule, {
  valid: [
    "const At = z.iso.datetime({ offset: true }).transform((value) => Date.parse(value));",
    "const start = Date.parse(`${day}T00:00:00Z`);",
    "function year(at: number) { return new Date(at).getTime(); }",
    "const now = new Date(Date.now()).getTime();",
    "const bare = /[?#]/u.test(address);",
    "if (query.search) find(query.search);",
    "for (let link = error; link instanceof Error && !seen.has(link); link = link.cause) seen.add(link);",
    "for (let depth = 0, link = error; depth < 8; depth += 1) link = link.cause;",
  ],
  invalid: {
    date: [
      "const at = Date.parse(headers.get('last-modified'));",
      "const at = new Date(row.published).getTime();",
      "const date = new Date(text); if (Number.isNaN(date.valueOf())) refuse();",
      "function stamp(text: string) { return new Date(text).toISOString(); }",
      "const expires = new Date(response.headers.get('expires'));",
      "const At = z.iso.datetime({ local: true }).transform((value) => Date.parse(value));",
    ],
    mark: [
      "if (link.search === '') keep(link);",
      "const plain = '' === url.hash;",
      "if (url.search || port) refuse();",
      "if (new URL(address).search.length > 0) refuse();",
      "const { hash } = new URL(address); if (hash !== '') refuse();",
    ],
    cause: [
      "while (error !== undefined) { error = error.cause; }",
      "while (error) { const next = error.cause; error = next; }",
      "function root(error) { return error.cause === undefined ? error : root(error.cause); }",
    ],
    depth: [
      "const Folder = z.lazy(() => z.object({ folders: z.array(Folder) }));",
      "const Folder = z.object({ get folders() { return z.array(Folder); } });",
    ],
  },
});

checkRule("literal-replacement", literalReplacementRule, {
  valid: [
    "text.replaceAll('a', () => value);",
    "text.replace(/(a)/u, '$1b');",
    String.raw`const MARK = '\u2060'; text.replace('a', MARK);`,
    "text.replaceAll(/[<>]/gu, encodeURIComponent);",
  ],
  invalid: {
    computed: [
      "text.replace('{name}', name);",
      "text.replaceAll(link, `<${shown}>`);",
      "const shown = titleOf(item); text.replace(MARK, shown);",
      "text.replace(/x/u, String(count));",
    ],
  },
});

checkRule("bound-encryption", boundEncryptionRule, {
  valid: [
    "crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, key, bytes);",
    "const algorithm = { name: 'AES-GCM', iv, additionalData: purpose }; crypto.subtle.encrypt(algorithm, key, bytes);",
    "function seal() { const cipher = createCipheriv('aes-256-gcm', key, iv); cipher.setAAD(purpose); return cipher; }",
  ],
  invalid: {
    unbound: [
      "crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes);",
      "const algorithm = { name: 'AES-GCM', iv }; crypto.subtle.encrypt(algorithm, key, bytes);",
      "crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: undefined }, key, bytes);",
      "const { subtle } = crypto; subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes);",
      "function seal() { return createCipheriv('aes-256-gcm', key, iv); }",
    ],
  },
});
