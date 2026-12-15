import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchLlmsTxt, validateHost } from "../src/index.js";
import type { FetchedLlmsTxt, LlmsCheck } from "../src/index.js";

// Regression tests for H2 of the outside audit of 2026-12-15 (Tek-1012): a followed redirect whose Location holds an
// invisible character between the two slashes ("/<char>/user:pass@example.com/x") was masked from the raw text, so the
// hidden-chain mark stayed off and the report showed the user information. The Location now goes through cleanSiteText
// before the mask, as every other address from the checked site does (Tek-956 K2). The hosted validator carries the same
// cases in test/kokonaisauditointi-2026-12-15.test.ts of turva-worker. A Location header reaches the code as
// bytes read as Latin-1, so each invisible character is built as its UTF-8 bytes, and this file stays ASCII.

const PAGE = "# Title\n\n> Summary.\n\n## Docs\n\n- [A](https://example.com/a): one\n";
const bytes = (s: string): string => String.fromCharCode(...Buffer.from(s, "utf8"));
const ZWSP = bytes(String.fromCharCode(0x200b));
const LRM = bytes(String.fromCharCode(0x200e));
const CGJ = bytes(String.fromCharCode(0x034f));
const byId = (checks: LlmsCheck[], id: string): LlmsCheck | undefined => checks.find((c) => c.id === id);

// Answers each request with the next Location of the list, and with the page once the list is used up.
async function withRedirects<T>(locations: string[], fn: () => Promise<T>): Promise<T> {
  const orig = globalThis.fetch;
  const queue = [...locations];
  globalThis.fetch = (async () => {
    const loc = queue.shift();
    if (loc !== undefined) return new Response(null, { status: 302, headers: { location: loc } });
    return new Response(PAGE, { status: 200, headers: { "content-type": "text/plain; charset=utf-8" } });
  }) as typeof fetch;
  try { return await fn(); } finally { globalThis.fetch = orig; }
}

test("H2: an invisible character between the two slashes of a followed Location hides neither the mark nor the user information", async () => {
  for (const [name, inv] of [["U+200B", ZWSP], ["U+200E", LRM], ["U+034F", CGJ]] as const) {
    const loc = "/" + inv + "/user:pass@example.com/x";
    const r = await withRedirects([loc], () => validateHost("example.com"));
    const detail = byId(r.checks, "http-status")!.detail;
    assert.equal(detail, "HTTP 200, followed a redirect from https://example.com/llms.txt to https://example.com/***", name + " -> " + detail);
    assert.ok(!/user|pass@/.test(detail), name + " -> " + detail);
    const f = await withRedirects([loc], () => fetchLlmsTxt("example.com")) as FetchedLlmsTxt;
    assert.equal(f.shownFinalUrl, "https://example.com/***", name);
    // A later hop that keeps its path stays marked.
    const r2 = await withRedirects([loc, "?q=1"], () => validateHost("example.com"));
    assert.equal(byId(r2.checks, "http-status")!.detail, detail, name + " with a later query");
  }
});

test("H2 controls: an ordinary followed redirect shows its address, and the schemeless path of Tek-898 still shows as a path", async () => {
  const r = await withRedirects(["/docs/llms.txt"], () => validateHost("example.com"));
  assert.equal(byId(r.checks, "http-status")!.detail, "HTTP 200, followed a redirect from https://example.com/llms.txt to https://example.com/docs/llms.txt");
  const f = await withRedirects(["/docs/llms.txt"], () => fetchLlmsTxt("example.com")) as FetchedLlmsTxt;
  assert.equal(f.shownFinalUrl, undefined);
  // Slash before the first @: a path, not user information (project-do-not-fix, Tek-898).
  const p = await withRedirects(["CORP/erik:x/sub@example.com"], () => validateHost("example.com"));
  assert.equal(byId(p.checks, "http-status")!.detail, "HTTP 200, followed a redirect from https://example.com/llms.txt to https://example.com/CORP/erik:x/sub@example.com");
});
