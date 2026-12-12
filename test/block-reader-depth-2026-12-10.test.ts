import { test } from "node:test";
import assert from "node:assert/strict";
import { validateLlmsTxt } from "../src/index.js";
import { assertLinear } from "./growth.js";

// 0.10.3: the block reader measured the remaining indent of a line again for every open container, so a line under N
// nested list items cost about N squared steps; 256 KB of nested items took about 7 s per pass in 0.10.2, and a raw
// HTML line made the validator run the reader twice. The indent is now measured once before the container loop, not once per open container, and reduced as each list
// item takes its columns. A line is still measured a few times (after a ">" and after the loop), but not in proportion to the depth. The three shapes below are the ones a security audit of the hosted validator measured
// (2026-12-10): spaces under the items, tabs under the items, and a line one column short that closes the deepest item
// before a thematic break closes the rest. Time is held as a growth ratio and never as a limit in milliseconds, because
// a fixed limit failed on the slower CI runners and stopped the 0.9.4 release.

const T = "\t";

const shapes: Record<string, (n: number) => string> = {
  "spaces under N items, then a raw HTML line": (n) => ["- ".repeat(n) + "a", " ".repeat(2 * n) + "a", "<div>"].join("\n"),
  "tabs under N items": (n) => ["- ".repeat(n) + "a", T.repeat(n / 2) + "a", "<div>"].join("\n"),
  "one column short, then a thematic break that closes every item": (n) => ["- ".repeat(n) + "a", " ".repeat(2 * n - 1) + "- b", "***", "<div>"].join("\n"),
};
const work = (text: string): unknown =>
  validateLlmsTxt({ status: 200, contentType: "text/plain", text, bytes: Buffer.byteLength(text), truncated: false });

for (const [name, build] of Object.entries(shapes)) {
  test(`0.10.3: ${name} stays linear from 8 000 to 64 000 items`, async () => {
    const large = build(64000);
    assert.ok(Buffer.byteLength(large) <= 262144, "the input is no larger than the hosted validator accepts");
    await assertLinear(name, work, build(8000), large);
  });
}

// A link under nested items, with a partial tab and a tab after ">", is still read as before.
test("0.10.3: links under tab-indented and quoted list items still count (control)", () => {
  const text = "# T\n\n> s\n\n## Docs\n\n- " + T + "[A](https://example.org/a)\n  " + T + "[B](https://example.org/b)\n>" + T + "- [C](https://example.org/c)\n";
  const r = validateLlmsTxt({ status: 200, contentType: "text/plain", text, bytes: Buffer.byteLength(text), truncated: false });
  const links = r.find((c) => c.id === "links");
  assert.ok(links, "the links check ran");
  assert.match(links.detail, /^3 links\b/);
});
