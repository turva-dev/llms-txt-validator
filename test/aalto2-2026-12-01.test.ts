import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { validateHost, validateLlmsTxt, findLinkRelations, isValidPublicHost } from "../src/index.js";
import type { LlmsCheck } from "../src/index.js";

// Regression tests for 0.9.2 (2026-12-01), wave 2 of the Antigravity review fixes (Tek-941). K11 (the --json error report
// target), K12 (the echo boundary), K13 (Location bytes read as UTF-8), K14 to K18 (parser and check repairs), K20 (the
// library error text), K45 (a failing reader.cancel) and the P3 check of the host guard. K13 to K18 change the passing set
// by decision (Tek-941 P8). The hosted validator carries the same cases in test/validator-aalto2-2026-12-01.test.ts of
// the turva-worker repo. Characters outside printable ASCII are built with String.fromCharCode, so this file stays ASCII.

const head = "# T\n\n> s\n\n## Docs\n\n";
const body = (b: string) => head + b;
const checks = (text: string): LlmsCheck[] => validateLlmsTxt({ status: 200, contentType: "text/plain", text, bytes: Buffer.byteLength(text), truncated: false });
const check = (cs: LlmsCheck[], id: string): LlmsCheck => cs.find((c) => c.id === id)!;
const cli = fileURLToPath(new URL("../bin/cli.js", import.meta.url));

async function message(input: string): Promise<string> {
  try { await validateHost(input); return "(no error)"; } catch (e) { return String((e as Error).message); }
}

// K11
test("K11: the --json error report of a relative-path look-alike shows no user information", () => {
  for (const arg of ["/u:TestPass123@example.com", "/user:TestPass123@host.example/x"]) {
    const r = spawnSync(process.execPath, [cli, "--json", arg], { encoding: "utf8" });
    assert.equal(r.status, 2, arg);
    assert.ok(!(r.stdout + r.stderr).includes("TestPass123"), arg + " " + r.stdout);
    assert.equal(JSON.parse(r.stdout).target, "/***", arg);
  }
});
test("K11: an address with masked user information keeps its masked form in the --json error report", () => {
  const r = spawnSync(process.execPath, [cli, "--json", "//user:TestPass123@host.example"], { encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.ok(!(r.stdout + r.stderr).includes("TestPass123"));
  assert.equal(JSON.parse(r.stdout).target, "//***@host.example");
});

// K12
test("K12: a prefix match after the last @ is not named in the error", async () => {
  for (const [typed, leak] of [["//admin?@admin.example.com", "admin"], ["https://myuser:?@myuser.example.com", "myuser"], ["https://secret:?@secret.example.com", "secret"]] as const) {
    const m = await message(typed);
    assert.ok(!m.includes(leak), typed + " -> " + m);
  }
});
test("K12: the host after the last @ is still named when it is the whole host", async () => {
  assert.equal(await message("https://localhost/?@localhost"), "not a public domain name: localhost");
  assert.equal(await message("https://localhost?@localhost:80"), "not a public domain name: localhost");
});

// K13
const rawUtf8 = (s: string) => Buffer.from(s, "utf8").toString("latin1");
const eAcute = String.fromCharCode(0xe9);
async function withStub<T>(handler: (u: URL) => Response | undefined, fn: (requested: string[]) => Promise<T>): Promise<T> {
  const orig = globalThis.fetch;
  const requested: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const u = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url);
    requested.push(u.href);
    const r = handler(u);
    if (r) return r;
    if (u.pathname === "/") return new Response("<!doctype html><html><head></head><body></body></html>", { status: 200, headers: { "content-type": "text/html" } });
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
  try { return await fn(requested); } finally { globalThis.fetch = orig; }
}
const page = () => new Response(body("- [A](https://example.com/a.md)\n"), { status: 200, headers: { "content-type": "text/plain" } });
test("K13: a raw UTF-8 Location is requested percent-encoded once and the final address is shown", async () => {
  await withStub((u) => u.pathname === "/llms.txt" ? new Response(null, { status: 302, headers: { location: rawUtf8("/caf" + eAcute + "/llms.txt") } }) : u.pathname === "/caf%C3%A9/llms.txt" ? page() : undefined, async (requested) => {
    const r = await validateHost("example.com");
    assert.ok(requested.includes("https://example.com/caf%C3%A9/llms.txt"), JSON.stringify(requested));
    assert.ok(!requested.some((u) => u.includes("%C3%83")), JSON.stringify(requested));
    assert.match(check(r.checks, "http-status").detail, /caf%C3%A9/);
  });
});
test("K13: an ASCII percent-encoded Location is unchanged", async () => {
  await withStub((u) => u.pathname === "/llms.txt" ? new Response(null, { status: 302, headers: { location: "/caf%C3%A9/llms.txt" } }) : u.pathname === "/caf%C3%A9/llms.txt" ? page() : undefined, async (requested) => {
    const r = await validateHost("example.com");
    assert.ok(requested.includes("https://example.com/caf%C3%A9/llms.txt"), JSON.stringify(requested));
    assert.match(check(r.checks, "http-status").detail, /caf%C3%A9/);
  });
});
test("K13: a Location with an invalid UTF-8 byte is resolved as it arrived", async () => {
  await withStub((u) => u.pathname === "/llms.txt" ? new Response(null, { status: 302, headers: { location: "/a" + String.fromCharCode(0xff) + "b/llms.txt" } }) : undefined, async (requested) => {
    await validateHost("example.com");
    assert.ok(requested.some((u) => u.startsWith("https://example.com/a%C3%BFb/")), JSON.stringify(requested));
  });
});

// K14
test("K14: a closing bracket in an image title keeps the outer link", () => {
  const l = check(checks(body('- [Guide ![icon](https://example.com/i.png "fig ]1")](https://example.com/guide)\n')), "links");
  assert.equal(l.status, "pass", l.detail);
  assert.equal(l.detail, "1 link, all absolute URLs");
});
test("K14: an opening bracket in an image URL query keeps the outer link", () => {
  const l = check(checks(body("- [Guide ![icon](https://example.com/i.png?x=[1)](https://example.com/guide)\n")), "links");
  assert.equal(l.status, "pass", l.detail);
});
test("K14: control without a bracket still passes", () => {
  const l = check(checks(body('- [Guide ![icon](https://example.com/i.png "fig 1")](https://example.com/guide)\n')), "links");
  assert.equal(l.status, "pass", l.detail);
});

// K15
test("K15: <guide (1).md> and <api> destinations are links and draw no HTML warning", () => {
  for (const dest of ["<guide (1).md>", "<api>"]) {
    const cs = checks(body("- [Guide](" + dest + ")\n"));
    assert.equal(check(cs, "no-html").status, "pass", dest + ": " + check(cs, "no-html").detail);
    assert.equal(check(cs, "links").status, "pass", dest + ": " + check(cs, "links").detail);
  }
});
test("K15: an absolute angle-bracket destination with a space stays clean", () => {
  assert.equal(check(checks(body("- [Guide](<https://example.com/a b>)\n")), "no-html").status, "pass");
});
test("K15: a real tag in prose still warns", () => {
  assert.equal(check(checks(body("- [Guide](https://example.com/g) <b>bold</b>\n")), "no-html").status, "warn");
});

// K16
test("K16: an empty or fragment-only describedby target is no relation", () => {
  for (const href of ["#top", "&nbsp;"]) {
    const found = findLinkRelations('<!doctype html><html><head><link rel="describedby" href="' + href + '"></head><body></body></html>', "");
    assert.equal(found.describedby, null, href);
  }
  assert.equal(findLinkRelations("", "<#top>; rel=describedby").describedby, null);
});
test("K16: a real describedby target is still found", () => {
  assert.equal(findLinkRelations('<html><head><link rel="describedby" href="/llms.txt"></head></html>', "").describedby, "/llms.txt");
});

// K16 follow-up (0.9.3): the markdown alternate relation ignores a target that points nowhere in the same way.
test("K16: an empty or fragment-only markdown alternate link element is no relation", () => {
  for (const href of ["#top", "#", "", "&nbsp;"]) {
    const found = findLinkRelations('<!doctype html><html><head><link rel="alternate" type="text/markdown" href="' + href + '"></head><body></body></html>', "");
    assert.equal(found.markdown, null, JSON.stringify(href));
  }
});
test("K16: an empty or fragment-only markdown alternate Link header is no relation", () => {
  for (const target of ["#top", "#", "", String.fromCharCode(160)]) {
    const found = findLinkRelations("", "<" + target + '>; rel="alternate"; type="text/markdown"');
    assert.equal(found.markdown, null, JSON.stringify(target));
  }
});
test("K16: a real markdown alternate target is still found in the link element and in the Link header", () => {
  assert.equal(findLinkRelations('<html><head><link rel="alternate" type="text/markdown" href="/index.md"></head></html>', "").markdown, "/index.md");
  assert.equal(findLinkRelations("", '</index.md>; rel="alternate"; type="text/markdown"').markdown, "/index.md");
});

// K17
test("K17: a quote inside a leading code fence is no summary", () => {
  const s = check(checks("```\n> fenced quote\n```\n\n## Docs\n\n- [A](https://example.com/a.md)\n"), "summary");
  assert.notEqual(s.status, "pass", s.detail);
});
test("K17: a quote inside a leading HTML comment is no summary", () => {
  const s = check(checks("<!--\n> hidden quote\n-->\n\n## Docs\n\n- [A](https://example.com/a.md)\n"), "summary");
  assert.notEqual(s.status, "pass", s.detail);
});
test("K17: a real summary after a title still passes", () => {
  assert.equal(check(checks(body("- [A](https://example.com/a.md)\n")), "summary").status, "pass");
});

// K18
test("K18a: a reference definition with its title on the next line does not warn", () => {
  const l = check(checks(body('- [a]\n- [b]\n\n[a]: https://example.com/a\n  "Title"\n[b]: https://example.com/b\n')), "links");
  assert.equal(l.status, "pass", l.detail);
  assert.equal(l.detail, "2 links, all absolute URLs");
});
test("K18c: an H2 list after two setext H1s counts as a section with a file list (the second H1 warns by design)", () => {
  const s = check(checks("Title\n=====\n\n> s\n\nOther\n=====\n\n## D\n\n- [A](https://example.com/a.md)\n"), "sections");
  assert.match(s.detail, /1 section, 1 carrying a file list/, s.detail);
});

// K20
test("K20: the library error text carries no control, bidirectional or invisible character", async () => {
  const m = await message("exa" + String.fromCharCode(0x202e) + "mple" + String.fromCharCode(27) + "[31m.invalid" + String.fromCharCode(7) + String.fromCharCode(0x200b));
  for (const c of [27, 7, 0x200b, 0x202e]) assert.ok(!m.includes(String.fromCharCode(c)), "U+" + c.toString(16) + " in " + JSON.stringify(m));
  assert.match(m, /^not a public domain name/);
});

// K45
test("K45: a failing reader.cancel on an oversize body returns the truncated result", async () => {
  const chunk = new Uint8Array(1024 * 1024).fill(65);
  let sent = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) { controller.enqueue(chunk); sent++; if (sent > 5) controller.close(); },
    cancel() { throw new Error("cancel failed"); }
  });
  await withStub((u) => u.pathname === "/llms.txt" ? new Response(stream, { status: 200, headers: { "content-type": "text/plain" } }) : undefined, async () => {
    const r = await validateHost("example.com");
    assert.equal(check(r.checks, "size").detail, "over 256 KiB, read truncated");
  });
});

// P3 (R5.3, R5.4): the guard blocks the eleven internal-use endings, home.arpa and a trailing-dot localhost included.
test("P3: internal-use names are refused before any fetch", async () => {
  for (const h of ["home.arpa", "foo.home.arpa", "intranet.corp", "x.localdomain", "x.lan", "x.local", "x.internal", "x.test", "x.invalid", "x.onion", "x.home", "in-addr.arpa", "localhost.localdomain"]) {
    assert.equal(isValidPublicHost(h), false, h);
  }
  assert.equal(isValidPublicHost("localhost"), false);
  assert.equal(isValidPublicHost("docs.example.org"), true);
  await withStub(() => undefined, async (requested) => {
    for (const u of ["localhost..", "foo.localhost..", "home.arpa", "intranet.corp"]) {
      assert.match(await message(u), /^not a public domain name/, u);
    }
    assert.equal(requested.length, 0);
  });
});
