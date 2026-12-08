import { test } from "node:test";
import assert from "node:assert/strict";
import { validateLlmsTxt } from "../src/index.js";

// Regression tests for 0.9.10 (2026-12-08). The search for a late summary, a blockquote after other text before the
// first H2, tested each line for a heading with the fenced-code mask only, so a heading-like line inside a raw HTML
// block ended the search and the warning lost its line number. The search now uses the mask that also holds the
// raw HTML block lines, as the sections check has since 0.8.6. Case B is the regression; A, C and D are the controls
// it was measured against. The status is warn in all of them. The hosted validator carries the same cases in the
// turva-worker repo.

const read = (text: string) => ({ status: 200, contentType: "text/plain; charset=utf-8", text, bytes: Buffer.byteLength(text), truncated: false });
const summary = (text: string) => validateLlmsTxt(read(text)).find((c) => c.id === "summary")!;

const tail = "\n\n## Docs\n\n- [A](https://example.com/a): x\n";
const cases: Array<[string, string]> = [
  ["A a late summary after prose", "# Site\n\nIntro text.\n\n> late summary" + tail],
  ["B an HTML block with a heading-like line, then a late summary", "# Site\n\n<div>\n## Docs\n</div>\n\n> late summary" + tail],
  ["C an HTML block without a heading-like line, then a late summary", "# Site\n\n<div>\ntext\n</div>\n\n> late summary" + tail],
  ["D a fenced block with a heading-like line, then a late summary", "# Site\n\n```\n## Docs\n```\n\n> late summary" + tail],
];

for (const [name, text] of cases) {
  test(`0.9.10: ${name} warns with the line number of the late summary`, () => {
    const c = summary(text);
    assert.equal(c.status, "warn");
    const line = text.split("\n").indexOf("> late summary") + 1;
    assert.match(c.detail, new RegExp("the blockquote at line " + line + " comes after other text"));
  });
}

test("0.9.10 control: a real H2 before the blockquote still ends the search", () => {
  const c = summary("# Site\n\nIntro.\n\n## Docs\n\n> later quote\n\n- [A](https://example.com/a): x\n");
  assert.equal(c.status, "warn");
  assert.equal(c.detail, "recommended by the format (> short summary), not required");
});
