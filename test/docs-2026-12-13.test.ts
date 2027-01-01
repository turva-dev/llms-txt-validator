import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validateHost, validateLlmsTxt } from "../src/index.js";

// Two documentation sentences that the code decides, read from the files and compared with what the code does.
// Each test reads the sentence first, so a document that drifts from the behaviour fails here. The fake fetch is put
// back in a finally block and no test holds a time limit.

const ROOT = new URL("../../", import.meta.url);
// The README holds the short version and docs/reference.md the full text (2027-01-01), so the two are read together.
const README = readFileSync(new URL("README.md", ROOT), "utf8") + "\n" + readFileSync(new URL("docs/reference.md", ROOT), "utf8");
const PARSING = readFileSync(new URL("docs/parsing.md", ROOT), "utf8");
const MASKING = readFileSync(new URL("docs/output-masking.md", ROOT), "utf8");

const lineWith = (text: string, needle: string): string => {
  const line = text.split("\n").find((l) => l.includes(needle));
  assert.ok(line, "no line with: " + needle);
  return line;
};

const GOOD = "# Title\n\n> Summary.\n\n## Docs\n\n- [A](https://example.com/a): one\n";

// Runs validateHost for one typed address with a fake fetch that answers every request with a valid file.
async function checkIds(typed: string): Promise<string[]> {
  const orig = globalThis.fetch;
  globalThis.fetch = (async () => new Response(GOOD, { status: 200, headers: { "content-type": "text/plain; charset=utf-8" } })) as typeof fetch;
  try {
    const r = await validateHost(typed);
    return r.checks.map((c) => c.id);
  } finally { globalThis.fetch = orig; }
}

test("input-path: the README and the output masking page say it is added only for a path other than / or /llms.txt, and the code does", async () => {
  assert.match(lineWith(README, "adds the check `input-path`"), /A path other than `\/` or `\/llms\.txt` given with the domain adds the check `input-path` first/);
  assert.match(lineWith(MASKING, "The `input-path` check"), /path other than `\/` or `\/llms\.txt`/);

  for (const typed of ["example.com", "https://example.com/", "https://example.com/llms.txt"]) {
    assert.equal((await checkIds(typed)).includes("input-path"), false, typed);
  }
  assert.equal((await checkIds("https://example.com/docs"))[0], "input-path");
});

// The sections detail of one file. An exception reading shows a section; the CommonMark reading does not.
function sectionsDetail(body: string): string {
  const text = "# T\n\n> s\n\n" + body;
  const c = validateLlmsTxt({ status: 200, contentType: "text/plain", text, bytes: Buffer.byteLength(text), truncated: false }).find((x) => x.id === "sections");
  assert.ok(c);
  return c.detail;
}

test("list-item exceptions: the README and docs/parsing.md say two, and the code has exactly these two", () => {
  const readme = lineWith(README, "A heading inside a block quote");
  assert.match(readme, /with two exceptions/);
  assert.match(readme, /empty list marker/);
  assert.match(readme, /numbered item whose number is not 1/);
  assert.doesNotMatch(readme, /one exception/);
  const parsing = lineWith(PARSING, "empty list marker");
  assert.match(parsing, /with two exceptions/);
  assert.match(parsing, /numbered item whose number is not 1/);
  assert.doesNotMatch(parsing, /one exception/);

  // The two exceptions: after an indented code block a heading under the item is a section (0.9.11 reading).
  assert.doesNotMatch(sectionsDetail("    code\n\n-\n  ## Empty item H2\n"), /no H2 sections found/);
  assert.doesNotMatch(sectionsDetail("    code\n2. Numbered\n   ## ATX H2\n"), /no H2 sections found/);
  // Not exceptions: a bullet with text, or a numbered item that starts at 1, keeps the heading inside the item.
  assert.match(sectionsDetail("    code\n- item\n  ## H2 in item\n"), /no H2 sections found/);
  assert.match(sectionsDetail("    code\n1. Numbered\n   ## ATX H2\n"), /no H2 sections found/);
});

test("no-html: the parsing page says that a Unicode number makes an attribute name, and a fraction and a Roman numeral do", () => {
  assert.match(lineWith(PARSING, "An attribute name is any run"), /that holds a Unicode letter, a Unicode number or the character `_`/);
  const status = (tag: string) => { const text = GOOD + "\nSee " + tag + " here.\n"; return validateLlmsTxt({ status: 200, contentType: "text/plain", text, bytes: Buffer.byteLength(text), truncated: false }).find((c) => c.id === "no-html")?.status; };
  for (const name of ["7", "\u00bd", "\u2167", "_", "\u00e4"]) assert.equal(status("<span " + name + ">"), "warn", name);
  for (const name of ["\u203f", "\u0301"]) assert.equal(status("<span " + name + ">"), "pass", "a character that is none of the three");
});
