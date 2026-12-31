# turva-llms-txt-validator

A command-line tool and TypeScript library that checks a website's `llms.txt`. It runs eight structure checks and two informational discovery checks and prints the result as readable text or JSON.

The result describes the file's structure and the home page's discovery links. It does not measure overall agent readiness or predict AI-search citations.

Links: [npm package](https://www.npmjs.com/package/turva-llms-txt-validator), [try it in your browser](https://turva.dev/llms-txt-validator), [llms.txt guide](https://turva.dev/guides/llms-txt) and [all turva.dev tools](https://turva.dev/tools).

## Quick start

The package needs Node.js 22 or newer. It is MIT licensed and has no runtime dependencies.

Run it without installing anything:

```sh
npx --yes turva-llms-txt-validator example.com
```

Install the CLI globally for repeated use:

```sh
npm install -g turva-llms-txt-validator
llms-txt-validate example.com
```

Add it to a project as a library:

```sh
npm install turva-llms-txt-validator
```

## Command line

```text
llms-txt-validate <domain-or-url> [--json] [--strict]
llms-txt-validate --help
llms-txt-validate --version
```

A domain, an HTTP URL or an HTTPS URL is accepted. Validation always reads the host's `/llms.txt` and home page over HTTPS on port 443, whatever path you give. A port other than 80 or 443 is refused. A path other than `/` or `/llms.txt` is named in an `info` line before the checks.

| Option | Effect |
| --- | --- |
| `--json` | Print the result as JSON instead of text. |
| `--strict` | Exit with code `1` when the summary is `valid with warnings`. |
| `--help`, `-h` | Print usage and exit with code `0`. |
| `--version`, `-V` | Print the installed version and exit with code `0`. |

### Read the result

This is the first part of the CLI output for `turva.dev` on 2026-10-21. The remaining checks are omitted here:

```text
https://turva.dev/llms.txt
  ok    File exists at /llms.txt (HTTP 200)
  ok    Response is plain text (text/plain)
  ok    Starts with an H1 title ("# turva.dev")
  ok    Blockquote summary after the title ("> Agent-readiness audits and advisory for product teams.")
  ok    H2 sections group the content (9 sections, 5 carrying a file list)
  ok    Markdown links an agent can follow (83 links, all absolute URLs)
  ok    Small enough to be cheap to read (11358 bytes)
```

Each line reports one check with its observed detail, and the summary comes last, here `result: valid`. A `warn` marks something to review, such as a missing blockquote summary, and fails the command only with `--strict`. A `FAIL` means a structural requirement failed.

### Exit codes

The eight structure checks determine the summary:

| Summary | Meaning | Default exit code | With `--strict` |
| --- | --- | --- | --- |
| `valid` | No structure warnings or failures | `0` | `0` |
| `valid with warnings` | At least one warning, no failures | `0` | `1` |
| `not valid` | At least one failure | `1` | `1` |
| Input, network or timeout error | Validation could not complete | `2` | `2` |

The two discovery checks return `pass` or `info` and never change the summary or the exit code, also in strict mode. If the home page cannot be read, they report `info` and the structure result still stands.

### JSON output

```sh
npx --yes turva-llms-txt-validator example.com --json --strict
```

A completed validation returns `{ target, summary, checks }`, where `target` is `https://<host>/llms.txt`. Each check contains `{ id, status, label, detail }`. Read `id` and `status` in a script, because the wording of `detail` can change between versions. `status` is one of `pass`, `warn`, `fail` and `info`. The `id` values of checks 1 to 8 are `http-status`, `content-type`, `h1-title`, `summary`, `sections`, `links`, `size` and `no-html`, in that order, and those of checks 9 and 10 are `v2-describedby` and `v2-markdown-alternate`, numbered as in the check tables below. A path other than `/` or `/llms.txt` given with the domain adds the check `input-path` first, with `value`, the ignored path cut to 120 UTF-16 code units. An address with no path, or with `/` or `/llms.txt` as its path, adds no `input-path` check.

An invalid domain or a request that fails at the network level or times out returns `{ "error": "...", "target": "..." }` and exits with code `2`. A network error adds `code` when the error carries one, such as `EAI_AGAIN`. An unknown option, a second domain or a missing domain returns `{ "error": "..." }` with no target and also exits with code `2`. `--help` and `--version` win over argument errors and print plain text, also with `--json`. With `--json` every error goes to stdout and nothing goes to stderr. Without it an error goes to stderr.

Text quoted from the checked site and the addresses in a result or an error are cleaned before they are shown. Control, bidirectional and invisible characters are removed from the `detail` text and from addresses, and an address loses its user name and password and shows each query value as `***`, or shows only `***` where a URL parser and a person could read it differently. [docs/output-masking.md](https://github.com/turva-dev/llms-txt-validator/blob/main/docs/output-masking.md) lists every rule with examples.

## What it checks

### File structure

| # | Check | Failure | Warning |
| --- | --- | --- | --- |
| 1 | `/llms.txt` returns HTTP 200 | Non-200 response, rejected or excessive redirects | none |
| 2 | Response is plain text | Body looks like an HTML page | The media type is neither `text/plain` nor `text/markdown` |
| 3 | First non-empty line is a Markdown H1, written `# Title` or as paragraph text underlined with `=` | Missing H1, a title indented as a code block, or an H1 with no text | none |
| 4 | Blockquote summary follows the title | none | Missing or empty summary, or a blockquote after other text before the first H2 |
| 5 | H2 sections group the content | none | No H2 sections, no section with a Markdown link list, or a second H1 |
| 6 | Markdown links have names and HTTP or HTTPS targets, absolute or relative | none | Missing links, empty names, an invalid `Base URL:` line, a target with a scheme that is not written as `http://` or `https://`, in any letter case, and a host, or a list line under an H2 that looks like a link entry but is not a Markdown link or that opens with an en dash, an em dash or a bullet and then a space or a tab and an opening bracket, instead of a list marker. A task box gets neither list-line warning: `[ ]`, `[x]` or `[X]`, then a space, a tab or the end of the line |
| 7 | File is small enough to read cheaply | none | Over 50 KiB, which is 51,200 bytes, or truncated at the 256 KiB read limit |
| 8 | File contains no HTML markup | none | A complete HTML tag or a closed HTML comment in the prose, a comment that starts a line, or a block opener such as `<div` left without `>` before a blank line and more content. Code spans, fenced code, indented code, escaped angle brackets and autolinks are not read |

The exact edge of each warning is in [docs/parsing.md](https://github.com/turva-dev/llms-txt-validator/blob/main/docs/parsing.md).

Since 0.9.0 the checks follow llms.txt v2.1. A relative link in a file list passes. An optional `Base URL: https://example.com/` line in the top section, after the blockquote summary and before the first H2, names the address that relative links resolve against. A `Base URL:` line placed before the summary makes the summary check warn. Without a `Base URL:` line they resolve against the address that the file was fetched from, and the links check says that they break when the file is read from disk or a mirror. A section may open with a summary paragraph before its file list, and a section named `Optional` is read like any other.

Some failures stop the file checks early: an HTML response fails the plain-text check and is not parsed as Markdown. The home page is still read for the two discovery checks. The response bytes are always decoded as UTF-8, and the `charset` parameter is not used.

### How links, headings and list items are read

The validator reads links, headings, list items and raw HTML blocks the way CommonMark 0.31.2 does, for the forms that [docs/parsing.md](https://github.com/turva-dev/llms-txt-validator/blob/main/docs/parsing.md) lists with examples. A link does not count inside inline code, fenced code, an image or a raw HTML block. A link in a four-space indented code block does count, which differs from CommonMark. A heading inside a block quote, a list item or an HTML block is not a section, with two exceptions: after an indented code block, an empty list marker and a numbered item whose number is not 1 open no list item, so a `##` line indented up to three columns under either is a section. The same page names the main cases where the validator reads a form differently from CommonMark, and that list is not complete. Two of them are known limits that can turn a warning into a pass: a character reference to a noncharacter, or to a control character other than a tab, a line feed, a form feed or a carriage return, is read as U+FFFD, as markdown-it reads it, and a code span is read before a tag or an autolink that starts earlier, so a backtick inside a tag attribute can hide the tag from the no-HTML check.

### Home-page discovery

These checks are labeled `v2` in the output. They look for link relations in the home page's HTML head or HTTP `Link` header. The head is read only when the page is served as HTML, or has no media type and starts like HTML.

| # | Check | Pass condition | Otherwise |
| --- | --- | --- | --- |
| 9 | Home page points to its llms.txt | `rel="describedby"` has a target that is not empty, not made only of white space or invisible characters and not a bare fragment such as `#top` | `info` |
| 10 | Home page points to a Markdown version | `rel="alternate"` has media type `text/markdown` and a target that is not empty, not made only of white space or invisible characters and not a bare fragment such as `#top` | `info` |

The validator detects these declarations without fetching their targets. It reads the first 65,536 UTF-16 code units of the head, with comments and the contents of script, style, title, noscript, noframes and template elements set aside, and the home page up to the read limit. When a relation is missing, the `info` text names the limit that was reached, or only the head limit when both were reached. A `Link` header value with an `anchor` parameter counts only when the anchor is empty or resolves to the home page. [docs/parsing.md](https://github.com/turva-dev/llms-txt-validator/blob/main/docs/parsing.md#home-page-discovery-limits) gives the exact wording of each case.

The validator does not follow the links inside `llms.txt`, crawl the site or test whether an AI agent can complete a task there.

## Use from Node and TypeScript

The package is an ES module written in TypeScript. It ships its type declarations, so no `@types` package is needed.

```ts
import { validateHost } from "turva-llms-txt-validator";
import type { ValidationResult, LlmsCheck } from "turva-llms-txt-validator";

const result: ValidationResult = await validateHost("example.com");
console.log(result.summary);

const problems: LlmsCheck[] = result.checks.filter(
  (check) => check.status === "warn" || check.status === "fail",
);
for (const check of problems) {
  console.log(check.status, check.label, check.detail);
}
```

`validateHost(input, options?)` returns a `Promise<ValidationResult>` with `target`, `summary` and `checks`. `summary` is one of `"valid"`, `"valid with warnings"` and `"not valid"`, typed as `ChecksSummary`. Each `LlmsCheck` has `id`, `status`, `label` and `detail`, and an optional `value`. `status` is a `CheckStatus`, one of `"pass"`, `"warn"`, `"fail"` and `"info"`.

`validateHost` rejects on invalid input or when the `/llms.txt` request fails at the network level or times out. An HTTP error status such as 404 or 500, too many redirects or a refused redirect is returned in `checks` with the summary `not valid`, and so are structural failures.

The package also exports the helpers behind `validateHost`, such as `fetchLlmsTxt`, `validateLlmsTxt` and `maskLocation`. They are not a stable interface. Treat `validateHost` and the types above as the supported surface.

### Options for library callers

`validateHost(input, options)` and `fetchLlmsTxt(host, options)` take the same `ValidateHostOptions`. The command line sets none of them.

| Option | Meaning | Accepted values |
| --- | --- | --- |
| `timeoutMs` | Time budget for one document, shared across its redirect chain. The default is `8000`. | An integer from 1 to 2,147,483,647. |
| `cap` | Read limit in bytes per response. The default is `262144`, which is 256 KiB. | An integer from 1 to 2,097,152. |
| `userAgent` | Value of the `user-agent` request header. The default is `turva-llms-txt-validator/<version> (+https://turva.dev/llms-txt-validator)`. | A string that the platform accepts as a header value. Any other type except `undefined` and `null` is refused with a `TypeError`. |
| `accept` | Value of the `accept` request header, read by `fetchLlmsTxt`. The default is `text/plain, text/markdown;q=0.9, */*;q=0.1`. | A string that the platform accepts as a header value. Any other type except `undefined` and `null` is refused with a `TypeError`. |
| `path` | Path and query of the request, read by `fetchLlmsTxt`. The default is `/llms.txt`. | A string that starts with a single `/`. |

`validateHost` pins its two reads to `/llms.txt` and `/`, so it ignores `path` and `accept`. It reads the home page with `accept: text/html, */*;q=0.1`.

A call rejects before any request is sent when an option that the called function reads is outside these values. `fetchLlmsTxt` checks the host first, so a refused host comes back as that refusal whatever the options hold. `undefined` and `null` mean the default for `timeoutMs`, `cap`, `userAgent`, `accept` and `path`. `userAgent` and `accept` reject with a `TypeError` when the value is not a string, such as a number or an object. `timeoutMs` and `cap` reject with a `RangeError` for `NaN`, `Infinity`, `0`, a negative number, a fraction, a string or a value above the maximum. The maximum of `cap` bounds the memory and time one call may take.

`path` rejects with a `TypeError` when it does not start with a single `/` or holds a C0 control character or DEL. C1 control characters are accepted. An empty string, `x`, `:8443/x`, `@host/x`, `//host/x`, a backslash right after the slash, an absolute URL and a query or fragment alone are all refused, because they could change the host or the port of the request. A path that starts with a single `/` carries only a path and a query, and the request keeps the host that was checked. A fragment in `path` shows in `finalUrl` but is not sent.

The package calls the `fetch` of the process it runs in. A replaced global `fetch`, a proxy or disabled certificate checks in that process change what the guarantees on this page mean.

## Use in CI

Add this step to a GitHub Actions job that already has Node.js 22 or newer available. Replace `your-domain.com` with your domain:

```yaml
- name: Validate llms.txt
  run: npx --yes turva-llms-txt-validator your-domain.com --strict
```

Any CI runner with Node.js 22 or newer can run the same command. Omit `--strict` if warnings should remain advisory.

## Fetch limits and security

The default validation requests two documents: `https://<host>/llms.txt` and `https://<host>/`. Redirects may add requests, but linked pages and discovery targets are never fetched. The validator stores no results.

- Timeout: eight seconds per document, shared across its redirect chain.
- Read limit: 256 KiB, which is 262,144 bytes, per response by default. A file cut there gets the size note "over 256 KiB, read truncated", whatever `cap` is, because check 7 only reads whether the body was cut. A library caller can change the limit with the `cap` option.
- Redirects: up to four hops, over HTTPS, to the same host or its `www`/apex equivalent. Off-site redirects, embedded credentials and unsupported ports are refused. A redirect target is shown with its credentials and fragment removed and its query values masked.
- Host checks: IP literals, bracketed IPv6 addresses, localhost and the internal-use TLDs `localdomain`, `local`, `internal`, `home`, `lan`, `corp`, `test`, `invalid`, `arpa` and `onion` are rejected before a request is sent. One trailing dot on the host, as in `example.com.`, is removed first. Redirect targets are checked the same way.

**DNS resolution is not checked for private addresses.** A syntactically public domain can resolve to a private IP, so if you expose this package through a service that accepts untrusted domains, enforce private-address restrictions at the network layer. Local and CI runs use their own network policy. The hosted validator runs on the Cloudflare edge.

For vulnerability reporting and supported versions, see [SECURITY.md](https://github.com/turva-dev/llms-txt-validator/blob/main/SECURITY.md).

## Release process

The source is TypeScript under `src/` and `bin/`, compiled with `tsc` to `dist/`. The tarball ships only `dist/src/index.js`, `dist/src/index.d.ts`, `dist/bin/cli.js`, the README, the license, the third-party notices and `package.json`, which npm always includes. `dist/` is generated, and `npm pack` builds it through the `prepack` script.

GitHub Actions tests Node.js 22, 24 and 26 on Ubuntu and Node.js 22 on Windows. A version tag starts the release workflow, `.github/workflows/publish.yml`. It runs the type check and the tests, and it fails when the tag and `package.json` name different versions. It then publishes with npm trusted publishing over OIDC and creates the GitHub release from the CHANGELOG section. npm writes a provenance attestation. No npm token is stored in the repository or in the workflow.

## Verify a release

GitHub Actions publishes every version from 0.1.3 on with npm trusted publishing, and each one carries a provenance attestation. To check one, install it in an empty directory and ask npm to verify the signatures. Replace the version with the one you want to check.

```sh
mkdir verify-llms && cd verify-llms && npm init -y && npm install turva-llms-txt-validator@0.10.22 --ignore-scripts && npm audit signatures
```

`npm audit signatures` checks the registry signature and the provenance attestation of each installed package that has one. The attestation names the repository, the workflow file `.github/workflows/publish.yml` and the commit that produced the tarball. The npm version page shows the attestation's commit under Provenance. GitHub Actions built versions up to and including 0.8.4 in `github.com/erekola/llms-txt-validator`, before the repository moved to the turva-dev organization on 2026-11-25, and every later release in `github.com/turva-dev/llms-txt-validator`.

Tag `v0.10.22` must point at that same commit, and `gh api repos/turva-dev/llms-txt-validator/commits/v0.10.22 --jq .sha` prints it. A mismatch is a reason not to use that version. Provenance proves which workflow built a release and from which commit. It does not prove that the code is safe, so reading the source and the dependencies stays your job.

## Development

```sh
git clone https://github.com/turva-dev/llms-txt-validator.git
cd llms-txt-validator
npm ci --ignore-scripts
npm run typecheck
npm test
```

`npm test` builds `dist/` first and then runs the tests against the compiled output. `npm run build` compiles without testing. `npm run typecheck` runs `tsc --noEmit`. The npm page shows this README from the tarball, so a change to it reaches npm only with a new version.

## Hosted version and source

The [hosted validator](https://turva.dev/llms-txt-validator) runs the same checks on any public domain in the browser. For any host other than turva.dev and www.turva.dev it requests the same two documents, `/llms.txt` and the home page. Its source is in the [turva.dev Cloudflare Worker](https://github.com/turva-dev/turva-worker), and it is the canonical implementation: if results diverge, this package is updated to match it. For turva.dev itself it validates the site's own files without a request, and it reports www.turva.dev as https://turva.dev/llms.txt, where this package follows the redirect and reports https://www.turva.dev/llms.txt.

For a completed validation the hosted version also returns JSON with the same result shape:

```sh
curl -H "Accept: application/json" "https://turva.dev/llms-txt-validator?url=example.com"
```

In Windows PowerShell, use `curl.exe` if `curl` resolves to `Invoke-WebRequest`. The hosted errors are an `error` field with HTTP status 400 and no `target`, plus a `docs` link when `url` is missing. Its own rate limit also answers as JSON with an `error` field: HTTP 429 with a `Retry-After` header of 60 seconds when a visitor address or a checked site has used up its allowance, and HTTP 503 when the limiter is unavailable. The site-wide rate limiter can answer HTTP 429 as plain text before the validator runs.

## Check HTML and Markdown content

[markdown-parity-check](https://github.com/turva-dev/markdown-parity-check) is a separate tool for a different question. It compares the main content of one page's HTML and Markdown versions and reports changed text, numbers, links or blocks. It requires Node.js 22 or newer:

```sh
npx --yes markdown-parity-check --url https://example.com/page --format json
```

If Markdown is served at another address, add `--markdown-url https://example.com/page.md`. See its [README](https://github.com/turva-dev/markdown-parity-check) for local-file mode, exit codes and limits.

## License

[MIT](LICENSE). Built by [Erik Rekola](https://github.com/erekola) at [turva.dev](https://turva.dev).
