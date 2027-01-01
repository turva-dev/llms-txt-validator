import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fetchLlmsTxt, isValidPublicHost, VERSION } from "../src/index.js";
import type { FetchedLlmsTxt, FetchRedirect } from "../src/index.js";

// Promises of README.md that no other test reads (audit 2026-12-03, L8). Each test takes a number, a name or a list
// from the README text and compares it with what the code does or what the repository files say, so a README that
// drifts from the behaviour fails here instead of staying wrong until a reader finds it. The same idea as
// test/readme-promises.test.ts in markdown-parity-check. A test that only repeated a constant would pass with a wrong
// README, so every test reads the README sentence first. No test here measures time: the fake fetch ignores the signal.

const ROOT = new URL("../../", import.meta.url);
// The README holds the short version and docs/reference.md the full text (2027-01-01), so the two are read together.
const README = readFileSync(new URL("README.md", ROOT), "utf8") + "\n" + readFileSync(new URL("docs/reference.md", ROOT), "utf8");
const SOURCE = readFileSync(new URL("src/index.ts", ROOT), "utf8");
const CI = readFileSync(new URL(".github/workflows/ci.yml", ROOT), "utf8");
const PKG = JSON.parse(readFileSync(new URL("package.json", ROOT), "utf8")) as { files: string[]; engines: { node: string } };

const lineWith = (needle: string): string => {
  const line = README.split("\n").find((l) => l.includes(needle));
  assert.ok(line, "the README has no line with: " + needle);
  return line;
};
const groups = (n: number): string => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const PAGE = "# Title\n\n> Summary.\n\n## Docs\n\n- [A](https://example.com/a): one\n";

type Call = { url: string; headers: Record<string, string> };

// Replaces the global fetch for one call. `answer` gets the request number (from 0) and returns the response.
async function withFetch<T>(answer: (n: number) => Response, fn: (calls: Call[]) => Promise<T>): Promise<T> {
  const orig = globalThis.fetch;
  const calls: Call[] = [];
  globalThis.fetch = (async (url: unknown, init?: { headers?: Record<string, string> }) => {
    calls.push({ url: String(url), headers: { ...(init?.headers ?? {}) } });
    return answer(calls.length - 1);
  }) as typeof fetch;
  try { return await fn(calls); } finally { globalThis.fetch = orig; }
}
const page = (): Response => new Response(PAGE, { status: 200, headers: { "content-type": "text/plain; charset=utf-8" } });
const rejection = async (opts: Record<string, unknown>): Promise<Error> => {
  try { await fetchLlmsTxt("example.com", opts); } catch (e) { return e as Error; }
  throw new Error("fetchLlmsTxt accepted " + JSON.stringify(opts));
};

test("README options table: the defaults are the ones the request uses", async () => {
  assert.ok(lineWith("| `timeoutMs` |").includes("The default is `8000`"));
  assert.match(SOURCE, /opts\.timeoutMs \?\? 8000\b/);
  assert.match(lineWith("| `cap` |"), /The default is `262144`, which is 256 KiB\./);
  assert.equal(262144, 256 * 1024);
  assert.match(SOURCE, /opts\.cap \?\? 262144\b/);
  assert.match(lineWith("- Timeout:"), /eight seconds per document/);
  assert.match(lineWith("- Read limit:"), /256 KiB, which is 262,144 bytes/);

  assert.ok(lineWith("| `userAgent` |").includes("`turva-llms-txt-validator/<version> (+https://turva.dev/llms-txt-validator)`"));
  assert.ok(lineWith("| `accept` |").includes("`text/plain, text/markdown;q=0.9, */*;q=0.1`"));
  assert.match(lineWith("| `path` |"), /The default is `\/llms\.txt`\./);

  await withFetch(() => page(), async (calls) => {
    const r = await fetchLlmsTxt("example.com");
    assert.equal("redirect" in r, false);
    assert.equal(calls.length, 1);
    assert.equal(calls[0]!.url, "https://example.com/llms.txt");
    assert.equal(calls[0]!.headers["user-agent"], "turva-llms-txt-validator/" + VERSION + " (+https://turva.dev/llms-txt-validator)");
    assert.equal(calls[0]!.headers["accept"], "text/plain, text/markdown;q=0.9, */*;q=0.1");
  });
});

test("README options table: the largest accepted values are the ones the code refuses above", async () => {
  assert.ok(lineWith("| `timeoutMs` |").includes("An integer from 1 to " + groups(2147483647) + "."));
  assert.ok(lineWith("| `cap` |").includes("An integer from 1 to " + groups(2097152) + "."));

  const t = await rejection({ timeoutMs: 2147483648 });
  assert.ok(t instanceof RangeError && t.message.includes("1 to 2147483647"), t.message);
  const c = await rejection({ cap: 2097153 });
  assert.ok(c instanceof RangeError && c.message.includes("1 to 2097152"), c.message);
  for (const bad of [{ timeoutMs: 0 }, { timeoutMs: Number.NaN }, { timeoutMs: 1.5 }, { cap: 0 }, { cap: Number.POSITIVE_INFINITY }, { cap: -1 }, { cap: "9" }]) {
    assert.ok((await rejection(bad)) instanceof RangeError, JSON.stringify(bad));
  }
  // The largest accepted values reach the request.
  await withFetch(() => page(), async (calls) => {
    await fetchLlmsTxt("example.com", { timeoutMs: 2147483647, cap: 2097152 });
    assert.equal(calls.length, 1);
  });
});

test("README: the read limit cuts a response at 262144 bytes by default and at cap when given", async () => {
  const big = "a".repeat(262144 + 10);
  await withFetch(() => new Response(big, { status: 200, headers: { "content-type": "text/plain" } }), async () => {
    const r = (await fetchLlmsTxt("example.com")) as FetchedLlmsTxt;
    assert.equal(r.truncated, true);
    assert.equal(r.bytes, 262144);
    const exact = (await fetchLlmsTxt("example.com", { cap: 262144 + 10 })) as FetchedLlmsTxt;
    assert.equal(exact.truncated, false);
    assert.equal(exact.bytes, 262144 + 10);
  });
});

test("README: a redirect chain follows up to four hops and the fifth redirect answer is refused", async () => {
  assert.match(lineWith("- Redirects:"), /up to four hops, over HTTPS, to the same host or its `www`\/apex equivalent/);
  await withFetch(() => new Response(null, { status: 302, headers: { location: "/next" } }), async (calls) => {
    const r = (await fetchLlmsTxt("example.com")) as FetchRedirect;
    assert.equal(r.redirect, true);
    assert.equal(r.reason, "too-many");
    // The first request and four followed hops, then the fifth redirect answer is the one that is refused.
    assert.equal(calls.length, 5);
  });
  // Four hops are followed to the page.
  await withFetch((n) => (n < 4 ? new Response(null, { status: 302, headers: { location: "/n" + n } }) : page()), async (calls) => {
    const r = await fetchLlmsTxt("example.com");
    assert.equal("redirect" in r, false);
    assert.equal(calls.length, 5);
  });
  // Off-site, credentialed, non-default port and plain http targets are refused, not followed.
  for (const loc of ["https://other.example/x", "https://user:pw@example.com/x", "https://example.com:8443/x", "http://example.com/x"]) {
    await withFetch(() => new Response(null, { status: 302, headers: { location: loc } }), async (calls) => {
      const r = (await fetchLlmsTxt("example.com")) as FetchRedirect;
      assert.equal(r.redirect, true, loc);
      assert.equal(calls.length, 1, loc);
    });
  }
});

test("README: the refused host labels are the ones isValidPublicHost refuses, and the source list holds no other", () => {
  const line = lineWith("- Host checks:");
  const sentence = /localhost and the internal-use TLDs ([^]*?) are rejected before a request is sent/.exec(line);
  assert.ok(sentence, "the Host checks line names the refused labels");
  const labels = [...sentence[1]!.matchAll(/`([a-z]+)`/g)].map((m) => m[1]!);
  assert.equal(labels.length, 10, "the README names ten internal-use TLDs after localhost");
  assert.equal(new Set(labels).size, labels.length);
  for (const label of ["localhost", ...labels]) {
    assert.equal(isValidPublicHost("name." + label), false, label + " is refused");
  }
  assert.equal(isValidPublicHost("name.example"), true);
  const list = /\[((?:"[a-z]+", )*"[a-z]+")\]\.includes\(tld\)/.exec(SOURCE);
  assert.ok(list, "the source holds the refused list");
  const source = [...list[1]!.matchAll(/"([a-z]+)"/g)].map((m) => m[1]!).sort();
  assert.deepEqual(source, ["localhost", ...labels].sort());
  assert.equal(isValidPublicHost("192.168.0.1"), false);
  assert.equal(isValidPublicHost("[::1]"), false);
});

test("README: the tarball file list is the files list of package.json", () => {
  const line = lineWith("The tarball ships only");
  const named = [...line.matchAll(/`(dist\/[^`]+)`/g)].map((m) => m[1]!);
  assert.deepEqual(named, PKG.files.filter((f) => f.startsWith("dist/")));
  for (const doc of ["README.md", "LICENSE", "THIRD-PARTY-NOTICES.md"]) assert.ok(PKG.files.includes(doc), doc);
  assert.equal(PKG.files.length, named.length + 3, "files holds nothing the README sentence does not name");
  assert.ok(line.includes("the README, the license, the third-party notices and `package.json`"));
});

test("README: the CI sentence names the Node.js versions and systems of ci.yml", () => {
  const sentence = lineWith("GitHub Actions tests Node.js");
  const nodes = /node: \[([0-9, ]+)\]/.exec(CI);
  assert.ok(nodes, "ci.yml has a node matrix");
  const versions = nodes[1]!.split(",").map((s) => s.trim());
  const win = /- os: windows-latest\s+node: (\d+)/.exec(CI);
  assert.ok(win, "ci.yml has a Windows entry");
  assert.match(CI, /os: \[ubuntu-latest\]/);
  const phrase = "Node.js " + versions.slice(0, -1).join(", ") + " and " + versions[versions.length - 1] + " on Ubuntu and Node.js " + win[1] + " on Windows";
  assert.ok(sentence.includes(phrase), sentence + " lacks: " + phrase);
  assert.equal(PKG.engines.node, ">=22");
  assert.ok(README.includes("Node.js 22 or newer"));
});
