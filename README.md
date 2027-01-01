# turva-llms-txt-validator

Checks a website's `llms.txt` from the command line or from Node. It reports the file's structure and two discovery links on the home page. It does not measure overall agent readiness or predict AI-search citations.

You can also [try it in your browser](https://turva.dev/llms-txt-validator).

## Quick start

You need Node.js 22 or newer. The package has no runtime dependencies.

```sh
npx --yes turva-llms-txt-validator example.com
```

To keep it installed:

```sh
npm install -g turva-llms-txt-validator
llms-txt-validate example.com
```

| Option | Effect |
| --- | --- |
| `--json` | Print the result as JSON. |
| `--strict` | Exit with code `1` on warnings too. |
| `--help` | Print usage. |
| `--version` | Print the version. |

| Exit code | Meaning |
| --- | --- |
| `0` | Valid, or valid with warnings. |
| `1` | Not valid, or warnings with `--strict`. |
| `2` | The check could not run, for example because of a network error. |

## What it checks

1. `/llms.txt` returns HTTP 200.
2. The response is plain text.
3. The file starts with an H1 title.
4. A blockquote summary follows the title.
5. H2 sections group the content.
6. Links have names and valid targets.
7. The file is at most 50 KiB.
8. The file contains no HTML.

Two more checks look for links from the home page to `llms.txt` and to a Markdown version. They are for information and never change the result.

The [reference](https://github.com/turva-dev/llms-txt-validator/blob/main/docs/reference.md#what-it-checks) says what each check fails or warns on.

## Use in CI

```yaml
- name: Validate llms.txt
  run: npx --yes turva-llms-txt-validator your-domain.com --strict
```

## Use from Node

```sh
npm install turva-llms-txt-validator
```

```ts
import { validateHost } from "turva-llms-txt-validator";

const result = await validateHost("example.com");
console.log(result.summary, result.checks);
```

## Security

The validator does not check whether a public domain resolves to a private address. If you run it in a service that accepts domains from other people, block private addresses at the network layer.

## More

- [Reference](https://github.com/turva-dev/llms-txt-validator/blob/main/docs/reference.md): JSON output, library options, fetch limits and how to verify a release.
- [Parsing rules](https://github.com/turva-dev/llms-txt-validator/blob/main/docs/parsing.md) and [output masking](https://github.com/turva-dev/llms-txt-validator/blob/main/docs/output-masking.md).
- [Security policy](https://github.com/turva-dev/llms-txt-validator/blob/main/SECURITY.md).
- [markdown-parity-check](https://github.com/turva-dev/markdown-parity-check), which compares a page's HTML and Markdown.

[MIT](LICENSE). Built by [Erik Rekola](https://github.com/erekola) at [turva.dev](https://turva.dev).
