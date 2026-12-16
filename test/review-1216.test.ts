import { test } from "node:test";
import assert from "node:assert/strict";
import { maskLocation, maskTypedTarget, enteredPath } from "../src/index.js";

// Regression tests for the outside review of 2026-12-16 (fix plan K10, K11 and K13, Tek-1016). Every character outside
// printable ASCII is built with String.fromCharCode or String.fromCodePoint, so this file stays ASCII. The credential is a
// fake value. The sweep sets no time limit: it reports its run time and asserts only on the result.

const CANARY = "SECRET_CANARY";
const chr = (cp: number): string => (cp >= 0xd800 && cp <= 0xdfff ? String.fromCharCode(cp) : String.fromCodePoint(cp));

// K10: combining marks, enclosing marks and lone surrogates between two slashes are read as a gap, like the spaces and the
// invisible characters of 0.10.14, and maskLocation does this for its own input, so a direct call is as safe as a call
// through the report.
test("K10: maskLocation hides user information behind a combining mark, an enclosing mark or a lone surrogate between slashes", () => {
  for (const cp of [0x300, 0x301, 0x20dd, 0xd800, 0xdc00, 0xdfff, 0x200a, 0x2800, 0xfffd, 0x200b]) {
    const gap = chr(cp);
    for (const sep of ["/", "\\"]) {
      const out = maskLocation(sep + gap + sep + "user:" + CANARY + "@host.example/x");
      assert.ok(!out.includes(CANARY), "U+" + cp.toString(16) + " leaked: " + out);
    }
  }
});

test("K10: maskLocation reads a run of gap characters of several kinds as one gap", () => {
  const run = chr(0x301) + chr(0xd800) + chr(0x20dd) + chr(0x200a);
  const out = maskLocation("https:/" + run + "/user:" + CANARY + "@host.example/x");
  assert.ok(!out.includes(CANARY), out);
  // With the gap gone the text is a plain https address, which shows its host and path and no user information.
  assert.equal(out, maskLocation("https://user:" + CANARY + "@host.example/x"));
});

test("K10: maskTypedTarget cleans the typed address as an address, so a combining mark between slashes hides the user information", () => {
  for (const cp of [0x300, 0x301, 0x20dd, 0xd800, 0xdfff]) {
    const typed = "https:/" + chr(cp) + "/user:" + CANARY + "@host.example/x";
    assert.ok(!maskTypedTarget(typed).includes(CANARY), "U+" + cp.toString(16));
    const typed2 = "/" + chr(cp) + "/user:" + CANARY + "@host.example/x";
    assert.ok(!maskTypedTarget(typed2).includes(CANARY), "U+" + cp.toString(16) + " at the start");
  }
});

test("K10: a combining mark that is part of a word between slashes is not a gap", () => {
  // A letter next to a mark keeps the segment a path segment.
  const out = maskLocation("/caf" + chr(0x301) + "/docs/a@b.example/x");
  assert.ok(out.includes("caf"), out);
});

// K11: the typed address is also read as it was typed, without the https:// the function adds in front of it.
test("K11: enteredPath hides a path that the typed address, read as typed, would not show", () => {
  assert.equal(enteredPath("turva.dev:/user:" + CANARY + "@other.example/x"), "/***");
  assert.equal(enteredPath("turva.dev:/" + chr(0x301) + "/user:" + CANARY + "@other.example/x"), "/***");
});

test("K11: enteredPath still shows a path with an @ when the typed address shows it too (do-not-fix, Tek-898)", () => {
  assert.equal(enteredPath("turva.dev/user:" + CANARY + "@other.example/x"), "/user:" + CANARY + "@other.example/x");
  assert.equal(enteredPath("https://turva.dev/img/photo:1@2x.png"), "/img/photo:1@2x.png");
  assert.equal(enteredPath("turva.dev/docs/team@example.com"), "/docs/team@example.com");
});

test("K11: enteredPath of an address with a scheme is unchanged", () => {
  assert.equal(enteredPath("https://corp.example\\erik:" + CANARY + "@host.example"), "/***");
  assert.equal(enteredPath("https://turva.dev/docs/x"), "/docs/x");
  assert.equal(enteredPath("https://turva.dev/"), "");
});

// K11, second round (D3 of the check of 2026-12-16): the second reading of the typed address must catch only what it was
// meant to catch. Each pair is a typed address and the value 0.10.14 returned for it. None of them holds a credential in the
// path, so every one of them must come out exactly as 0.10.14 returned it, among them paths with a space, a letter outside
// ASCII, a percent escape and the ports 443 and 80. The old values were measured with the 0.10.14 logic.
test("K11: enteredPath shows every ordinary typed path exactly as 0.10.14 showed it", () => {
  const a = chr(0xe4);
  const o = chr(0xf6);
  const aa = chr(0xe5);
  const cases: Array<[string, string]> = [
    ["turva.dev/k" + a + "ytt" + o + "/@erik", "/k%C3%A4ytt%C3%B6/@erik"],
    ["turva.dev/a b/@erik", "/a%20b/@erik"],
    ["turva.dev/docs/@name", "/docs/@name"],
    ["turva.dev/" + a + "/photo@2x.png", "/%C3%A4/photo@2x.png"],
    ["turva.dev/" + o + "/mail:me@x.fi", "/%C3%B6/mail:me@x.fi"],
    ["turva.dev/" + aa + "/@x", "/%C3%A5/@x"],
    ["turva.dev/%C3%A4/@x", "/%C3%A4/@x"],
    ["turva.dev/a%20b/@erik", "/a%20b/@erik"],
    ["turva.dev:443/" + a + "/@x", "/%C3%A4/@x"],
    ["turva.dev:80/docs/@x", "/docs/@x"],
    ["example.com:8080/x@y", "/x@y"],
    ["https://turva.dev:443/k" + a + "ytt" + o + "/@erik", "/k%C3%A4ytt%C3%B6/@erik"],
    ["turva.dev/img/photo:1@2x.png", "/img/photo:1@2x.png"],
    ["turva.dev/user:" + CANARY + "@other.example/x", "/user:" + CANARY + "@other.example/x"],
    ["turva.dev:/docs/@name", "/docs/@name"],
    ["turva.dev:/k" + a + "ytt" + o + "/@erik", "/k%C3%A4ytt%C3%B6/@erik"],
    ["user:pw@turva.dev/x", "/x"],
    ["Contact:jane@example.com/x", "/x"],
  ];
  for (const [typed, old] of cases) assert.equal(enteredPath(typed), old, JSON.stringify(typed));
});

test("K11: enteredPath hides a typed word, a colon and a slash that a reader takes for a scheme and an authority", () => {
  assert.equal(enteredPath("turva.dev:/user:" + CANARY + "@other.example/x"), "/***");
  assert.equal(enteredPath("turva.dev:\\user:" + CANARY + "@other.example/x"), "/***");
  assert.equal(enteredPath("https:/user:" + CANARY + "@host.example/x"), "/***");
  assert.equal(enteredPath("my_app://user:pw?x@host.example/p"), "/***");
  assert.equal(enteredPath("turva.dev:/k" + chr(0xe4) + "/user:" + CANARY + "@other.example/x"), "/***");
});

// K13: every code point between two slashes and at the start of a target, for each public masking function. The canary may
// only stay where the character is a visible one, because a path such as /x/user:SECRET@host is shown as a path on purpose
// (Tek-898). So the sweep demands that no GAP character leaks, with one documented exception at the start of a target:
// isUrlEdge() is unchanged, so a combining mark, an enclosing mark or a lone surrogate as the FIRST character of a typed
// target is not trimmed. That is a value the operator typed, and it is the only list of characters allowed to leak.
const GAP_CLASS = new RegExp("^[" + String.raw`\s\p{Cc}\p{Cf}\p{Z}\p{Default_Ignorable_Code_Point}\p{Noncharacter_Code_Point}\p{Mn}\p{Me}` + [0xfffc, 0x85, 0x180e, 0x200b, 0x2800, 0xfffd].map(chr).join("") + chr(0xd800) + "-" + chr(0xdfff) + "]$", "u");
const START_LEAK_ALLOWED = /^[\p{Mn}\p{Me}\ud800-\udfff]$/u;

test("K13: sweep of U+0000 to U+10FFFF between two slashes and at the start of the target", () => {
  const started = Date.now();
  const leaks: string[] = [];
  let gapChars = 0;
  for (let cp = 0; cp <= 0x10ffff; cp++) {
    const ch = chr(cp);
    const isGap = GAP_CLASS.test(ch);
    if (isGap) gapChars++;
    const mid = "/" + ch + "/user:" + CANARY + "@host.example/x";
    const start = ch + "//user:" + CANARY + "@host.example/x";
    if (isGap) {
      if (maskLocation(mid).includes(CANARY)) leaks.push("maskLocation mid U+" + cp.toString(16));
      if (maskTypedTarget(mid).includes(CANARY)) leaks.push("maskTypedTarget mid U+" + cp.toString(16));
      if (!START_LEAK_ALLOWED.test(ch)) {
        if (maskLocation(start).includes(CANARY)) leaks.push("maskLocation start U+" + cp.toString(16));
        if (maskTypedTarget(start).includes(CANARY)) leaks.push("maskTypedTarget start U+" + cp.toString(16));
      }
    } else {
      // Every other character must at least not throw in any of the functions.
      maskLocation(mid); maskLocation(start); maskTypedTarget(mid); maskTypedTarget(start);
    }
  }
  const ms = Date.now() - started;
  console.log("K13 sweep: " + gapChars + " gap characters of 1114112 code points, " + ms + " ms");
  assert.deepEqual(leaks.slice(0, 20), [], leaks.length + " leaks, first 20 shown");
  assert.ok(gapChars > 8000, "the gap class is unexpectedly small: " + gapChars);
});
