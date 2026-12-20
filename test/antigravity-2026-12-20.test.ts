import { test } from "node:test";
import assert from "node:assert/strict";
import { findLinkRelations, validateV2Discovery, maskLocation, maskTypedTarget, fetchLlmsTxt, validateHost } from "../src/index.js";
import type { FetchRedirect, LlmsCheck } from "../src/index.js";

// Regression tests for LTV-1 and LTV-2 of the Antigravity run of 2026-12-20. LTV-1: a combining mark, an enclosing mark or a lone
// surrogate at the start of an address that the checked site supplies (a Location, a Link header target, a link element) kept
// "//user:pw@host" behind it from being read as an authority, so the report showed the password. The start of a typed target is
// a separate case and is deliberately unchanged (Tek-1016, point 6). LTV-2: maskLocation() with three arguments removed a gap
// between two slashes from href but not from the written form. CANARY is a made-up value, no real secret. Characters outside
// printable ASCII are built with String.fromCharCode, so this file stays ASCII.

const CANARY = "CANARYPWD7f3a";
const PAGE = "# Title\n\n> Summary.\n\n## Docs\n\n- [A](https://example.com/a): one\n";
const MARK = String.fromCharCode(0x301);
const ENCLOSING = String.fromCharCode(0x20dd);
const SPACING = String.fromCharCode(0x903);
const LONE = String.fromCharCode(0xd800);
const bytes = (s: string): string => String.fromCharCode(...Buffer.from(s, "utf8"));
const byId = (checks: LlmsCheck[], id: string): LlmsCheck => checks.find((c) => c.id === id)!;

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

interface Lead { name: string; ch: string }
// A header cannot carry a lone surrogate, so the Location cases use the first two only.
const HEADER_LEADS: Lead[] = [{ name: "U+0301", ch: MARK }, { name: "U+20DD", ch: ENCLOSING }];
const ALL_LEADS: Lead[] = [...HEADER_LEADS, { name: "lone surrogate", ch: LONE }];

test("LTV-1: a 302 Location that starts with a combining or enclosing mark masks like the same Location without it", async () => {
  // The control is a Location that reads as user information with no mark in front of it: it is followed and shown as /***.
  const control = await withRedirects(["user_name:" + CANARY + "@example.com"], () => validateHost("example.com"));
  const controlDetail = byId(control.checks, "http-status").detail;
  assert.equal(controlDetail, "HTTP 200, followed a redirect from https://example.com/llms.txt to https://example.com/***");
  for (const { name, ch } of HEADER_LEADS) {
    // A header value reaches the validator as one code unit per byte, so the character is passed as its UTF-8 bytes.
    const r = await withRedirects([bytes(ch) + "//user:" + CANARY + "@example.com/x"], () => validateHost("example.com"));
    const detail = byId(r.checks, "http-status").detail;
    assert.ok(!JSON.stringify(r).includes(CANARY), name + ": " + detail);
    assert.equal(detail, controlDetail, name);
  }
});

test("LTV-1: a refused 302 Location that starts with a mark shows no password", async () => {
  for (const { name, ch } of HEADER_LEADS) {
    const r = await withRedirects(["a", "b", "c", "d", bytes(ch) + "//user:" + CANARY + "@example.com/x"], () => fetchLlmsTxt("example.com")) as FetchRedirect;
    assert.equal(r.redirect, true, name);
    assert.equal(r.reason, "too-many", name);
    assert.ok(!r.location.includes(CANARY), name + ": " + r.location);
    assert.ok(!r.location.includes(ch), name + ": " + r.location);
  }
});

test("LTV-1: a Link header target and a link element that start with a mark mask like the same target without it", () => {
  const controlLink = findLinkRelations("", "<//user:" + CANARY + '@example.com/x>; rel="describedby"', false, ["https://example.com/"]);
  const controlHtml = findLinkRelations('<head><link rel="describedby" href="//user:' + CANARY + '@example.com/x"></head>', "", false, ["https://example.com/"]);
  const controlLinkDetail = byId(validateV2Discovery(controlLink), "v2-describedby").detail;
  const controlHtmlDetail = byId(validateV2Discovery(controlHtml), "v2-describedby").detail;
  assert.ok(!controlLinkDetail.includes(CANARY), controlLinkDetail);
  assert.ok(!controlHtmlDetail.includes(CANARY), controlHtmlDetail);
  for (const { name, ch } of ALL_LEADS) {
    const direct = byId(validateV2Discovery({ describedby: ch + "//user:" + CANARY + "@example.com/x", markdown: null }), "v2-describedby").detail;
    assert.ok(!direct.includes(CANARY), name + " direct: " + direct);
    assert.equal(direct, controlLinkDetail, name + " direct");
  }
  for (const { name, ch } of ALL_LEADS) {
    const viaHeader = byId(validateV2Discovery(findLinkRelations("", "<" + ch + "//user:" + CANARY + '@example.com/x>; rel="describedby"', false, ["https://example.com/"])), "v2-describedby").detail;
    assert.ok(!viaHeader.includes(CANARY), name + " Link header: " + viaHeader);
    assert.equal(viaHeader, controlLinkDetail, name + " Link header");
  }
  for (const { name, ch } of HEADER_LEADS) {
    const entity = "&#x" + ch.charCodeAt(0).toString(16) + ";";
    const viaHtml = byId(validateV2Discovery(findLinkRelations('<head><link rel="describedby" href="' + entity + "//user:" + CANARY + '@example.com/x"></head>', "", false, ["https://example.com/"])), "v2-describedby").detail;
    assert.ok(!viaHtml.includes(CANARY), name + " link element: " + viaHtml);
    assert.equal(viaHtml, controlHtmlDetail, name + " link element");
  }
});

test("LTV-1: a mark after a letter and a spacing mark at the start are not touched", () => {
  const inside = byId(validateV2Discovery({ describedby: "/caf" + MARK + "/docs", markdown: null }), "v2-describedby").detail;
  assert.equal(inside, 'rel="describedby" to /caf' + MARK + "/docs");
  // U+0903 is a spacing mark: it is part of the path as a letter is, as the documentation of the masking says (0.10.15).
  const spacing = byId(validateV2Discovery({ describedby: SPACING + "//user:" + CANARY + "@example.com/x", markdown: null }), "v2-describedby").detail;
  assert.ok(spacing.includes(SPACING), spacing);
});

test("LTV-1: the start of a typed target is unchanged: the first mark or lone surrogate is not removed (Tek-1016, point 6)", () => {
  for (const { name, ch } of ALL_LEADS) {
    const shown = maskTypedTarget(ch + "//user:" + CANARY + "@host.example/p");
    assert.ok(shown.includes(CANARY), name + ": " + shown);
  }
  // A gap between two slashes is still removed from a typed target.
  assert.ok(!maskTypedTarget("/" + MARK + "/user:" + CANARY + "@host.example/p").includes(CANARY));
});

test("LTV-2: maskLocation with the written form removes a gap between two slashes from it as from href", () => {
  const base = "https://host.example";
  const gaps = [MARK, ENCLOSING, LONE, String.fromCharCode(0xfffd), String.fromCharCode(0x200b), String.fromCharCode(0x2800), String.fromCharCode(0x200a)];
  // The parser percent-encodes the gap in href, so href alone no longer shows it. The written form decides, as it does for
  // the same text with the gap already removed.
  const controlWritten = "//user:" + CANARY + "@host.example/p";
  const control = maskLocation(controlWritten, base);
  assert.ok(!control.includes(CANARY), control);
  for (const ch of gaps) {
    const written = "/" + ch + "/user:" + CANARY + "@host.example/p";
    const shown = maskLocation(new URL(written, base).href, base, written);
    const name = "U+" + ch.charCodeAt(0).toString(16);
    assert.ok(!shown.includes(CANARY), name + ": " + shown);
    assert.equal(shown, control, name);
  }
  // A written form with no gap is masked as before.
  assert.equal(maskLocation("https://host.example/a/b", base, "/a/b"), "https://host.example/a/b");
});
