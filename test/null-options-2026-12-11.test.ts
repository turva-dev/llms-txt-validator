import { test } from "node:test";
import assert from "node:assert/strict";
import { validateHost } from "../src/index.js";
import type { LlmsCheck } from "../src/index.js";

// R-null of Tek-993 (K11): validateHost(host, null) took the options default only for undefined, so requestLimits(null)
// threw a TypeError inside the try block that reads the home page, and the two discovery rows said the home page could
// not be read although it was read. A null options argument is now the same as no options.

const GOOD = "# Example\n\n> Summary.\n\n## Docs\n\n- [Guide](https://example.com/guide)\n";
const HOME = "<!doctype html><html><head><title>x</title></head><body>hello</body></html>";

async function run(opts: unknown): Promise<LlmsCheck[]> {
  const orig = globalThis.fetch;
  globalThis.fetch = (async (u: unknown) => {
    const url = String(u);
    if (url === "https://example.com/llms.txt") return new Response(GOOD, { status: 200, headers: { "content-type": "text/plain; charset=utf-8" } });
    return new Response(HOME, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
  }) as typeof fetch;
  try {
    return (await validateHost("example.com", opts as never)).checks;
  } finally { globalThis.fetch = orig; }
}

test("validateHost with null options reads the home page as it does with no options", async () => {
  const withNull = await run(null);
  const without = await run(undefined);
  for (const id of ["v2-describedby", "v2-markdown-alternate"]) {
    const c = withNull.find((x) => x.id === id)!;
    assert.ok(!/could not be read/.test(c.detail), id + ": " + c.detail);
  }
  assert.deepEqual(withNull, without);
});
