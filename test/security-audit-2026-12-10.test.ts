import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { maskTypedTarget } from "../src/index.js";

// Regression tests for the security audit of 2026-12-10 (Cloudflare's security-audit skill, run by an outside agent on
// 0.10.3 and verified by turva.dev's own readers): X-0286d20a74 and F-39f6b9f8f6. Both concern only the text an error
// repeats from the command line; no result, check or exit code moves. The backslash is built with String.fromCharCode,
// so this file stays ASCII.

const BS = String.fromCharCode(92);
const CANARY = "CANARY0286";
const cli = fileURLToPath(new URL("../bin/cli.js", import.meta.url));

test("X-0286d20a74: a target that starts with a single backslash and holds an @ is shown as /***", () => {
  for (const t of [BS + "user:" + CANARY + "/ss@example.com", BS + CANARY + "@example.com", BS + "user:" + CANARY + "?q=1@example.com"]) {
    assert.equal(maskTypedTarget(t), "/***", JSON.stringify(t));
  }
  // Controls: the single slash keeps its answer, and a backslash value with no @ is shown as before.
  assert.equal(maskTypedTarget("/user:" + CANARY + "@example.com"), "/***");
  assert.equal(maskTypedTarget(BS + "docs" + BS + "llms.txt"), BS + "docs" + BS + "llms.txt");
});

test("X-0286d20a74: the CLI error report does not repeat it", () => {
  const r = spawnSync(process.execPath, [cli, "--json", BS + "user:pa/" + CANARY + "@example.com"], { encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.equal(JSON.parse(r.stdout).target, "/***");
  assert.ok(!(r.stdout + r.stderr).includes(CANARY));
});

test("F-39f6b9f8f6: an unknown option that runs straight into an @ is not named", () => {
  for (const arg of ["-sk-token-" + CANARY + "@example.com", "--" + CANARY + "@example.com", "-" + "a".repeat(60) + CANARY + "@example.com"]) {
    const r = spawnSync(process.execPath, [cli, arg, "--json"], { encoding: "utf8" });
    assert.equal(r.status, 2, arg);
    assert.equal(JSON.parse(r.stdout).error, "unknown option (the argument is not shown)", arg);
    assert.ok(!(r.stdout + r.stderr).includes(CANARY), arg);
  }
  // Controls: a name followed by nothing is named as in 0.10.3. A name followed by a colon or an equals sign is not named
  // since 0.10.14 (Tek-1015, U6).
  const named: Array<[string, string]> = [
    ["-u:" + CANARY + "@example.com", "unknown option (the argument is not shown)"],
    ["--json=" + CANARY, "unknown option (the argument is not shown)"],
    ["--jsonx", 'unknown option "--jsonx"'],
  ];
  for (const [arg, message] of named) {
    const r = spawnSync(process.execPath, [cli, arg, "--json"], { encoding: "utf8" });
    assert.equal(r.status, 2, arg);
    assert.equal(JSON.parse(r.stdout).error, message, arg);
  }
});
