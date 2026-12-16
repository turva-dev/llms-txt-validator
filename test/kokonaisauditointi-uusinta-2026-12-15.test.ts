import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { fetchLlmsTxt, findLinkRelations, maskLocation, maskTypedTarget, validateHost, validateV2Discovery } from "../src/index.js";
import type { FetchedLlmsTxt, LlmsCheck } from "../src/index.js";

// Regression tests for U4, U5 and U6 of the rerun of the outside audit of 2026-12-15 (Tek-1015). U4: the Braille blank
// U+2800 (and the hair space U+200A, U+FFFD and U+00A0) between two slashes of a Location or a Link target hid the user
// information from the mask. U5: the ambiguous branch of maskLocation showed any word before a colon as a scheme.
// U6: the CLI named the prefix of an unknown option that held a colon, an underscore or a question mark before the @.
// Every invisible character is built with String.fromCharCode, so this file stays ASCII.

const PAGE = "# Title\n\n> Summary.\n\n## Docs\n\n- [A](https://example.com/a): one\n";
const CANARY = "CANARYU456";
const cp = (n: number): string => String.fromCharCode(n);
const bytes = (s: string): string => String.fromCharCode(...Buffer.from(s, "utf8"));
const byId = (checks: LlmsCheck[], id: string): LlmsCheck | undefined => checks.find((c) => c.id === id);
const cli = fileURLToPath(new URL("../bin/cli.js", import.meta.url));

async function withRedirects<T>(locations: string[], fn: () => Promise<T>): Promise<T> {
  const orig = globalThis.fetch;
  const queue = [...locations];
  globalThis.fetch = (async () => {
    const loc = queue.shift();
    if (loc !== undefined) return new Response(null, { status: 302, headers: { location: loc } });
    return new Response(PAGE, { status: 200, headers: { "content-type": "text/plain; charset=utf-8" } });
  }) as typeof fetch;
  try { return await fn(); } finally { globalThis.fetch = orig; }
}

const GAP_CHARS: Array<[string, number]> = [["U+2800", 0x2800], ["U+200A", 0x200a], ["U+FFFD", 0xfffd], ["U+00A0", 0xa0], ["U+3000", 0x3000], ["U+200B", 0x200b]];

test("U4: a Braille blank, a hair space, U+FFFD or a no-break space between the slashes of a followed Location hides nothing", async () => {
  for (const [name, c] of GAP_CHARS) {
    const loc = "/" + bytes(cp(c)) + "/user:" + CANARY + "@example.com/x";
    const r = await withRedirects([loc], () => validateHost("example.com"));
    const detail = byId(r.checks, "http-status")!.detail;
    assert.equal(detail, "HTTP 200, followed a redirect from https://example.com/llms.txt to https://example.com/***", name + " -> " + detail);
    assert.ok(!detail.includes(CANARY), name);
    const f = await withRedirects([loc], () => fetchLlmsTxt("example.com")) as FetchedLlmsTxt;
    assert.equal(f.shownFinalUrl, "https://example.com/***", name);
  }
});

test("U4: the same characters between the slashes of a Link header target are not shown", () => {
  for (const [name, c] of GAP_CHARS) {
    for (const rel of ['rel="describedby"', 'rel="alternate"; type="text/markdown"']) {
      for (const wire of [(s: string) => s, bytes]) {
        const found = findLinkRelations("", wire("</" + cp(c) + "/user:" + CANARY + "@example.com/llms.txt>; " + rel), false, ["https://example.com/"]);
        const out = JSON.stringify(validateV2Discovery(found));
        assert.ok(!out.includes(CANARY), name + " " + rel + " " + out);
      }
    }
  }
});

test("U4: U+2800 is removed from a typed target before it is masked, and an address with a plain path is unchanged", () => {
  assert.ok(!maskTypedTarget(cp(0x2800) + "//user:" + CANARY + "@example.com/x").includes(CANARY));
  assert.ok(!maskTypedTarget("/" + cp(0x2800) + "/user:" + CANARY + "@example.com/x").includes(CANARY));
  assert.equal(maskTypedTarget("https://example.com/llms.txt"), "https://example.com/llms.txt");
});

test("U4 controls: a gap character inside a name, and an ordinary redirect, show as before", async () => {
  const r = await withRedirects(["/docs" + bytes(cp(0x200a)) + "/llms.txt"], () => validateHost("example.com"));
  assert.match(byId(r.checks, "http-status")!.detail, /^HTTP 200, followed a redirect from https:\/\/example\.com\/llms\.txt to https:\/\/example\.com\/docs/);
  const p = await withRedirects(["/docs/llms.txt"], () => validateHost("example.com"));
  assert.equal(byId(p.checks, "http-status")!.detail, "HTTP 200, followed a redirect from https://example.com/llms.txt to https://example.com/docs/llms.txt");
});

test("U5: an ambiguous target shows its scheme only when the scheme is a well-known one", () => {
  const base = "https://example.com/llms.txt";
  for (const t of ["user_x:/pw@h", "1x:/pw@h", "CANARY:/pw@h", "CANARY:\\pw@h", "my_app:/user:pw@h", "user:\\pw@h"]) {
    assert.equal(maskLocation(t, base), "//***", t);
  }
  // Controls: the known schemes keep their answer, the one-slash form of the scheme included.
  assert.equal(maskLocation("https:/u:p@h", base), "https://***");
  assert.equal(maskLocation("HTTP:/u:p@h", base), "HTTP://***");
  assert.equal(maskLocation("ftp:\\u:p@h", base), "ftp://***");
  assert.equal(maskTypedTarget("user_x:/pw@h"), "//***");
  assert.equal(maskTypedTarget("https:/u:p@h"), "https://***");
});

test("U5: a refused redirect to a word-and-colon target does not name the word", async () => {
  const r = await withRedirects(["CANARYU:\\pw@example.com"], () => validateHost("example.com"));
  const out = JSON.stringify(r);
  assert.ok(!out.includes("CANARYU"), out);
});

test("U6: an unknown option with a colon, an underscore, a question mark or any other non-name character is not named", () => {
  for (const arg of ["-sk-" + CANARY + ":pw@example.com", "-sk-" + CANARY + "_USER@example.com", "-sk-" + CANARY + "?tok=1", "-sk-" + CANARY + "#x", "-sk-" + CANARY + "/x", "-sk-" + CANARY + "=x", "-" + "a".repeat(41)]) {
    const r = spawnSync(process.execPath, [cli, arg, "--json"], { encoding: "utf8" });
    assert.equal(r.status, 2, arg);
    assert.equal(JSON.parse(r.stdout).error, "unknown option (the argument is not shown)", arg);
    assert.ok(!(r.stdout + r.stderr).includes(CANARY), arg);
  }
});

test("U6 controls: a typo of a real option is still named", () => {
  for (const arg of ["--jsn", "--jsonx", "-x", "--" + "a".repeat(38)]) {
    const r = spawnSync(process.execPath, [cli, arg, "--json"], { encoding: "utf8" });
    assert.equal(r.status, 2, arg);
    assert.equal(JSON.parse(r.stdout).error, "unknown option " + JSON.stringify(arg), arg);
  }
});
