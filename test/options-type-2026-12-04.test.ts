import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fetchLlmsTxt, validateHost, VERSION } from "../src/index.js";

// J7 v203 and v204 (2026-12-04, Tek-951): the README promised that a call rejects before any request when an option
// is outside its accepted values, and named a string for userAgent and accept, but a number or an object reached
// fetch and was sent. These tests hold the refusal and the README sentence that promises it. The fake fetch counts
// requests, so "0 requests" is measured and not assumed.

const ROOT = new URL("../../", import.meta.url);
// The README holds the short version and docs/reference.md the full text (2027-01-01), so the two are read together.
const README = readFileSync(new URL("README.md", ROOT), "utf8") + "\n" + readFileSync(new URL("docs/reference.md", ROOT), "utf8");
const PAGE = "# Title\n\n> Summary.\n\n## Docs\n\n- [A](https://example.com/a): one\n";
const UA = "turva-llms-txt-validator/" + VERSION + " (+https://turva.dev/llms-txt-validator)";

type Call = { url: string; headers: Record<string, unknown> };

async function withFetch<T>(fn: (calls: Call[]) => Promise<T>): Promise<T> {
  const orig = globalThis.fetch;
  const calls: Call[] = [];
  globalThis.fetch = (async (url: unknown, init?: { headers?: Record<string, unknown> }) => {
    calls.push({ url: String(url), headers: { ...(init?.headers ?? {}) } });
    return new Response(PAGE, { status: 200, headers: { "content-type": "text/plain; charset=utf-8" } });
  }) as typeof fetch;
  try { return await fn(calls); } finally { globalThis.fetch = orig; }
}

const typeError = (name: string) => (e: unknown): boolean => e instanceof TypeError && e.message.startsWith("opts." + name + " must be a string");

test("fetchLlmsTxt refuses a userAgent or accept that is not a string, before any request", async () => {
  const cases: Array<[string, unknown]> = [["userAgent", 42], ["userAgent", {}], ["userAgent", true], ["accept", 42], ["accept", {}], ["accept", ["text/plain"]]];
  for (const [name, value] of cases) {
    await withFetch(async (calls) => {
      await assert.rejects(fetchLlmsTxt("example.com", { [name]: value } as never), typeError(name), name + " " + JSON.stringify(value));
      assert.equal(calls.length, 0, name + " " + JSON.stringify(value) + " made a request");
    });
  }
});

test("validateHost refuses a userAgent that is not a string, before any request, and still ignores accept", async () => {
  for (const value of [42, {}]) {
    await withFetch(async (calls) => {
      await assert.rejects(validateHost("example.com", { userAgent: value } as never), typeError("userAgent"), JSON.stringify(value));
      assert.equal(calls.length, 0, JSON.stringify(value) + " made a request");
    });
  }
  // validateHost pins accept for both of its reads (README), so a wrong accept type is not read and not refused.
  await withFetch(async (calls) => {
    await validateHost("example.com", { accept: 42 } as never);
    assert.equal(calls.length, 2);
    assert.equal(calls[0]!.headers["accept"], "text/plain, text/markdown;q=0.9, */*;q=0.1");
    assert.equal(calls[1]!.headers["accept"], "text/html, */*;q=0.1");
  });
});

test("undefined and null mean the default for userAgent and accept, and a string is sent as given", async () => {
  for (const value of [undefined, null]) {
    await withFetch(async (calls) => {
      await fetchLlmsTxt("example.com", { userAgent: value, accept: value } as never);
      assert.equal(calls.length, 1);
      assert.equal(calls[0]!.headers["user-agent"], UA);
      assert.equal(calls[0]!.headers["accept"], "text/plain, text/markdown;q=0.9, */*;q=0.1");
    });
  }
  await withFetch(async (calls) => {
    await fetchLlmsTxt("example.com", { userAgent: "my-agent/1", accept: "text/plain" });
    assert.equal(calls[0]!.headers["user-agent"], "my-agent/1");
    assert.equal(calls[0]!.headers["accept"], "text/plain");
  });
});

test("the README names the refusal and the null default for userAgent and accept", () => {
  const line = (needle: string): string => {
    const found = README.split("\n").find((l) => l.includes(needle));
    assert.ok(found, "the README has no line with: " + needle);
    return found;
  };
  assert.match(line("| `userAgent` |"), /Any other type except `undefined` and `null` is refused with a `TypeError`\./);
  assert.match(line("| `accept` |"), /Any other type except `undefined` and `null` is refused with a `TypeError`\./);
  const rule = line("A call rejects before any request is sent");
  assert.match(rule, /`undefined` and `null` mean the default for `timeoutMs`, `cap`, `userAgent`, `accept` and `path`\./);
  assert.match(rule, /`userAgent` and `accept` reject with a `TypeError` when the value is not a string/);
});
