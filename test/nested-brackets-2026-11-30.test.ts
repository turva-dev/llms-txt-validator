import { test } from "node:test";
import assert from "node:assert/strict";
import { validateLlmsTxt } from "../src/index.js";
import { assertLinear } from "./growth.js";

// Regression tests for 0.9.1 (2026-11-30). A link whose text holds a balanced bracket pair, or a backslash-escaped
// bracket, is a link (CommonMark 0.31.2, section 6.3), so it is counted and draws no look-alike warning. A link whose
// text holds another link is no link. The expected results were confirmed with micromark, a CommonMark reference
// implementation, on the same lines. The hosted validator carries the same cases in
// test/validator-nested-brackets-2026-11-30.test.ts in the turva-worker repo.

const BS = String.fromCharCode(92);
const head = "# T\n\n> s\n\n## Docs\n\n";
const links = (body: string) => {
  const text = head + body;
  const r = validateLlmsTxt({ status: 200, contentType: "text/plain", text, bytes: Buffer.byteLength(text), truncated: false });
  return r.find((c) => c.id === "links")!;
};
const LOOKALIKE = "1 list line looks like a link entry but is not a Markdown link (line 7)";

test("a link text with a balanced bracket pair parses as a link", () => {
  const l = links("- [rewrite Optional[T] to T](https://example.com/a.md)\n- [Plain](https://example.com/b.md)\n");
  assert.equal(l.status, "pass", l.detail);
  assert.equal(l.detail, "2 links, all absolute URLs");
});

test("real corpus pattern: ast-grep, Optional[T] in the link text", () => {
  const l = links("- [Rewrite Optional[T] to T](https://ast-grep.github.io/catalog/python/optional-to-none-union.md)\n");
  assert.equal(l.status, "pass", l.detail);
  assert.equal(l.detail, "1 link, all absolute URLs");
});

test("real corpus pattern: finagentti, brackets in the text and in a relative destination", () => {
  const l = links("- [/[...locale]](/[...locale])\n");
  assert.equal(l.status, "pass", l.detail);
  assert.match(l.detail, /^1 link, 1 relative and 0 absolute\. /);
  assert.ok(!l.detail.includes("looks like a link entry"), l.detail);
});

test("backslash-escaped brackets in the link text parse as a link", () => {
  const l = links("- [a " + BS + "[b" + BS + "] c](https://example.com/a.md)\n");
  assert.equal(l.status, "pass", l.detail);
  assert.equal(l.detail, "1 link, all absolute URLs");
});

test("a bracket inside a code span in the link text does not count", () => {
  const l = links("- [a `]` b](https://example.com/a.md)\n");
  assert.equal(l.status, "pass", l.detail);
  assert.equal(l.detail, "1 link, all absolute URLs");
});

test("an image in the link text is link content", () => {
  const l = links("- [a ![i](x.png) b](https://example.com/a.md)\n");
  assert.equal(l.status, "pass", l.detail);
  assert.equal(l.detail, "1 link, all absolute URLs");
});

test("a reference-style link with nested brackets in the text resolves", () => {
  const l = links("- [a [b] c][r]\n\n[r]: https://example.com/a.md\n");
  assert.equal(l.status, "pass", l.detail);
  assert.equal(l.detail, "1 link, all absolute URLs");
});

test("links do not nest: the outer text holds a complete link, so only the inner one is a link", () => {
  const l = links("- [foo [bar](https://example.com/b.md)](https://example.com/a.md)\n");
  assert.equal(l.status, "warn", l.detail);
  assert.equal(l.detail, "1 link, all absolute URLs. " + LOOKALIKE);
});

test("links do not nest: an inner reference that resolves also makes the outer one no link", () => {
  const l = links("- [a [b] c](https://example.com/x)\n\n[b]: https://example.com/b\n");
  assert.equal(l.status, "warn", l.detail);
  assert.equal(l.detail, "1 link, all absolute URLs. " + LOOKALIKE);
});

test("negative control: a stray closing bracket is no link and still warns", () => {
  const l = links("- [a]b](https://example.com/a.md)\n- [Plain](https://example.com/b.md)\n");
  assert.equal(l.status, "warn", l.detail);
  assert.equal(l.detail, "1 link, all absolute URLs. " + LOOKALIKE);
});

test("negative control: an outer bracket that never closes is no link and still warns", () => {
  const l = links("- [a [b](https://example.com/a.md\n- [Plain](https://example.com/b.md)\n");
  assert.equal(l.status, "warn", l.detail);
  assert.equal(l.detail, "1 link, all absolute URLs. " + LOOKALIKE);
});

test("nested and unbalanced brackets stay linear", async () => {
  const run = (body: string) => links(body);
  const openers = (n: number) => "[".repeat(n) + "a](https://example.com/a.md)\n";
  await assertLinear("nested openers", run, openers(4000), openers(32000));
  const pairs = (n: number) => "- " + "[a ".repeat(n) + "x" + "]".repeat(n) + "(https://example.com/a.md)\n";
  await assertLinear("balanced pairs", run, pairs(2000), pairs(16000));
});
