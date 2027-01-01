import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fetchLlmsTxt, validateLlmsTxt } from "../src/index.js";

// Two pins from the ChatGPT deep read of 2026-12-13. The first reads the README sentence about the two list
// exceptions and compares it with what the package does at three and at four columns of indentation. The second
// pins the documented size notice, which is fixed whatever `cap` is. The fake fetch is put back in a finally block
// and no test holds a time limit.

const ROOT = new URL("../../", import.meta.url);
// The README holds the short version and docs/reference.md the full text (2027-01-01), so the two are read together.
const README = readFileSync(new URL("README.md", ROOT), "utf8") + "\n" + readFileSync(new URL("docs/reference.md", ROOT), "utf8");
const PARSING = readFileSync(new URL("docs/parsing.md", ROOT), "utf8");

const lineWith = (text: string, needle: string): string => {
  const line = text.split("\n").find((l) => l.includes(needle));
  assert.ok(line, "no line with: " + needle);
  return line;
};

function sectionsDetail(body: string): string {
  const text = "# T\n\n> s\n\n" + body;
  const c = validateLlmsTxt({ status: 200, contentType: "text/plain", text, bytes: Buffer.byteLength(text), truncated: false }).find((x) => x.id === "sections");
  assert.ok(c);
  return c.detail;
}

test("list exceptions: the README and docs/parsing.md say a ## line indented up to three columns is a section, and the code counts three columns but not four", () => {
  assert.match(lineWith(README, "A heading inside a block quote"), /so a `##` line indented up to three columns under either is a section\./);
  assert.match(lineWith(PARSING, "empty list marker"), /so a `##` line indented up to three columns under either is an H2 and counts as a section\./);

  // After an indented code block, a numbered item whose number is not 1 and an empty list marker open no list item.
  const lead = "    code\n";
  for (const [item, label] of [["2. Numbered\n", "2."], ["10. Numbered\n", "10."], ["-\n", "empty marker"]] as const) {
    const open = (n: number) => sectionsDetail(lead + (item === "-\n" ? "\n" : "") + item + " ".repeat(n) + "## H2\n");
    for (const n of [0, 1, 2, 3]) assert.doesNotMatch(open(n), /no H2 sections found/, label + " at " + n + " columns");
    assert.match(open(4), /no H2 sections found/, label + " at 4 columns");
  }
});

test("size notice: the text is the fixed 'over 256 KiB, read truncated' whatever cap is, as the README limits section says", async () => {
  assert.match(lineWith(README, "Read limit: 256 KiB"), /A file cut there gets the size note "over 256 KiB, read truncated", whatever `cap` is/);

  const body = "# Ex\n\n> s\n\n## A\n- [x](https://example.com/x): d\n" + "x".repeat(5000);
  const orig = globalThis.fetch;
  globalThis.fetch = (async () => new Response(body, { status: 200, headers: { "content-type": "text/plain" } })) as typeof fetch;
  try {
    const f = await fetchLlmsTxt("example.com", { cap: 1000 });
    assert.ok("truncated" in f && f.truncated === true);
    assert.equal((f as { bytes: number }).bytes, 1000);
    const size = validateLlmsTxt(f as Parameters<typeof validateLlmsTxt>[0]).find((c) => c.id === "size");
    assert.ok(size);
    assert.equal(size.status, "warn");
    assert.equal(size.detail, "over 256 KiB, read truncated");
  } finally { globalThis.fetch = orig; }
});
