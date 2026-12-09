import { test } from "node:test";
import assert from "node:assert/strict";
import { validateLlmsTxt, findLinkRelations, validateV2Discovery, maskTypedTarget } from "../src/index.js";
import type { LlmsCheck } from "../src/index.js";
import { assertLinear } from "./growth.js";

// Regression tests for 0.9.4 (2026-12-02), the Antigravity security audit (Tek-944): K1 (the Base URL line in linear
// time), K2 (the no-html scan in linear time), K3a and D1 (a Link header target that begins with an invisible character
// written as UTF-8 bytes), V7 (maskTypedTarget removes invisible and control characters before masking) and E4 (the
// content-type detail is cut). The hosted validator carries the same cases in test/validator-antigravity-2026-12-02.test.ts
// of the turva-worker repo. Characters outside printable ASCII are built with String.fromCharCode, so this file stays ASCII.

const head = "# T\n\n> s\n\n## Docs\n\n- [G](https://example.com/g)\n";
const ZWSP = String.fromCharCode(0x200b);
const IDEOGRAPHIC_SPACE = String.fromCharCode(0x3000);
const WORD_JOINER = String.fromCharCode(0x2060);
const BEL = String.fromCharCode(7);
const checks = (text: string, contentType = "text/plain"): LlmsCheck[] => validateLlmsTxt({ status: 200, contentType, text, bytes: Buffer.byteLength(text), truncated: false });
const check = (cs: LlmsCheck[], id: string): LlmsCheck => cs.find((c) => c.id === id)!;
const bytes = (s: string): string => String.fromCharCode(...Buffer.from(s, "utf8"));


// The form the linear code replaced, kept here as the reference of the differential cases below.
// The attribute separator is white space or a slash since 2026-12-05 (F5 of the second Antigravity run), and any run of the two
// since the independent check of 2026-12-06: the reference takes the same.
// Updated for CommonMark 0.31.2 sections 6.5 and 6.6: inline HTML comments must close ("<!-->", "<!--->", or "<!--...-->"),
// and valid CommonMark email autolinks (such as "<br/xhref@click>") are autolinks rather than HTML tags (both commonmark.js
// and micromark agree on all 461 corpus cases that changed).
const OLD_HTML = /<[a-zA-Z][a-zA-Z0-9-]*(?:[\s\/]+[^\s"'<>\/=\p{L}\p{N}_]*[\p{L}\p{N}_][^\s"'<>\/=]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|(?!["'])[^\s<>]+))?)*\s*\/?>|<\/[a-zA-Z][a-zA-Z0-9-]*\s*>|<!-->|<!--->|<!--[\s\S]*?-->/u;
const K2_EMAIL_AUTOLINK = /<[a-zA-Z0-9.!#$%&'*+\/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*>/g;

// ---------------------------------------------------------------- K1

test("K1: the Base URL value reaches the links check as before", () => {
  const mk = (line: string) => "# T\n> s\n" + line + "\n## Docs\n- [G](/g)\n";
  const valid = checks(mk("Base URL: https://example.com/docs"));
  assert.equal(check(valid, "links").status, "pass");
  assert.match(check(valid, "links").detail, /resolve against the Base URL line/);
  assert.match(check(checks(mk("   Base URL:\t https://example.com/  \t")), "links").detail, /resolve against the Base URL line/);
  const bad = checks(mk("Base URL: not a url"));
  assert.equal(check(bad, "links").status, "warn");
  assert.match(check(bad, "links").detail, /Base URL line at line 3 is not an absolute/);
  const empty = checks(mk("Base URL:"));
  assert.match(check(empty, "links").detail, /Base URL line at line 3 is not an absolute/);
  assert.match(check(checks(mk("    Base URL: https://example.com/")), "links").detail, /A Base URL line keeps them working/, "four spaces make an indented code line");
});

// The two linear-time tests use the growth ratio of test/growth.ts, not a limit in milliseconds:
// a fixed 50 ms limit failed on the slower CI runners on 2026-12-02 and kept 0.9.4 from npm.
test("K1: a long run of spaces and tabs in a Base URL line takes linear time", async () => {
  const shapes: Array<(run: string) => string> = [(r) => "Base URL: a" + r + "x", (r) => "Base URL:" + r, (r) => "   Base URL:" + r + "x" + r];
  for (const shape of shapes) {
    const doc = (n: number) => "# T\n> s\n" + shape(" \t".repeat(n)) + "\n## Docs\n- [G](/g)\n";
    assert.ok(doc(128 * 1024).length > 256 * 1024);
    await assertLinear("Base URL line", (text) => checks(text), doc(16 * 1024), doc(128 * 1024));
  }
});

// ---------------------------------------------------------------- K2

test("K2: the no-html check gives the verdicts of the regex it replaced, on a generated corpus", () => {
  const toks = ["<a", "<b", "<", ">", "/>", "/", "=", "\"", "'", " ", "href", "x", "y=", "<a ", "<a href=\"", "<a href='", "<br/", "</a>", "</a", "</", "<!--", "_", "@click", "1", "-", "+", "a", "x=y/", "x=>", "a=\"<a b='"];
  let seed = 20261202;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < 3000; i++) {
    let s = "x";
    const len = 1 + Math.floor(rnd() * 20);
    for (let k = 0; k < len; k++) s += toks[Math.floor(rnd() * toks.length)];
    const expected = OLD_HTML.test(s.replace(K2_EMAIL_AUTOLINK, " ")) ? "warn" : "pass";
    assert.equal(check(checks(head + "\n" + s + "\n"), "no-html").status, expected, JSON.stringify(s));
  }
  for (const s of ["<div>x</div>", "<a href=\"/x\">x</a>", "<br/>", "<img src=x alt='y'>", "text <!-- c --> text", "<a @click=go>", "<a data-x=\"<a b='\" c=x>", "a <b + c > d", "<div class=\"x\"", "<a href=\"x\"", "1 < 2 and 3 > 2", "<a b=\"<a c='\" d=e'"]) {
    assert.equal(check(checks(head + "\n" + s + "\n"), "no-html").status, OLD_HTML.test(s) ? "warn" : "pass", s);
  }
});

test("K2: a text of many tag starts with quoted values takes linear time", async () => {
  const chunk = " a=\"<a b='\" c=x'";
  const n = Math.floor((256 * 1024 - 7) / chunk.length);
  const doc = (k: number) => "# T\n\n<a" + chunk.repeat(k);
  assert.ok(doc(n).length > 255 * 1024);
  assert.equal(check(checks(doc(n)), "no-html").status, "pass");
  await assertLinear("no-html check", (text) => checks(text), doc(Math.floor(n / 8)), doc(n));
});

// ---------------------------------------------------------------- K3a and D1

test("K3a: a Link target that begins with an invisible character written as UTF-8 bytes is masked", () => {
  for (const prefix of [ZWSP, IDEOGRAPHIC_SPACE, WORD_JOINER]) {
    for (const rel of ['rel="describedby"', 'rel="alternate"; type="text/markdown"']) {
      const found = findLinkRelations("", bytes("<" + prefix + "//CANARY-user:CANARY-secret@example.com/llms.txt>; " + rel), false, ["https://example.com/"]);
      const out = validateV2Discovery(found);
      const id = rel.includes("describedby") ? "v2-describedby" : "v2-markdown-alternate";
      assert.equal(check(out, id).status, "pass", "the relation is still read: " + check(out, id).detail);
      assert.ok(!JSON.stringify(out).includes("CANARY"), "output for " + prefix.charCodeAt(0).toString(16) + " " + rel);
    }
  }
});

test("D1: an invisible-only or bare-fragment Link target, written as UTF-8 bytes, points nowhere", () => {
  for (const target of [ZWSP, IDEOGRAPHIC_SPACE, WORD_JOINER + ZWSP, "#", ZWSP + "#top", IDEOGRAPHIC_SPACE + "#"]) {
    for (const rel of ['rel="describedby"', 'rel="alternate"; type="text/markdown"']) {
      const found = findLinkRelations("", bytes("<" + target + ">; " + rel), false, ["https://example.com/"]);
      assert.equal(rel.includes("describedby") ? found.describedby : found.markdown, null, target.charCodeAt(0).toString(16) + " " + rel);
    }
  }
  assert.equal(findLinkRelations("", bytes('</llms.txt>; rel="describedby"')).describedby, "/llms.txt", "a real target is still found");
});

test("D1: a Link target of bytes that are not valid UTF-8 points nowhere, and a valid non-ASCII target is read as its characters", () => {
  // A lone 0xFF, 0xC3 or 0xE2 is not valid UTF-8, so it reads as U+FFFD, an edge character, and trims to nothing.
  for (const b of [0xff, 0xc3, 0xe2]) {
    const found = findLinkRelations("", "<" + String.fromCharCode(b) + '>; rel="describedby"');
    assert.equal(found.describedby, null, "byte " + b.toString(16));
  }
  const eAcute = String.fromCharCode(0xe9);
  assert.equal(findLinkRelations("", bytes("</caf" + eAcute + '.md>; rel="describedby"')).describedby, "/caf" + eAcute + ".md");
});

// ---------------------------------------------------------------- V7

test("V7: maskTypedTarget removes invisible and control characters before it masks", () => {
  for (const typed of [
    "/" + ZWSP + "/user:secret@example.com",
    "/" + String.fromCharCode(1) + "/user:secret@example.com",
    "/" + IDEOGRAPHIC_SPACE + "/user:secret@example.com",
    "/" + WORD_JOINER + "/user:secret@example.com",
    ZWSP + "//user:secret@example.com",
    "https://us" + ZWSP + "er:secret@example.com/",
    "https://user:sec" + BEL + "ret@example.com/"
  ]) {
    const shown = maskTypedTarget(typed);
    assert.ok(!shown.includes("secret") && !shown.includes("user:"), JSON.stringify(typed) + " shown as " + JSON.stringify(shown));
  }
  assert.equal(maskTypedTarget("https://example.com/llms.txt"), "https://example.com/llms.txt");
  assert.equal(maskTypedTarget("/docs/llms.txt"), "/docs/llms.txt");
});

// ---------------------------------------------------------------- E4

test("E4: a long content-type is cut in the detail", () => {
  const c = check(checks(head, "text/" + "x".repeat(500)), "content-type");
  assert.equal(c.status, "warn");
  assert.ok(!/x{121}/.test(c.detail), "the detail holds at most 120 characters of the type: " + c.detail.length);
  assert.ok(c.detail.startsWith("content-type is text/xxx"));
});
