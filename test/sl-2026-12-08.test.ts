import { test } from "node:test";
import assert from "node:assert/strict";
import { validateHost, validateLlmsTxt } from "../src/index.js";
import type { LlmsCheck } from "../src/index.js";

// Regression tests for 0.9.11 (2026-12-08), ChatGPT outside read of 2026-12-08, verifier V. S54: a home page that answers
// with a redirect and no Location header, or with a same-host redirect chain that is too long, said "redirects away from
// this host". S55 and S57 are two section-state bugs (Tek-160 decisions, both directions of the result are stated in the
// CHANGELOG): the link-entry warning now ends its section at an underlined (setext) H1 as it ends at an ATX H1, and a list
// marker inside a raw HTML block no longer opens list state for the sections check. U56: the head limit is counted in
// UTF-16 code units and the message says so. The hosted validator carries the same cases in the turva-worker repo.

const read = (text: string) => ({ status: 200, contentType: "text/plain; charset=utf-8", text, bytes: Buffer.byteLength(text), truncated: false });
const run = (text: string): LlmsCheck[] => validateLlmsTxt(read(text));
const byId = (checks: LlmsCheck[], id: string): LlmsCheck => checks.find((c) => c.id === id)!;

// ---- S54: the reason a home page redirect was not followed ----

const GOOD = "# Example\n\n> Summary.\n\n## Docs\n\n- [Guide](https://example.com/guide)\n";
async function discovery(home: (url: string) => Response): Promise<{ checks: LlmsCheck[]; summary: string; urls: string[] }> {
  const orig = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = (async (u: unknown) => {
    const url = String(u);
    urls.push(url);
    if (url === "https://example.com/llms.txt") return new Response(GOOD, { status: 200, headers: { "content-type": "text/plain; charset=utf-8" } });
    return home(url);
  }) as typeof fetch;
  try {
    const r = await validateHost("example.com");
    return { checks: r.checks, summary: r.summary, urls };
  } finally { globalThis.fetch = orig; }
}
const redirect = (to?: string) => new Response("", { status: 302, headers: to ? { location: to } : {} });

test("S54: a redirect without a Location header says so and does not say the page redirects away", async () => {
  const r = await discovery(() => redirect());
  for (const id of ["v2-describedby", "v2-markdown-alternate"]) {
    assert.equal(byId(r.checks, id).status, "info");
    assert.equal(byId(r.checks, id).detail, "the home page answered with a redirect that has no Location header, so this was not measured");
  }
  assert.equal(r.summary, "valid");
});

test("S54: a same-host redirect chain that is too long says so and does not say the page redirects away", async () => {
  const r = await discovery((u) => redirect(u === "https://example.com/" ? "/r1" : "/r" + (Number(u.slice("https://example.com/r".length)) + 1)));
  for (const id of ["v2-describedby", "v2-markdown-alternate"]) {
    assert.equal(byId(r.checks, id).status, "info");
    assert.equal(byId(r.checks, id).detail, "the home page redirects more than four times, so this was not measured");
  }
  assert.equal(r.summary, "valid");
  assert.equal(r.urls.filter((u) => u.startsWith("https://example.com/") && u !== "https://example.com/llms.txt").length, 5, "five requests were made, then the chain was refused");
});

test("S54 control: a redirect to another host keeps the old wording", async () => {
  const r = await discovery(() => redirect("https://other.example/"));
  assert.equal(byId(r.checks, "v2-describedby").detail, "the home page redirects away from this host, so this was not measured");
});

// R5 (K13 of Tek-993, mirrored from worker.ts): the reasons bad-location and unsafe-target said "redirects away from this host"
// too, so a same-host redirect to http:// or to a port got a wrong reason. Wording only: status stays info and the summary stays valid.
const R5_BAD = "the home page redirect has a Location that is not a valid address, so this was not measured";
const R5_UNSAFE = "the home page redirects to an address the validator does not follow (not https, a port, user information or a non-public host), so this was not measured";

test("R5: a Location that does not parse says so and does not say the page redirects away", async () => {
  const r = await discovery(() => redirect("http://["));
  for (const id of ["v2-describedby", "v2-markdown-alternate"]) {
    assert.equal(byId(r.checks, id).status, "info");
    assert.equal(byId(r.checks, id).detail, R5_BAD);
  }
  assert.equal(r.summary, "valid");
});

test("R5: a same-host redirect to http or to a port says the target is not followed, not that it leaves the host", async () => {
  for (const to of ["http://example.com/", "https://example.com:8443/", "https://user:pw@example.com/", "https://localhost/"]) {
    const r = await discovery(() => redirect(to));
    for (const id of ["v2-describedby", "v2-markdown-alternate"]) {
      assert.equal(byId(r.checks, id).status, "info", to);
      assert.equal(byId(r.checks, id).detail, R5_UNSAFE, to);
    }
    assert.equal(r.summary, "valid", to);
  }
});

// ---- S55: a setext H1 ends the section of the link-entry reader ----

const withSecondH1 = (h1: string) => ["# Site", "", "> Summary.", "", "## A", "", "- [A](https://example.com/a): x", "", h1, "", "- [Name](https://example.com/b.md: notes)", "", "## B", "", "- [B](https://example.com/b): y", ""].join("\n");

test("S55: a look-alike entry after a setext H1 is no entry under an H2, as after an ATX H1", () => {
  const atx = byId(run(withSecondH1("# Second")), "links");
  const setext = byId(run(withSecondH1("Second\n======")), "links");
  assert.equal(atx.status, "pass", atx.detail);
  assert.equal(setext.status, "pass", setext.detail);
  assert.equal(setext.detail, atx.detail);
  // both still warn about the second H1 in the sections check
  assert.equal(byId(run(withSecondH1("Second\n======")), "sections").status, "warn");
});

test("S55 control: the same line after plain text instead of a heading still warns", () => {
  const c = byId(run(withSecondH1("Second")), "links");
  assert.equal(c.status, "warn");
  assert.match(c.detail, /looks like a link entry but is not a Markdown link/);
});

test("S55 control: the same line under a setext H2 still warns", () => {
  const c = byId(run(withSecondH1("Second\n------")), "links");
  assert.equal(c.status, "warn");
});

// ---- S57: a list marker inside a raw HTML block opens no list state ----

const section = (body: string) => "# Site\n\n> Summary.\n\n## Docs\n\n" + body;

test("S57: a list marker line inside a raw HTML block does not make a later indented link paragraph a file list", () => {
  const c = byId(run(section("<div>\n- note\n</div>\n\n  [x](https://example.com/a)\n")), "sections");
  assert.equal(c.status, "warn", c.detail);
  assert.match(c.detail, /no file list/);
});

test("S57 control: the same text without the HTML block warns too", () => {
  assert.equal(byId(run(section("- note\n\n")), "sections").status, "warn");
  assert.equal(byId(run(section("note\n\n  [x](https://example.com/a)\n")), "sections").status, "warn");
});

test("S57 control: a real list item followed by an indented link paragraph still counts", () => {
  assert.equal(byId(run(section("- item\n\n  [x](https://example.com/a)\n")), "sections").status, "pass");
});

test("S57 control: a list item before the HTML block and a link item after it still count", () => {
  assert.equal(byId(run(section("<div>\n- note\n</div>\n\n- [x](https://example.com/a)\n")), "sections").status, "pass");
  assert.equal(byId(run(section("- [x](https://example.com/a)\n\n<div>\n- note\n</div>\n")), "sections").status, "pass");
});

// ---- S76: raw HTML block directly under a paragraph (CommonMark 4.6) ----

const lateTail = "\n\n## Docs\n\n- [A](https://example.com/a): x\n";

test("S76: a raw HTML block directly under a paragraph is masked under CommonMark 4.6, so the late summary warning keeps its line number", () => {
  const summary = (text: string) => byId(run(text), "summary");
  const underParagraph = summary("# Site\n\nIntro text.\n<div>\n## Docs\n</div>\n\n> late summary" + lateTail);
  assert.equal(underParagraph.status, "warn");
  assert.match(underParagraph.detail, /the blockquote at line 8 comes after other text/);
  const afterBlank = summary("# Site\n\n<div>\n## Docs\n</div>\n\n> late summary" + lateTail);
  assert.equal(afterBlank.status, "warn");
  assert.match(afterBlank.detail, /the blockquote at line 7 comes after other text/);
});

// ---- U56: the head limit counts UTF-16 code units ----

test("U56: the head-limit message names UTF-16 code units, and 33,000 emoji (66,000 code units) are over the limit", async () => {
  const emoji = String.fromCodePoint(0x1f600).repeat(33000);
  const home = "<html><head><meta name=\"pad\" content=\"" + emoji + "\"><link rel=\"describedby\" href=\"/llms.txt\"></head><body></body></html>";
  const r = await discovery(() => new Response(home, { status: 200, headers: { "content-type": "text/html" } }));
  const c = byId(r.checks, "v2-describedby");
  assert.equal(c.status, "info");
  assert.match(c.detail, /^no rel="describedby" in the first 65,536 UTF-16 code units of the head, the part that was read, or in the Link header\. Version 2/);
  assert.ok(!/characters of the head/.test(c.detail));
});
