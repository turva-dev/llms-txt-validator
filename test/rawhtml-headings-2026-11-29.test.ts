import { test } from "node:test";
import assert from "node:assert/strict";
import { validateLlmsTxt } from "../src/index.js";

// Regression tests for 0.8.6 (2026-11-29). The sections check tested each line for a heading with the
// fenced-code mask only, so "# Inside" or "### Inside" on a line inside a raw HTML block raised the
// warning "The heading at line N is out of place", although the README says such a line is no heading
// for the checks. The sections check now uses the mask that also holds the raw HTML block lines. The
// hosted validator carries the same cases in the turva-worker repo.

const read = (text: string) => ({ status: 200, contentType: "text/plain; charset=utf-8", text, bytes: Buffer.byteLength(text), truncated: false });
const sections = (text: string) => validateLlmsTxt(read(text)).find((c) => c.id === "sections")!;
const wrap = (middle: string) => "# Site\n\n> summary\n\n" + middle + "\n\n## Docs\n\n- [A](https://example.com/a): x\n";

test("0.8.6: a H1-looking line inside a raw HTML block is no misplaced heading", () => {
  const s = sections(wrap("<div>\n# Inside\n</div>"));
  assert.equal(s.status, "pass", s.detail);
});

test("0.8.6: a H3-looking line inside a raw HTML block is no misplaced heading", () => {
  const s = sections(wrap("<div>\n### Inside\n</div>"));
  assert.equal(s.status, "pass", s.detail);
});

test("0.8.6: a H1-looking line inside a processing instruction block is no misplaced heading", () => {
  const s = sections(wrap("<?x\n# Inside\n?>"));
  assert.equal(s.status, "pass", s.detail);
});

test("0.8.6: control, an H1 outside a raw HTML block still warns and an H3 passes", () => {
  const h1 = sections(wrap("# Inside"));
  assert.equal(h1.status, "warn");
  assert.match(h1.detail, /The heading at line 5 is out of place/);
  // Since 0.9.0 (llms.txt v2.1) an H3 in the top section is allowed, so the same line outside a block passes.
  const h3 = sections(wrap("### Inside"));
  assert.equal(h3.status, "pass", h3.detail);
});

test("0.8.6: a heading line inside a fenced block stays no heading", () => {
  const s = sections(wrap("```\n# Inside\n### Deeper\n```"));
  assert.equal(s.status, "pass", s.detail);
});
