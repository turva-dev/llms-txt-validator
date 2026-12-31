import { test } from "node:test";
import assert from "node:assert/strict";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { fetchLlmsTxt } from "../src/index.js";

// The checked site can choose how its body is cut into pieces. Up to 0.10.21 the reader kept every piece as an object of its
// own until the end, so a body read one byte at a time took hundreds of times its size in memory.

const CAP = 262144;

// A body in pieces of the given size, with an empty piece between each two. With wipe, a piece is overwritten once the reader
// asks for the next one. atEnd runs when everything has been read and the reader still holds what it keeps.
function pieces(bytes: Uint8Array, size: number, { wipe = false, atEnd = () => {} } = {}): ReadableStream<Uint8Array> {
  let at = 0;
  let empty = false;
  let last = new Uint8Array(0);
  return new ReadableStream<Uint8Array>({
    pull(c) {
      if (wipe) last.fill(35);
      if (at >= bytes.length) { atEnd(); c.close(); return; }
      empty = !empty;
      if (!empty) { c.enqueue(new Uint8Array(0)); return; }
      // A view that does not start at its buffer's first byte, as a piece from the network can be.
      const part = bytes.subarray(at, at + size);
      last = new Uint8Array(part.length + 3).subarray(3);
      last.set(part);
      c.enqueue(last);
      at += size;
    },
  }, { highWaterMark: 0 });
}

async function read(body: ReadableStream<Uint8Array> | Uint8Array<ArrayBuffer> | null, cap?: number) {
  const saved = globalThis.fetch;
  globalThis.fetch = (async () => new Response(body, { headers: { "content-type": "text/plain" } })) as typeof fetch;
  try {
    const r = await fetchLlmsTxt("example.com", { cap });
    assert.ok(!("redirect" in r));
    return r;
  } finally {
    globalThis.fetch = saved;
  }
}

const HEAD = "# N\u00e4yte \u{1f642}\n\n> \u00c4\u00e4kk\u00f6set.\n\n## Docs\n\n- [\u00d6ljy](https://example.com/\u00f6): \u00e9\n";
const utf8 = (s: string) => new TextEncoder().encode(s);

test("a body gives the same result however it is cut, also inside a character and at the read limit", async () => {
  const bytes = utf8(HEAD);
  // Limits below, inside, at and above the length: the emoji of the first line takes the bytes 9 to 12.
  for (const cap of [1, 10, 11, bytes.length - 1, bytes.length, bytes.length + 1]) {
    const whole = await read(bytes, cap);
    assert.equal(whole.bytes, Math.min(cap, bytes.length));
    assert.equal(whole.truncated, cap < bytes.length);
    assert.equal(whole.text, new TextDecoder().decode(bytes.subarray(0, cap)));
    for (const size of [1, 3, 7, 64]) assert.deepEqual(await read(pieces(bytes, size), cap), whole, "cap " + cap + ", pieces of " + size);
  }
});

test("a body cut at the default limit gives the same result in large pieces and byte by byte", async () => {
  const bytes = utf8(HEAD + "x".repeat(CAP - utf8(HEAD).length - 1) + "\u00e4".repeat(40));
  const whole = await read(bytes);
  assert.equal(whole.bytes, CAP);
  assert.equal(whole.truncated, true);
  assert.equal(whole.text.at(-1), "\ufffd");
  for (const size of [1, 4093, 65536]) assert.deepEqual(await read(pieces(bytes, size)), whole, "pieces of " + size);
});

test("an empty body and a response with no body give an empty text", async () => {
  for (const r of [await read(pieces(new Uint8Array(0), 1)), await read(new Uint8Array(0)), await read(null)]) {
    assert.deepEqual([r.text, r.bytes, r.truncated], ["", 0, false]);
  }
});

test("the reader copies each piece as it arrives and keeps none of them", async () => {
  const bytes = utf8(HEAD);
  const whole = await read(bytes);
  for (const size of [1, 7, 64]) assert.deepEqual(await read(pieces(bytes, size, { wipe: true })), whole, "pieces of " + size);
});

test("a 256 KiB body sent byte by byte is held in less than 4 MB", async () => {
  setFlagsFromString("--expose-gc");
  const gc = runInNewContext("gc") as () => void;
  const used = () => { gc(); const m = process.memoryUsage(); return m.heapUsed + m.arrayBuffers; };
  const bytes = new Uint8Array(CAP).fill(97);
  // NaN fails the test below if the end of the body is never reached and nothing is measured.
  let held = Number.NaN;
  // One small read first, so that what the first call of the reader and of gc leaves behind is not counted.
  await read(pieces(utf8(HEAD), 1));
  used();
  const before = used();
  const r = await read(pieces(bytes, 1, { atEnd: () => { held = used() - before; } }));
  assert.deepEqual([r.bytes, r.truncated], [CAP, false]);
  // Measured 2026-12-31 with Node 26: 116 MB with an array of the pieces, empty ones included, and 0.4 MB with one buffer.
  assert.ok(held < 4e6, "the reader held " + (held / 1e6).toFixed(1) + " MB for a body of 0.26 MB");
});
