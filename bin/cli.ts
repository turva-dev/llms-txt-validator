#!/usr/bin/env node
// CLI for turva-llms-txt-validator. Exit codes: 0 = valid (or valid with
// warnings), 1 = not valid (or warnings with --strict), 2 = could not fetch
// or bad input. The two v2 discovery checks carry status "pass" or "info", and the input-path note
// carries "info"; none of them moves an exit code, by design. Same checks as the hosted validator, and the same
// JSON shape for a completed validation:
// curl -H "Accept: application/json" "https://turva.dev/llms-txt-validator?url=example.com"
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { validateHost, stripControls, maskTypedTarget } from "../src/index.js";
import type { CheckStatus } from "../src/index.js";

// The shape of what a catch block may hold. Node errors carry a message, a code (an errno string such as
// ECONNREFUSED, or the number 23 that a timeout's DOMException carries) and,
// for a failed fetch, the real cause one level down.
type Caught = { message?: string; code?: unknown; cause?: { code?: unknown } };

const USAGE = [
  "usage: llms-txt-validate <domain-or-url> [--json] [--strict]",
  "  --json            print the result as JSON (same shape as the hosted validator for a completed validation)",
  "  --strict          exit 1 on warnings too, for CI gates",
  "  --help, -h        print this help",
  "  --version, -V     print the installed version and exit"
];
const KNOWN = new Set(["--json", "--strict", "--help", "-h", "--version", "-V"]);

// The arguments are read strictly since 0.3.8 (Tek-496). An unknown flag such as a misspelled
// --strcit used to be ignored, so a CI step ran without the gate it asked for, and a second
// target was dropped without a word. Both now stop with exit 2, and every input error is JSON
// when --json was given, the missing target included.
const args = process.argv.slice(2);
const json = args.includes("--json");
const flags = args.filter((a) => a.startsWith("-") && a !== "-");
const targets = args.filter((a) => !(a.startsWith("-") && a !== "-"));

// CI runners read a command from their job log even when it starts in the middle of a line: Azure Pipelines acts on
// "##vso[" and GitHub Actions on "##[". The output quotes text from the checked site and the typed target, so the CLI
// breaks the two sequences in everything it prints from them. Text output shows a space between the two number signs. JSON
// output writes the second one as the escape \u0023, so the parsed value is unchanged. The library results are not touched.
const RUNNER_COMMAND = /(?<=#)#(?=(?:vso)?\[)/g;
function printable(s: string): string {
  return s.replace(RUNNER_COMMAND, " #");
}
function jsonText(value: unknown): string {
  return JSON.stringify(value, null, 2).replace(RUNNER_COMMAND, "\\u0023");
}

function fail(message: string): never {
  if (json) console.log(jsonText({ error: message }));
  else {
    console.error("error: " + printable(message));
    console.error(USAGE[0]);
  }
  process.exit(2);
}

if (flags.includes("--help") || flags.includes("-h")) {
  for (const line of USAGE) console.log(line);
  process.exit(0);
}
if (flags.includes("--version") || flags.includes("-V")) {
  // Read package.json relative to this file, not the caller's cwd, so this works the same
  // whether the CLI runs installed, linked or through npx (V-04, outside audit 2026-09-26).
  // No network read: the version is the one actually installed, not the npm registry's latest.
  const pkgUrl = new URL("../../package.json", import.meta.url);
  const pkg = JSON.parse(readFileSync(fileURLToPath(pkgUrl), "utf8"));
  console.log(pkg.version);
  process.exit(0);
}
const unknown = flags.find((f) => !KNOWN.has(f));
// Only a plain option name is repeated: the dashes and the ASCII letters, digits and dashes after them, at most 40
// characters in all. A target typed with a leading dash, as in -u:password@example.com, is read as an option, and up to
// 0.8.2 its first 40 characters, user information included, were repeated in the error (n9, independent rerun
// 2026-11-22). From 0.10.4 a name that ran straight into an @ was not repeated (F-39f6b9f8f6 of the security audit of
// 2026-12-10), and since 0.10.14 nothing of an argument with any other character is repeated.
if (unknown) {
  // An argument that holds any character other than a letter, a digit or a dash (an @, a colon, a question mark, a hash, a
  // slash, an equals sign, an underscore, a dot), or that is longer than 40 characters, is not an option name but a
  // typed address or a key, and is not repeated at all (U6 of the outside audit of 2026-12-15, Tek-1015). Up to 0.10.13 the
  // prefix before the first such character was shown, "-sk-CANARY" for "-sk-CANARY:pw@example.com".
  if (/[^A-Za-z0-9-]/.test(unknown) || unknown.length > 40) fail("unknown option (the argument is not shown)");
  fail("unknown option " + JSON.stringify(unknown));
}
if (targets.length === 0 || targets[0]!.trim() === "") fail("no domain or URL given");
if (targets.length > 1) fail("one domain or URL at a time, got " + targets.length);

const mark: Record<CheckStatus, string> = { pass: "ok  ", warn: "warn", fail: "FAIL", info: "info" };
try {
  const result = await validateHost(targets[0]!);
  if (json) {
    console.log(jsonText(result));
  } else {
    // Details reach this point without control characters (validateHost strips them), so a
    // published link cannot write an escape sequence to the terminal. A check's reflected
    // value, when it has one, is printed ahead of the sentence, the same position the old
    // concatenated string put it in, so text output reads the same while the JSON field stays
    // separate (round 3 Tek-542, mirrored from worker.ts decision 19, Tek-526).
    console.log(printable(result.target));
    for (const c of result.checks) console.log(printable("  " + mark[c.status] + "  " + c.label + " (" + (c.value !== undefined ? c.value + " " : "") + c.detail + ")"));
    console.log("result: " + result.summary);
  }
  if (result.summary === "not valid") process.exit(1);
  if (result.summary === "valid with warnings" && flags.includes("--strict")) process.exit(1);
  process.exit(0);
} catch (err) {
  const message = stripControls(err && (err as Caught).message ? (err as Caught).message : String(err));
  // The hosted validator answers every failure as JSON when JSON was asked for, so a CI
  // step that parses --json output gets {"error": ...} here too instead of an empty stdout
  // and a plain-text stderr (round 16 S3-3). The exit code is unchanged.
  //
  // target and code are added as separate fields (V-05, outside audit 2026-09-26): a bare
  // {"error": message} left a CI step unable to tell which target failed or why without
  // parsing free text. code reads a network error's cause first (undici wraps the real
  // errno code, such as EAI_AGAIN or ECONNREFUSED, in err.cause.code) and falls back to
  // err.code for an error that sets it directly; it is omitted, not null, when neither is set.
  // target goes through maskTypedTarget, which runs maskLocation like every other address the tool prints
  // and shows a value that starts with one slash and holds an "@" as /***, so a user name,
  // a password or a query value typed into the command line is never echoed back.
  const code = (err && (err as Caught).cause && (err as Caught).cause!.code) || (err && (err as Caught).code);
  if (json) {
    const report: { error: string; target: string; code?: string } = { error: message, target: maskTypedTarget(targets[0]!) };
    if (code) report.code = stripControls(String(code));
    console.log(jsonText(report));
  } else console.error("error: " + printable(message));
  process.exit(2);
}
