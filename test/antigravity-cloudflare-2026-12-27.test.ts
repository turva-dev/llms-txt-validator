import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchLlmsTxt, maskTypedTarget, validateHost, validateLlmsTxt } from "../src/index.js";
import type { FetchedLlmsTxt, FetchRedirect, LlmsCheck } from "../src/index.js";
import { assertLinear } from "./growth.js";

// Regression tests for the validator findings of the outside audit of 2026-12-26. PW is a made-up value, no real secret.
// Characters outside printable ASCII are built with String.fromCharCode, so this file stays ASCII.

const PW = "CANARYPWD7f3a";
const BRAILLE = String.fromCharCode(0x2800);
const ZWSP = String.fromCharCode(0x200b);
const BOM = String.fromCharCode(0xfeff);
const bytes = (s: string): string => String.fromCharCode(...Buffer.from(s, "utf8"));
const HEAD = "# T\n\n> S.\n\n## Docs\n\n- [G](https://example.com/g)\n\n";
const sec = (body: string): string => "# T\n\n> S.\n\n## Docs\n\n" + body;
const LINK = "[Guide](https://example.com/guide.md)";

const read = (text: string): LlmsCheck[] => validateLlmsTxt({ status: 200, contentType: "text/plain", text, bytes: text.length, truncated: false });
const statusOf = (text: string, id: string): string => read(text).find((c) => c.id === id)!.status;

type Answer = { status?: number; headers?: Record<string, string>; body?: string };
async function withSite<T>(routes: Record<string, Answer>, work: () => Promise<T>): Promise<T> {
  const orig = globalThis.fetch;
  globalThis.fetch = (async (url: string) => {
    const r = routes[String(url)] ?? { status: 404 };
    // A body given as bytes gets no content-type of its own, so a route without the header really has none.
    return new Response(r.body === undefined ? null : new TextEncoder().encode(r.body), { status: r.status ?? 200, headers: r.headers ?? {} });
  }) as typeof fetch;
  try { return await work(); } finally { globalThis.fetch = orig; }
}
const FILE = "https://example.com/llms.txt";
const PAGE = "https://example.com/";
const plain = { "content-type": "text/plain" };
const redirectTo = (location: string): Promise<FetchRedirect> =>
  withSite({ [FILE]: { status: 302, headers: { location } } }, () => fetchLlmsTxt("example.com")) as Promise<FetchRedirect>;

test("F-155dcd55fa: a refused Location with an unseen character between its slashes shows no password", async () => {
  for (const scheme of ["http:", "ws:", "ftp:"]) {
    const r = await redirectTo(bytes(scheme + "/" + BRAILLE + "/user:" + PW + "@evil.example"));
    assert.equal(r.reason, "unsafe-target", scheme);
    assert.equal(r.location, scheme + "//evil.example/", scheme);
  }
  // Without an "@" the cleaned address keeps its host and path.
  assert.equal((await redirectTo(bytes("http://evil.example/a" + ZWSP))).location, "http://evil.example/a%E2%80%8B");
  assert.equal((await redirectTo("https://other.example/docs/@name")).location, "https://other.example/docs/@name");
});

test("X-168cd08247: a typed target with a backslash before the first slash and an @ after it shows //***", () => {
  const BS = "\\";
  for (const typed of ["corp.example" + BS + "user:" + PW + "/pass@host.example", "host" + BS + "u:" + PW + "/a@other.example/x", "corp.example" + BS + "u:p/" + PW + "?x@h.example"]) {
    assert.equal(maskTypedTarget(typed), "//***", typed);
  }
  assert.equal(maskTypedTarget("CORP" + BS + "erik:" + PW + "@host.example"), "***@host.example");
  assert.equal(maskTypedTarget(BS + "user:pa/" + PW + "@example.com"), "/***");
  assert.equal(maskTypedTarget("https://example.com/p"), "https://example.com/p");
  assert.equal(maskTypedTarget("docs" + BS + "guide/page"), "docs" + BS + "guide/page");
  // Kept on purpose: with forward slashes only, the text is a relative path to every URL parser.
  const sibling = "corp.example/user:pw/pass@host.example";
  assert.equal(maskTypedTarget(sibling), sibling);
});

test("X-052621f20e: link elements are read from an HTML response only", async () => {
  const html = "<!doctype html><link rel=describedby href=/llms.txt>";
  const found = async (headers: Record<string, string>, body: string): Promise<string> => {
    const r = await withSite({ [FILE]: { headers: plain, body: HEAD }, [PAGE]: { headers, body } }, () => validateHost("example.com"));
    return r.checks.find((c) => c.id === "v2-describedby")!.status;
  };
  for (const type of ["text/html", "application/xhtml+xml", "TEXT/HTML; charset=utf-8", "text/plain, text/html", "text/html, */*"]) {
    assert.equal(await found({ "content-type": type }, html), "pass", type);
  }
  for (const type of ["text/plain", "text/markdown", "application/json", "application/octet-stream", "text/xml", "image/png", "text/html, text/plain"]) {
    assert.equal(await found({ "content-type": type }, html), "info", type);
  }
  // With no content-type the body is sniffed, as a browser does it.
  assert.equal(await found({}, "  \n" + html), "pass");
  assert.equal(await found({}, "# Title\n" + html), "info");
  // The openings of the MIME Sniffing standard count in any case, and only when a space or ">" ends them. As text/html, the
  // link after each of these openings is read, so a different result without the header comes from the sniffing alone.
  const link = "<link rel=describedby href=/llms.txt>";
  const sniffed = ["<!DOCTYPE HTML>", "\t<Html >", "<head>", "<SCRIPT src=x></SCRIPT>", "<style ></style>", "<title></title>", "<!-- x -->", "<!-->"];
  const notSniffed = ["<html\n>", "<script\tsrc=x></script>", "<!doctype>", "<!doctype htmlx>", "<!doctype xml>", "<!--x -->"];
  for (const opening of [...sniffed, ...notSniffed]) {
    assert.equal(await found({ "content-type": "text/html" }, opening + link), "pass", opening);
    assert.equal(await found({}, opening + link), sniffed.includes(opening) ? "pass" : "info", opening);
  }
  // The Link header counts whatever the body is.
  assert.equal(await found({ "content-type": "text/plain", link: "</llms.txt>; rel=describedby" }, "x"), "pass");
});

test("X-bb2aaaa3aa: one byte-order mark is removed from a fetched file, not two", async () => {
  const title = async (marks: number): Promise<string> => {
    const r = await withSite({ [FILE]: { headers: plain, body: BOM.repeat(marks) + HEAD } }, () => validateHost("example.com"));
    return r.checks.find((c) => c.id === "h1-title")!.status;
  };
  assert.equal(await title(0), "pass");
  assert.equal(await title(1), "pass");
  assert.equal(await title(2), "fail");
  const one = await withSite({ [FILE]: { headers: plain, body: BOM + HEAD } }, () => fetchLlmsTxt("example.com")) as FetchedLlmsTxt;
  assert.equal(one.text, HEAD);
});

test("X-f3951f81b7: a backtick in a link destination or title opens no code span", () => {
  const link = '- [Guide](https://example.com/a "`") ';
  assert.equal(statusOf(sec(link + "<script>alert(1)</script> `\n"), "no-html"), "warn");
  assert.equal(statusOf(sec(link + "[Click](javascript:alert(1)) `\n"), "links"), "warn");
  assert.equal(statusOf(sec('- ![i](https://example.com/i.png "`") <script>alert(1)</script> `\n'), "no-html"), "warn");
  assert.equal(statusOf(sec('- [Guide](<https://example.com/`>) <b>x</b> `\n'), "no-html"), "warn");
  // The other direction: the backticks after the link pair with each other.
  assert.equal(statusOf(sec('- [Guide](https://example.com/a "the ` key") then `<div>` tag\n'), "no-html"), "pass");
  // A span that opened before the link still takes it, and a tag inside that span stays code.
  assert.equal(statusOf(sec('- `[a](https://example.com/a "` <b> ")\n'), "no-html"), "warn");
  assert.equal(statusOf(sec("- `<b>` and [a](https://example.com/a)\n"), "no-html"), "pass");
});

const BASE_CASES: [string, string, string][] = [
  ["X-85a7165604", "> <?\n> > a\n> ?>\n> `\n> ===\n> <script>alert(1)</script>`", "warn"],
  ["X-85a7165604 fence in a quote", "<?x\n```\n?>\n\nUse `<b>` here.", "pass"],
  ["X-b433c7d0ce", "- <?php\n  - x\n  ?>\n  `\n  ===\n  x <script>alert(1)</script> `", "warn"],
  ["X-b433c7d0ce fence", "<?php\n```\n?>\n\nUse `<b>` here.", "pass"],
  ["X-b433c7d0ce CDATA", "<![CDATA[\n```\n]]>\n\nUse `<b>` here.", "pass"],
  ["control: a pair across a block", "a `\n<div>\n</div>` <b>", "warn"],
];

test("X-b433c7d0ce, X-85a7165604: the lines of a raw HTML block leave no container or fence open", () => {
  for (const [name, body, expected] of BASE_CASES) assert.equal(statusOf(HEAD + body, "no-html"), expected, name);
});

const SECTION_CASES: [string, string, string][] = [
  ["X-a17d6637c5 * in a paragraph", "Intro\n*\n  " + LINK, "warn"],
  ["X-a17d6637c5 + in a paragraph", "Intro\n+\n  " + LINK, "warn"],
  ["X-a17d6637c5 1. in a paragraph", "Intro\n1.\n   " + LINK, "warn"],
  ["X-a17d6637c5 a definition title", '[ref]: https://example.com/ "title\n2. x\n end"\n   ' + LINK, "warn"],
  ["control: a list in a definition title ends it", '[ref]: https://example.com/ "title\n* x\n end"\n' + LINK, "pass"],
  ["F-456e6f3d23 underline in the item", "- item\n  ===\n" + LINK, "warn"],
  ["F-456e6f3d23 break with a tab", "- item\n___\t\n" + LINK, "warn"],
  ["F-456e6f3d23 heading in a wide item", "-   item\n    ### Sub\n" + LINK, "warn"],
  ["control: lazy line", "- item\n" + LINK, "pass"],
  ["spaced break, not a list item", "- - -\n" + LINK, "warn"],
  ["spaced star break", "* * *\n" + LINK, "warn"],
  ["a number that is not 1 under a paragraph", "Intro\n2. " + LINK, "warn"],
  ["control: number 1 under a paragraph", "Intro\n1. " + LINK, "pass"],
  ["a marker after a marker that interrupted a paragraph", "Intro\n- +\n" + LINK, "pass"],
  ["control: a list in a quote", "> - " + LINK, "warn"],
  ["control: a quote in a list", "- > " + LINK, "pass"],
  ["control: continuation after a blank line", "- item\n\n  " + LINK, "pass"],
];

test("X-a17d6637c5, F-456e6f3d23: list membership comes from the block reader", () => {
  for (const [name, body, expected] of SECTION_CASES) assert.equal(statusOf(sec(body + "\n"), "sections"), expected, name);
});

const AFTER_BLOCKS: [string, string, Record<string, string>][] = [
  // An empty marker after indented code keeps the reading of 0.9.11.
  ["a link inside a raw HTML block after indented code", " -    <!X\n\t<?x\n* *\n<b>\n - [c](https://example.com/z)", { sections: "warn", links: "warn" }],
  ["a definition after nested markers and indented code", "- [r]\n> - >\n    code\n- - \n\t[r]: https://example.com/r", { sections: "pass", links: "pass" }],
  ["an empty marker after a bullet that follows indented code is text", "    x\n- +\n[c](https://example.com/z)", { sections: "pass", links: "pass" }],
  ["a number that is not 1 after a marker that interrupted a paragraph is text", "p\n+ 2. ---\n[c](https://example.com/z)", { sections: "pass" }],
  ["a link in the text of an H2 is no file list", "    x\n3) *\n[c](https://example.com/z)\n---", { sections: "warn", links: "pass" }],
  ["a marker read as text is no paragraph for a quote after it", "text\n* 2. \n> - 3) -\n\t2. x <b> `", { "no-html": "pass" }],
];

test("after HTML blocks, indented code and empty markers the checks read as CommonMark does", () => {
  for (const [name, body, expected] of AFTER_BLOCKS) {
    for (const [id, status] of Object.entries(expected)) assert.equal(statusOf(sec(body + "\n"), id), status, name + ": " + id);
  }
});

// Each shape opens a deep container stack and then many HTML blocks under it, or closes and reopens the stack each time.
const HTML_BLOCK_SHAPES: Record<string, (n: number) => string> = {
  "deep quote": (n) => "> ".repeat(n / 4) + "a\n" + "<!X>\n".repeat(n / 10),
  "deep quote, no space": (n) => ">".repeat(n / 2) + "a\n" + "<!X>\n".repeat(n / 10),
  "deep quote, PI": (n) => ">".repeat(n / 2) + "a\n" + "<?>\n".repeat(n / 8),
  "deep list": (n) => "- ".repeat(n / 4) + "a\n" + "<!X>\n".repeat(n / 10),
  "closed and reopened": (n) => ("> > > > > > > > <!X>\n\n").repeat(n / 22 | 0),
};

test("many HTML blocks under a deep container stack stay linear", { timeout: 300000 }, async () => {
  for (const [name, shape] of Object.entries(HTML_BLOCK_SHAPES)) await assertLinear(name, (text) => read(text), sec(shape(16384)), sec(shape(65536)));
});

test("the walk over brackets and backticks stays linear", { timeout: 120000 }, async () => {
  for (const unit of ['[a](x "`") ', "![a](`) ", "[`", "[a](", "[[`]](x) ", "- [a](u '`')\n", "<?\n```\n?>\n"]) {
    await assertLinear(JSON.stringify(unit), (text) => read(text), sec(unit.repeat(2000) + "`"), sec(unit.repeat(8000) + "`"));
  }
});
