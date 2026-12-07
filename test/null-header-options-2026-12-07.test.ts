import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchLlmsTxt, validateHost } from "../src/index.js";
import type { FetchOptions, ValidateHostOptions } from "../src/index.js";

// R3/n88 and R4/n27 (2026-12-07): the README and the runtime treat null as the default for userAgent and accept, but
// the declared types refused it, so a TypeScript caller got TS2322. The assignments below are the type test: they are
// compiled by `npm run typecheck` and by the build behind `npm test`, and fail there when the types refuse null again.
const nullHeaders: ValidateHostOptions = { userAgent: null, accept: null };
const nullHeadersFetch: FetchOptions = { userAgent: null, accept: null, path: null, timeoutMs: null, cap: null };

test("null is accepted by the types for userAgent and accept, and means the default at runtime", async () => {
  const orig = globalThis.fetch;
  const seen: Array<Record<string, unknown>> = [];
  globalThis.fetch = (async (_url: unknown, init?: { headers?: Record<string, unknown> }) => {
    seen.push({ ...(init?.headers ?? {}) });
    return new Response("# T\n\n> S.\n", { status: 200, headers: { "content-type": "text/plain; charset=utf-8" } });
  }) as typeof fetch;
  try {
    const r = await fetchLlmsTxt("example.com", nullHeadersFetch);
    assert.ok(!("redirect" in r));
    await validateHost("example.com", nullHeaders);
  } finally { globalThis.fetch = orig; }
  assert.ok(seen.length >= 2);
  for (const h of seen) assert.match(String(h["user-agent"]), /^turva-llms-txt-validator\//);
});
