import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { validateLlmsTxt } from "../src/index.js";
import { assertLinear } from "./growth.js";

// Regression tests for 0.10.24 (2027-01-02). Raw inline HTML and autolinks are read before the link brackets also while
// the code spans are found, and the CLI output breaks the two sequences that CI runners read as commands.

const head = "# T\n\n> s\n\n## Docs\n\n";
const links = (body: string) => {
  const text = head + body;
  const r = validateLlmsTxt({ status: 200, contentType: "text/plain", text, bytes: Buffer.byteLength(text), truncated: false });
  return r.find((c) => c.id === "links")!;
};
const count = (body: string): number => {
  const d = links(body).detail;
  if (d.startsWith("no markdown links")) return 0;
  const m = /^(\d+) links?\b/.exec(d);
  assert.ok(m, d);
  return Number(m[1]);
};

test("a bracket inside an autolink or a tag does not open a link target that hides a code span", () => {
  for (const lead of ["<ab:[y](>", "<a t=\"[y](\">", "<!--[y](-->", "<?[y](?>", "<!A [y](>", "<![CDATA[y](]]>"]) {
    const r = links("- " + lead + "`[a](https://e.example/)`)\n- [b](https://example.com/b.md)\n");
    assert.match(r.detail, /^1 link\b/, lead);
  }
  assert.equal(count("- <ab:[y](>`[a](https://e.example/)`)\n"), 0);
});

test("a backtick inside an autolink or a tag opens no code span before a link", () => {
  assert.equal(count("- <ab:`> [a](https://example.com/a.md) `x`\n"), 1);
  assert.equal(count("- <a t=\"`\"> [a](https://example.com/a.md) `x`\n"), 1);
});

test("a < in a code span or after a backslash opens nothing (control)", () => {
  assert.equal(count("- `<ab:` [a](https://example.com/a.md) `>`\n"), 1);
  assert.equal(count("- \\<ab:[y](>`[a](https://e.example/)`)\n"), 1);
  assert.equal(count("- [y](<ab:x> \"`\") [a](https://example.com/a.md) `x`\n"), 2);
});

test("many < before a code span stay linear", async () => {
  const text = (unit: string, n: number) => head + unit.repeat(Math.ceil(n / unit.length)) + " `x` [a](b)\n";
  const work = (t: string) => validateLlmsTxt({ status: 200, contentType: "text/plain", text: t, bytes: t.length, truncated: false });
  for (const unit of ["<", "<a ", "<!-- ", "<? ", "[x](<"]) {
    await assertLinear(JSON.stringify(unit), work, text(unit, 32768), text(unit, 131072));
  }
});

const cli = fileURLToPath(new URL("../bin/cli.js", import.meta.url));
const azure = "##vso[task.setvariable variable=x]y";
const actions = "##[error]z";
const file = "# " + azure + "\n\n> " + actions + " and ###[group]\n\n## Docs\n\n- [a](https://example.com/a.md)\n";
const preload = "data:text/javascript," + encodeURIComponent(
  "globalThis.fetch = async () => new Response(" + JSON.stringify(file) + ", { headers: { \"content-type\": \"text/plain; x=" + actions + "\" } });"
);
const run = (args: string[]) => spawnSync(process.execPath, ["--import", preload, cli, ...args], { encoding: "utf8" });
const commands = /##(?:vso)?\[/;

test("the text output breaks the runner command sequences quoted from the site", () => {
  const r = run(["turva.dev"]);
  assert.doesNotMatch(r.stdout + r.stderr, commands);
  assert.match(r.stdout, /# #vso\[task\.setvariable variable=x\]y/);
  assert.match(r.stdout, /# #\[error\]z/);
});

test("the JSON output breaks the sequences in its text and keeps the parsed values", () => {
  const r = run(["turva.dev", "--json"]);
  assert.doesNotMatch(r.stdout + r.stderr, commands);
  const parsed = JSON.stringify(JSON.parse(r.stdout));
  assert.ok(parsed.includes(azure), parsed);
  assert.ok(parsed.includes(actions), parsed);
});

test("an error report breaks the sequences in the error message and the code", () => {
  const failing = "data:text/javascript," + encodeURIComponent(
    "globalThis.fetch = async () => { throw Object.assign(new Error(" + JSON.stringify(actions) + "), { code: " + JSON.stringify(azure) + " }); };"
  );
  for (const extra of [[], ["--json"]]) {
    const r = spawnSync(process.execPath, ["--import", failing, cli, "turva.dev", ...extra], { encoding: "utf8" });
    assert.equal(r.status, 2);
    assert.doesNotMatch(r.stdout + r.stderr, commands);
    if (extra.length) assert.deepEqual([JSON.parse(r.stdout).error, JSON.parse(r.stdout).code], [actions, azure]);
    else assert.match(r.stderr, /# #\[error\]z/);
  }
});
