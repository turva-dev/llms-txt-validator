import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validateLlmsTxt } from "../src/index.js";

// One pin from the ChatGPT deep read of the evening of 2026-12-13. The README and docs/parsing.md described the two
// kinds of list line that warn under an H2 and named no exception, while the code has skipped a task box since 0.5.0,
// after a list marker and after an en dash, an em dash or a bullet alike. The first test reads the two documents and
// fails on the text of 0.10.10. The second pins the behaviour the sentence describes, which did not change.

// The compiled test runs from dist/test/, so the repo root is two levels up.
const ROOT = new URL("../../", import.meta.url);
// The README holds the short version and docs/reference.md the full text (2027-01-01), so the two are read together.
const README = readFileSync(new URL("README.md", ROOT), "utf8") + "\n" + readFileSync(new URL("docs/reference.md", ROOT), "utf8");
const PARSING = readFileSync(new URL("docs/parsing.md", ROOT), "utf8");
const lineWith = (doc: string, needle: string): string => {
  const hit = doc.split("\n").filter((l) => l.includes(needle));
  assert.equal(hit.length, 1, "exactly one line holds: " + needle);
  return hit[0] as string;
};

const EN = String.fromCharCode(0x2013);
const EM = String.fromCharCode(0x2014);
const BULLET = String.fromCharCode(0x2022);
const base = "# Example\n\n> Summary.\n\n## Docs\n\n- [Guide](https://example.com/guide)\n";
const good = (text: string) => ({ status: 200, contentType: "text/plain; charset=utf-8", text, bytes: Buffer.byteLength(text), truncated: false });
const links = (text: string) => validateLlmsTxt(good(text)).find((c) => c.id === "links")!;

test("task box: the README and docs/parsing.md name the exception to the two list-line warnings", () => {
  const box = "`[ ]`, `[x]` or `[X]`, then a space, a tab or the end of the line";
  assert.ok(lineWith(README, "instead of a list marker").includes("instead of a list marker. A task box gets neither list-line warning: " + box + " |"), "README, row 6");
  assert.ok(lineWith(PARSING, "The second kind opens with").includes("whether or not its link parses. A task box is neither kind: " + box + ", as in `- [x] done`."), "docs/parsing.md");
});

test("task box: no warning after a list marker or a look-alike marker, and a warning when the box is no task box", () => {
  for (const line of ["- [x] done", "- [ ] open", BULLET + " [x] done", EN + " [ ] open", EM + " [X] done", BULLET + " [x]\tdone", BULLET + " [x]"]) {
    const c = links(base + line + "\n");
    assert.equal(c.status, "pass", JSON.stringify(line));
    assert.equal(c.detail, "1 link, all absolute URLs", JSON.stringify(line));
  }
  assert.equal(links(base + BULLET + " [Guide](https://example.com/a)\n").status, "warn", "a look-alike marker before a link");
  assert.equal(links(base + BULLET + " [x]done\n").status, "warn", "a box followed by a letter");
});
