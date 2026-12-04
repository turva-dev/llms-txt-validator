import { test } from "node:test";
import assert from "node:assert/strict";
import { validateLlmsTxt } from "../src/index.js";
import { assertLinear } from "./growth.js";

// Regression tests for 0.9.7 (2026-12-04). A differential run of the links check against a CommonMark reference
// (Codex run K11, 2026-12-04) found eight shapes where the count of links differed; every case here was reduced from
// that run, except the destination of a definition, which turned up while fixing them, and the expected count was
// confirmed with micromark, a CommonMark reference implementation, on the same text.
// Each test fails on 0.9.6, except those whose name ends in "(control)". The hosted validator carries the same cases in
// test/validator-commonmark-links-2026-12-04.test.ts in the turva-worker repo.

const BS = String.fromCharCode(92);
const head = "# T\n\n> s\n\n## Docs\n\n";
const check = (body: string, id = "links") => {
  const text = head + body;
  const r = validateLlmsTxt({ status: 200, contentType: "text/plain", text, bytes: Buffer.byteLength(text), truncated: false });
  return r.find((c) => c.id === id)!;
};
const count = (body: string): number => {
  const d = check(body).detail;
  if (d.startsWith("no markdown links")) return 0;
  const m = /^(\d+) links?\b/.exec(d);
  assert.ok(m, d);
  return Number(m[1]);
};
const LOOKALIKE = "1 list line looks like a link entry but is not a Markdown link (line 7)";

test("an escaped > inside an angle-bracket destination belongs to the destination", () => {
  assert.equal(count("- [a](<" + BS + ">>)\n"), 1);
  assert.equal(count("[](<" + BS + ">)\n"), 0);
  assert.equal(count("[a](<b" + BS + "<c>)\n"), 1);
  assert.equal(count("[a](<b<c>)\n"), 0);
});

test("an angle-bracket destination with a plain one (control)", () => {
  assert.equal(count("- [a](<https://example.com/a b.md>)\n- [b](https://example.com/b.md)\n"), 2);
});

test("a link text that holds an image with a link in its alt text is no link", () => {
  assert.equal(count("[![[]()]()]()\n"), 0);
  assert.equal(count("[a ![b [c](d)](e)](f)\n"), 0);
});

test("a link text that holds an image is a link (control)", () => {
  assert.equal(count("- [a ![b](e.png)](https://example.com/a.md)\n"), 1);
  assert.equal(count("![a [b](c)](d.png)\n"), 0);
});

test("a ] inside raw inline HTML does not close a link text", () => {
  assert.equal(count("[<a b=]()>\n"), 0);
  assert.equal(count("[<a b=]>]()\n"), 1);
  assert.equal(count("- [x <span title=\"]\">](https://example.com/x.md)\n"), 1);
  assert.equal(count("[a <!-- ] --> b](c)\n"), 1);
});

test("a ] inside an autolink does not close a link text", () => {
  assert.equal(count("[<aa:]()>\n"), 0);
  assert.equal(count("[<a.b:c]]()>\n"), 0);
});

test("a < that opens no tag leaves the brackets as they are (control)", () => {
  assert.equal(count("- [a < b](https://example.com/a.md)\n"), 1);
  assert.equal(count("- [a <b](https://example.com/a.md) c>\n"), 1);
  assert.equal(count("- [a " + BS + "<b c=]>](https://example.com/a.md)\n"), 0);
  assert.equal(count("[<a@b.c]()>\n"), 1);
  assert.equal(count("`<a b=]` [c](https://example.com/c.md)\n"), 1);
});

test("a tag does not reach across a blank line or the start of another block", () => {
  assert.equal(count("[a](b) <x\n\ny=]>\n"), 1);
  assert.equal(count("*<!--[a](b)]<\n>a(-->'' \n"), 1);
  assert.equal(count("a <!--x [a](b)\n<div>\nc-->\n"), 1);
  assert.equal(count("a <span title=\"x [a](b)\n<div>b\">\n"), 1);
  assert.equal(count("a <!--x [a](b)\n<!--b-->\n"), 1);
  assert.equal(count("a <!--x [a](b)\n<span>\nc-->\n"), 0);
  assert.equal(count("x <!-- [a](b)\n--> [c](d)\n"), 1);
});

test("an escaped ] in a definition label defines the label", () => {
  assert.equal(count("[" + BS + "]]:x\n\n[" + BS + "]]\n"), 1);
  const l = check("- [" + BS + "]]:a\n");
  assert.equal(l.detail, "no markdown links found");
});

test("an open [ in a definition label defines nothing", () => {
  assert.equal(count("[[]:a\n\n[][[]\n"), 0);
  assert.equal(check("- [[]:a\n").detail, "no markdown links found. " + LOOKALIKE);
});

test("a [ inside the label of a full reference names no label", () => {
  assert.equal(count("[x]:a\n\n[t][x[]\n"), 0);
  assert.equal(count("[x]:a\n\n[t][x]\n"), 1);
});

test("[label]: that is no definition is a use of the label", () => {
  assert.equal(count("[a]:x\n[a]:\n"), 1);
  assert.equal(count("[a]: https://example.com/a.md\n\n[a]: x y\n"), 1);
});

test("a definition line is not a use of its own label (control)", () => {
  assert.equal(count("[a]: https://example.com/a.md\n"), 0);
  assert.equal(count("[a]: https://example.com/a.md\n\nSee [a].\n"), 1);
});

test("the destination of a definition is no link", () => {
  assert.equal(count("[a]: [b]\n[b]: c\n\nx\n"), 0);
});

test("text after an angle-bracket destination makes the line no definition", () => {
  assert.equal(count("[x]:<>a\n\n[x]\n"), 0);
  assert.equal(count("[x]:<y>\n\n[x]\n"), 1);
  assert.equal(count("[x]:<y" + BS + ">z>\n\n[x]\n"), 1);
});

test("the new readers stay linear", async () => {
  const work = (body: string) => () => check(body);
  const shapes: [string, string][] = [
    ["<!--", "<!--\n\n"],
    ["<a b=", "<a b=\"x\" "],
    ["[a](<" + BS + ">", "[a](<" + BS + "<"],
    ["![", "![x](y "],
    ["[a ![b [c](d)](e)](f) ", "[" + BS + "]]:x\n"],
    ["<?", "<![CDATA["],
  ];
  for (const [one, two] of shapes) {
    for (const unit of [one, two]) {
      await assertLinear(JSON.stringify(unit), (s) => work(s)(), head + unit.repeat(4000), head + unit.repeat(16000));
    }
  }
});
