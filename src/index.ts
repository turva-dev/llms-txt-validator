// turva-llms-txt-validator: validate a site's llms.txt structure.
// The checks mirror the hosted validator at https://turva.dev/llms-txt-validator,
// which runs this same logic inside the turva.dev Cloudflare Worker
// (https://github.com/turva-dev/turva-worker). The hosted validator stays
// canonical: if the two ever disagree, the hosted one wins and this package
// gets the fix. No tool compares the two sources: the mirror is kept by hand, and the
// test files of the two repos carry the same inputs and expectations by hand too.

import { readFileSync } from "node:fs";

// Types for the shapes this module builds. They are erased by the compiler and add no runtime code.
// The names match the hosted validator's types in turva-worker (src/worker.ts), so the hand mirror
// between the two stays readable.
export type CheckStatus = "pass" | "warn" | "fail" | "info";
export type LlmsCheck = {
  id: string;
  status: CheckStatus;
  label: string;
  detail: string;
  value?: string;
};
export type ChecksSummary = "not valid" | "valid with warnings" | "valid";
export type ValidationResult = {
  target: string;
  summary: ChecksSummary;
  checks: LlmsCheck[];
};
export type LinkRelations = {
  describedby: string | null;
  markdown: string | null;
  headCut?: boolean;
  readCut?: boolean;
};
export type FetchedLlmsTxt = {
  redirect?: undefined;
  status: number;
  contentType: string;
  linkHeader: string;
  text: string;
  bytes: number;
  truncated: boolean;
  redirectedFrom: string | null;
  finalUrl: string;
  // Set only when a followed redirect wrote user information that the URL parser moved into the path or the query of
  // finalUrl. It is the address a report shows in place of finalUrl: the scheme, the host and "/***".
  shownFinalUrl?: string;
};
export type FetchRedirect = {
  redirect: true;
  reason: "no-location" | "too-many" | "bad-location" | "unsafe-target" | "off-host";
  status: number;
  location: string;
};
// null means the default for timeoutMs, cap, path, userAgent and accept, as undefined does (docs/reference.md says so, and the
// code has always read it so); until 0.8.4 the declaration refused null for the first three and until 0.9.9 for
// userAgent and accept, so a TypeScript caller could not pass what the text promised.
export type ValidateHostOptions = {
  timeoutMs?: number | null;
  cap?: number | null;
  userAgent?: string | null;
  path?: string | null;
  accept?: string | null;
};
export type FetchOptions = ValidateHostOptions;
// What validateLlmsTxt reads. A fetchLlmsTxt result fits, and so does a hand-built object that
// leaves out the fields the function never reads (linkHeader) or reads only in the redirect note.
export type LlmsTxtInput = FetchRedirect | (Partial<FetchedLlmsTxt> & Pick<FetchedLlmsTxt, "status" | "contentType" | "text" | "bytes" | "truncated">);
type LinkEntry = { name: string; target: string; at: number };
type LinkTarget = { target: string; end: number };
type LinkHeaderValue = { href: string; params: Record<string, string> };

// Version comes from package.json so the two can never drift again
// (0.1.1 and 0.1.3 both shipped with a stale hardcoded VERSION).
export const VERSION: string = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url), "utf8")
).version;
// The hosted validator identifies itself without a version, because its version is the
// site's and moves with every release; this package carries its own. The two strings
// differ on purpose and nothing compares them (round 16 S3-6).
const UA = "turva-llms-txt-validator/" + VERSION + " (+https://turva.dev/llms-txt-validator)";

// Cut a string to at most n UTF-16 code units without leaving a lone high surrogate at the
// end. String.prototype.slice counts code units, so a cut that lands inside a surrogate
// pair leaves half of it, and the character is lost. How the half is written depends on
// the runtime: Node's UTF-8 encoder replaces it with U+FFFD, and the hosted validator in
// workerd wrote three bytes that were not valid UTF-8 (round 16 S3-1 and S3-2, measured
// there 2026-09-03). Mirrors worker.ts cut().
export function cut(s: string | number, n: number): string {
  s = String(s).slice(0, n);
  return /[\uD800-\uDBFF]$/.test(s) ? s.slice(0, -1) : s;
}

// Removes a run of the characters strip accepts from each end of s, with two index loops. The regex form
// s.replace(/^[set]+|[set]+$/g, "") tries the trailing alternative again from every position inside a long run of
// those characters that does not reach the end, so its time grows with the square of the run (CodeQL
// js/polynomial-redos, 2026-11-22). The result is the same string.
function trimEnds(s: string, strip: (c: number) => boolean): string {
  let a = 0;
  let b = s.length;
  // The characters are read as code points, so a character outside the Basic Multilingual Plane (the tag characters
  // U+E0000 to U+E007F, for one) is one character at an end and not two lone surrogates.
  while (a < b) {
    const c = s.codePointAt(a)!;
    if (!strip(c)) break;
    a += c > 0xffff ? 2 : 1;
  }
  while (b > a) {
    const lo = s.charCodeAt(b - 1);
    const pair = lo >= 0xdc00 && lo <= 0xdfff && b - 2 >= a && s.charCodeAt(b - 2) >= 0xd800 && s.charCodeAt(b - 2) <= 0xdbff;
    const c = pair ? s.codePointAt(b - 2)! : lo;
    if (!strip(c)) break;
    b -= pair ? 2 : 1;
  }
  return s.slice(a, b);
}

// The characters maskLocation() removes at either end of an address: C0 controls and spaces, which a URL parser
// drops, and every character a reader does not see: the white space, the separators, the control and format characters
// and the default-ignorable code points of Unicode (soft hyphen, the direction marks, the word joiner, the Hangul
// fillers, the variation selectors and the tag characters among them), plus U+0085, U+180E, U+200B, U+2800 and U+FFFD.
// A list of three such characters left the rest in front of "//user:password@host", which then read as a relative path
// and showed the password (K2-F1 of the outside reading, 2026-11-22). Every other character at an end stays.
// The Unicode noncharacters (U+FDD0 to U+FDEF and U+xFFFE, U+xFFFF of every plane) and U+FFFC, the object replacement
// character, are at an end too: a reader sees nothing there (V6 of the Antigravity run, 2026-12-05).
const URL_EDGE_CLASS = /^[\s\p{Cc}\p{Cf}\p{Z}\p{Default_Ignorable_Code_Point}\p{Noncharacter_Code_Point}\uFFFC]$/u;
function isUrlEdge(c: number): boolean {
  if (c <= 0x20 || c === 0x85 || c === 0x180e || c === 0x200b || c === 0x2800 || c === 0xfffd) return true;
  if (c >= 0xd800 && c <= 0xdfff) return false;
  return URL_EDGE_CLASS.test(String.fromCodePoint(c));
}
// A header value reaches this code as one code unit per byte (fetch hands out a ByteString), so a Location whose bytes are
// UTF-8 text shows each character as two or three Latin-1 characters, and an invisible character at its start (U+3000 as
// the bytes E3 80 80) is then not the character the edge trim removes (V1 of the C1c outside run, 2026-11-22). The value
// is read as UTF-8 text when every code unit is a byte, one valid sequence at a time. This text
// is for the masking. The address that is followed is read by locationAsUtf8, which reads valid UTF-8 first (K13) and
// otherwise takes the value as it arrived.
function headerText(raw: string): string {
  let high = false;
  for (let i = 0; i < raw.length; i++) {
    const c = raw.charCodeAt(i);
    if (c > 0xff) return raw;
    if (c > 0x7f) high = true;
  }
  if (!high) return raw;
  // Valid UTF-8 sequences are decoded one by one, so a multi-byte invisible lead is read as the character it spells even when
  // another byte of the value is invalid (QA-1, 2026-11-23). A byte that is not valid UTF-8 stays as it arrived between the
  // first and the last printable ASCII character, and is U+FFFD, an edge character, before the first and after the last one,
  // so such a byte cannot shield the edge characters next to it from the trim.
  const bytes = Uint8Array.from(raw, (ch) => ch.charCodeAt(0));
  let firstAscii = -1;
  let lastAscii = -1;
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i]! > 0x20 && bytes[i]! < 0x7f) { if (firstAscii < 0) firstAscii = i; lastAscii = i; }
  }
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  let out = "";
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i]!;
    if (b < 0x80) { out += raw[i]; i++; continue; }
    const len = b >= 0xc2 && b <= 0xdf ? 2 : b >= 0xe0 && b <= 0xef ? 3 : b >= 0xf0 && b <= 0xf4 ? 4 : 0;
    if (len > 0 && i + len <= bytes.length) {
      try { out += decoder.decode(bytes.subarray(i, i + len)); i += len; continue; } catch { /* not valid UTF-8 */ }
    }
    out += firstAscii < 0 || i < firstAscii || i > lastAscii ? "\ufffd" : raw[i];
    i++;
  }
  return out;
}

// C0 controls and spaces, the characters a URL parser removes at either end of an address.
function isC0OrSpace(c: number): boolean {
  return c <= 0x20;
}

// HTTP white space: tab, LF, CR and space.
function isHttpSpace(c: number): boolean {
  return c === 0x09 || c === 0x0a || c === 0x0d || c === 0x20;
}

// A redirect target the way a report may show it. The scheme, the host and the path stay readable,
// and the parts that can carry a secret do not: the user name and the password are removed, every
// query value becomes ***, and the fragment is dropped. The caller cuts the result to length
// afterwards, because a cut is not a mask. Up to 0.3.4 a refused redirect to
// https://user:password@host/ kept both in the check's detail and in the returned location (outside
// review, 2026-09-22). A target the URL parser refuses is masked by hand: nothing after the first ?
// or # survives, and when the target has a scheme or starts with two slashes, everything up to the
// last @ before them is shown as ***. Mirrors worker.ts maskLocation().
// User information is also recognised from the text, not only from the parser: a ? or # inside it ends the
// authority for the parser, which then reads "https://user:pa?ss@host/" as host "user", port "pa" and a query
// (or refuses it), and a scheme the parser refuses ("my_app://", "1app://", "ht tps://") lets it resolve the text
// as a relative path. In both cases the text before the last @ is still user information to a reader, so it is
// masked from the text. The optional third argument is the text an address was written as, when href is its
// parsed form: if that text hides user information the parser moved, it is masked instead of the parsed form.
// When a parser and a reader would disagree about where the user information ends, only the scheme and "//***" are
// shown, so no host is named either. The decision is made once, from the written text, at the top of the function.
export function maskLocation(href: string, base?: string, written?: string): string {
  // A run of gap characters between two slashes is read as the "//" a reader sees, for a direct call as for a call through
  // shownTarget(), which cleans the address first (n25 of the outside review of 2026-12-16, Tek-1016).
  href = String(href).replace(SLASH_GAP, "$1");
  // The characters a URL parser drops before it reads anything: tab, CR and LF wherever they stand, and C0 controls
  // and spaces at either end. Until 2026-11-22 only the first three went, so a leading space or control character hid
  // a scheme from the ambiguity test below, and " https:/user:pw@@host" against a base printed the password in the
  // resolved path (V4-3, outside fuzz run 2026-11-22).
  // The same reading also removes, at either end, the invisible characters that a URL parser keeps: the Unicode
  // white space, U+0085, U+180E, U+200B and U+FFFD. A reader does not see them, so a value that starts with U+2003
  // and then https:/user:pw@host is read as the address it shows (L3 of the third independent check).
  const parserInput = (t: string) => trimEnds(t.replace(/[\t\n\r]/g, ""), isUrlEdge);
  const text = parserInput(String(href));
  // Where an authority starts in a text, read from the text and not from the parser: after a scheme and two slashes, the
  // scheme being whatever stands before "://" with no / \ ? or # in it. invalid is true when that "scheme" is not one.
  const shapeOf = (t: string) => {
    const m = /^[a-z][a-z0-9+.-]*:/i.exec(t);
    let start = m ? m[0].length : 0;
    let invalid = false;
    const sep = t.indexOf("://");
    if (sep >= 0 && !(m && m[0].length === sep + 1) && !/[\/\\?#]/.test(t.slice(0, sep))) { start = sep + 1; invalid = true; }
    let from = start;
    while (from < t.length && (t[from] === "/" || t[from] === "\\")) from++;
    return { start, from, scheme: m !== null || invalid, invalid };
  };
  // Ambiguity is decided once, from the written text alone, before any branch below reads it. A text that holds an @ is
  // read the same way by a URL parser and by a person only when it starts exactly as "<scheme>://" or "//" followed by a
  // character that is no slash, and no backslash, ? or # stands between that start and the first slash or the last @. Any
  // other start is read differently by each reader (three slashes, a backslash, a scheme colon with no or one slash, a
  // later "://" after the @, an @ before the scheme colon), and so is a ? or # in front of the @ (the parser reads the host
  // before it and a query after it, a person reads the text before the @ as user information). Such a text shows only its
  // scheme, or nothing, and no host. A start with no scheme-like word and no leading // is a relative reference and is
  // not decided here: "/a@b", "docs/@name", "?e=a@b.com" and "#x@y" keep the reading they have below.
  const ambiguous = (t: string): boolean => {
    if (!t.includes("@")) return false;
    const m = /^[a-z][a-z0-9+.-]*:/i.exec(t);
    const sep = t.indexOf("://");
    // A word the URL parser refuses as a scheme, followed directly by a slash or a backslash, as in my_app:/user:pw@host,
    // reads as a scheme to a person and as a relative path to the parser (L2 of the third independent check).
    const lead = m ? m[0] : sep >= 0 && !/[\/\\?#]/.test(t.slice(0, sep)) ? t.slice(0, t.indexOf(":") + 1) : ((/^[^\/\\?#@:]+:(?=[\/\\])/.exec(t)) || [""])[0];
    if (lead.includes("@")) return true;
    if (lead === "" && !/^[\/\\]{2}/.test(t)) return false;
    const p = lead.length;
    if (t[p] !== "/" || t[p + 1] !== "/" || p + 2 >= t.length || t[p + 2] === "/" || t[p + 2] === "\\") return true;
    const lastAt = t.lastIndexOf("@");
    if (lastAt < p + 2) return false;
    const slash = t.indexOf("/", p + 2);
    return /[\\?#]/.test(t.slice(p + 2, slash >= 0 && slash < lastAt ? slash : lastAt));
  };
  if (written !== undefined) {
    // A gap between two slashes is removed from the written form as it is from href, so a direct call with three arguments
    // hides what a call through shownTarget() hides (LTV-2 of the Antigravity run of 2026-12-20). When a gap was removed and
    // the text holds an @, href is the parsed form of an address that held the gap (the parser percent-encodes it), not the
    // address the reading sees, and the cleaned written form is masked instead.
    const writtenText = String(written).replace(SLASH_GAP, "$1");
    const gapRemoved = writtenText !== String(written);
    const w = parserInput(writtenText);
    // A written form that lost invisible characters at its ends was resolved by the parser with them, so href is not the
    // address the reading sees, and the written form is masked instead (differential fuzz against 3.260.6).
    const parserOwn = trimEnds(writtenText.replace(/[\t\n\r]/g, ""), isC0OrSpace);
    if (ambiguous(w) || shapeOf(w).invalid || ((w !== parserOwn || gapRemoved) && w.includes("@"))) return maskLocation(writtenText, base);
  }
  if (ambiguous(text)) {
    // The scheme is shown when it is one of the well-known schemes and a slash follows its colon, or when two slashes
    // follow its colon, which is the shape of a scheme and no other. Any other word before a colon and one slash or a
    // backslash may be a user name ("user_x:/pw@host", "CANARY:\pw@host"), and a word is a valid scheme name by RFC 3986
    // whatever it is, so no pattern can tell the two apart (outside audit 2026-12-15, U5; Tek-1015).
    const scheme = /^([\w+.-]{1,32}):[\/\\]/.exec(text);
    const shownScheme = scheme && (KNOWN_SCHEMES.has(scheme[1]!.toLowerCase()) || text.startsWith(scheme[1] + "://"));
    return (shownScheme ? scheme[1] + ":" : "") + "//***";
  }
  const shape = shapeOf(text);
  // The reading from the text alone. It is the answer when the URL parser finds no host, and for a text with no
  // scheme-like start and no authority start (two leading slashes or backslashes) it is tried before the parser, below.
  // masked records whether it hid user information.
  let masked = false;
  const fromText = () => {
    let s = text;
    const stop = s.search(/[?#]/);
    // A ? or # before the last @ can still belong to the user information of a text that has no scheme-like start
    // ("user_name:pa?ss@host"). When a colon and no slash stands before that ?, everything up to the last @ is shown as
    // ***, and the cut at the ? or # applies to what follows it. A backslash is no slash here: in a text with no scheme a
    // person reads a backslash between a Windows domain and a user name as part of the user name, and until 2026-11-22
    // a backslash before the # showed the text up to it, the start of the password included (V4-1, outside fuzz run
    // 2026-11-22). A scheme or an authority with a ? before the @ is ambiguous and has returned above.
    if (stop >= 0 && stop >= shape.from) {
      const lastAt = s.lastIndexOf("@");
      if (lastAt > stop && shape.from - shape.start < 2 && s.slice(0, stop).includes(":") && !s.slice(shape.start, stop).includes("/")) {
        const rest = s.slice(lastAt + 1);
        const rs = rest.search(/[?#]/);
        masked = true;
        return s.slice(0, shape.from) + "***@" + (rs >= 0 ? rest.slice(0, rs) + (rest[rs] === "?" ? "?***" : "") : rest);
      }
    }
    if (stop >= 0) s = s.slice(0, stop) + (s[stop] === "?" ? "?***" : "");
    const after = shapeOf(s);
    const hasScheme = after.scheme;
    const start = after.start;
    const from = after.from;
    // Without a scheme and two slashes there is normally no authority, and an @ is part of a
    // path ("path@2x.png" stays unmasked below). But when an @ still appears before the first
    // /, the text ahead of it reads as userinfo even when the parser here does not recognise it
    // as a scheme (an underscore, a leading digit or space, a stray control character), so that
    // shape is masked too instead of let through (VN1, round 3 Tek-542). With no slash at all
    // the same holds when a ":" comes before the last @: "user_name:secret@example.com" is
    // user:password and is masked, while "path@2x.png" has no ":" ahead of its @ and stays as
    // given (outside review V13, D5-1: the slashless shape used to return early and print the
    // password).
    if (!hasScheme && from - start < 2) {
      const firstSlash = s.indexOf("/");
      const firstAt = s.indexOf("@");
      if (firstAt < 0) return s;
      if (firstSlash < 0) {
        if (!s.slice(0, s.lastIndexOf("@")).includes(":")) return s;
      } else if (firstAt > firstSlash) {
        // Kept as a path on purpose, as in worker.ts maskLocation(): "CORP/erik:secret/sub@example.com" is a relative
        // path to every URL parser, and a rule that masked it would also mask real paths such as "img/photo:1@2x.png".
        return s;
      }
    }
    // Nothing tells which @ of a refused target ends the user information, so everything up to the
    // last one is shown as ***. The mask is visible on purpose: three review rounds on 2026-09-22
    // measured every rule that guessed, and each one either returned a password that holds a slash
    // or made the host vanish without a trace.
    const at = s.lastIndexOf("@");
    if (at < from) return s;
    masked = true;
    return s.slice(0, from) + "***@" + s.slice(at + 1);
  };
  // A text with no scheme-like start and no authority start is a relative reference to a URL parser, and against a base
  // it resolves into a path: "user_name:pw@host" became "https://<base host>/user_name:pw@host", and a redirect refused
  // as one hop too many passes the request URL as that base (outside fuzz run 2026-11-22, the base form of V4-1). A
  // person reads such a text as user information and a host, so when the reading from the text hides user
  // information that answer stands with or without a base. A ? or # before the last @ with a colon between them hides
  // user information that the parser reads as a query name or a fragment ("user?x:pw@host" against a base showed
  // "x:pw@host" as the query name), so the cut form from the text is shown then too. A relative reference with no colon
  // before its last @, such as "path@2x.png", "@scope/pkg" or "p?mail=a@b.com", is still resolved against the base
  // below, as before.
  const lastAtText = text.lastIndexOf("@");
  if (!shape.scheme && shape.from - shape.start < 2 && lastAtText > 0 && text.slice(0, lastAtText).includes(":")) {
    const shown = fromText();
    const cut = text.search(/[?#]/);
    const cutBeforeAt = cut >= 0 && cut < lastAtText;
    // With a base the URL reading puts the text after a ? or # into a query or a fragment and masks it, while the text
    // reading shows the text after the last @ as a host, so only *** is shown and neither reading shows the other's part
    // (differential fuzz against 3.260.6).
    if (masked) return base !== undefined && cutBeforeAt ? "***" : shown;
    if (cutBeforeAt && text.slice(cut, lastAtText).includes(":")) return shown;
  }
  let u: URL | null = null;
  if (!shape.invalid) {
    // The parser reads the same text as the reading above. Given href, it kept a leading U+00A0 or U+2003 and resolved
    // "<U+00A0>https://user:pw@host/p" against a base as a relative path with the password in it (fifth check).
    try { u = new URL(text, base); } catch { u = null; }
  }
  // An opaque URL (no authority, e.g. "u:name@host/") parses without throwing but has no
  // host, so clearing u.username/u.password is a silent no-op: WHATWG has nowhere to put
  // them and the credential-shaped text stays in the opaque path untouched. Route it through
  // the string branch below instead, the same one an unparseable target already uses
  // (outside review 2026-09-28: a bare "u:" scheme let the text after it through as the
  // CLI JSON "target" field, unmasked).
  if (u && u.host) {
    u.username = "";
    u.password = "";
    // One pass (Tek-560): a Set keeps the first-seen key order and collapses duplicates, and the
    // masked query is built once. Setting each key on u.searchParams re-serializes the whole
    // query every time, which is quadratic in the number of keys. An empty query is left alone,
    // so "?" stays "?" as before.
    const maskedQuery = new URLSearchParams();
    // append, not set: the keys are already unique, and set searches the whole list on every call.
    for (const key of new Set(u.searchParams.keys())) maskedQuery.append(key, "***");
    if (maskedQuery.toString() !== "") u.search = maskedQuery.toString();
    u.hash = "";
    return u.href;
  }
  // A scheme and an authority start that the URL parser refuses, as with the port "pa" in https://user:pa/ss?pw@host,
  // and a ? or # before the last @: no parse tells where the user information ends, and the cut at the ? showed part
  // of the password, so only the scheme is shown (fourth independent check). A refused target with no ? or # before
  // its last @ keeps the reading below, everything up to the last @ shown as ***.
  // The same holds for a text that starts with "//" and for a scheme the parser refuses ("my_app://", "1app://",
  // "ht tps://"): the cut at the ? showed the start of the password, so the scheme, when it is one, and "//***" are shown
  // (V1 of the Antigravity run, 2026-12-05).
  const qAt = text.slice(shape.from).search(/[?#]/);
  if (shape.from - shape.start >= 2 && qAt >= 0 && text.lastIndexOf("@") > shape.from + qAt) {
    const sc = /^[a-z][a-z0-9+.-]*:/i.exec(text);
    return (sc ? sc[0] : "") + "//***";
  }
  return fromText();
}

// The characters no address, redirect target or quoted link of a report shows, whatever their source: the control
// characters, the format characters, the default-ignorable code points, the line and paragraph separators, the Unicode
// noncharacters and U+FFFC. They are removed from every string that comes from the checked site before it is masked, so
// an invisible character cannot hide the start of "//user:password@host" from the mask or push a different path out of
// the cut (V2 of the Antigravity run, 2026-12-05). It is no part of stripInvisible(), which the rest of the report uses.
// U+2800, the Braille blank, is in the list too: isUrlEdge() names it, but it is no \p{Cf} and no default-ignorable code
// point, so it stood between two slashes in a Location or a Link header and hid the user information (U4 of the outside
// audit of 2026-12-15, Tek-1015). The white space, U+FFFD and the combining marks stay in the text, which is prose too.
const SITE_TEXT_JUNK = /[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\p{Zl}\p{Zp}\p{Noncharacter_Code_Point}\uFFFC\u2800]/gu;
function cleanSiteText(s: unknown): string {
  return String(s).replace(SITE_TEXT_JUNK, "");
}
// The schemes maskLocation() shows in front of "//***" when the text is ambiguous. Any other word is hidden with the rest.
const KNOWN_SCHEMES = new Set(["http", "https", "ftp", "ftps", "sftp", "ws", "wss", "file", "mailto"]);
// The same characters isUrlEdge() lists, found in a run between two slashes. A reader sees "//" there and reads what follows
// as an authority, so "/<U+200A>/user:pw@host" is masked as "//user:pw@host" is. This is for addresses only: the text of
// the report is not touched (U4 of the outside audit of 2026-12-15, Tek-1015). Since 0.10.15 the class also holds the
// combining marks (Mn), the enclosing marks (Me) and lone surrogates, which sit between two slashes as invisibly as a
// space (outside review of 2026-12-16, Tek-1016). isUrlEdge() stays as it is: a letter with a mark at the start of an
// address is no gap.
const SLASH_GAP = /([\/\\])[\s\p{Mn}\p{Me}\ud800-\udfff\p{Cc}\p{Cf}\p{Z}\p{Default_Ignorable_Code_Point}\p{Noncharacter_Code_Point}\uFFFC\u0085\u180e\u200b\u2800\ufffd]+(?=[\/\\])/gu;
function cleanAddress(s: unknown): string {
  return cleanSiteText(s).replace(SLASH_GAP, "$1");
}
// The one place an address from the checked site becomes text of a check's detail: cleaned, then masked, then cut to 120.
// Every Location, Link header, href and final address goes through it (K2 of the fix plan, 2026-12-06).
function shownTarget(raw: string, base?: string, written?: string): string {
  raw = stripSiteAddressLead(raw);
  if (written !== undefined) {
    // The parser read the written text with these characters in it, so when cleaning changes a text that holds an "@",
    // its parsed form is not the address a reader sees, and the cleaned written text is masked instead.
    const seen = cleanAddress(stripSiteAddressLead(written));
    if (seen !== written && seen.includes("@")) return cut(maskLocation(seen, base), 120);
    written = seen;
  }
  return cut(maskLocation(cleanAddress(raw), base, written), 120);
}
// The start of an address from the checked site (a Location, a Link header target, a link element): a run of combining marks,
// enclosing marks, lone surrogates and the characters of the gap class is removed, because a reader sees none of them and
// reads "//user:pw@host" behind them as an authority (LTV-1 of the Antigravity run of 2026-12-20). This is for addresses from the
// checked site only. isUrlEdge() is unchanged, so the first such character of a typed target is still not removed (Tek-1016,
// point 6). A spacing combining mark such as U+0903 is not in the class and stays, as it does between two slashes.
const SITE_ADDRESS_LEAD = /^[\s\p{Mn}\p{Me}\ud800-\udfff\p{Cc}\p{Cf}\p{Z}\p{Default_Ignorable_Code_Point}\p{Noncharacter_Code_Point}\uFFFC\u0085\u180e\u200b\u2800\ufffd]+/u;
function stripSiteAddressLead(s: string): string {
  return String(s).replace(SITE_ADDRESS_LEAD, "");
}

// Unicode bidi controls (U+202A to U+202E, U+2066 to U+2069) have no place in a check's
// detail: text quoted from the fetched file could otherwise read in a different order here
// than in the file itself, and the right-to-left override is the classic way to do that
// (round 19, V6-U1). Mirrors worker.ts stripBidi().
export function stripBidi(s: unknown): string {
  return String(s).replace(/[\u202A-\u202E\u2066-\u2069]/g, "");
}

// C0 and C1 control characters leave a check's detail as well. JSON escapes them, but a program
// that prints a detail to a terminal passes ESC through, so a published link could carry a
// sequence that clears the screen (Tek-496).
// Mirrors worker.ts stripControls().
export function stripControls(s: unknown): string {
  return String(s).replace(/[\u0000-\u001F\u007F-\u009F]/g, "");
}

// Invisible characters leave a check's detail too, by Unicode class and not from a list kept by hand: every
// format character (General_Category Cf: the zero-width characters, the left-to-right and right-to-left marks
// and the Arabic letter mark, the bidi controls, the invisible math operators, the soft hyphen, the byte-order
// mark, the tag characters U+E0000 to U+E007F), every Default_Ignorable_Code_Point (also the variation
// selectors U+FE00 to U+FE0F and U+E0100 to U+E01EF, the combining grapheme joiner and the Hangul fillers),
// and the line and paragraph separators U+2028 and U+2029 (Zl and Zp). They reorder or hide text that a
// reader sees differently from a program. Ordinary spaces (U+00A0, U+2000 to U+200A, U+202F, U+205F,
// U+3000) are not in the class and stay. Cost: an emoji sequence loses its zero-width joiners and its
// variation selector, so a family emoji reads as its members side by side, a heart written with U+FE0F shows
// in text style, and a tag flag shows as its black flag. The same class takes the zero-width non-joiner and
// joiner out of words that need them to join or to stay apart, so a quoted Persian, Malayalam or Devanagari
// word loses its joining mark and reads without it, and it takes the soft hyphen, the Arabic number signs
// U+0600 to U+0605 and the end-of-ayah mark U+06DD, which show as glyphs. Mirrors worker.ts stripInvisible();
// it is not exported, and validateHost applies it with the two functions above.
function stripInvisible(s: string): string {
  return String(s).replace(/[\p{Cf}\p{Default_Ignorable_Code_Point}\p{Zl}\p{Zp}]/gu, "");
}

export function normalizeHostInput(raw: unknown): string | null {
  // The hosted validator removes tab, CR and LF from the typed address before it reads it, then trims
  // (worker.ts, the /llms-txt-validator route). The URL parser would remove the same three characters
  // from anywhere in the string, but the scheme test below runs first, so "ht<TAB>tps://example.com"
  // was read as a host name here and as example.com there. Same order here: strip, trim, lower-case.
  let s = String(raw || "").replace(/[\t\r\n]/g, "").trim().toLowerCase();
  if (!s) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//.test(s)) s = "https://" + s;
  let u: URL;
  try { u = new URL(s); } catch { return null; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (u.port && u.port !== "443" && u.port !== "80") return null;
  if (u.username || u.password) return null;
  // One trailing dot names the same host in absolute form, so "example.com." is read as
  // example.com instead of refused (round 19, K7-P5). Mirrors worker.ts normalizeHostInput().
  const typedHost = u.hostname;
  return typedHost.length > 1 && typedHost.endsWith(".") ? typedHost.slice(0, -1) : typedHost;
}

// The path of the address as typed, when it is neither the root nor /llms.txt. validateHost keeps its
// reads pinned to /llms.txt and the home page, because a fixed path is part of the guard against use
// as a fetch proxy, so a typed /docs/llms.txt used to be dropped without a word while the result
// described the root file (outside retest 2026-09-26). The result now names the unused path in an
// info check. The case of the path is kept, and the query and fragment are never returned.
// Mirrors worker.ts enteredPath() (v3.176.0). The hosted route removes tab, CR and LF from the typed
// address before it calls enteredPath, as normalizeHostInput does, so this function removes them
// itself: "ht<TAB>tps://example.com" validates example.com and names no path. Without it the scheme
// test below did not match and the URL parser read the text as a path (audit round 25, R5-1).
export function enteredPath(raw: unknown): string {
  const typed = String(raw || "").replace(/[\t\r\n]/g, "").trim();
  let s = typed;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = "https://" + s;
  let u: URL;
  try { u = new URL(s); } catch { return ""; }
  const path = u.pathname;
  if (path === "/" || path === "" || path === "/llms.txt") return "";
  // A typed address whose user information the parser moved into the path, as in
  // https://corp.example\erik:password@host.example, read as host corp.example and path
  // /erik:password@host.example, repeated the password in this value (n7, independent rerun
  // 2026-11-22). The path is shown only when maskLocation shows it for the whole typed address.
  // The address is also read as it was typed, without the https:// added in front of it: "turva.dev:/user:pw@host/x" is
  // host turva.dev and a path to the parser, and a scheme and an authority to a reader. That one reading is tested by its
  // shape, not by comparing maskLocation of the typed text with the path: the parser percent-encodes the path, so a
  // comparison hid every ordinary path with a space or a letter outside ASCII (D3 of the check of 2026-12-16). The shape is a
  // word, a colon and a slash or a backslash at the start of an address to which the https:// was added, with a second colon
  // before the last @, which is the user information of a reader. Every other typed address keeps the value of 0.10.14,
  // among them "turva.dev/user:pw@host/x" (Tek-898), "turva.dev:443/x@y" and "user:pw@turva.dev/x".
  const readAsTyped = cleanAddress(typed);
  const lastAt = readAsTyped.lastIndexOf("@");
  const schemeAndAuthority = typed !== s && lastAt >= 0 && /^[^\/\\?#@:]+:[\/\\]/.test(readAsTyped)
    && readAsTyped.slice(readAsTyped.indexOf(":") + 1, lastAt).includes(":");
  return s.includes("@") && (!maskLocation(s).includes(path) || schemeAndAuthority) ? "/***" : path;
}

// The host a refused typed address is named by in an error. An address with an @, a ? or a # is named by the host the
// parser reads from it, and only when that host is the text right after the last @, or the text has no @: with a ? or #
// before the @ the parser reads the user name as the host, and //user?@example.com named "user" (n8, independent
// rerun 2026-11-22). Mirrors worker.ts validatorEcho().
function typedHostEcho(raw: string): string {
  const host = normalizeHostInput(raw) || "";
  const at = raw.lastIndexOf("@");
  // The text after the last @ has to be the parsed host in full: the host is followed by the end of the text, a port, a path,
  // a query, a fragment or a backslash, once with one trailing dot in between. A bare prefix match named the user name of
  // "//admin?@admin.example.com" as "admin" (K12 of the Antigravity review, 2026-12-01). Mirrors worker.ts echoHostEnds().
  return host && (at < 0 || echoHostEnds(raw.slice(at + 1).toLowerCase(), host)) ? host : "";
}
function echoHostEnds(rest: string, host: string): boolean {
  if (!rest.startsWith(host)) return false;
  let next = rest.slice(host.length);
  if (next.startsWith(".")) next = next.slice(1);
  return next === "" || /^[:\/?#\\]/.test(next);
}
// A Location value reaches this code as one code unit per byte. When those bytes are valid UTF-8 text with at least one
// non-ASCII byte, the address is read from the text, as a browser does and as markdown-parity-check has done since 0.2.43:
// "/caf" + the bytes C3 A9 resolves to /caf%C3%A9 and not to the double-encoded /caf%C3%83%C2%A9 (K13 of the Antigravity
// review, 2026-12-01). Any other value is returned as it arrived. Mirrors worker.ts locationAsUtf8().
function locationAsUtf8(raw: string): string {
  let high = false;
  for (let i = 0; i < raw.length; i++) {
    const c = raw.charCodeAt(i);
    if (c > 0xff) return raw;
    if (c > 0x7f) high = true;
  }
  if (!high) return raw;
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(Uint8Array.from(raw, (ch) => ch.charCodeAt(0)));
  } catch {
    return raw;
  }
}
// The address a --json error report names as its target (K11 of the Antigravity review, 2026-12-01). It is the address
// typed on the command line, masked like every address the tool prints. A relative reference that still holds an "@" after
// masking, such as "/user:secret@host", is shown as "/***": maskLocation keeps it as a path for a Location header
// (decision Tek-898), but here the text is the user's own argument and may be user information. Every other form keeps
// the masked text maskLocation gives. The invisible, control and bidi characters are removed before the masking as well
// as after it (V7 of the Antigravity run, 2026-12-02): an invisible character between the slashes of "//user:secret@host"
// made maskLocation read the text as a path and show the password.
export function maskTypedTarget(raw: string): string {
  const cleaned = cleanAddress(raw);
  const shown = cleanSiteText(maskLocation(cleaned));
  // The cleaned input is tested as well as the masked text: "/user:secret?q=1@example.com" is masked to
  // "/user:secret?***", which holds no @ any more (V3 of the Antigravity run, 2026-12-05).
  // A single backslash reads as the same path start (0.10.4, X-0286d20a74 of the security audit of 2026-12-10): up to
  // 0.10.3 "\user:pa/ss@example.com" was echoed whole in the error's target field. Two of them, or a backslash and a
  // slash, start an authority, which maskLocation masks.
  if (hasBackslashUserInfo(cleaned)) return "//***";
  return (shown.includes("@") || cleaned.includes("@")) && (/^\/(?!\/)/.test(shown) || /^\\(?![\/\\])/.test(shown)) ? "/***" : shown;
}
// A text with no scheme where a backslash stands before the first "/", and the first "@" only after that "/", is a path to
// maskLocation and user information to a reader, as in "host\user:pass/word@other.example".
function hasBackslashUserInfo(t: string): boolean {
  if (/^(?:[\/\\]|[a-z][a-z0-9+.-]*:)/i.test(t)) return false;
  const slash = t.indexOf("/");
  const backslash = t.indexOf("\\");
  return backslash >= 0 && backslash < slash && t.indexOf("@") > slash;
}

export function isValidPublicHost(host: string | null | undefined): boolean {
  if (!host || host.length > 253) return false;
  if (host.startsWith("[") || /^\d+\.\d+\.\d+\.\d+$/.test(host)) return false;
  if (!/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/.test(host)) return false;
  const tld = host.split(".").pop()!;
  // arpa and onion since round 19 (P3): home.arpa is the home-network name of RFC 8375,
  // in-addr.arpa and ip6.arpa name addresses, and an onion name never resolves on the public web.
  // localdomain since 2026-09-27 (Tek-496): localhost.localdomain is the loopback alias that many
  // hosts files carry, and it passed this list although the name never resolves on the public web.
  if (["localhost", "localdomain", "local", "internal", "home", "lan", "corp", "test", "invalid", "arpa", "onion"].includes(tld)) return false;
  return true;
}

// The largest read limit a caller may ask for, and the largest timeout the platform timer takes. The limit was
// set when the HTML check read the whole body with one pattern, and a body of attribute-like text that was
// several megabytes long overflowed the engine's stack inside it. Since 0.9.5 (the change was made for 0.9.4,
// which never reached npm) that check reads tags in linear time, so the overflow no longer sets the limit;
// 2 MiB stays as a bound on the memory and time one call may take, eight times the default. The value has not
// been measured again since that change.
const MAX_CAP = 2097152;
const MAX_TIMEOUT_MS = 2147483647;

// opts.timeoutMs and opts.cap come from the caller. A value that is not a whole number in range used to
// switch the limit off (NaN and Infinity made the size test false for every chunk) or to throw from inside
// the read loop, so it is refused before the first request instead.
function requestLimits(opts: FetchOptions): { timeoutMs: number; cap: number } {
  const timeoutMs: unknown = opts.timeoutMs ?? 8000;
  const cap: unknown = opts.cap ?? 262144;
  if (typeof timeoutMs !== "number" || !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_TIMEOUT_MS) throw new RangeError("opts.timeoutMs must be an integer from 1 to " + MAX_TIMEOUT_MS + " (milliseconds)");
  if (typeof cap !== "number" || !Number.isInteger(cap) || cap < 1 || cap > MAX_CAP) throw new RangeError("opts.cap must be an integer from 1 to " + MAX_CAP + " (bytes)");
  return { timeoutMs, cap };
}

// opts.path is joined to a host that was checked already, so it may carry a path and a query and nothing else.
// A path that does not start with a slash can change the port or the end of the host name (":8443/x",
// ".other.example/x", "x"), and one that starts with two slashes or a slash and a backslash is an address with
// another host in the eyes of a URL parser. Control characters are refused as well: a parser removes tab, CR
// and LF silently, and that changes what the text means.
function requestPath(path: unknown): string {
  if (path === undefined || path === null) return "/llms.txt";
  const refuse = (): never => { throw new TypeError('opts.path must start with a single "/" (not "//" or "/\\") and hold no control character: only a path and a query can be given, never a host or a port'); };
  if (typeof path !== "string" || path[0] !== "/" || path[1] === "/" || path[1] === "\\") return refuse();
  for (let i = 0; i < path.length; i++) {
    const c = path.charCodeAt(i);
    if (c < 32 || c === 127) return refuse();
  }
  return path;
}

// opts.userAgent and opts.accept are header values from the caller. Until 0.9.6 a value that was not a string
// reached fetch, which sent 42 as "42" and an object as "[object Object]", while the README promised a refusal
// before any request (J7 v203 and v204, Tek-951). undefined and null mean the default, as for path.
function headerOption(name: "userAgent" | "accept", value: unknown, fallback: string): string {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== "string") throw new TypeError("opts." + name + " must be a string: it is the value of the " + (name === "userAgent" ? "user-agent" : "accept") + " request header");
  return value;
}

// opts.path and opts.accept were added for the v2 discovery checks, which need the
// site's home page as well as its llms.txt. Nothing else moved: the redirect budget,
// the same-host rule, the credential and port rejections and the 256 KiB cap are the
// guards this function was measured against.
export async function fetchLlmsTxt(host: string, opts: FetchOptions = {}): Promise<FetchedLlmsTxt | FetchRedirect> {
  // Host-shape check at the entry: the same normalizeHostInput and isValidPublicHost that validateHost
  // applies, so a direct caller gets the answer validateHost would give (upper case, one trailing dot
  // and a raw IDN name are accepted and fetched in their normalised form). The helper is exported, so
  // without this a direct caller could make the first request to an IP literal or an internal-use name.
  // It checks the shape of the name only and does not resolve it. The refusal reuses the unsafe-target
  // result with no status and no location: nothing was requested, and the typed host is not echoed back.
  const normalized = normalizeHostInput(host);
  if (!normalized || !isValidPublicHost(normalized)) return { redirect: true, reason: "unsafe-target", status: 0, location: "" };
  host = normalized;
  const { timeoutMs, cap } = requestLimits(opts);
  const userAgent = headerOption("userAgent", opts.userAgent, UA);
  const accept = headerOption("accept", opts.accept, "text/plain, text/markdown;q=0.9, */*;q=0.1");
  const reqApex = host.startsWith("www.") ? host.slice(4) : host;
  let url = "https://" + host + requestPath(opts.path);
  // The address is parsed once before the first request: it must still name the https scheme, the checked host,
  // the default port and no credentials. A path that passed requestPath cannot change that, so this is a second lock.
  {
    const first = new URL(url);
    if (first.protocol !== "https:" || first.hostname !== host || first.port !== "" || first.username !== "" || first.password !== "") throw new Error("the request address does not keep the host that was checked");
  }
  let redirectedFrom: string | null = null;
  let hidden = false;
  // One budget for the whole redirect chain, not one per hop. Mirrors the hosted validator
  // (turva.dev/llms-txt-validator), which is canonical: with five hops a per-hop signal made
  // the caller's timeout five times longer than the value it passed in.
  const deadline = Date.now() + timeoutMs;
  for (let hop = 0; ; hop++) {
    const res = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(Math.max(1, deadline - Date.now())),
      headers: { "user-agent": userAgent, "accept": accept }
    });
    if (res.status >= 300 && res.status < 400) {
      // Six paths leave this branch, five returns and one continue, and not one of them
      // ever reads the redirect body. undici holds the connection until a body is read or
      // cancelled, so it is released here, once, before the location is even parsed. A
      // failed cancel must not turn a redirect verdict into a throw (2026-09-10).
      try { await res.body?.cancel(); } catch { /* the verdict below is the answer */ }
      const loc = res.headers.get("location") || "";
      const shown = headerText(loc);
      const locUrl = locationAsUtf8(loc);
      if (!loc) return { redirect: true, reason: "no-location", status: res.status, location: "" };
      if (hop >= 4) return { redirect: true, reason: "too-many", status: res.status, location: shownTarget(shown, hidden ? undefined : url) };
      let next: URL;
      try { next = new URL(locUrl, url); } catch { return { redirect: true, reason: "bad-location", status: res.status, location: shownTarget(shown, hidden ? undefined : url) }; }
      const parsedHref = next.href;
      // LV-22 (round S3, Tek-546): one trailing dot names the same host, as it does in the typed
      // address (normalizeHostInput), so a redirect to https://example.com./ is a same-site redirect.
      // A second dot still fails the host test below.
      if (next.hostname.length > 1 && next.hostname.endsWith(".")) next.hostname = next.hostname.slice(0, -1);
      const safeTarget = next.protocol === "https:" && !next.port && !next.username && !next.password && isValidPublicHost(next.hostname);
      const twin = (next.hostname.startsWith("www.") ? next.hostname.slice(4) : next.hostname) === reqApex;
      // The origin of the request is the base here: with none, a protocol-relative Location with an edge byte after it
      // ("//evil.example/x@trusted.example") was read from the text and shown as "//***@trusted.example", which names the
      // wrong host (V4 of the Antigravity run, 2026-12-05).
      if (!safeTarget) return { redirect: true, reason: "unsafe-target", status: res.status, location: shownTarget(next.href, new URL(url).origin, shown) };
      if (!twin) return { redirect: true, reason: "off-host", status: res.status, location: shownTarget(next.href, new URL(url).origin, shown) };
      // A followed Location that reads as user information, as user_name:password@example.com resolved into
      // https://example.com/user_name:password@example.com, kept the password in the address the report showed (n1,
      // independent rerun 2026-11-22). The Location is read as written, against the address it came from, as a refused
      // one is. When that reading masks more than the parsed address shows, the chain is marked: every later address
      // that keeps its path is resolved from this one, so the final address is shown as its scheme, its host and "/***", and a later
      // refused Location is read without this address as its base.
      // A later Location that keeps nothing of the marked address, such as an absolute address or a path from the root,
      // clears the mark: it is resolved against the marked address and against the same origin with every path segment
      // and the query replaced, at the same depth, and when both give the same address the path and the query of the
      // marked address did not reach it. Bases one segment deep let ".." and "../x" clear the mark while the hidden
      // segments stayed (F1 of the seventh check, 2026-11-22).
      const inheritsBase = (() => { const u0 = new URL(url); let n = 0; const alt = u0.origin + u0.pathname.replace(/[^\/]+/g, () => "zz9q" + n++) + (u0.search ? "?zz9q" : ""); try { return new URL(locUrl, url).href !== new URL(locUrl, alt).href; } catch { return true; } })();
      // The Location goes through cleanSiteText before it is masked, as every address from the checked site does (sibling of Tek-956 K2, outside audit 2026-12-15 H2).
      const cleanedShown = cleanAddress(stripSiteAddressLead(shown));
      hidden = maskLocation(cleanedShown, url) !== maskLocation(parsedHref) || maskLocation(next.href, undefined, cleanedShown) !== maskLocation(next.href) || (hidden && inheritsBase);
      if (!redirectedFrom) redirectedFrom = url;
      url = next.href;
      continue;
    }
    let bytes = 0, truncated = false;
    let held = new Uint8Array(0);
    if (res.body) {
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.length;
        if (bytes > cap) {
          truncated = true;
          held = appendChunk(held, bytes - value.length, value.subarray(0, value.length - (bytes - cap)), cap);
          bytes = cap;
          // A cancel that throws must not turn a read that already hit the cap into a network error (K45 of the Antigravity review).
          try { await reader.cancel(); } catch { /* the cap is the answer */ }
          break;
        }
        held = appendChunk(held, bytes - value.length, value, cap);
      }
    }
    const buf = held.subarray(0, bytes);
    return {
      status: res.status,
      contentType: res.headers.get("content-type") || "",
      linkHeader: res.headers.get("link") || "",
      // One byte-order mark leaves here. Two stay, because validateLlmsTxt takes one more from a direct caller.
      text: new TextDecoder("utf-8", { ignoreBOM: true }).decode(buf).replace(/^\uFEFF(?!\uFEFF)/, ""),
      bytes,
      truncated,
      redirectedFrom,
      finalUrl: url,
      ...(hidden ? { shownFinalUrl: "https://" + new URL(url).host + "/***" } : {})
    };
  }
}

// A body is copied into one buffer that doubles up to the cap. An array of the chunks held one object per piece, so a body sent
// in one-byte pieces took hundreds of times its own size. The caller has checked that used + chunk.length is within the cap.
// Mirrored from the hosted validator at turva.dev in 0.10.22.
function appendChunk(buf: Uint8Array<ArrayBuffer>, used: number, chunk: Uint8Array, cap: number): Uint8Array<ArrayBuffer> {
  if (!chunk.length) return buf;
  if (used + chunk.length > buf.length) {
    const grown = new Uint8Array(Math.min(cap, Math.max(buf.length * 2, used + chunk.length)));
    grown.set(buf.subarray(0, used));
    buf = grown;
  }
  buf.set(chunk, used);
  return buf;
}

// A backslash escapes the character after it when an odd number of backslashes precede it.
function isEscaped(s: string, i: number): boolean {
  let n = 0;
  for (let b = i - 1; b >= 0 && s[b] === "\\"; b--) n++;
  return n % 2 === 1;
}

// Inline code spans, marked per character across the whole document, so a link written inside
// backticks is read as the code it is (outside audit 2026-09-26, Tek-496), including when the
// span itself crosses a real line ending. V2 (Tek-526): a fenceless "`[a](b)\ncontinued`" was
// masked only on its own line, so the second line escaped the mask and its bracket read as a
// real link. A span opens with a run of backticks and closes with the next run of the same
// length anywhere in the text. A pair in two different blocks, as inlineBlockReader reads them,
// is not a code span in CommonMark, so it is left unmasked and its backticks stay literal (VREG2,
// round 3 Tek-542: backticks in two different list items used to enclose a real hyperlink
// between them). Such a pair consumes neither run: its closer is still free to open a span of its own in its own
// block. Until 2026-11-04 the scan jumped past the closer, so a stray backtick moved the mask by
// one run, a link inside the next real span counted as a link and text after it could count as
// code (Tek-745). An escaped first backtick is literal and the rest of its run still opens, while
// a closing run is never escaped, because a backslash inside a code span is literal. Each run
// carries the number of its block, read once per line, so comparing two runs
// costs nothing however far apart they sit. Runs are grouped by length and every group is read
// with one forward pointer, so the scan stays linear on a document of unmatched runs. Mirrored
// from the hosted validator at turva.dev in 0.6.0.
// literal, called with rising positions, is true for a backtick run that lies in a link target, in raw inline HTML or in an
// autolink and so opens no span.
function codeSpanMask(text: string, lineBlocks: number[] = readBlocks(text.split("\n")), literal?: (at: number, mask: Uint8Array) => boolean): Uint8Array {
  const mask = new Uint8Array(text.length);
  const runs: { at: number; len: number; escaped: boolean; block: number }[] = [];
  let line = 0;
  let block = lineBlocks[0]!;
  for (let i = 0; i < text.length; ) {
    if (text[i] === "\n") {
      block = lineBlocks[++line]!;
      i++;
      continue;
    }
    if (text[i] !== "`" || block < 0) { i++; continue; }
    let j = i;
    while (j < text.length && text[j] === "`") j++;
    runs.push({ at: i, len: j - i, escaped: isEscaped(text, i), block });
    i = j;
  }
  const byLen = new Map<number, number[]>();
  runs.forEach((r, k) => { if (!byLen.has(r.len)) byLen.set(r.len, []); byLen.get(r.len)!.push(k); });
  const ptr = new Map<number, number>();
  for (let k = 0; k < runs.length; k++) {
    const r = runs[k]!;
    if (literal && literal(r.at, mask)) continue;
    const len = r.escaped ? r.len - 1 : r.len;
    const list = len > 0 ? byLen.get(len) : undefined;
    if (!list) continue;
    let p = ptr.get(len) || 0;
    while (p < list.length && list[p]! <= k) p++;
    ptr.set(len, p);
    if (p === list.length) continue;
    const close = runs[list[p]!]!;
    if (close.block !== r.block) continue;
    mask.fill(1, r.escaped ? r.at + 1 : r.at, close.at + close.len);
    k = list[p]!;
  }
  return mask;
}

// CommonMark 0.31.2 block structure parser (Sections 2.2, 4.1-4.8, 5.1-5.2, Appendix A).
// Reads container blocks (blockquotes and list items, nested arbitrarily) and leaf blocks (thematic
// breaks, ATX and setext headings, indented and fenced code blocks, raw HTML blocks of types 1-7,
// paragraphs, and link reference definitions) in a single linear pass. Tab columns follow section 2.2
// (stops every 4 columns, with partial tab padding when a marker consumes part of a tab). Blank
// lines match open list items in O(1) amortized time via the blockquote index stack, so deeply
// nested lists with many blank lines stay linear.
const INLINE_HEADING = /#{1,6}(?:[ \t]|$)/y;
const INLINE_UNDERLINE = /(?:=+|-+)[ \t]*$/y;
const INLINE_MARKER = /(?:[-*+]|(\d{1,9})[.)])(?=[ \t]|$)/y;
const INLINE_FENCE = /(`{3,})[^`]*$|(~{3,})/y;
// HTML blocks of CommonMark 0.31.2 section 4.6: types 1 to 5 end at a plain case-insensitive
// substring (CodeQL js/bad-tag-filter safe: type 2 ends at "-->" only, never "--!>"), while types
// 6 and 7 end at a blank line. Types 1-6 can interrupt a paragraph; type 7 cannot.
function hasRawEnd(s: string, ends: string[]): boolean { const t = s.toLowerCase(); return ends.some((e) => t.includes(e)); }
const HTML_BLOCK_NAMES = "address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h1|h2|h3|h4|h5|h6|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul";
// Each entry: [startAtContent, endMarkers, startHtmlKind, contHtmlKind]
// htmlKind: 0 = none, 1 = tag/comment block line (types 1, 2 continuation, 6, 7), 2 = type 2 comment opener, 3 = PI/decl/CDATA (types 3-5).
const HTML_BLOCK_1_TO_5: [RegExp, string[], number, number][] = [
  [/^<(?:pre|script|style|textarea)(?:[ \t>]|$)/i, ["</pre>", "</script>", "</style>", "</textarea>"], 1, 1],
  [/^<!--/, ["-->"], 2, 1],
  [/^<\?/, ["?>"], 3, 3],
  [/^<!\[CDATA\[/, ["]]>"], 3, 3],
  [/^<![A-Za-z]/, [">"], 3, 3],
];
const HTML_BLOCK_TYPE6 = new RegExp("^</?(?:" + HTML_BLOCK_NAMES + ")(?:[ \\t]|/?>|$)", "i");
// Checked after type 1, so <pre>/<script>/<style>/<textarea> open tags match type 1 while
// self-closing <pre/> or closing </pre> match type 7 (matching CommonMark 0.31.2 section 4.6).
const HTML_BLOCK_TYPE7 = /^(?:<[A-Za-z][A-Za-z0-9-]*(?:[ \t]+[A-Za-z_:][A-Za-z0-9_.:-]*(?:[ \t]*=[ \t]*(?:[^ \t"'=<>`]+|'[^']*'|"[^"]*"))?)*[ \t]*\/?>|<\/[A-Za-z][A-Za-z0-9-]*[ \t]*>)[ \t]*$/i;
// Keep top-level anchored forms for collectLinks paragraph-end detection.
const RAW_HTML_BLOCKS: [RegExp, string[]][] = [
  [/^ {0,3}<(?:pre|script|style|textarea)(?:[ \t>]|$)/i, ["</pre>", "</script>", "</style>", "</textarea>"]],
  [/^ {0,3}<!--/, ["-->"]],
  [/^ {0,3}<\?/, ["?>"]],
  [/^ {0,3}<!\[CDATA\[/, ["]]>"]],
  [/^ {0,3}<![A-Za-z]/, [">"]],
];
const HTML_TYPE6 = new RegExp("^ {0,3}</?(?:" + HTML_BLOCK_NAMES + ")(?:[ \\t]|/?>|$)", "i");
// A Markdown blank line holds spaces and tabs only. trim() also removes no-break and ideographic spaces and other Unicode
// white space, and each of those is text in CommonMark (S3, LV-16): the structure decisions ask this instead, except the
// no-HTML check's block-opener scan, where only an empty line ends a type 1 block such as <pre (docs/parsing.md, check 8).
function isMdBlank(l: string): boolean {
  return /^[ \t]*$/.test(l);
}
function matchAt(re: RegExp, s: string, at: number): RegExpExecArray | null {
  re.lastIndex = at;
  return re.exec(s);
}
interface LineCursor { line: string; p: number; col: number; pad: number; }
function peekIndent(cur: LineCursor): { cols: number; nextP: number; blank: boolean } {
  let cols = cur.pad, c = cur.col + cur.pad, p = cur.p;
  while (p < cur.line.length) {
    const ch = cur.line[p];
    if (ch === " ") { cols++; c++; p++; }
    else if (ch === "\t") { const adv = 4 - (c % 4); cols += adv; c += adv; p++; }
    else break;
  }
  return { cols, nextP: p, blank: p === cur.line.length };
}
function advanceCols(cur: LineCursor, n: number): void {
  let rem = n;
  if (cur.pad > 0) {
    const take = Math.min(cur.pad, rem);
    cur.pad -= take; cur.col += take; rem -= take;
  }
  while (rem > 0 && cur.p < cur.line.length) {
    const ch = cur.line[cur.p];
    if (ch === " ") { cur.p++; cur.col++; rem--; }
    else if (ch === "\t") {
      const adv = 4 - (cur.col % 4);
      cur.p++;
      if (adv <= rem) { cur.col += adv; rem -= adv; }
      else { cur.col += rem; cur.pad = adv - rem; rem = 0; }
    } else break;
  }
}
function restString(cur: LineCursor): string {
  return (cur.pad > 0 ? " ".repeat(cur.pad) : "") + cur.line.slice(cur.p);
}

interface ParsedHeading {
  level: 1 | 2;
  startLine: number;
  endLine: number;
  underLine: number;
  atx: boolean;
  topLevel: boolean;
  textLines: string[];
}
interface ParsedBlocks {
  blocks: number[];
  code: boolean[];
  fenced: boolean[];
  htmlLines: boolean[];
  htmlKinds: Uint8Array;
  htmlIds: Int32Array;
  hasHtml: boolean;
  quotePrefixLen: number[];
  headings: ParsedHeading[];
  defs: Map<string, string>;
  defAt: Set<number>;
  defLines: boolean[];
  inList: boolean[];
}

// A CommonMark link reference label is matched without regard to case or the exact run of
// whitespace inside it, so "[Guide]" and "[ guide ]" name the same definition.
function normalizeLinkLabel(s: string): string {
  let a = 0, b = s.length;
  while (a < b && " \t\n".includes(s[a]!)) a++;
  while (b > a && " \t\n".includes(s[b - 1]!)) b--;
  return s.slice(a, b).replace(/[ \t\n]+/g, " ").toLowerCase().toUpperCase();
}

// A destination written without angle brackets ends at an ASCII space or control character, and at nothing else (S3, LV-16):
// a no-break or an ideographic space is part of it, the way CommonMark reads one.
function isDestinationEnd(c: string): boolean {
  return c <= " " || c === "\x7f";
}

function bufHasSameLineTab(s: string, a: number, b: number): boolean {
  for (let i = a; i < b; i++) {
    const c = s[i];
    if (c === "\n") return false;
    if (c === "\t") return true;
  }
  return false;
}

// Parse one link reference definition starting at offset start in paragraph buffer buf
// (CommonMark 0.31.2, section 4.7). Returns null if no definition starts there; otherwise returns
// the normalized label, raw destination, and the index of the line end (or buf.length) consumed.
function parseOneLinkDef(buf: string, start: number): { label: string; dest: string; consumedEnd: number } | null {
  let p = start;
  while (p < buf.length && (buf[p] === " " || buf[p] === "\t")) p++;
  if (buf[p] !== "[") return null;
  // Link label: 1..999 chars, no unescaped '[' or ']', at least one non-whitespace char (section 4.7).
  const labelStart = p + 1;
  const maxLabelEnd = Math.min(buf.length, labelStart + 999);
  let labelEnd = -1;
  for (let q = labelStart; q <= maxLabelEnd && q < buf.length; q++) {
    const ch = buf[q]!;
    if (ch === "]") { labelEnd = q; break; }
    if (q === maxLabelEnd || ch === "[") return null;
    if (ch === "\\") {
      if (q + 1 < maxLabelEnd && buf[q + 1] !== "\n") { q++; continue; }
      if (q + 1 < buf.length && buf[q + 1] === "]") return null;
    }
  }
  if (labelEnd === -1 || buf[labelEnd + 1] !== ":") return null;
  const label = normalizeLinkLabel(buf.slice(labelStart, labelEnd));
  if (!label) return null;
  const labelNl = buf.indexOf("\n", labelStart);
  const labelMultiLine = labelNl !== -1 && labelNl < labelEnd;
  const hasEdgeNonAsciiWs = /^\s|\s$/u.test(label);
  // Optional spaces/tabs and at most one line ending between ":" and destination (section 4.7).
  const colonStart = labelEnd + 2;
  p = colonStart;
  while (p < buf.length && (buf[p] === " " || buf[p] === "\t")) p++;
  const destOnNextLine = buf[p] === "\n";
  if (destOnNextLine) {
    p++;
    while (p < buf.length && (buf[p] === " " || buf[p] === "\t")) p++;
  }
  if (p >= buf.length || buf[p] === "\n") return null;
  // Where commonmark.js 0.31.2 and micromark 4.0.3 disagree (Class 1: same-line tab; Class 3:
  // non-ASCII whitespace at label edges), keep 0.9.11's reading for new 0002 definition shapes.
  const colonTab = bufHasSameLineTab(buf, colonStart, p);
  const isNewBaseDef = labelMultiLine || destOnNextLine;
  if (isNewBaseDef && (colonTab || hasEdgeNonAsciiWs)) return null;
  // Destination: either <...> or non-empty balanced-parenthesis run (sections 4.7 and 6.3).
  let dest = "";
  let afterDest = p;
  if (buf[p] === "<") {
    let q = p + 1;
    let foundGt = -1;
    while (q < buf.length && buf[q] !== "\n") {
      if (buf[q] === "\\" && q + 1 < buf.length && buf[q + 1] !== "\n") { q += 2; continue; }
      if (buf[q] === "<") return null;
      if (buf[q] === ">") { foundGt = q; break; }
      q++;
    }
    if (foundGt === -1) return null;
    dest = buf.slice(p + 1, foundGt);
    afterDest = foundGt + 1;
  } else {
    let q = p;
    let depth = 0;
    while (q < buf.length && !isDestinationEnd(buf[q]!)) {
      const ch = buf[q]!;
      if (ch === "\\" && q + 1 < buf.length && /[!-\/:-@\[-`{-~]/.test(buf[q + 1]!)) { q += 2; continue; }
      if (ch === "(") depth++;
      else if (ch === ")" && --depth < 0) return null;
      q++;
    }
    if (q === p || depth !== 0) return null;
    dest = buf.slice(p, q);
    afterDest = q;
  }
  const destNl = buf.indexOf("\n", afterDest);
  const destLineEnd = destNl === -1 ? buf.length : destNl;
  let tailPos = afterDest;
  while (tailPos < destLineEnd && (buf[tailPos] === " " || buf[tailPos] === "\t")) tailPos++;
  const destTailBlank = tailPos === destLineEnd;
  const destTailTab = bufHasSameLineTab(buf, afterDest, destLineEnd);
  // Optional title: separated by spaces/tabs and at most one line ending; must end its line.
  // If a title starting on a new line fails, the definition still succeeds without a title (section 4.7).
  let t = tailPos;
  let titleOnNextLine = false;
  if (t === destLineEnd && destLineEnd < buf.length) {
    titleOnNextLine = true;
    t = destLineEnd + 1;
    while (t < buf.length && (buf[t] === " " || buf[t] === "\t")) t++;
  }
  const open = buf[t];
  if (t > afterDest && (open === '"' || open === "'" || open === "(")) {
    const closeChar = open === "(" ? ")" : open;
    let q = t + 1;
    let titleEnd = -1;
    while (q < buf.length) {
      const ch = buf[q]!;
      if (ch === "\\" && q + 1 < buf.length && buf[q + 1] !== "\n") { q += 2; continue; }
      if (open === "(" && ch === "(") break;
      if (ch === closeChar) { titleEnd = q; break; }
      q++;
    }
    if (titleEnd !== -1) {
      const titleNl = buf.indexOf("\n", titleEnd + 1);
      const titleLineEnd = titleNl === -1 ? buf.length : titleNl;
      let k = titleEnd + 1;
      while (k < titleLineEnd && (buf[k] === " " || buf[k] === "\t")) k++;
      if (k === titleLineEnd) {
        const titleBodyNl = buf.indexOf("\n", t + 1);
        const firstClose = buf.indexOf(closeChar, t + 1);
        const firstOpen = open === "(" ? buf.indexOf("(", t + 1) : -1;
        const isNewTitle =
          (titleBodyNl !== -1 && titleBodyNl < titleEnd) ||
          (firstClose !== -1 && firstClose < titleEnd) ||
          (firstOpen !== -1 && firstOpen < titleEnd);
        const beforeTitleTab = titleOnNextLine ? destTailTab : bufHasSameLineTab(buf, afterDest, t);
        const afterTitleTab = bufHasSameLineTab(buf, titleEnd + 1, titleLineEnd);
        const badTab = (isNewBaseDef || isNewTitle) && (colonTab || beforeTitleTab || afterTitleTab);
        const badWs = (isNewBaseDef || isNewTitle) && hasEdgeNonAsciiWs;
        if (!badTab && !badWs) return { label, dest, consumedEnd: titleLineEnd };
      }
    }
    if (titleOnNextLine) {
      return isNewBaseDef && destTailTab ? null : { label, dest, consumedEnd: destLineEnd };
    }
    return null;
  }
  if (!destTailBlank) return null;
  if (isNewBaseDef && destTailTab) return null;
  return { label, dest, consumedEnd: destLineEnd };
}

type BlockContainer =
  | { kind: "blockquote" }
  | { kind: "list_item"; indent: number; empty: boolean; afterIndented?: 1 | 2 };
interface ParaLine { idx: number; content: string; bracketOffset: number; }
type BlockLeaf =
  | { kind: "paragraph"; id: number; containerDepth: number; lines: ParaLine[]; lazyType7?: number; markerText?: boolean; hasText?: boolean }
  | { kind: "fenced"; char: string; len: number; containerDepth: number }
  | { kind: "indented"; id: number; containerDepth: number }
  | { kind: "html"; ends: string[] | null; contKind: number; htmlId: number; containerDepth: number };

// htmlOf, the HTML block numbers of a reading with htmlBlocks, is given to a reading without them. Such a reading takes
// the lines of an HTML block as Markdown, and what they leave open ends with the block. Only the block numbers of such a
// reading are used, so it keeps no headings and reads no definitions when a paragraph closes. After a block that left a
// container or a fence open, it puts the paragraph from before the block back, and copying or parsing all lines of that
// paragraph every time took memory and time that grew with the length of the paragraph times the number of blocks.
function createBlockReader(htmlBlocks = false, htmlOf?: Int32Array): { feed: (line: string) => number; finish: () => ParsedBlocks } {
  const inList: boolean[] = [];
  const blocks: number[] = [];
  const code: boolean[] = [];
  const fenced: boolean[] = [];
  const htmlLines: boolean[] = [];
  const htmlKindsList: number[] = [];
  const htmlIdsList: number[] = [];
  let hasHtml = false;
  let nextHtmlId = 0;
  const quotePrefixLen: number[] = [];
  const defLines: boolean[] = [];
  const headings: ParsedHeading[] = [];
  const defs = new Map<string, string>();
  const defAt = new Set<number>();

  // Line start offsets in the blanked linkText (where fenced and htmlLines have length 0),
  // updated as each line finishes so defAt offsets match linkText exactly.
  const lineStarts: number[] = [];
  let linkOff = 0;

  const containers: BlockContainer[] = [];
  // Ascending indices of blockquote and empty list-item entries in containers, enabling O(1) amortized
  // blank-line matching and empty-item updates even on deeply nested blockquotes or lists.
  const quoteIndices: number[] = [];
  const emptyItems: number[] = [];
  let leaf: BlockLeaf | null = null;
  // Container depth of an indented code block just closed, kept across blank lines and deeper
  // blockquotes until another non-blockquote block opens or an enclosing container closes (Class 5).
  let indentedCodeDepth = -1;
  // True when the last indented code block opened outside every container.
  let topCode = false;
  let nextId = 0;
  // The shallowest the container stack has been since the current HTML block opened, for a reading given htmlOf.
  let low = 0;

  const truncateContainers = (len: number): void => {
    containers.length = len;
    if (len < low) low = len;
    if (len < indentedCodeDepth) indentedCodeDepth = -1;
    while (quoteIndices.length > 0 && quoteIndices[quoteIndices.length - 1]! >= len) quoteIndices.pop();
    while (emptyItems.length > 0 && emptyItems[emptyItems.length - 1]! >= len) emptyItems.pop();
  };
  const markItemsNonEmpty = (): void => {
    while (emptyItems.length > 0) {
      const idx = emptyItems.pop()!;
      const c = containers[idx]!;
      if (c.kind === "list_item") c.empty = false;
    }
  };
  // Extract leading link reference definitions from a paragraph buffer (CommonMark 0.31.2, section 4.7).
  // Returns the remaining non-definition lines in the paragraph.
  const extractDefs = (para: { lines: ParaLine[] }): ParaLine[] => {
    const pl = para.lines;
    if (pl.length === 0) return pl;
    // Fast check: only build buffer if first line's trimmed content starts with '['.
    const first = pl[0]!.content;
    let fp = 0;
    while (fp < first.length && (first[fp] === " " || first[fp] === "\t")) fp++;
    if (first[fp] !== "[") return pl;
    const parts: string[] = [];
    const offsets: number[] = [];
    let bufLen = 0;
    for (let k = 0; k < pl.length; k++) {
      offsets.push(bufLen);
      const s = pl[k]!.content;
      parts.push(s);
      bufLen += s.length + 1;
    }
    const buf = parts.join("\n");
    let pos = 0;
    while (pos < pl.length) {
      const parsed = parseOneLinkDef(buf, offsets[pos]!);
      if (!parsed) break;
      let endPos = pos;
      while (endPos + 1 < pl.length && offsets[endPos + 1]! <= parsed.consumedEnd) endPos++;
      const entry = pl[pos]!;
      if (entry.bracketOffset >= 0) defAt.add(lineStarts[entry.idx]! + entry.bracketOffset);
      for (let k = pos; k <= endPos; k++) defLines[pl[k]!.idx] = true;
      if (!defs.has(parsed.label)) defs.set(parsed.label, parsed.dest);
      pos = endPos + 1;
    }
    return pos === 0 ? pl : pl.slice(pos);
  };
  const closeLeaf = (): void => {
    if (leaf && leaf.kind === "paragraph") { if (!htmlOf) extractDefs(leaf); }
    else if (leaf && leaf.kind === "indented") indentedCodeDepth = leaf.containerDepth;
    leaf = null;
  };

  const feedLine = (line: string): number => {
    const i = blocks.length;
    blocks.push(0);
    code.push(false);
    fenced.push(false);
    htmlLines.push(false);
    htmlKindsList.push(0);
    htmlIdsList.push(0);
    quotePrefixLen.push(0);
    defLines.push(false);
    lineStarts.push(linkOff);
    const cur: LineCursor = { line, p: 0, col: 0, pad: 0 };
    let lastQuoteEndP = 0;

    // Step 1: match open containers (CommonMark 0.31.2, Appendix A).
    // The remaining indent is measured once before the container loop and then kept up to date through it, because
    // calling peekIndent for every open container rescanned the whole indent each time, and a line under N nested list
    // items cost about N squared steps (security audit of the hosted validator, 2026-12-10: 256 KB of input took about
    // 7 s per pass). "Once" here means once for the whole container loop, not once per line: the line is measured again
    // after each matched ">" and once more after the loop, and a few branches below measure it again. The number of
    // measurements no longer grows with the depth of nested list items. Each matched ">" of a block quote still adds one.
    // A matched list item consumes exactly c.indent columns of a run that holds rest.cols >= c.indent, and columns
    // are absolute, so the run still ends at rest.nextP with rest.cols - c.indent columns left, a partial tab's
    // cur.pad included. A matched blockquote moves the cursor past ">" and may take part of a tab, so the indent
    // is measured again after it; each rescan starts after a different ">", so the line is read at most once more.
    let matched = 0;
    let qi = 0;
    let rest = peekIndent(cur);
    for (let k = 0; k < containers.length; k++) {
      const ind = rest;
      if (ind.blank) {
        // Blank line fails at the first remaining blockquote; non-empty list items before it stay open,
        // while trailing empty list items close (CommonMark 5.2).
        const nextQ = qi < quoteIndices.length ? quoteIndices[qi]! : containers.length;
        matched = nextQ;
        while (matched > k) {
          const top = containers[matched - 1]!;
          if (top.kind === "list_item" && top.empty) matched--;
          else break;
        }
        break;
      }
      const c = containers[k]!;
      if (c.kind === "blockquote") {
        if (ind.cols <= 3 && line[ind.nextP] === ">") {
          cur.col += ind.cols + 1;
          cur.pad = 0;
          cur.p = ind.nextP + 1;
          if (line[cur.p] === " " || line[cur.p] === "\t") advanceCols(cur, 1);
          lastQuoteEndP = cur.p;
          qi++;
          matched = k + 1;
          rest = peekIndent(cur);
        } else {
          break;
        }
      } else {
        if (ind.cols >= c.indent) {
          advanceCols(cur, c.indent);
          rest = { cols: ind.cols - c.indent, nextP: ind.nextP, blank: ind.blank };
          matched = k + 1;
        } else {
          break;
        }
      }
    }

    let allMatched = matched === containers.length;
    let ind = peekIndent(cur);

    // Step 2A: blank line after matched containers.
    if (ind.blank) {
      if (leaf && leaf.kind === "fenced" && matched >= leaf.containerDepth) {
        fenced[i] = true;
        blocks[i] = -1;
        linkOff += 1;
        return -1;
      }
      if (leaf && leaf.kind === "html" && leaf.ends !== null && matched >= leaf.containerDepth) {
        htmlLines[i] = true;
        htmlKindsList[i] = leaf.contKind;
        htmlIdsList[i] = leaf.htmlId;
        if (lastQuoteEndP > 0) quotePrefixLen[i] = lastQuoteEndP;
        blocks[i] = -1;
        linkOff += 1;
        return -1;
      }
      closeLeaf();
      truncateContainers(matched);
      blocks[i] = ++nextId;
      linkOff += line.length + 1;
      return blocks[i]!;
    }

    // Step 2B: open fenced code block (CommonMark 4.5).
    if (leaf && leaf.kind === "fenced") {
      if (matched >= leaf.containerDepth) {
        if (ind.cols <= 3) {
          let end = ind.nextP;
          while (line[end] === leaf.char) end++;
          if (end - ind.nextP >= leaf.len && isMdBlank(line.slice(end))) {
            leaf = null;
          }
        }
        fenced[i] = true;
        blocks[i] = -1;
        linkOff += 1;
        return -1;
      }
      leaf = null;
    }

    // Step 2B2: open raw HTML block (CommonMark 4.6). Closing an enclosing container closes the HTML block.
    if (leaf && leaf.kind === "html") {
      if (matched >= leaf.containerDepth) {
        htmlLines[i] = true;
        htmlKindsList[i] = leaf.contKind;
        htmlIdsList[i] = leaf.htmlId;
        if (lastQuoteEndP > 0) quotePrefixLen[i] = lastQuoteEndP;
        blocks[i] = -1;
        markItemsNonEmpty();
        if (leaf.ends !== null && hasRawEnd(line.slice(cur.p), leaf.ends)) {
          leaf = null;
        }
        linkOff += 1;
        return -1;
      }
      leaf = null;
    }

    // Step 2C: open indented code block (CommonMark 4.4).
    if (leaf && leaf.kind === "indented") {
      if (matched >= leaf.containerDepth && ind.cols >= 4) {
        code[i] = true;
        blocks[i] = leaf.id;
        if (lastQuoteEndP > 0) quotePrefixLen[i] = lastQuoteEndP;
        markItemsNonEmpty();
        linkOff += line.length + 1;
        return blocks[i]!;
      }
      if (matched >= leaf.containerDepth) indentedCodeDepth = leaf.containerDepth;
      leaf = null;
    }

    // Step 2D: open new containers and/or leaf blocks.
    // Remember the furthest failed thematic-break scan on this line so nested markers like "- - - ... x"
    // inspect each character at most once while still recognizing "- * * *" (CommonMark 4.1).
    let thematicFailChar = "";
    let thematicFailAt = -1;
    const isThematicAt = (pos: number): boolean => {
      const ch = line[pos];
      if (ch !== "-" && ch !== "*" && ch !== "_") return false;
      if (pos < thematicFailAt && ch === thematicFailChar) return false;
      let count = 0;
      let q = pos;
      while (q < line.length) {
        const c = line[q];
        if (c === ch) { count++; q++; }
        else if (c === " " || c === "\t") q++;
        else { thematicFailChar = ch; thematicFailAt = q; return false; }
      }
      if (count >= 3) return true;
      thematicFailChar = ch;
      thematicFailAt = line.length;
      return false;
    };

    let handled = false;
    let pushedContainer = false;
    let quoteInterruptedPara = false;
    let listInterruptedPara = false;
    let markerText = false;
    const isAfterIndentedTop = (): boolean =>
      containers.length === 1 && containers[0]!.kind === "list_item" && !!containers[0]!.afterIndented;
    for (;;) {
      ind = peekIndent(cur);
      if (ind.blank) break;
      if (ind.cols >= 4) {
        if (leaf && leaf.kind === "paragraph") break;
        indentedCodeDepth = -1;
        topCode = containers.length === 0;
        truncateContainers(matched);
        const id = ++nextId;
        leaf = { kind: "indented", id, containerDepth: containers.length };
        code[i] = true;
        blocks[i] = id;
        if (lastQuoteEndP > 0) quotePrefixLen[i] = lastQuoteEndP;
        markItemsNonEmpty();
        handled = true;
        break;
      }
      const p = ind.nextP;
      // Blockquote opener (CommonMark 5.1).
      if (line[p] === ">") {
        // A paragraph that is only the text of an empty marker does not count: until that marker was read as text there
        // was no paragraph here, and a quote after it kept the reading it had.
        if (leaf && leaf.kind === "paragraph" && !leaf.markerText) quoteInterruptedPara = true;
        closeLeaf();
        truncateContainers(matched);
        cur.col += ind.cols + 1;
        cur.pad = 0;
        cur.p = p + 1;
        if (line[cur.p] === " " || line[cur.p] === "\t") advanceCols(cur, 1);
        lastQuoteEndP = cur.p;
        markItemsNonEmpty();
        quoteIndices.push(containers.length);
        containers.push({ kind: "blockquote" });
        matched = containers.length;
        allMatched = true;
        pushedContainer = true;
        continue;
      }
      // ATX heading (CommonMark 4.2).
      const atx = matchAt(INLINE_HEADING, line, p);
      if (atx) {
        closeLeaf();
        indentedCodeDepth = -1;
        truncateContainers(matched);
        let hashes = 0;
        while (line[p + hashes] === "#") hashes++;
        if (hashes === 1 || hashes === 2) {
          headings.push({
            level: hashes,
            startLine: i,
            endLine: i,
            underLine: -1,
            atx: true,
            topLevel: containers.length === 0 || (isAfterIndentedTop() && cur.col + ind.cols <= 3),
            textLines: [line.slice(p)],
          });
        }
        blocks[i] = ++nextId;
        if (lastQuoteEndP > 0) quotePrefixLen[i] = lastQuoteEndP;
        markItemsNonEmpty();
        handled = true;
        break;
      }
      // Fenced code block opener (CommonMark 4.5).
      const fence = matchAt(INLINE_FENCE, line, p);
      if (fence) {
        closeLeaf();
        indentedCodeDepth = -1;
        truncateContainers(matched);
        leaf = {
          kind: "fenced",
          char: line[p]!,
          len: (fence[1] || fence[2])!.length,
          containerDepth: isAfterIndentedTop() && cur.col + ind.cols <= 3 ? 0 : containers.length,
        };
        fenced[i] = true;
        blocks[i] = -1;
        markItemsNonEmpty();
        handled = true;
        break;
      }
      // Raw HTML block opener (CommonMark 4.6): types 1-6 can interrupt a paragraph; type 7 cannot.
      if (htmlBlocks && line[p] === "<") {
        const rest = line.slice(p);
        let startKind = 0;
        let contKind = 1;
        let ends: string[] | null = null;
        let opened = false;
        for (let r = 0; r < HTML_BLOCK_1_TO_5.length; r++) {
          const [re, endList, sk, ck] = HTML_BLOCK_1_TO_5[r]!;
          if (re.test(rest)) {
            startKind = sk;
            contKind = ck;
            ends = endList;
            opened = true;
            break;
          }
        }
        if (!opened && HTML_BLOCK_TYPE6.test(rest)) {
          startKind = 1;
          contKind = 1;
          ends = null;
          opened = true;
        }
        if (!opened && !(leaf && leaf.kind === "paragraph") && HTML_BLOCK_TYPE7.test(rest)) {
          startKind = 1;
          contKind = 1;
          ends = null;
          opened = true;
        }
        if (opened) {
          // Where commonmark.js 0.31.2 and micromark 4.0.3 disagree (Class 7: a type 1-5 opener
          // after two lazy type-7 lines under an open container paragraph), micromark opened a
          // blank-line-terminated type 7 block on the second lazy line so the type 1-5 opener ends
          // at the next blank line, matching 0.9.11 (including test/hardening.test.ts).
          if (ends !== null && !hasRawEnd(rest, ends) && leaf && leaf.kind === "paragraph" && (leaf.lazyType7 ?? 0) >= 2 && matched < containers.length) {
            ends = null;
          }
          closeLeaf();
          indentedCodeDepth = -1;
          truncateContainers(matched);
          const hid = ++nextHtmlId;
          htmlLines[i] = true;
          htmlKindsList[i] = startKind;
          htmlIdsList[i] = hid;
          hasHtml = true;
          if (lastQuoteEndP > 0) quotePrefixLen[i] = lastQuoteEndP;
          blocks[i] = -1;
          markItemsNonEmpty();
          if (ends === null || !hasRawEnd(rest, ends)) {
            leaf = { kind: "html", ends, contKind, htmlId: hid, containerDepth: containers.length };
          }
          handled = true;
          break;
        }
      }
      // Setext heading underline (CommonMark 4.3): only when a paragraph is open at the exact same container depth.
      const afterIndSetextH1 =
        leaf && leaf.kind === "paragraph" && !allMatched && matched === 0 &&
        leaf.containerDepth === 1 && containers[0]!.kind === "list_item" && containers[0]!.afterIndented === 2 &&
        cur.col + ind.cols <= 3 && matchAt(INLINE_UNDERLINE, line, p) && line[p] === "=";
      if ((leaf && leaf.kind === "paragraph" && allMatched && matchAt(INLINE_UNDERLINE, line, p)) || afterIndSetextH1) {
        // hasText: an earlier underline already found text in this paragraph, which a reading given htmlOf put back.
        const para = leaf as Extract<BlockLeaf, { kind: "paragraph" }>;
        const remaining = para.hasText ? [] : extractDefs(para);
        if (para.hasText || remaining.length > 0) {
          para.hasText = true;
          const level: 1 | 2 = line[p] === "=" ? 1 : 2;
          if (!htmlOf) headings.push({
            level,
            startLine: remaining[0]!.idx,
            endLine: remaining[remaining.length - 1]!.idx,
            underLine: i,
            atx: false,
            topLevel: leaf!.containerDepth === 0 || !!afterIndSetextH1,
            textLines: remaining.map((pl) => pl.content),
          });
          if (afterIndSetextH1) truncateContainers(0);
          leaf = null;
          indentedCodeDepth = -1;
          blocks[i] = ++nextId;
          markItemsNonEmpty();
          handled = true;
          break;
        }
        // All lines above were link reference definitions: keep leaf as an empty open paragraph so
        // "---" falls through to thematic break while "-" stays paragraph text rather than opening an
        // empty list item (CommonMark 0.31.2, sections 4.3, 4.7, 5.2).
        if (!afterIndSetextH1) leaf!.lines = [];
      }
      // Thematic break (CommonMark 4.1).
      if (isThematicAt(p)) {
        closeLeaf();
        indentedCodeDepth = -1;
        truncateContainers(matched);
        blocks[i] = ++nextId;
        markItemsNonEmpty();
        handled = true;
        break;
      }
      // List item marker (CommonMark 5.2).
      const marker = matchAt(INLINE_MARKER, line, p);
      if (marker) {
        const markerLen = marker[0].length;
        const afterMarkerP = p + markerLen;
        let gapCols = 0, gc = cur.col + ind.cols + markerLen, gp = afterMarkerP;
        while (gp < line.length) {
          if (line[gp] === " ") { gapCols++; gc++; gp++; }
          else if (line[gp] === "\t") { const adv = 4 - (gc % 4); gapCols += adv; gc += adv; gp++; }
          else break;
        }
        const itemEmpty = gp === line.length;
        const ordNum = marker[1] !== undefined ? Number(marker[1]) : 1;
        const isSpecialMarker = itemEmpty || (marker[1] !== undefined && ordNum !== 1);
        const blockedQuoteEmpty =
          itemEmpty &&
          (quoteInterruptedPara ||
            (indentedCodeDepth >= 1 && matched >= indentedCodeDepth &&
              containers.length > 0 && containers[containers.length - 1]!.kind === "blockquote"));
        // Empty list items and ordered items not starting at 1 cannot interrupt a paragraph in the
        // same container (CommonMark 5.2). Where commonmark.js and micromark disagree (Class 5:
        // empty/non-1 list marker after indented code; Class 8: empty marker on a blockquote opener
        // line interrupting a paragraph), keep 0.9.11's reading.
        if (
          (leaf && leaf.kind === "paragraph" && allMatched && isSpecialMarker) ||
          (listInterruptedPara && isSpecialMarker) ||
          blockedQuoteEmpty
        ) {
          if (listInterruptedPara && isSpecialMarker) markerText = true;
          if (blockedQuoteEmpty) {
            closeLeaf();
            truncateContainers(matched);
          }
          break;
        }
        const prevEmptyAfterInd =
          matched === 0 && containers.length > 0 &&
          containers[0]!.kind === "list_item" && !!containers[0]!.afterIndented && containers[0]!.empty;
        const afterIndKind: 1 | 2 | undefined =
          matched === 0 && isSpecialMarker && (indentedCodeDepth === 0 || prevEmptyAfterInd)
            ? (itemEmpty ? 2 : 1)
            : undefined;
        // micromark reads an empty marker after a bullet or a "1." as text also when that marker follows an indented code
        // block which opened outside every container.
        if ((leaf && leaf.kind === "paragraph" && allMatched) || (topCode && indentedCodeDepth === 0 && matched === 0 && !isSpecialMarker)) listInterruptedPara = true;
        closeLeaf();
        indentedCodeDepth = -1;
        truncateContainers(matched);
        markItemsNonEmpty();
        const itemIndent = ind.cols + markerLen + (itemEmpty || gapCols >= 5 ? 1 : gapCols);
        cur.col += ind.cols + markerLen;
        cur.pad = 0;
        cur.p = afterMarkerP;
        if (itemEmpty) {
          cur.p = line.length;
        } else {
          advanceCols(cur, gapCols >= 5 ? 1 : gapCols);
        }
        if (itemEmpty) emptyItems.push(containers.length);
        containers.push({ kind: "list_item", indent: itemIndent, empty: itemEmpty, ...(afterIndKind ? { afterIndented: afterIndKind } : {}) });
        matched = containers.length;
        allMatched = true;
        pushedContainer = true;
        continue;
      }
      break;
    }

    if (handled) {
      linkOff += (fenced[i] || htmlLines[i] ? 0 : line.length) + 1;
      return blocks[i]!;
    }

    ind = peekIndent(cur);
    if (ind.blank) {
      // Opened container(s) with no trailing content on this line (e.g. bare ">" or "-").
      if (!pushedContainer) {
        closeLeaf();
        truncateContainers(matched);
      }
      blocks[i] = ++nextId;
      linkOff += line.length + 1;
      return blocks[i]!;
    }

    // Paragraph text (either starting a new paragraph or continuing/lazily continuing an open paragraph).
    const content = restString(cur);
    const bracketOffset = line.indexOf("[", cur.p);
    if (leaf && leaf.kind === "paragraph") {
      if (htmlBlocks && matched < containers.length) {
        const lt7 = leaf.lazyType7 ?? 0;
        if (lt7 < 2) {
          const trimmed = line.slice(ind.nextP);
          leaf.lazyType7 = ind.cols <= 3 && trimmed[0] === "<" && HTML_BLOCK_TYPE7.test(trimmed) ? lt7 + 1 : 0;
        }
      } else if (leaf.lazyType7) {
        leaf.lazyType7 = 0;
      }
      // Leading spaces/tabs on paragraph continuation lines are stripped per CommonMark 4.8.
      leaf.lines.push({ idx: i, content: content.replace(/^[ \t]+/, ""), bracketOffset });
      blocks[i] = leaf.id;
      if (lastQuoteEndP > 0) quotePrefixLen[i] = lastQuoteEndP;
      markItemsNonEmpty();
    } else {
      indentedCodeDepth = -1;
      truncateContainers(matched);
      const id = ++nextId;
      leaf = { kind: "paragraph", id, containerDepth: containers.length, lines: [{ idx: i, content, bracketOffset }], markerText };
      blocks[i] = id;
      if (lastQuoteEndP > 0) quotePrefixLen[i] = lastQuoteEndP;
      markItemsNonEmpty();
    }
    linkOff += line.length + 1;
    return blocks[i]!;
  };

  // What the current HTML block started from, kept by a reading that was given htmlOf. Nothing is copied: a copy of the
  // container stack for every block took time that grew with the depth times the number of blocks.
  let opened: { id: number; length: number; leaf: BlockLeaf | null; depth: number } | null = null;
  const feed = (line: string): number => {
    const i = blocks.length;
    const htmlId = htmlOf ? htmlOf[i]! : 0;
    if (opened && htmlId !== opened.id) {
      // A container or a fence that only the lines of the block opened does not reach past it. The containers below low
      // are the ones the block started in. One that a line of the block closed stays closed.
      if (containers.length > low || (leaf !== null && leaf.kind === "fenced")) {
        truncateContainers(low);
        leaf = low === opened.length ? opened.leaf : null;
        indentedCodeDepth = opened.depth <= low ? opened.depth : -1;
      }
      opened = null;
    }
    const paragraphBefore = leaf && leaf.kind === "paragraph" ? leaf : null;
    const depthBefore = containers.length;
    const block = feedLine(line);
    // A paragraph that was open before the block may go on after it, so a backtick pair across the block stays a code span.
    if (htmlId > 0 && !opened) {
      low = containers.length;
      opened = { id: htmlId, length: low, leaf: low === depthBefore ? paragraphBefore : null, depth: indentedCodeDepth };
    }
    // True for a line that lies in a list item which stands outside every block quote.
    inList.push(containers.length > 0 && containers[0]!.kind === "list_item");
    return block;
  };

  return {
    feed,
    finish: () => {
      closeLeaf();
      return {
        blocks,
        code,
        fenced,
        htmlLines,
        htmlKinds: new Uint8Array(htmlKindsList),
        htmlIds: new Int32Array(htmlIdsList),
        hasHtml,
        quotePrefixLen,
        headings,
        defs,
        defAt,
        defLines,
        inList,
      };
    },
  };
}

function parseBlocks(lines: string[], htmlBlocks = false, htmlOf?: Int32Array): ParsedBlocks {
  const reader = createBlockReader(htmlBlocks, htmlOf);
  for (let i = 0; i < lines.length; i++) reader.feed(lines[i]!);
  return reader.finish();
}

function inlineBlockReader(): (line: string) => number {
  const reader = createBlockReader(false);
  return (line) => reader.feed(line);
}

function readBlocks(lines: string[]): number[] {
  return parseBlocks(lines, false).blocks;
}

// Link reference definitions, "[label]: target", extracted through the CommonMark 0.31.2 block
// parser (section 4.7). Kept as a thin wrapper for callers that pass raw text directly.
function collectLinkDefinitions(text: string, _lineBlocks?: number[], defAt?: Set<number>, defLines?: boolean[]): Map<string, string> {
  const lines = text.split("\n");
  const parsed = parseBlocks(lines, true);
  if (defAt) for (const at of parsed.defAt) defAt.add(at);
  if (defLines) for (let i = 0; i < parsed.defLines.length; i++) if (parsed.defLines[i]) defLines[i] = true;
  return parsed.defs;
}

// Every markdown link in the prose, scanned once from left to right. A "[" inside a code span,
// an escaped "\[" and the "![" of an image open no link, because none of them is a hyperlink
// (all three counted until the outside audit of 2026-09-26, Tek-496), and the brackets inside a code span neither close a label
// nor break one (S3, LV-05). A target may be written in angle brackets and may carry a title in quotes or parentheses, as CommonMark allows;
// a plain target keeps balanced parentheses ("a_(b)") and an unbalanced one is no link (S3, WL-12); an empty target is a link
// with an empty target (S3, LV-07). An image nested in the link text, such as "[a ![i](x)](y)", is link content and is skipped
// whole, and the alt text of an image holds no link (S3, LV-08). The text of a link may hold balanced brackets and escaped ones, and it ends at the "]" that
// closeOf paired with its "[", but a link whose text holds another link is no link, because CommonMark
// does not allow a link inside a link. A label ends at the paragraph, which the block numbers of the reader say (S3, LV-06). A
// full or collapsed reference link, "[text][label]" or "[text][]", resolves against collectLinkDefinitions; an unresolved label
// is read as plain brackets, but a shortcut reference "[text]" after an inline attempt that did not parse still resolves
// against a definition (S3, LV-11). A
// resolved or inline target is decoded for backslash escapes and complete character references ("&#58;", "&amp;", ...), the
// way CommonMark does and not like an HTML attribute (S3, LV-18). The scan carries no bound and no backtracking: the closing
// ">", quote, "]" and line end are looked up in a list of every position of that character, built on its first use and
// searched by bisection, so a look-up costs the same in whatever order the queries come, and the parenthesis pairs of a
// plain target are built once, so a file that repeats "[a](", "![" or "[a](x \"" stays linear.
// Every line belonging to a link reference definition is skipped via defLines so multi-line definitions hold no link.
function collectLinks(text: string, defs?: Map<string, string>, lineBlocks?: number[], defAt?: Set<number>, defLines?: boolean[], targetSpans?: [number, number][]): LinkEntry[] {
  const out: LinkEntry[] = [];
  // Every link found, those inside the alt text of an image included, which are dropped from out: a link text that holds one
  // is no link (CommonMark 0.31.2, section 6.3).
  let found = 0;
  const add = (entry: LinkEntry): void => { out.push(entry); found++; };
  const lines = text.split("\n");
  const blocks = lineBlocks || readBlocks(lines);
  const defStarts = defAt ?? new Set<number>();
  const defLineMask = defLines ?? new Array<boolean>(lines.length).fill(false);
  const refs: Map<string, string> = defs || collectLinkDefinitions(text, blocks, defStarts, defLineMask);
  if (defs && !defLines) collectLinkDefinitions(text, blocks, defStarts, defLineMask);
  let hasDefLines = false;
  for (let ln = 0; ln < defLineMask.length; ln++) { if (defLineMask[ln]) { hasDefLines = true; break; } }
  const blocksForCode = hasDefLines ? blocks.map((b, ln) => (defLineMask[ln] ? -1 : b)) : blocks;
  let defCharMask: Uint8Array | null = null;
  if (hasDefLines) {
    defCharMask = new Uint8Array(text.length);
    let off = 0;
    for (let ln = 0; ln < lines.length; ln++) {
      const len = lines[ln]!.length;
      if (defLineMask[ln]) defCharMask.fill(1, off, off + len);
      off += len + 1;
    }
  }
  // The index of the first c at or after from, or -1. A cache of the last answer only helped queries that move
  // forward; a query that moves back made the next one scan from the start again, which is quadratic on a text of
  // "![" openers whose labels and targets are looked up from the inside out.
  const positions: Record<string, number[]> = Object.create(null);
  const nextIdx = (c: string, from: number): number => {
    let p = positions[c];
    if (!p) {
      p = [];
      for (let k = text.indexOf(c); k !== -1; k = text.indexOf(c, k + 1)) p.push(k);
      positions[c] = p;
    }
    let lo = 0, hi = p.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (p[mid]! < from) lo = mid + 1; else hi = mid; }
    return lo < p.length ? p[lo]! : -1;
  };
  const isBlank = (c: string | undefined): boolean => c === " " || c === "\t";
  // A blank line ends a paragraph, and a link label cannot reach across one (Tek-560); neither can it reach across a line that
  // starts another block (S3, LV-06): a heading, a quote, a list item, a fence, a thematic break or a setext underline. The
  // block numbers of the reader say where that is, so the label is cut exactly where the paragraph ends. True when the line
  // break at p is followed by a blank line, by the end, or by a line of another block.
  let lineStarts: number[] | null = null;
  const lineAt = (p: number): number => {
    if (!lineStarts) {
      lineStarts = [0];
      for (let k = text.indexOf("\n"); k !== -1; k = text.indexOf("\n", k + 1)) lineStarts.push(k + 1);
    }
    let lo = 0, hi = lineStarts.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (lineStarts[mid]! <= p) lo = mid; else hi = mid - 1; }
    return lo;
  };
  const blankAt = (p: number): boolean => {
    if (text[p] !== "\n") return false;
    let q = p + 1;
    while (q < text.length && isBlank(text[q])) q++;
    if (q >= text.length || text[q] === "\n") return true;
    const line = lineAt(p);
    return blocks[line + 1] !== blocks[line] || !!defLineMask[line + 1];
  };
  // Line endings that end a block (blank line, EOF, or next line in a different block), built once
  // lazily so multi-line title and reference-label scans stay linear (CommonMark 0.31.2, section 6.3).
  let blockEnds: number[] | null = null;
  const nextBlockEnd = (from: number): number => {
    if (!blockEnds) {
      blockEnds = [];
      let line = 0;
      for (let k = text.indexOf("\n"); k !== -1; k = text.indexOf("\n", k + 1), line++) {
        let q = k + 1;
        while (q < text.length && isBlank(text[q])) q++;
        if (q >= text.length || text[q] === "\n" || blocks[line + 1] !== blocks[line] || defLineMask[line + 1]) blockEnds.push(k);
      }
    }
    let lo = 0, hi = blockEnds.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (blockEnds[mid]! < from) lo = mid + 1; else hi = mid; }
    return lo < blockEnds.length ? blockEnds[lo]! : text.length;
  };
  // Spaces, tabs and at most one line ending may stand around the destination and the title, as
  // CommonMark 0.31.2 section 6.3 allows; "[a](  b  )" and a ")" on the next line were missed until
  // the review of 2026-09-27. A blank line or block boundary still ends the link.
  const skipSpace = (p: number): number => {
    while (p < text.length && isBlank(text[p])) p++;
    if (text[p] === "\n" && !blankAt(p)) { p++; while (p < text.length && isBlank(text[p])) p++; }
    return p;
  };
  // The first c at or after from and before limit that no backslash escapes, or -1. Cached per
  // character so repeated lookups over long runs of escaped quotes stay O(log n) (CommonMark 2.4).
  const unescapedPos: Record<string, number[]> = Object.create(null);
  const nextUnescaped = (c: string, from: number, limit: number): number => {
    let p = unescapedPos[c];
    if (!p) {
      p = [];
      for (let k = text.indexOf(c); k !== -1; k = text.indexOf(c, k + 1)) {
        if (!isEscaped(text, k)) p.push(k);
      }
      unescapedPos[c] = p;
    }
    let lo = 0, hi = p.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (p[mid]! < from) lo = mid + 1; else hi = mid; }
    return lo < p.length && p[lo]! < limit ? p[lo]! : -1;
  };
  // True when text[a..b) holds a horizontal tab before the first line ending (if any).
  // commonmark.js 0.31.2 rejects a same-line tab around link destinations or titles while
  // micromark 4.0.3 accepts it; where they disagree, keep 0.9.11's reading.
  const hasSameLineTab = (a: number, b: number): boolean => {
    for (let i = a; i < b; i++) {
      const c = text[i];
      if (c === "\n") return false;
      if (c === "\t") return true;
    }
    return false;
  };
  // CommonMark 0.31.2, section 6.3: link titles are delimited by "...", '...', or (...), may
  // contain backslash-escaped delimiters and line endings (no blank line or block boundary), and a
  // parenthesized title may not contain an unescaped "(".
  const afterTarget = (target: string, p: number, preTab = false): LinkTarget | null => {
    const q = skipSpace(p);
    if (text[q] === ")") return { target, end: q };
    const open = text[q];
    if (q > p && (open === '"' || open === "'" || open === "(")) {
      const closeChar = open === "(" ? ")" : open;
      const limit = nextBlockEnd(q + 1);
      const close = nextUnescaped(closeChar, q + 1, limit);
      if (close === -1) return null;
      if (open === "(" && nextUnescaped("(", q + 1, close) !== -1) return null;
      const r = skipSpace(close + 1);
      if (text[r] === ")") {
        const nl = nextIdx("\n", q + 1);
        const firstClose = nextIdx(closeChar, q + 1);
        const isNewTitle = open === "(" || (nl !== -1 && nl < close) || (firstClose !== -1 && firstClose < close);
        if (isNewTitle && (preTab || hasSameLineTab(p, q) || hasSameLineTab(close + 1, r))) return null;
        return { target, end: r };
      }
    }
    return null;
  };
  // The partner of every unescaped parenthesis, paired inside one run of non-white-space characters (a destination holds no
  // white space), or -1 for an unpaired one. Built once, on the first plain destination (S3, WL-12): readTarget jumps over
  // a balanced pair in one step, so a destination is read in time proportional to its own length and a document that repeats
  // "[a](x" stays linear. The previous scan stopped at the first ")" and read "a(b)" in "[x](a(b))" as the target "a(b".
  let pairs: Int32Array | null = null;
  const pairOf = (): Int32Array => {
    if (pairs) return pairs;
    const m = new Int32Array(text.length).fill(-1);
    const stack: number[] = [];
    for (let k = 0; k < text.length; k++) {
      const c = text[k]!;
      if (c === "\\") { if (k + 1 < text.length && /[!-\/:-@\[-`{-~]/.test(text[k + 1]!)) k++; }
      else if (c === "(") stack.push(k);
      else if (c === ")") { if (stack.length > 0) { const o = stack.pop()!; m[o] = k; m[k] = o; } }
      else if (isDestinationEnd(c)) stack.length = 0;
    }
    pairs = m;
    return m;
  };
  const readTarget = (k: number): LinkTarget | null => {
    const start = k;
    k = skipSpace(k);
    const preTab = hasSameLineTab(start, k);
    if (text[k] === "<") {
      // An escaped "<" or ">" is part of the destination: "[a](<\>>)" points to ">", and "[](<\>)" is no link, because its
      // ">" is escaped and nothing closes the brackets (Codex differential run K11, 2026-12-04). The search for the closing
      // ">" stops at the line end and at the first unescaped "<", so the stretches read for different targets do not overlap.
      const nl = nextIdx("\n", k + 1);
      const lineEnd = nl === -1 ? text.length : nl;
      const lt = nextUnescaped("<", k + 1, lineEnd);
      const gt = nextUnescaped(">", k + 1, lt === -1 ? lineEnd : lt);
      if (gt === -1) return null;
      return afterTarget(text.slice(k + 1, gt), gt + 1, preTab);
    }
    const m = pairOf();
    let e = k;
    while (e < text.length) {
      const c = text[e]!;
      if (c === ")" || isDestinationEnd(c)) break;
      if (c === "\\" && e + 1 < text.length && /[!-\/:-@\[-`{-~]/.test(text[e + 1]!)) { e += 2; continue; }
      if (c === "(") {
        if (m[e]! < 0) return null;
        e = m[e]! + 1;
        continue;
      }
      e++;
    }
    // An empty destination, "[a]()", is a link with an empty target (S3, LV-07).
    if (e === k) return text[e] === ")" ? { target: "", end: e } : null;
    if (text[e] === ")") return { target: text.slice(k, e), end: e };
    return e < text.length ? afterTarget(text.slice(k, e), e, preTab) : null;
  };

  // A definition is decoded once, however many references use it: a long destination used by many labels would otherwise be
  // decoded again for each of them.
  const decoded = new Map<string, string>();
  const decodeRef = (label: string, dest: string): string => {
    let d = decoded.get(label);
    if (d === undefined) { d = decodeDestination(dest); decoded.set(label, d); }
    return d;
  };
  // Read a reference label "[label]" starting at open (CommonMark 0.31.2, sections 4.7 and 6.5):
  // no unescaped "[", may span lines inside one block, and uses cached unescaped lookup so
  // repeated unclosed labels stay linear. Returns index of closing "]" or -1.
  const readRefLabel = (open: number): number => {
    const limit = nextBlockEnd(open + 1);
    const close = nextUnescaped("]", open + 1, limit);
    if (close === -1) return -1;
    if (nextUnescaped("[", open + 1, close) !== -1) return -1;
    const nl = nextIdx("\n", open + 1);
    if (nl !== -1 && nl < close && /^\s|\s$/u.test(normalizeLinkLabel(text.slice(open + 1, close)))) return -1;
    return close;
  };
  // The "]" that closes every "[", paired with a stack once for the whole text: a bracket inside a code span or after a
  // backslash does not count, and the stack is emptied where the paragraph ends. An image asks for the partner of its own "["
  // in one step, which keeps a text of "![![![" linear (S3, LV-08).
  let closers: Int32Array | null = null;
  const closeOf = (): Int32Array => {
    if (closers) return closers;
    const pairs = new Int32Array(text.length).fill(-1);
    const stack: number[] = [];
    for (let k = 0; k < text.length; k++) {
      if (code[k] || inline[k] || (defCharMask && defCharMask[k])) continue;
      const c = text[k];
      if (c === "\\" && text[k + 1] !== "\n") k++;
      else if (c === "[") stack.push(k);
      else if (c === "]") {
        const o = stack.pop();
        if (o !== undefined) {
          pairs[o] = k;
          // The destination and the title of an inline link or image are no bracket text: a "]" in "![i](x.png "fig ]1")" or a
          // "[" in "(x.png?x=[1)" would otherwise close or open a pair of the outer link text (K14 of the Antigravity review,
          // 2026-12-01). A target that does not parse is left as it is.
          if (text[k + 1] === "(") {
            const t = readTarget(k + 2);
            if (t) k = t.end;
          }
        }
      }
      else if (c === "\n" && blankAt(k)) stack.length = 0;
    }
    closers = pairs;
    return pairs;
  };
  // An image, "![alt](target)" or a reference image whose label has a definition: k is the index of its own "[", right after an
  // unescaped "!". The alt text is read to the "]" that balances the "[" (S3, LV-08), so a link written inside it is image text
  // and no link. Returns the index after the image, or null for a malformed one (no closing "]", no target, a label without a
  // definition), which the callers treat as an ordinary bracket, the way CommonMark reads it.
  // The text between an image's "[" at k and its "]" at m, as a reference label, or "" when it cannot be one. A
  // definition label holds no unescaped "]" (collectLinkDefinitions reads it with a class that excludes the closing
  // bracket), so a text that holds one names no definition and is not worth normalizing. With nested openers, as
  // many "![" and then "]", every level would otherwise normalize everything inside it, which is quadratic. The
  // first "]" after the opener comes from the position list, and the texts that are normalized end at that first
  // "]", so no two of them overlap.
  const imageLabelText = (k: number, m: number): string => {
    const c = nextIdx("]", k + 1);
    return c !== -1 && c < m ? "" : text.slice(k + 1, m);
  };
  const skipImage = (k: number): number | null => {
    const m = closeOf()[k]!;
    if (m < 0) return null;
    if (text[m + 1] === "(") {
      const t = readTarget(m + 2);
      if (t && targetSpans) targetSpans.push([m + 1, t.end + 1]);
      return t ? t.end + 1 : null;
    }
    if (text[m + 1] === "[") {
      const n = readRefLabel(m + 1);
      if (n === -1) return null;
      const raw = text.slice(m + 2, n);
      const label = normalizeLinkLabel(raw === "" ? imageLabelText(k, m) : raw);
      return label && refs.has(label) ? n + 1 : null;
    }
    const own = normalizeLinkLabel(imageLabelText(k, m));
    return own && refs.has(own) ? m + 1 : null;
  };
  // Raw inline HTML and autolinks, marked per character: a bracket inside "<a title=']'>" or "<x:]()>" is no bracket of a
  // link text, because CommonMark reads a tag and an autolink before the brackets (Codex differential run K11, 2026-12-04).
  // The tags are read from left to right, a "<" inside a code span or after a backslash opens none, and the end of a
  // comment, a processing instruction, a declaration or a CDATA section is looked up with a pointer that only moves forward,
  // so the scan stays linear. A tag ends at the paragraph, where blankAt says it does, as a link label does, and also before
  // a line that opens an HTML block of types 1 to 6, the ones that can interrupt a paragraph: "a <!--x [a](b)" followed by
  // a "<div>" line holds one link (independent check of 2026-12-04).
  // CommonMark reads the destination and the title of an inline link or image when it reaches the "]", so a backtick in
  // them opens no code span, while a span that opened earlier still takes the "]" with it. It reads code spans, autolinks
  // and raw inline HTML from left to right, whichever starts first, so a bracket or a backtick inside a tag or an autolink
  // is no bracket and opens no span. This walks the text up to each backtick run that asks, so it sees the spans found
  // before that run.
  const paragraphEnds: number[] = [];
  for (let k = text.indexOf("\n"); k !== -1; k = text.indexOf("\n", k + 1)) {
    if (blankAt(k)) { paragraphEnds.push(k); continue; }
    const e = text.indexOf("\n", k + 1);
    const next = text.slice(k + 1, e === -1 ? text.length : e);
    if (HTML_TYPE6.test(next) || RAW_HTML_BLOCKS.some(([re]) => re.test(next))) paragraphEnds.push(k);
  }
  const targetWalk = (): ((at: number, mask: Uint8Array) => boolean) => {
    let q = 0, skipTo = -1, htmlEnd = 0;
    const rawHtmlEnd = rawHtmlReader(text, paragraphEnds);
    // One entry per open "[", true for an image. A link "[" below dead holds a link already and can make none.
    let open: boolean[] = [], dead = 0;
    return (at, mask) => {
      for (; q < at; q++) {
        if (mask[q] || (defCharMask && defCharMask[q])) continue;
        const c = text[q];
        if (c === "\\") { if (text[q + 1] !== "\n") q++; }
        else if (c === "<") {
          const end = rawHtmlEnd(q);
          if (end !== -1) { htmlEnd = end; q = end - 1; }
        }
        else if (c === "[") open.push(text[q - 1] === "!" && !isEscaped(text, q - 1));
        else if (c === "]" && open.length > 0) {
          const image = open.pop()!;
          const active = image || open.length >= dead;
          dead = Math.min(dead, open.length);
          if (active && text[q + 1] === "(") {
            const t = readTarget(q + 2);
            if (t) {
              if (!image) dead = open.length;
              skipTo = t.end;
              q = t.end;
            }
          }
        }
        else if (c === "\n" && blankAt(q)) { open = []; dead = 0; }
      }
      return at <= skipTo || at < htmlEnd;
    };
  };
  const code = codeSpanMask(text, blocksForCode, text.includes("](") || text.includes("<") ? targetWalk() : undefined);
  const inline = inlineHtmlMask(text, code, paragraphEnds);
  // The brackets that closeOf paired and whose "]" has not been reached yet, innermost last. The text of a link may hold
  // balanced brackets ("[rewrite Optional[T] to T](x)") and backslash-escaped ones, so a label ends at the "]" that closeOf
  // paired with its "[", and the link is read there, once everything inside has been read. child records that another "[" opened
  // inside, which keeps a shortcut or collapsed reference from taking a label with brackets in it. Links do not nest: when a
  // link was found inside the text, the outer one is not a link and its "]" is plain text (CommonMark 0.31.2, section 6.3).
  // An image is on the stack too, with image set to the index where it ends: the links written in its alt text are read, so
  // that a link text holding the image is no link when one of them is (Codex differential run K11, 2026-12-04), and then
  // dropped from out, because the alt text of an image holds no link (S3, LV-08).
  const pending: { open: number; close: number; outLen: number; found: number; child: boolean; image: number }[] = [];
  // Reads what follows the "]" at j of the link text opened at i: an inline target, a full or collapsed reference, or a
  // shortcut reference. Returns the index the scan resumes from, or j when no link starts at i.
  const closeLink = (i: number, j: number, plain: boolean): number => {
    if (text[j + 1] === "(") {
      const t = readTarget(j + 2);
      if (t) {
        if (targetSpans) targetSpans.push([j + 1, t.end + 1]);
        add({ name: text.slice(i + 1, j), target: decodeDestination(t.target), at: i });
        return t.end;
      }
      // A target that does not parse leaves "[text]" to be read as a shortcut reference below (S3, LV-11).
    }
    if (text[j + 1] === "[") {
      // Full or collapsed reference link (CommonMark 0.31.2, section 6.5): label may span lines within one block.
      const m = readRefLabel(j + 1);
      if (m !== -1) {
        const rawLabel = text.slice(j + 2, m);
        if (rawLabel !== "" || plain) {
          const label = normalizeLinkLabel(rawLabel === "" ? text.slice(i + 1, j) : rawLabel);
          const dest = label ? refs.get(label) : undefined;
          if (dest !== undefined) {
            add({ name: text.slice(i + 1, j), target: decodeRef(label, dest), at: i });
            return m;
          }
        }
      }
    } else if (plain) {
      // Shortcut reference link (CommonMark 0.31.2, section 6.5): every valid definition line is already masked by defCharMask,
      // so any remaining "[label]:" that failed to parse as a definition resolves normally against an earlier definition.
      const label = normalizeLinkLabel(text.slice(i + 1, j));
      const dest = label ? refs.get(label) : undefined;
      if (dest !== undefined) {
        add({ name: text.slice(i + 1, j), target: decodeRef(label, dest), at: i });
        return j;
      }
    }
    return j;
  };
  for (let i = 0; i < text.length; i++) {
    while (pending.length > 0 && pending[pending.length - 1]!.close < i) pending.pop();
    if (pending.length > 0 && pending[pending.length - 1]!.close === i) {
      const p = pending.pop()!;
      if (p.image >= 0) {
        // The alt text holds no link; found keeps the count, so an outer link text holding this image is no link.
        out.length = p.outLen;
        i = p.image;
        continue;
      }
      // Nothing found inside the text: the outer bracket pair may be a link.
      if (found === p.found) i = closeLink(p.open, i, !p.child);
      continue;
    }
    if (text[i] !== "[" || code[i] || inline[i] || (defCharMask && defCharMask[i]) || isEscaped(text, i)) continue;
    if (defStarts.has(i)) {
      // A definition line: its label and destination are no link.
      const nl = nextIdx("\n", i);
      i = nl === -1 ? text.length : nl;
      continue;
    }
    if (pending.length > 0) pending[pending.length - 1]!.child = true;
    if (i > 0 && text[i - 1] === "!" && !isEscaped(text, i - 1)) {
      const after = skipImage(i);
      if (after !== null) pending.push({ open: i, close: closeOf()[i]!, outLen: out.length, found, child: false, image: after - 1 });
      continue;
    }
    const c = closeOf()[i]!;
    if (c >= 0) { pending.push({ open: i, close: c, outLen: out.length, found, child: false, image: -1 }); }
  }
  return out;
}

// The raw inline HTML and the autolinks of a text, marked per character (Codex differential run K11, 2026-12-04): an open or
// closing tag, a comment, a processing instruction, a declaration, a CDATA section, a URI autolink and an e-mail autolink,
// in the forms of CommonMark 0.31.2, sections 6.5 and 6.6. White space inside a tag may cross a line end but not the end of
// the paragraph: paragraphEnds lists, in order, the index of every line end after which the paragraph does not go on.
const INLINE_AUTOLINK = /<[A-Za-z][A-Za-z0-9+.-]{1,31}:[^\x00-\x20<>]*>/y;
const INLINE_EMAIL = /<[a-zA-Z0-9.!#$%&'*+\/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*>/y;
const INLINE_OPEN_TAG = /<[A-Za-z][A-Za-z0-9-]*(?:[ \t\n]+[A-Za-z_:][A-Za-z0-9_.:-]*(?:[ \t\n]*=[ \t\n]*(?:[^ \t\n"'=<>`]+|'[^']*'|"[^"]*"))?)*[ \t\n]*\/?>/y;
const INLINE_CLOSE_TAG = /<\/[A-Za-z][A-Za-z0-9-]*[ \t\n]*>/y;
// Returns a reader of the raw inline HTML or the autolink that starts at the "<" at p: the index after it, or -1 when none
// starts there. The caller asks with rising positions and rules out a "<" in a code span or after a backslash.
function rawHtmlReader(text: string, paragraphEnds: number[]): (p: number) => number {
  // The first index of s at or after from, with a cache that serves the forward-moving callers.
  const found: Record<string, number> = Object.create(null);
  const nextOf = (s: string, from: number): number => {
    const last = found[s];
    if (last !== undefined && (last === -1 || last >= from)) return last;
    const at = text.indexOf(s, from);
    found[s] = at;
    return at;
  };
  // The first paragraph end at or after p, read with an index that only moves forward as p does.
  let endAt = 0;
  const nextParagraphEnd = (p: number): number => {
    while (endAt < paragraphEnds.length && paragraphEnds[endAt]! < p) endAt++;
    return endAt < paragraphEnds.length ? paragraphEnds[endAt]! : -1;
  };
  const sticky = (re: RegExp, p: number): number => {
    re.lastIndex = p;
    const m = re.exec(text);
    return m ? p + m[0].length : -1;
  };
  return (p) => {
    let end = -1;
    if (text.startsWith("<!--", p)) {
      if (text.startsWith("<!-->", p)) end = p + 5;
      else if (text.startsWith("<!--->", p)) end = p + 6;
      else { const e = nextOf("-->", p + 4); end = e === -1 ? -1 : e + 3; }
    } else if (text.startsWith("<?", p)) {
      const e = nextOf("?>", p + 2); end = e === -1 ? -1 : e + 2;
    } else if (text.startsWith("<![CDATA[", p)) {
      const e = nextOf("]]>", p + 9); end = e === -1 ? -1 : e + 3;
    } else if (/^<![A-Za-z]/.test(text.slice(p, p + 3))) {
      const e = nextOf(">", p + 2); end = e === -1 ? -1 : e + 1;
    } else {
      end = sticky(INLINE_AUTOLINK, p);
      if (end === -1) end = sticky(INLINE_EMAIL, p);
      if (end === -1) end = sticky(INLINE_OPEN_TAG, p);
      if (end === -1) end = sticky(INLINE_CLOSE_TAG, p);
    }
    if (end === -1) return -1;
    const stop = nextParagraphEnd(p);
    return stop !== -1 && stop < end ? -1 : end;
  };
}
function inlineHtmlMask(text: string, code: Uint8Array, paragraphEnds: number[]): Uint8Array {
  const mask = new Uint8Array(text.length);
  if (!text.includes("<")) return mask;
  const rawHtmlEnd = rawHtmlReader(text, paragraphEnds);
  for (let p = text.indexOf("<"); p !== -1; p = text.indexOf("<", p + 1)) {
    if (code[p] || isEscaped(text, p)) continue;
    const end = rawHtmlEnd(p);
    if (end === -1) continue;
    mask.fill(1, p, end);
    p = end - 1;
  }
  return mask;
}


// Character references in Markdown text and in a destination (S3, LV-18): a decimal reference of one to seven digits, a hex one of
// one to six and a named one, each ended by a semicolon, the way CommonMark reads them. The HTML attribute reader
// (decodeAttributeValue) also decodes a reference without the semicolon and one with too many digits, which a Markdown
// destination keeps literally, and it stays the reader for the attribute values of HTML elements. A Link header is not HTML:
// it goes through headerText and its character references stay as sent (S59, 0.9.11). A code point that markdown-it 14
// replaces, a wider set than CommonMark's (docs/parsing.md), becomes U+FFFD, and a name that is not in the table stays as written.
function decodeReferences(s: string): string {
  if (!s.includes("&")) return s;
  return s.replace(/&(?:#([0-9]{1,7})|#[xX]([0-9a-fA-F]{1,6})|([A-Za-z][A-Za-z0-9]{1,31}));/g, (all: string, dec?: string, hex?: string, name?: string) => {
    if (name !== undefined) return namedReference(name + ";") ?? all;
    const code = dec !== undefined ? parseInt(dec, 10) : parseInt(hex!, 16);
    const bad = code < 9 || code === 11 || (code > 13 && code < 32) || (code > 126 && code < 160) || (code > 55295 && code < 57344)
      || (code > 64975 && code < 65008) || (code & 65535) === 65535 || (code & 65535) === 65534 || code > 1114111;
    return bad ? "\uFFFD" : String.fromCodePoint(code);
  });
}
// The destination of a link as the URL test should see it. CommonMark lets a backslash escape any
// ASCII punctuation character, so "https\://example.com" is the destination "https://example.com".
// Backslash escapes and character references are read in one pass over the source, so an escaped
// ampersand stays literal text and is not decoded a second time (Tek-560).
function decodeDestination(s: string): string {
  const escapeAt = /(\\[!-\/:-@\[-`{-~])/;
  return String(s).split(escapeAt).map((part) => (part.length === 2 && part[0] === "\\" && /[!-\/:-@\[-`{-~]/.test(part[1]!) ? part[1] : decodeReferences(part))).join("");
}

// The text a reader sees in a piece of Markdown inline text (S3, LV-15): character references decoded, the delimiter runs of
// a code span taken off and its content kept as written, and nothing else touched. A title, a link name or a summary that is
// empty after this renders no text, whatever the source holds. White space only is empty too.
function visibleText(s: string): string {
  if (!s.includes("`")) return decodeReferences(s);
  const mask = codeSpanMask(s);
  let out = "";
  for (let i = 0; i < s.length; ) {
    const spanned = mask[i] === 1;
    let e = i;
    while (e < s.length && (mask[e] === 1) === spanned) e++;
    if (spanned) {
      let n = 0;
      while (i + n < e && s[i + n] === "`") n++;
      out += s.slice(i + n, Math.max(i + n, e - n));
    } else {
      out += decodeReferences(s.slice(i, e));
    }
    i = e;
  }
  return out;
}
// Characters a reader does not see count as white space here: a title, a summary or a link name made only of zero-width
// characters is empty (E5 of the Antigravity run, 2026-12-05).
function hasVisibleText(s: string): boolean {
  return stripInvisible(stripControls(stripBidi(visibleText(s)))).trim() !== "";
}
// A line of a block quote that carries text: after the ">" markers, nested ones included, something is left that renders
// (S3, LV-15). ">>" and "> >" are empty quotes, "> > text" is not.
function quoteHasText(line: string): boolean {
  let p = 0;
  for (;;) {
    let q = p;
    while (line[q] === " " || line[q] === "\t") q++;
    if (line[q] !== ">") return hasVisibleText(line.slice(p));
    p = q + 1;
  }
}

// True for a position inside one of the link targets that collectLinks found.
function insideSpans(spans: [number, number][], length: number): (at: number) => boolean {
  const inside = new Uint8Array(length);
  for (const [start, end] of spans) inside.fill(1, start, end);
  return (at) => inside[at] === 1;
}

// Code is not markup (Tek-730, 2026-10-31). Before the HTML check reads the file, every character
// of an inline code span, every backslash-escaped angle bracket outside raw HTML blocks, every line
// of a parsed link reference definition (CommonMark 4.7), and every destination/title span of a
// parsed inline link or image (CommonMark 6.3) is blanked. Line breaks stay, so a tag split over
// two lines keeps its shape. Code span pairing runs on proseText with baseBlocks so a backtick pair
// across a raw HTML block stays a code span for no-html.
function blankCodeForHtml(prose: string, lineBlocks: number[], defLines: boolean[], proseTargetSpans: [number, number][], htmlIds: Int32Array): string {
  const codeBlocks = defLines.some(Boolean) ? lineBlocks.map((b, ln) => (defLines[ln] ? -1 : b)) : lineBlocks;
  const mask = codeSpanMask(prose, codeBlocks, insideSpans(proseTargetSpans, prose.length));
  const out: string[] = new Array(prose.length);
  let ln = 0;
  for (let i = 0; i < prose.length; i++) {
    const c = prose[i]!;
    if (c === "\n") { out[i] = "\n"; ln++; continue; }
    if (mask[i] === 1 || defLines[ln] || (htmlIds[ln] === 0 && (c === "<" || c === ">") && isEscaped(prose, i))) {
      out[i] = " ";
    } else {
      out[i] = c;
    }
  }
  for (const [start, end] of proseTargetSpans) {
    const lim = Math.min(end, out.length);
    for (let k = start; k < lim; k++) {
      if (out[k] !== "\n") out[k] = " ";
    }
  }
  return out.join("");
}

// List lines that look like a link entry and are not one (Tek-730, 2026-10-31). Two measured
// shapes: an entry whose destination is not closed, "- [Name](https://x.example/a.md: notes)",
// which holds a space and so is no CommonMark link, and an entry whose marker is an en dash, an
// em dash or a bullet, which is no Markdown list marker. Both read as links to a person and are
// invisible to the parser, so the links check counted the file as fine while an agent skipped the
// entry. Only lines outside fences and under an H2 are read. A line counts when it opens, after
// optional indentation, with a list marker (a hyphen, an asterisk, a plus or a number with a
// period or a parenthesis) or one of the three look-alike markers, then white space and "[", and
// no link that collectLinks found starts at that "[". A line with one of the three look-alike
// markers counts whether or not its link parses, because it is no list item either way. A task
// list box such as "- [x] done" is not an entry. Returns the one-based line numbers by kind,
// because the two kinds need different words: a look-alike marker with a link that parses is
// counted as a link and is still no list item (Tek-745).
function unparsedLinkEntries(lines: string[], fenced: boolean[], linkAt: Set<number>, code: Uint8Array, defAt: Set<number>, html: boolean[], defLines: boolean[], h2Start: boolean[], h1Start: boolean[], headingSkip: boolean[]): { unparsed: number[]; marker: number[] } {
  const unparsed: number[] = [], marker: number[] = [];
  let inH2 = false, offset = 0;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    const start = offset;
    offset += (fenced[i] || html[i] ? 0 : l.length) + 1;
    if (fenced[i] || html[i]) continue;
    if (h2Start[i]) { inH2 = true; continue; }
    // Both ATX and underlined (setext) top-level H1s end the section (S55, 0.9.11).
    if (h1Start[i]) { inH2 = false; continue; }
    if (headingSkip[i]) continue;
    if (!inH2) continue;
    if (defLines[i]) continue;
    const m = /^[ \t]*(?:[-*+]|\d{1,9}[.)]|[\u2013\u2014\u2022])[ \t]+\[/.exec(l);
    if (!m) continue;
    const alt = /^[ \t]*[\u2013\u2014\u2022]/.test(l);
    const bracketAt = m[0].length - 1;
    // A bracket inside a code span is code, and a definition line is no link entry either (S3, LV-05, LV-13 and LV-10).
    if (code[start + bracketAt] || defAt.has(start + bracketAt)) continue;
    if (/^\[[ xX]\](?:[ \t]|$)/.test(l.slice(bracketAt))) continue;
    if (alt) marker.push(i + 1);
    else if (!linkAt.has(start + bracketAt)) unparsed.push(i + 1);
  }
  return { unparsed, marker };
}
function entryLineList(hits: number[]): string {
  const n = hits.length;
  return " (line" + (n === 1 ? "" : "s") + " " + hits.slice(0, 5).join(", ") + (n > 5 ? " and " + (n - 5) + " more" : "") + ")";
}
function unparsedEntriesNote(found: { unparsed: number[]; marker: number[] }): string {
  const u = found.unparsed.length, k = found.marker.length;
  return (u > 0 ? ". " + (u === 1 ? "1 list line looks like a link entry but is not a Markdown link" : u + " list lines look like link entries but are not Markdown links") + entryLineList(found.unparsed) : "")
    + (k > 0 ? ". " + (k === 1 ? "1 list line opens with a dash or bullet that is not a Markdown list marker" : k + " list lines open with a dash or bullet that is not a Markdown list marker") + entryLineList(found.marker) : "");
}

// The text of an ATX H1, or null when the line is not one. One to three leading spaces, a
// single "#", then a space, a tab or the end of the line. A closing run of "#" preceded by a
// space or a tab is not part of the title, and the title is what remains once both ends are
// trimmed. Until 2026-09-27 the check demanded exactly one space and a visible character after
// it, so "#  Example" and "#\tExample" failed and "# ###", a heading with no text, passed
// (Tek-496). The closing run is read by index, not by a pattern, so a long line of
// spaces and "#" stays linear.
function h1Title(line: string): string | null {
  const m = /^ {0,3}#(?=[ \t]|$)/.exec(line);
  if (!m) return null;
  const s = line.slice(m[0].length);
  let end = s.length;
  while (end > 0 && (s[end - 1] === " " || s[end - 1] === "\t")) end--;
  let h = end;
  while (h > 0 && s[h - 1] === "#") h--;
  if (h < end && (h === 0 || s[h - 1] === " " || s[h - 1] === "\t")) end = h;
  let start = 0;
  while (start < end && (s[start] === " " || s[start] === "\t")) start++;
  while (end > start && (s[end - 1] === " " || s[end - 1] === "\t")) end--;
  return s.slice(start, end);
}

// An absolute link target an agent can follow: it starts with http:// or https:// and the URL
// parser reads it with a host. Until 2026-09-27 a pattern accepted anything after the scheme,
// so https://% and https://example.com:99999/ passed as absolute URLs although no client can
// open them (Tek-496).
//
// A host longer than MAX_HOST_CHARS is not given to the parser: the time it takes to convert a non-ASCII host grows with
// the square of the length, and a DNS name has at most 253 characters. The parser drops tabs and line breaks, so they are
// dropped before the host is measured.
const MAX_HOST_CHARS = 1024;
function isAbsoluteHttpUrl(t: string): boolean {
  if (!/^https?:\/\//i.test(t)) return false;
  const s = t.replace(/[\t\n\r]/g, "");
  let from = s.indexOf(":") + 1;
  while (s[from] === "/" || s[from] === "\\") from++;
  let to = from;
  while (to < s.length && s[to] !== "/" && s[to] !== "\\" && s[to] !== "?" && s[to] !== "#") to++;
  if (to - Math.max(from, s.lastIndexOf("@", to) + 1) > MAX_HOST_CHARS) return false;
  let u: URL;
  try { u = new URL(t); } catch { return false; }
  return (u.protocol === "http:" || u.protocol === "https:") && u.hostname !== "";
}

function redirectFailDetail(f: FetchRedirect): string {
  // A location shown as only its scheme (maskLocation, ambiguous address) gives no host to validate.
  if (f.reason === "off-host") return "redirects to " + f.location + (f.location.endsWith("//***") ? ", a different host that this report does not name. llms.txt is host-scoped, so find the host that this redirect points to and validate it directly" : ", a different host. llms.txt is host-scoped, so validate that host directly");
  if (f.reason === "unsafe-target" && !f.location) return "the host is not a public domain name, so no request was made";
  if (f.reason === "unsafe-target") return "redirects to an unsupported target (" + f.location + "). Only https redirects to the same site are followed";
  if (f.reason === "too-many") return "too many redirects. The llms.txt is not served at a stable URL";
  return "got a " + f.status + " redirect without a usable Location header";
}

// What the two discovery rows say when the home page was a redirect that was not followed (S54, 0.9.11; R5, 0.10.5). A redirect
// with no Location header, a same-host chain of more than four redirects, a Location that does not parse and a target the
// validator never follows (not https, a port, user information or a non-public host, on this host or another) have a
// reason of their own, so they say what happened. Only the reason off-host says the page redirects away. Mirrors worker.ts
// homeRedirectNote().
function homeRedirectNote(f: FetchRedirect): string {
  if (f.reason === "no-location") return "the home page answered with a redirect that has no Location header, so this was not measured";
  if (f.reason === "too-many") return "the home page redirects more than four times, so this was not measured";
  if (f.reason === "bad-location") return "the home page redirect has a Location that is not a valid address, so this was not measured";
  if (f.reason === "unsafe-target") return "the home page redirects to an address the validator does not follow (not https, a port, user information or a non-public host), so this was not measured";
  return "the home page redirects away from this host, so this was not measured";
}

// The value of a "Base URL:" line, or null when the line is none (K1 of the Antigravity run, 2026-12-02). It replaces the
// regex /^ {0,3}Base URL:[ \t]*(.*?)[ \t]*$/, whose lazy group and trailing run were tried again from every position
// inside a long run of spaces and tabs, so its time grew with the square of the run. This reads the same text with index
// loops: up to three spaces, the literal, then the rest without the spaces and tabs at both ends. As the dot of the regex
// did, it matches no line that holds a line terminator after the prefix. Mirrors worker.ts baseUrlValue().
function baseUrlValue(line: string): string | null {
  let i = 0;
  while (i < 4 && line.charCodeAt(i) === 0x20) i++;
  if (i > 3 || !line.startsWith("Base URL:", i)) return null;
  let a = i + 9, b = line.length;
  for (let j = a; j < b; j++) {
    const c = line.charCodeAt(j);
    if (c === 0x0a || c === 0x0d || c === 0x2028 || c === 0x2029) return null;
  }
  while (a < b && (line.charCodeAt(a) === 0x20 || line.charCodeAt(a) === 0x09)) a++;
  while (b > a && (line.charCodeAt(b - 1) === 0x20 || line.charCodeAt(b - 1) === 0x09)) b--;
  return line.slice(a, b);
}
// The no-html tag test in linear time (K2 of the Antigravity run, 2026-12-02; aligned with CommonMark
// 0.31.2 sections 6.5 and 6.6). Scans one block-contiguous segment from left to right:
// - Closed HTML comments ("<!-->", "<!--->", or "<!--...-->" within the segment) warn; unclosed
//   inline "<!--" does not (block-start type 2 comments are handled by the caller via htmlKinds).
// - Outside raw HTML blocks, CommonMark URI and email autolinks ("<a/b@example.org>") are skipped
//   in linear time so they do not warn.
// - Closing tags ("</tag>") and opening tags ("<tag ...>") keep \s around tag ends, attributes,
//   and "=" (matching 0.9.11 and commonmark.js 0.31.2 where micromark 4.0.3 disagrees on Class 6
//   NBSP/form-feed/vertical-tab whitespace), while unquoted values accept non-ASCII whitespace
//   (such as "<span id=\u00a0>" where both references agree) and reject bare ASCII whitespace.
//   Deliberate attribute-name (Unicode letter/number/"_") and "/" separator rules (F5, 2026-12-05)
//   stay unchanged. Failed attribute boundaries are memoized in one Uint8Array.
const HTML_TAG_OPEN_AT = /<[a-zA-Z][a-zA-Z0-9-]*/uy;
const HTML_TAG_END = /\s*\/?>/uy;
// A slash is a separator before an attribute as white space is, alone or in a run with it: "<img/src=x onerror=alert(1)>"
// and "<img / src=x>" are tags to a browser (F5 of the Antigravity run, 2026-12-05).
const HTML_TAG_ATTR = /[\s\/]+[^\s"'<>\/=\p{L}\p{N}_]*[\p{L}\p{N}_][^\s"'<>\/=]*/uy;
const STRICT_ATTR_FULL = /^[ \t\n]+[a-zA-Z_:][a-zA-Z0-9_.:-]*$/;
const HTML_TAG_VALUE = /\s*=\s*(?:"[^"]*"|'[^']*'|(?!["'])[^\s<>]+)/uy;
const STRICT_VALUE_FULL = /^[ \t\n]*=[ \t\n]*(?:"[^"]*"|'[^']*'|[^ \t\n\r\f\v"'=<>`]+)$/;
const HTML_TAG_VALUE_STRICT = /[ \t\n]*=[ \t\n]*(?:[^ \t\n\r\f\v"'=<>`]+)/uy;
const HTML_CLOSE_TAG_AT = /<\/[a-zA-Z][a-zA-Z0-9-]*\s*>/uy;
const HTML_TYPE6_NON_ASCII_WS = new RegExp("^ {0,3}</?(?:" + HTML_BLOCK_NAMES + ")[\\f\\v\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]", "i");
function hasHtmlMarkup(text: string, isRawHtmlBlock = false, onlyStarts?: number[]): boolean {
  if (!text.includes("<")) return false;
  let failed: Uint8Array | null = null;
  let lastCommentClose = -2;
  const checkAt = (p: number): number => {
    if (text.startsWith("<!--", p)) {
      if (text.startsWith("<!-->", p) || text.startsWith("<!--->", p)) return -2;
      if (lastCommentClose === -2) lastCommentClose = text.lastIndexOf("-->");
      if (lastCommentClose >= p + 4) return -2;
      return p;
    }
    if (!isRawHtmlBlock && !onlyStarts) {
      INLINE_AUTOLINK.lastIndex = p;
      const ma = INLINE_AUTOLINK.exec(text);
      if (ma) return p + ma[0].length - 1;
      INLINE_EMAIL.lastIndex = p;
      const me = INLINE_EMAIL.exec(text);
      if (me) return p + me[0].length - 1;
    }
    HTML_CLOSE_TAG_AT.lastIndex = p;
    if (HTML_CLOSE_TAG_AT.test(text)) return -2;
    HTML_TAG_OPEN_AT.lastIndex = p;
    const mo = HTML_TAG_OPEN_AT.exec(text);
    if (!mo) return p;
    if (failed === null) failed = new Uint8Array(text.length + 1);
    const pathPos: number[] = [];
    const pathBit: number[] = [];
    let q = p + mo[0].length;
    let strictCm = true;
    for (;;) {
      const bit = strictCm ? 2 : 1;
      if (failed[q]! & bit) break;
      HTML_TAG_END.lastIndex = q;
      if (HTML_TAG_END.test(text)) return -2;
      pathPos.push(q);
      pathBit.push(bit);
      HTML_TAG_ATTR.lastIndex = q;
      const attr = HTML_TAG_ATTR.exec(text);
      if (attr === null) break;
      if (strictCm && !STRICT_ATTR_FULL.test(attr[0])) strictCm = false;
      q += attr[0].length;
      HTML_TAG_VALUE.lastIndex = q;
      let value = HTML_TAG_VALUE.exec(text);
      if (value !== null) {
        if (strictCm && !STRICT_VALUE_FULL.test(value[0])) strictCm = false;
        q += value[0].length;
      } else if (strictCm) {
        HTML_TAG_VALUE_STRICT.lastIndex = q;
        value = HTML_TAG_VALUE_STRICT.exec(text);
        if (value !== null) q += value[0].length;
      }
    }
    for (let k = 0; k < pathPos.length; k++) failed[pathPos[k]!]! |= pathBit[k]!;
    return p;
  };
  if (onlyStarts) {
    for (const p of onlyStarts) {
      if (checkAt(p) === -2) return true;
    }
    return false;
  }
  for (let p = text.indexOf("<"); p !== -1; p = text.indexOf("<", p + 1)) {
    const next = checkAt(p);
    if (next === -2) return true;
    p = next;
  }
  return false;
}

export function validateLlmsTxt(f: LlmsTxtInput): LlmsCheck[] {
  const checks: LlmsCheck[] = [];
  const add = (id: string, status: CheckStatus, label: string, detail: string) => checks.push({ id, status, label, detail });
  if (f.redirect) {
    add("http-status", "fail", "File exists at /llms.txt", redirectFailDetail(f));
    return checks;
  }
  if (f.status !== 200) {
    add("http-status", "fail", "File exists at /llms.txt", "expected HTTP 200, got " + f.status);
    return checks;
  }
  // An accepted redirect is shown masked as well (round 19, K7-2, mirrored from worker.ts
  // v3.164.0): a query value or a fragment in a same-host Location used to reach this
  // detail as sent. An input with redirectedFrom and no finalUrl, which fetchLlmsTxt never returns but a
  // caller of this function can pass, names the address it was redirected from alone instead of ending
  // in "to undefined" (Tek-668, NULL-2, mirrored from worker.ts).
  // shownFinalUrl, when fetchLlmsTxt set it, stands in for finalUrl (n1, independent rerun 2026-11-22).
  const shownFinal = f.shownFinalUrl !== undefined ? shownTarget(f.shownFinalUrl) : f.finalUrl ? shownTarget(f.finalUrl) : "";
  add("http-status", "pass", "File exists at /llms.txt", f.redirectedFrom ? "HTTP 200, followed a redirect from " + shownTarget(f.redirectedFrom) + (shownFinal ? " to " + shownFinal : "") : "HTTP 200");
  // A leading byte-order mark is stripped the same way the fetch path already strips it: the
  // TextDecoder used there removes a BOM by default, so the direct API took a different
  // document than the fetched one for the exact same bytes until this was measured (outside
  // review 2026-09-28); the h1-title check saw the mark as part of the first line and failed a
  // document that would pass when fetched.
  // CR-only and CRLF line endings become LF here (Tek-560): a file written with bare CR was one
  // line for the old split and read as a title with the whole document in it.
  const text = (f.text.charCodeAt(0) === 0xFEFF ? f.text.slice(1) : f.text).replace(/\r\n?/g, "\n");
  // ASCII lower case and HTTP white space only (CT-1, outside fuzz run 2026-11-22). toLowerCase() turned the Kelvin sign
  // U+212A in "text/mar<U+212A>down" into a k, and trim() removed a leading no-break space, which HTTP carries as an
  // obs-text byte, so a media type that a MIME type parser refuses passed as text/plain or text/markdown.
  const ct = (f.contentType || "").replace(/[A-Z]+/g, (c) => c.toLowerCase());
  const looksHtml = /^\s*(<!doctype|<html|<head|<body)/i.test(text);
  if (looksHtml) {
    add("content-type", "fail", "Response is plain text", "the body looks like an HTML page, not an llms.txt file");
    return checks;
  }
  // The media type is compared whole, without its parameters. A substring test passed
  // application/x-text/plain and text/markdownish until 2026-09-27 (Tek-496).
  const mediaType = trimEnds(ct.split(";")[0]!, isHttpSpace);
  if (mediaType === "text/plain" || mediaType === "text/markdown") {
    add("content-type", "pass", "Response is plain text", mediaType);
  } else {
    add("content-type", "warn", "Response is plain text", "content-type is " + cut(ct.split(";")[0] || "missing", 120) + ", text/plain or text/markdown is the convention");
  }
  const lines = text.split("\n");
  // Parse CommonMark 0.31.2 block structure (including section 4.6 raw HTML blocks) once.
  // When raw HTML blocks are present, also compute baseBlocks without HTML blocks so a backtick
  // pair across a raw HTML block stays a code span for no-html (deliberate reading).
  const linkParsed = parseBlocks(lines, true);
  const htmlLine = linkParsed.htmlLines;
  const htmlKinds = linkParsed.htmlKinds;
  const htmlIds = linkParsed.htmlIds;
  const hasHtml = linkParsed.hasHtml;
  const baseBlocks = hasHtml ? parseBlocks(lines, false, htmlIds) : linkParsed;
  const lineBlocks = baseBlocks.blocks;
  const codeLine = linkParsed.code;
  const linkFenced = linkParsed.fenced;
  const h2Mask = linkFenced.map((f, i) => f || htmlLine[i]!);

  // Top-level headings from the CommonMark block parser (Sections 4.2-4.3).
  // Deliberate reading preserved: a bare ATX "##" (no space or tab after it) is not counted as an H2.
  const topH1s: ParsedHeading[] = [];
  const topH2s: ParsedHeading[] = [];
  const h1Start = new Array<boolean>(lines.length).fill(false);
  const h2Start = new Array<boolean>(lines.length).fill(false);
  const headingSkip = new Array<boolean>(lines.length).fill(false);
  for (const h of linkParsed.headings) {
    if (!h.topLevel) continue;
    if (h.level === 1) {
      topH1s.push(h);
      h1Start[h.startLine] = true;
      if (h.underLine >= 0) {
        for (let k = h.startLine + 1; k <= h.underLine; k++) headingSkip[k] = true;
      }
    } else if (!h.atx || /^ {0,3}##[ \t]/.test(lines[h.startLine]!)) {
      topH2s.push(h);
      h2Start[h.startLine] = true;
      if (h.underLine >= 0) {
        for (let k = h.startLine + 1; k <= h.underLine; k++) headingSkip[k] = true;
      }
    }
  }

  const firstIdx = lines.findIndex((l) => !isMdBlank(l));
  const firstRaw = firstIdx === -1 ? "" : lines[firstIdx]!;
  const first = firstRaw.trim();
  // First non-empty line must open a top-level H1 (ATX or single/multi-line setext, CommonMark 4.2-4.3).
  // A leading link reference definition consumes firstIdx so startLine > firstIdx and h1-title fails.
  const titleHeading = firstIdx !== -1 && topH1s.length > 0 && topH1s[0]!.startLine === firstIdx ? topH1s[0]! : null;
  const h1End = titleHeading ? (titleHeading.underLine >= 0 ? titleHeading.underLine : firstIdx) : firstIdx;
  const titleText = titleHeading
    ? (titleHeading.atx ? (h1Title(firstRaw) ?? "") : titleHeading.textLines.map((l) => l.trim()).join("\n"))
    : null;
  // A title that renders no text, "# &#32;" or a code span of spaces, is an empty H1 (S3, LV-15).
  const titleBlank = titleText !== null && !hasVisibleText(titleText);
  if (titleHeading && !titleBlank) {
    add("h1-title", "pass", "Starts with an H1 title", JSON.stringify(cut(first, 80)));
  } else if (titleBlank) {
    add("h1-title", "fail", "Starts with an H1 title", "the H1 has no text. The format requires the project name there");
  } else {
    add("h1-title", "fail", "Starts with an H1 title", "the first non-empty line should be a markdown H1 (# Site name, or paragraph text underlined with =)");
  }
  let afterIdx = lines.findIndex((l, i) => i > h1End && !isMdBlank(l));
  // A file whose first line opens a code fence or a raw HTML block has no title, and what stands inside that block is no
  // summary: the lines of the block are skipped (K17 of the Antigravity review, 2026-12-01).
  if (firstIdx !== -1 && !titleHeading) {
    if (linkFenced[h1End] || htmlLine[h1End]) afterIdx = lines.findIndex((l, i) => i > h1End && !isMdBlank(l) && !linkFenced[i] && !htmlLine[i]);
  }
  const afterH1 = afterIdx === -1 ? "" : lines[afterIdx]!;
  // Read the same way as the H1 check and the "late" blockquote search below: at most three
  // leading spaces, per CommonMark. A trim-first prefix test used to erase the difference, so
  // a four-space or tab-indented code block right after the title passed as the summary until
  // 2026-09-27 (Tek-496, mirrored from worker.ts).
  // A blockquote marker is 0-3 leading spaces plus ">", optionally followed by one space that
  // is then part of the marker and not the content; CommonMark reads ">Summary" and a tab the
  // same way, and four or more leading spaces stay indented code, not a blockquote (outside
  // review 2026-09-28: a literal space was required, so a tab or no space at all warned as
  // missing).
  // The blockquote directly under the title is one block of consecutive ">" lines, and it is the
  // summary when any line of it has text (Tek-560). ">" followed by "> Real summary" passes, and a
  // block whose every line is empty (">" alone, or ">" on several lines) is an empty blockquote and
  // warns. A line of nothing but quote markers (">>" or "> >") has no text either, so it is empty as well (round S3, LV-15).
  let summaryLine = "";
  if (/^ {0,3}>/.test(afterH1)) {
    for (let i = afterIdx; i < lines.length && /^ {0,3}>/.test(lines[i]!); i++) {
      if (quoteHasText(lines[i]!)) { summaryLine = lines[i]!; break; }
    }
  }
  if (summaryLine !== "") {
    add("summary", "pass", "Blockquote summary after the title", JSON.stringify(cut(summaryLine.trim(), 80)));
  } else {
    // A blockquote further down, before the first H2, is a summary in the wrong place and not a
    // missing one, and the detail says which (outside retest 2026-09-26, mirrored from worker.ts
    // v3.176.0). The status is warn either way, because the format places the summary directly
    // after the title.
    // The lines of raw HTML blocks are masked like fences, as for the sections check below, so a heading-like
    // line inside such a block no longer ends the scan and drops the line number (0.9.10, mirrored from the
    // hosted validator of site 3.287.0).
    let late = -1;
    for (let i = h1End + 1; i < lines.length; i++) {
      if (h2Mask[i]) continue;
      if (h2Start[i]) break;
      if (/^ {0,3}>/.test(lines[i]!) && quoteHasText(lines[i]!)) { late = i; break; }
    }
    add("summary", "warn", "Blockquote summary after the title", late === -1
      ? "recommended by the format (> short summary), not required"
      : "the blockquote at line " + (late + 1) + " comes after other text, and the format places the summary directly after the title");
  }
  // Lines seen by no-html: fenced code and indented code outside raw HTML blocks (CommonMark 4.4)
  // are blanked; blockquote markers are replaced with equal-length spaces so split tags stay intact
  // and quote ">" never acts as a closing ">". PI/declaration/CDATA blocks (types 3-5) stay visible
  // so embedded tags still warn while plain "<?...?>"/"<!DOCTYPE ...>"/"<![CDATA[text]]>" pass.
  const proseLines = lines.map((l, i) => {
    if (linkFenced[i] || (codeLine[i] && !htmlLine[i])) return "";
    const q = linkParsed.quotePrefixLen[i]!;
    return q > 0 ? " ".repeat(q) + l.slice(q) : l;
  });
  const proseText = proseLines.join("\n");
  // Strip blockquote markers (replaced with equal-length spaces to preserve 1:1 character offsets)
  // so multi-line links, titles, and reference labels inside blockquotes parse per CommonMark 5.1.
  const linkLines = lines.map((l, i) => {
    if (linkFenced[i] || htmlLine[i]) return "";
    const q = linkParsed.quotePrefixLen[i]!;
    return q > 0 ? " ".repeat(q) + l.slice(q) : l;
  });
  const linkText = linkLines.join("\n");
  const linkBlocks = linkParsed.blocks;
  const defAt = linkParsed.defAt;
  const defLines = linkParsed.defLines;
  const linkDefs = linkParsed.defs;
  const targetSpans: [number, number][] = [];
  const proseLinks = collectLinks(linkText, linkDefs, linkBlocks, defAt, defLines, targetSpans);
  // Which original line each recognized link starts on, so the section scan below can ask "does
  // this line carry a link" against the same whole-document result the links check itself uses,
  // instead of re-finding links one isolated line at a time (outside review 2026-09-28, V2).
  // proseLinks is already ordered by position, so the line cursor only moves forward across the
  // whole list instead of restarting the scan from line zero for every link, which used to make
  // a many-link document's mapping step quadratic (VREG3/VN3, round 3 Tek-542). Each proseText
  // line now sits at the same index as its source line, because fenced lines are blanked, not
  // removed, so the index read off the start-offset table names the original line directly.
  const linkedLineIdx = new Set<number>();
  {
    const starts: number[] = [];
    let offset = 0;
    for (const pl of linkText.split("\n")) { starts.push(offset); offset += pl.length + 1; }
    let idx = 0;
    for (const link of proseLinks) {
      while (idx + 1 < starts.length && starts[idx + 1]! <= link.at) idx++;
      linkedLineIdx.add(idx);
    }
  }
  const h2Count = topH2s.length;
  // A section counts when it carries a file list. An H2 followed by a paragraph satisfied
  // this check until 2026-08-29, and the format puts each section's links in a list.
  // A second top-level H1 anywhere is out of place, because the format has one H1. Since llms.txt v2.1
  // (decision P1, 2026-11-30) an H3 or deeper heading in the top section, before the first H2, is allowed,
  // so only an H1 is named. A second H1 passed until 2026-09-27 (Tek-496).
  let sectionsWithList = 0;
  const misplaced = topH1s.length >= 2 ? topH1s[1]!.startLine : -1;
  {
    let inSection = false, counted = false;
    // Which lines lie in a list item is the block reader's answer. A link counts when it starts on such a line, a marker
    // line or a continuation line, and the line is not indented code (S3, WL-11 and LV-03). Fenced code and HTML blocks
    // hold no link in linkedLineIdx.
    for (let i = 0; i < lines.length; i++) {
      if (headingSkip[i]) continue;
      if (h2Start[i]) { inSection = true; counted = false; continue; }
      if (h1Start[i]) { inSection = false; continue; }
      if (inSection && !counted && linkParsed.inList[i] && !codeLine[i] && linkedLineIdx.has(i)) { sectionsWithList++; counted = true; }
    }
  }
  if (h2Count > 0 && sectionsWithList > 0) {
    add("sections", "pass", "H2 sections group the content", h2Count + " section" + (h2Count === 1 ? "" : "s") + ", " + sectionsWithList + " carrying a file list");
  } else if (h2Count > 0) {
    add("sections", "warn", "H2 sections group the content", h2Count + " section" + (h2Count === 1 ? "" : "s") + " but no file list under any of them. The format puts a section's links in a markdown list");
  } else {
    add("sections", "warn", "H2 sections group the content", "no H2 sections found. Sections are the convention for grouping links");
  }
  if (misplaced !== -1) {
    const s = checks[checks.length - 1]!;
    s.status = "warn";
    s.detail += ". The heading at line " + (misplaced + 1) + " is out of place, because the format has one H1";
  }
  // Links are collected from the prose only, for the same reason the headings are: a link
  // shown inside a code fence is an example of a link, not one an agent can follow. Computed
  // once above as proseLinks, reused here under its usual name.
  const links = proseLinks;
  // An entry an agent can use has a name and a target with a host. An empty name and a
  // bare "https://" both counted as valid absolute links until 2026-08-29.
  const named = links.filter((m) => hasVisibleText(m.name));
  const unnamed = links.length - named.length;
  // Each distinct target is parsed once: many references to one long definition share its string.
  const absMemo = new Map<string, boolean>();
  const isAbs = (t: string): boolean => {
    let r = absMemo.get(t);
    if (r === undefined) { r = isAbsoluteHttpUrl(t); absMemo.set(t, r); }
    return r;
  };
  const absolute = named.filter((m) => isAbs(m.target)).length;
  // llms.txt v2.1 (decision P1, 2026-11-30): file lists may hold relative links next to an optional standalone
  // "Base URL:" line in the top section, before the first H2. The first such line outside fences and raw HTML
  // blocks counts. A value that is not an absolute http or https URL is a warn; relative links are no longer one.
  let baseValue: string | null = null, baseLine = -1;
  {
    const firstH2 = h2Start.findIndex(Boolean);
    const stop = firstH2 === -1 ? lines.length : firstH2;
    for (let i = 0; i < stop; i++) {
      if (h2Mask[i]) continue;
      const bv = baseUrlValue(lines[i]!);
      if (bv !== null) { baseValue = bv; baseLine = i + 1; break; }
    }
  }
  const baseValid = baseValue !== null && isAbs(baseValue);
  // The scheme test reads a target to its end, so it runs once per distinct target, as isAbs does: many
  // references to one long definition would otherwise repeat it for each of them.
  const schemeMemo = new Map<string, boolean>();
  const hasScheme = (t: string): boolean => {
    let r = schemeMemo.get(t);
    // A URL parser removes tab, LF and CR from anywhere in an address and C0 controls and spaces at its ends, so
    // "java&#10;script:" is the scheme javascript and not a relative path (F6 of the Antigravity run, 2026-12-05).
    if (r === undefined) { r = /^[a-z][a-z0-9+.-]*:/i.test(trimEnds(t.replace(/[\t\n\r]/g, ""), isC0OrSpace)); schemeMemo.set(t, r); }
    return r;
  };
  // What relative links resolve against, said in every branch below that has one. Until 2026-12-29 a nameless link or one
  // with another scheme elsewhere in the file displaced it, although the README and the page promise it (outside read, U/n14).
  const relativeNote = baseValid
    ? "The relative links resolve against the Base URL line"
    : "The relative links resolve against the address the file was fetched from and break when the file is read from disk or a mirror. A Base URL line keeps them working";
  if (links.length === 0) {
    add("links", "warn", "Markdown links an agent can follow", "no markdown links found");
  } else if (unnamed > 0) {
    add("links", "warn", "Markdown links an agent can follow", links.length + " link" + (links.length === 1 ? "" : "s") + ", " + unnamed + " with an empty link name. An entry needs a name an agent can show" + (links.some((m) => !hasScheme(m.target)) ? ". " + relativeNote : ""));
  } else if (absolute === named.length) {
    add("links", "pass", "Markdown links an agent can follow", named.length + " link" + (named.length === 1 ? "" : "s") + ", all absolute URLs");
  } else {
    const relativeCount = named.filter((m) => !hasScheme(m.target)).length;
    const hostless = named.length - absolute - relativeCount;
    if (hostless > 0) {
      add("links", "warn", "Markdown links an agent can follow", named.length + " link" + (named.length === 1 ? "" : "s") + ", " + relativeCount + " relative and " + hostless + (hostless === 1 ? " that is not a valid http or https URL" : " that are not valid http or https URLs") + ". Absolute URLs travel better when the file is read out of context" + (relativeCount > 0 ? ". " + relativeNote : ""));
    } else {
      add("links", "pass", "Markdown links an agent can follow", named.length + " link" + (named.length === 1 ? "" : "s") + ", " + relativeCount + " relative and " + absolute + " absolute. " + relativeNote);
    }
  }
  if (baseValue !== null && !baseValid) {
    const bl = checks[checks.length - 1]!;
    bl.status = "warn";
    bl.detail += ". The Base URL line at line " + baseLine + " is not an absolute http or https URL";
  }
  // A list line that looks like a link entry but is not one (Tek-730) turns the links check to a warn.
  const lookalikes = unparsedLinkEntries(lines, linkFenced, new Set(proseLinks.map((m) => m.at)), codeSpanMask(linkText, linkBlocks.map((b, ln) => (defLines[ln] ? -1 : b)), insideSpans(targetSpans, linkText.length)), defAt, htmlLine, defLines, h2Start, h1Start, headingSkip);
  // A truncated read can end inside a list line, so that last line is left out of this check:
  // calling a line malformed when the read cut it is unsupported (0.8.5, mirrors the hosted validator).
  if (f.truncated) {
    const cut = lines.length;
    lookalikes.unparsed = lookalikes.unparsed.filter((n) => n !== cut);
    lookalikes.marker = lookalikes.marker.filter((n) => n !== cut);
  }
  if (lookalikes.unparsed.length + lookalikes.marker.length > 0) {
    const lk = checks[checks.length - 1]!;
    lk.status = "warn";
    lk.detail += unparsedEntriesNote(lookalikes);
  }
  if (f.truncated) {
    add("size", "warn", "Small enough to be cheap to read", "over 256 KiB, read truncated");
  } else if (f.bytes <= 51200) {
    add("size", "pass", "Small enough to be cheap to read", f.bytes + (f.bytes === 1 ? " byte" : " bytes"));
  } else {
    add("size", "warn", "Small enough to be cheap to read", f.bytes + " bytes. Consider moving detail to llms-full.txt");
  }
  // Translate parsed inline link/image destination+title spans from linkText offsets to proseText
  // offsets so angle-bracket destinations, multi-line labels, and link titles do not trigger no-html.
  const proseTargetSpans: [number, number][] = [];
  if (targetSpans.length > 0) {
    const linkStarts = new Array<number>(lines.length);
    const proseStarts = new Array<number>(lines.length);
    let lo = 0, po = 0;
    for (let i = 0; i < lines.length; i++) {
      linkStarts[i] = lo;
      proseStarts[i] = po;
      lo += linkLines[i]!.length + 1;
      po += proseLines[i]!.length + 1;
    }
    const lineOfLink = (pos: number): number => {
      let a = 0, b = lines.length - 1;
      while (a < b) {
        const mid = (a + b + 1) >> 1;
        if (linkStarts[mid]! <= pos) a = mid; else b = mid - 1;
      }
      return a;
    };
    for (const [s, e] of targetSpans) {
      const sl = lineOfLink(s);
      if (proseLines[sl] === "") continue;
      const el = lineOfLink(Math.max(s, e - 1));
      if (proseLines[el] === "") continue;
      proseTargetSpans.push([
        proseStarts[sl]! + (s - linkStarts[sl]!),
        proseStarts[el]! + (e - linkStarts[el]!),
      ]);
    }
  }
  const htmlScan = blankCodeForHtml(proseText, lineBlocks, defLines, proseTargetSpans, htmlIds);
  const scanLines = htmlScan.split("\n");
  let lastNonBlankLine = lines.length - 1;
  while (lastNonBlankLine >= 0 && isMdBlank(lines[lastNonBlankLine]!)) lastNonBlankLine--;
  let foundHtml = false;
  for (let i = 0; i < scanLines.length; ) {
    if (proseLines[i] === "") { i++; continue; }
    const hid = htmlIds[i]!;
    const key = hid > 0 ? -hid : linkBlocks[i]!;
    let j = i + 1;
    while (j < scanLines.length && proseLines[j] !== "") {
      const jhid = htmlIds[j]!;
      const jkey = jhid > 0 ? -jhid : linkBlocks[j]!;
      if (jkey !== key) break;
      j++;
    }
    // CommonMark 0.31.2, section 4.6: an HTML block of type 2 ("<!--") is raw HTML even if
    // unclosed at EOF, and a type 1/6/7 opener whose "<" was not masked by a code span warns
    // unless it is still open at EOF with no ">" anywhere in its raw lines (deliberate Tek-560/K2
    // reading for an incomplete tag at EOF such as '<div class="x"').
    if (htmlKinds[i] === 2 && scanLines[i]!.includes("<!--")) {
      foundHtml = true;
      break;
    }
    if (htmlKinds[i] === 1 && (i === 0 || htmlIds[i - 1] !== hid)) {
      const openLt = proseLines[i]!.indexOf("<");
      if (openLt !== -1 && scanLines[i]![openLt] === "<") {
        const atEof = j - 1 >= lastNonBlankLine;
        let hasGt = lines[i]!.indexOf(">", openLt + 1) !== -1;
        if (!hasGt) {
          for (let k = i + 1; k < j; k++) {
            if (lines[k]!.includes(">")) { hasGt = true; break; }
          }
        }
        if (!atEof || hasGt) {
          foundHtml = true;
          break;
        }
      }
    }
    const seg = j === i + 1 ? scanLines[i]! : scanLines.slice(i, j).join("\n");
    if (hasHtmlMarkup(seg, hid > 0)) {
      foundHtml = true;
      break;
    }
    i = j;
  }
  if (!foundHtml) {
    // Class 6: commonmark.js opens a type-6 HTML block on non-ASCII/form-feed whitespace after a
    // block tag name (e.g. "<div\u00a0..."), whereas micromark does not; keep 0.9.11's reading.
    const starts: number[] = [];
    let off = 0;
    for (let k = 0; k < scanLines.length; k++) {
      const sl = scanLines[k]!;
      if (proseLines[k] !== "" && HTML_TYPE6_NON_ASCII_WS.test(sl)) {
        const lt = sl.indexOf("<");
        if (lt !== -1) starts.push(off + lt);
      }
      off += sl.length + 1;
    }
    if (starts.length > 0) {
      const rawScan = scanLines.map((sl, k) => {
        const q = linkParsed.quotePrefixLen[k]!;
        return q > 0 && proseLines[k] !== "" ? lines[k]!.slice(0, q) + sl.slice(q) : sl;
      }).join("\n");
      foundHtml = hasHtmlMarkup(rawScan, false, starts);
    }
  }
  if (foundHtml) {
    add("no-html", "warn", "No HTML markup in the file", "HTML tags found. llms.txt should be plain markdown");
  } else {
    add("no-html", "pass", "No HTML markup in the file", "plain markdown");
  }
  return checks;
}

// A "<" starts a tag only when a letter, "!", "/" or "?" follows it. Anything else is
// text, and the NEXT "<" can still start a tag. Measured, not assumed: without this rule
// "<<style><link rel=describedby ...>" read the link as published while a real parser
// treats the first "<" as text, opens style, and publishes nothing.
function startsTag(c: string | undefined): boolean {
  return c !== undefined && (c === "!" || c === "/" || c === "?" || (c >= "a" && c <= "z"));
}

// One tag read with the tokenizer's own states, from the "<" at lt: the tag name, then before
// attribute name, attribute name, after attribute name, before attribute value, the three value
// states, after a quoted value and self-closing start tag. Returns the index of the ">" that
// ends the tag, or -1 when the input ends first, in which case a parser drops the tag. When attrs
// is an object it also receives the attributes: names ASCII lowercased, values with their
// character references decoded, and the first declaration of a name wins.
// indexOf(">") is wrong here: <link data-x="a>b" rel="describedby"> is one tag for a parser and
// two for indexOf, and the relation was lost. The shortcut that replaced it opened a quote after
// any "=", which the tokenizer does not do either: in a="x"=">" the second "=" starts an attribute
// NAME, and so does an "=" where a name is expected, so the quote after it is part of that name
// and the ">" inside it ends the tag. Measured against parse5, 2026-09-12.
// True after a readTag call that ended in "/>", where the slash is not part of an unquoted value
// (<svg a=b/> is not self-closing, <svg a="b"/> is). The caller reads it right after the call.
let lastTagSelfClosing = false;
function readTag(text: string, lt: number, attrs: Record<string, string> | null): number {
  lastTagSelfClosing = false;
  const n = text.length;
  let j = lt + 1;
  if (text[j] === "/") j++;
  while (j < n && !isTagBoundary(text[j])) j++;
  let state = "before", name = "", start = 0, quote = "";
  const add = (value: string) => {
    if (attrs && !(name in attrs)) attrs[name] = decodeAttributeValue(value);
  };
  for (; j < n; j++) {
    const c = text[j]!;
    if (state === "before") {
      if (HTML_WHITESPACE.includes(c)) continue;
      if (c === "/") { state = "selfClosing"; continue; }
      if (c === ">") return j;
      // Any other character starts a name, "=" included.
      start = j;
      state = "name";
    } else if (state === "name") {
      if (HTML_WHITESPACE.includes(c)) { name = asciiLower(text.slice(start, j)); state = "afterName"; continue; }
      if (c === "/" || c === ">") {
        name = asciiLower(text.slice(start, j));
        add("");
        if (c === ">") return j;
        state = "selfClosing";
        continue;
      }
      if (c === "=" && j > start) { name = asciiLower(text.slice(start, j)); state = "beforeValue"; }
    } else if (state === "afterName") {
      if (HTML_WHITESPACE.includes(c)) continue;
      if (c === "=") { state = "beforeValue"; continue; }
      add("");
      if (c === "/") { state = "selfClosing"; continue; }
      if (c === ">") return j;
      start = j;
      state = "name";
    } else if (state === "beforeValue") {
      if (HTML_WHITESPACE.includes(c)) continue;
      if (c === '"' || c === "'") { quote = c; start = j + 1; state = "quoted"; continue; }
      if (c === ">") { add(""); return j; }
      start = j;
      state = "unquoted";
    } else if (state === "quoted") {
      if (c === quote) { add(text.slice(start, j)); state = "afterQuoted"; }
    } else if (state === "unquoted") {
      if (HTML_WHITESPACE.includes(c)) { add(text.slice(start, j)); state = "before"; continue; }
      if (c === ">") { add(text.slice(start, j)); return j; }
    } else if (state === "afterQuoted") {
      if (HTML_WHITESPACE.includes(c)) { state = "before"; continue; }
      if (c === "/") { state = "selfClosing"; continue; }
      if (c === ">") return j;
      // A missing space between attributes: the character starts the next name.
      start = j;
      state = "name";
    } else {
      // selfClosing: only ">" ends the tag, anything else is read again as before attribute name.
      if (c === ">") { lastTagSelfClosing = true; return j; }
      state = "before";
      j--;
    }
  }
  return -1;
}

function tagEnd(text: string, lt: number): number {
  return readTag(text, lt, null);
}

// ASCII only, on purpose. The HTML tokenizer lowercases A to Z and nothing else, and HTML
// whitespace is tab, LF, FF, CR and space. toLowerCase, trim and \s are Unicode aware, and each
// of them read a page differently from a parser: U+0130 lowercases to two UTF-16 code units, so
// every index taken from the lowered copy pointed past its place in the original and a relation
// after it was lost; U+212A lowercases to "k"; and NBSP counted as whitespace between head
// elements, where a parser starts the body, and between rel tokens. Measured against parse5,
// 2026-09-12.
function asciiLower(s: string): string {
  return s.replace(/[A-Z]+/g, (m) => m.toLowerCase());
}

var HTML_WHITESPACE = " \t\n\r\f";
// A MIME type is trimmed of HTTP whitespace, which does not include FF.
var HTTP_WHITESPACE = " \t\n\r";

function trimChars(s: string, chars: string): string {
  let a = 0, b = s.length;
  while (a < b && chars.includes(s[a]!)) a++;
  while (b > a && chars.includes(s[b - 1]!)) b--;
  return s.slice(a, b);
}

function isHtmlWhitespace(s: string): boolean {
  for (let k = 0; k < s.length; k++) if (!HTML_WHITESPACE.includes(s[k]!)) return false;
  return true;
}

function isAsciiAlphanumeric(c: string | undefined): boolean {
  return c !== undefined && ((c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || (c >= "0" && c <= "9"));
}

// Character references in an attribute value, decoded after the tag has been tokenized and
// never before it: decoding the source first would let a decoded quote move where a value
// ends. The rules are those of the tokenizer's character reference state inside an attribute
// value. The longest named reference wins. A name without its ";" decodes only for the legacy
// names that allow it, and not when "=" or an ASCII letter or digit follows, so "?a=1&ampb=2"
// stays as written. A numeric reference takes decimal or hex digits with the ";" optional;
// zero, a surrogate and anything past U+10FFFF become U+FFFD, and 0x80 to 0x9F go through
// the replacement table below. A NUL in the value becomes U+FFFD as well. Before this,
// rel="described&#98;y" read as no relation and href="/llms.txt?a=1&amp;b=2" was reported
// with "&amp;" still in it.
var C1_REPLACEMENTS: Record<number, number> = {
  0x80: 0x20ac, 0x82: 0x201a, 0x83: 0x0192, 0x84: 0x201e, 0x85: 0x2026, 0x86: 0x2020, 0x87: 0x2021,
  0x88: 0x02c6, 0x89: 0x2030, 0x8a: 0x0160, 0x8b: 0x2039, 0x8c: 0x0152, 0x8e: 0x017d, 0x91: 0x2018,
  0x92: 0x2019, 0x93: 0x201c, 0x94: 0x201d, 0x95: 0x2022, 0x96: 0x2013, 0x97: 0x2014, 0x98: 0x02dc,
  0x99: 0x2122, 0x9a: 0x0161, 0x9b: 0x203a, 0x9c: 0x0153, 0x9e: 0x017e, 0x9f: 0x0178,
};

// The full WHATWG list of named character references, 2 231 names: "name!hex" is a name that
// also decodes without its ";", "name=hex" one that needs it, and several code points are
// separated by ",". Generated 2026-09-12 from character-entities 2.0.2
// (https://github.com/wooorm/character-entities), (c) 2015 Titus Wormer, MIT, with every value
// and every legacy name checked against the decoder of the entities package. The full license
// text is in THIRD-PARTY-NOTICES.md (E01, outside audit 2026-09-26); this is a build-time data
// source copied in at generation time, not an installed runtime dependency.
var NAMED_REFERENCE_DATA =
  "AElig!c6 AMP!26 Aacute!c1 Abreve=102 Acirc!c2 Acy=410 Afr=1d504 Agrave!c0 Alpha=391 Amacr=100 " +
  "And=2a53 Aogon=104 Aopf=1d538 ApplyFunction=2061 Aring!c5 Ascr=1d49c Assign=2254 Atilde!c3 " +
  "Auml!c4 Backslash=2216 Barv=2ae7 Barwed=2306 Bcy=411 Because=2235 Bernoullis=212c Beta=392 " +
  "Bfr=1d505 Bopf=1d539 Breve=2d8 Bscr=212c Bumpeq=224e CHcy=427 COPY!a9 Cacute=106 Cap=22d2 " +
  "CapitalDifferentialD=2145 Cayleys=212d Ccaron=10c Ccedil!c7 Ccirc=108 Cconint=2230 Cdot=10a " +
  "Cedilla=b8 CenterDot=b7 Cfr=212d Chi=3a7 CircleDot=2299 CircleMinus=2296 CirclePlus=2295 " +
  "CircleTimes=2297 ClockwiseContourIntegral=2232 CloseCurlyDoubleQuote=201d CloseCurlyQuote=2019 " +
  "Colon=2237 Colone=2a74 Congruent=2261 Conint=222f ContourIntegral=222e Copf=2102 Coproduct=2210 " +
  "CounterClockwiseContourIntegral=2233 Cross=2a2f Cscr=1d49e Cup=22d3 CupCap=224d DD=2145 " +
  "DDotrahd=2911 DJcy=402 DScy=405 DZcy=40f Dagger=2021 Darr=21a1 Dashv=2ae4 Dcaron=10e Dcy=414 " +
  "Del=2207 Delta=394 Dfr=1d507 DiacriticalAcute=b4 DiacriticalDot=2d9 DiacriticalDoubleAcute=2dd " +
  "DiacriticalGrave=60 DiacriticalTilde=2dc Diamond=22c4 DifferentialD=2146 Dopf=1d53b Dot=a8 " +
  "DotDot=20dc DotEqual=2250 DoubleContourIntegral=222f DoubleDot=a8 DoubleDownArrow=21d3 " +
  "DoubleLeftArrow=21d0 DoubleLeftRightArrow=21d4 DoubleLeftTee=2ae4 DoubleLongLeftArrow=27f8 " +
  "DoubleLongLeftRightArrow=27fa DoubleLongRightArrow=27f9 DoubleRightArrow=21d2 " +
  "DoubleRightTee=22a8 DoubleUpArrow=21d1 DoubleUpDownArrow=21d5 DoubleVerticalBar=2225 " +
  "DownArrow=2193 DownArrowBar=2913 DownArrowUpArrow=21f5 DownBreve=311 DownLeftRightVector=2950 " +
  "DownLeftTeeVector=295e DownLeftVector=21bd DownLeftVectorBar=2956 DownRightTeeVector=295f " +
  "DownRightVector=21c1 DownRightVectorBar=2957 DownTee=22a4 DownTeeArrow=21a7 Downarrow=21d3 " +
  "Dscr=1d49f Dstrok=110 ENG=14a ETH!d0 Eacute!c9 Ecaron=11a Ecirc!ca Ecy=42d Edot=116 Efr=1d508 " +
  "Egrave!c8 Element=2208 Emacr=112 EmptySmallSquare=25fb EmptyVerySmallSquare=25ab Eogon=118 " +
  "Eopf=1d53c Epsilon=395 Equal=2a75 EqualTilde=2242 Equilibrium=21cc Escr=2130 Esim=2a73 Eta=397 " +
  "Euml!cb Exists=2203 ExponentialE=2147 Fcy=424 Ffr=1d509 FilledSmallSquare=25fc " +
  "FilledVerySmallSquare=25aa Fopf=1d53d ForAll=2200 Fouriertrf=2131 Fscr=2131 GJcy=403 GT!3e " +
  "Gamma=393 Gammad=3dc Gbreve=11e Gcedil=122 Gcirc=11c Gcy=413 Gdot=120 Gfr=1d50a Gg=22d9 " +
  "Gopf=1d53e GreaterEqual=2265 GreaterEqualLess=22db GreaterFullEqual=2267 GreaterGreater=2aa2 " +
  "GreaterLess=2277 GreaterSlantEqual=2a7e GreaterTilde=2273 Gscr=1d4a2 Gt=226b HARDcy=42a " +
  "Hacek=2c7 Hat=5e Hcirc=124 Hfr=210c HilbertSpace=210b Hopf=210d HorizontalLine=2500 Hscr=210b " +
  "Hstrok=126 HumpDownHump=224e HumpEqual=224f IEcy=415 IJlig=132 IOcy=401 Iacute!cd Icirc!ce " +
  "Icy=418 Idot=130 Ifr=2111 Igrave!cc Im=2111 Imacr=12a ImaginaryI=2148 Implies=21d2 Int=222c " +
  "Integral=222b Intersection=22c2 InvisibleComma=2063 InvisibleTimes=2062 Iogon=12e Iopf=1d540 " +
  "Iota=399 Iscr=2110 Itilde=128 Iukcy=406 Iuml!cf Jcirc=134 Jcy=419 Jfr=1d50d Jopf=1d541 " +
  "Jscr=1d4a5 Jsercy=408 Jukcy=404 KHcy=425 KJcy=40c Kappa=39a Kcedil=136 Kcy=41a Kfr=1d50e " +
  "Kopf=1d542 Kscr=1d4a6 LJcy=409 LT!3c Lacute=139 Lambda=39b Lang=27ea Laplacetrf=2112 Larr=219e " +
  "Lcaron=13d Lcedil=13b Lcy=41b LeftAngleBracket=27e8 LeftArrow=2190 LeftArrowBar=21e4 " +
  "LeftArrowRightArrow=21c6 LeftCeiling=2308 LeftDoubleBracket=27e6 LeftDownTeeVector=2961 " +
  "LeftDownVector=21c3 LeftDownVectorBar=2959 LeftFloor=230a LeftRightArrow=2194 " +
  "LeftRightVector=294e LeftTee=22a3 LeftTeeArrow=21a4 LeftTeeVector=295a LeftTriangle=22b2 " +
  "LeftTriangleBar=29cf LeftTriangleEqual=22b4 LeftUpDownVector=2951 LeftUpTeeVector=2960 " +
  "LeftUpVector=21bf LeftUpVectorBar=2958 LeftVector=21bc LeftVectorBar=2952 Leftarrow=21d0 " +
  "Leftrightarrow=21d4 LessEqualGreater=22da LessFullEqual=2266 LessGreater=2276 LessLess=2aa1 " +
  "LessSlantEqual=2a7d LessTilde=2272 Lfr=1d50f Ll=22d8 Lleftarrow=21da Lmidot=13f " +
  "LongLeftArrow=27f5 LongLeftRightArrow=27f7 LongRightArrow=27f6 Longleftarrow=27f8 " +
  "Longleftrightarrow=27fa Longrightarrow=27f9 Lopf=1d543 LowerLeftArrow=2199 LowerRightArrow=2198 " +
  "Lscr=2112 Lsh=21b0 Lstrok=141 Lt=226a Map=2905 Mcy=41c MediumSpace=205f Mellintrf=2133 Mfr=1d510 " +
  "MinusPlus=2213 Mopf=1d544 Mscr=2133 Mu=39c NJcy=40a Nacute=143 Ncaron=147 Ncedil=145 Ncy=41d " +
  "NegativeMediumSpace=200b NegativeThickSpace=200b NegativeThinSpace=200b " +
  "NegativeVeryThinSpace=200b NestedGreaterGreater=226b NestedLessLess=226a NewLine=a Nfr=1d511 " +
  "NoBreak=2060 NonBreakingSpace=a0 Nopf=2115 Not=2aec NotCongruent=2262 NotCupCap=226d " +
  "NotDoubleVerticalBar=2226 NotElement=2209 NotEqual=2260 NotEqualTilde=2242,338 NotExists=2204 " +
  "NotGreater=226f NotGreaterEqual=2271 NotGreaterFullEqual=2267,338 NotGreaterGreater=226b,338 " +
  "NotGreaterLess=2279 NotGreaterSlantEqual=2a7e,338 NotGreaterTilde=2275 NotHumpDownHump=224e,338 " +
  "NotHumpEqual=224f,338 NotLeftTriangle=22ea NotLeftTriangleBar=29cf,338 NotLeftTriangleEqual=22ec " +
  "NotLess=226e NotLessEqual=2270 NotLessGreater=2278 NotLessLess=226a,338 " +
  "NotLessSlantEqual=2a7d,338 NotLessTilde=2274 NotNestedGreaterGreater=2aa2,338 " +
  "NotNestedLessLess=2aa1,338 NotPrecedes=2280 NotPrecedesEqual=2aaf,338 NotPrecedesSlantEqual=22e0 " +
  "NotReverseElement=220c NotRightTriangle=22eb NotRightTriangleBar=29d0,338 " +
  "NotRightTriangleEqual=22ed NotSquareSubset=228f,338 NotSquareSubsetEqual=22e2 " +
  "NotSquareSuperset=2290,338 NotSquareSupersetEqual=22e3 NotSubset=2282,20d2 NotSubsetEqual=2288 " +
  "NotSucceeds=2281 NotSucceedsEqual=2ab0,338 NotSucceedsSlantEqual=22e1 NotSucceedsTilde=227f,338 " +
  "NotSuperset=2283,20d2 NotSupersetEqual=2289 NotTilde=2241 NotTildeEqual=2244 " +
  "NotTildeFullEqual=2247 NotTildeTilde=2249 NotVerticalBar=2224 Nscr=1d4a9 Ntilde!d1 Nu=39d " +
  "OElig=152 Oacute!d3 Ocirc!d4 Ocy=41e Odblac=150 Ofr=1d512 Ograve!d2 Omacr=14c Omega=3a9 " +
  "Omicron=39f Oopf=1d546 OpenCurlyDoubleQuote=201c OpenCurlyQuote=2018 Or=2a54 Oscr=1d4aa " +
  "Oslash!d8 Otilde!d5 Otimes=2a37 Ouml!d6 OverBar=203e OverBrace=23de OverBracket=23b4 " +
  "OverParenthesis=23dc PartialD=2202 Pcy=41f Pfr=1d513 Phi=3a6 Pi=3a0 PlusMinus=b1 " +
  "Poincareplane=210c Popf=2119 Pr=2abb Precedes=227a PrecedesEqual=2aaf PrecedesSlantEqual=227c " +
  "PrecedesTilde=227e Prime=2033 Product=220f Proportion=2237 Proportional=221d Pscr=1d4ab Psi=3a8 " +
  "QUOT!22 Qfr=1d514 Qopf=211a Qscr=1d4ac RBarr=2910 REG!ae Racute=154 Rang=27eb Rarr=21a0 " +
  "Rarrtl=2916 Rcaron=158 Rcedil=156 Rcy=420 Re=211c ReverseElement=220b ReverseEquilibrium=21cb " +
  "ReverseUpEquilibrium=296f Rfr=211c Rho=3a1 RightAngleBracket=27e9 RightArrow=2192 " +
  "RightArrowBar=21e5 RightArrowLeftArrow=21c4 RightCeiling=2309 RightDoubleBracket=27e7 " +
  "RightDownTeeVector=295d RightDownVector=21c2 RightDownVectorBar=2955 RightFloor=230b " +
  "RightTee=22a2 RightTeeArrow=21a6 RightTeeVector=295b RightTriangle=22b3 RightTriangleBar=29d0 " +
  "RightTriangleEqual=22b5 RightUpDownVector=294f RightUpTeeVector=295c RightUpVector=21be " +
  "RightUpVectorBar=2954 RightVector=21c0 RightVectorBar=2953 Rightarrow=21d2 Ropf=211d " +
  "RoundImplies=2970 Rrightarrow=21db Rscr=211b Rsh=21b1 RuleDelayed=29f4 SHCHcy=429 SHcy=428 " +
  "SOFTcy=42c Sacute=15a Sc=2abc Scaron=160 Scedil=15e Scirc=15c Scy=421 Sfr=1d516 " +
  "ShortDownArrow=2193 ShortLeftArrow=2190 ShortRightArrow=2192 ShortUpArrow=2191 Sigma=3a3 " +
  "SmallCircle=2218 Sopf=1d54a Sqrt=221a Square=25a1 SquareIntersection=2293 SquareSubset=228f " +
  "SquareSubsetEqual=2291 SquareSuperset=2290 SquareSupersetEqual=2292 SquareUnion=2294 Sscr=1d4ae " +
  "Star=22c6 Sub=22d0 Subset=22d0 SubsetEqual=2286 Succeeds=227b SucceedsEqual=2ab0 " +
  "SucceedsSlantEqual=227d SucceedsTilde=227f SuchThat=220b Sum=2211 Sup=22d1 Superset=2283 " +
  "SupersetEqual=2287 Supset=22d1 THORN!de TRADE=2122 TSHcy=40b TScy=426 Tab=9 Tau=3a4 Tcaron=164 " +
  "Tcedil=162 Tcy=422 Tfr=1d517 Therefore=2234 Theta=398 ThickSpace=205f,200a ThinSpace=2009 " +
  "Tilde=223c TildeEqual=2243 TildeFullEqual=2245 TildeTilde=2248 Topf=1d54b TripleDot=20db " +
  "Tscr=1d4af Tstrok=166 Uacute!da Uarr=219f Uarrocir=2949 Ubrcy=40e Ubreve=16c Ucirc!db Ucy=423 " +
  "Udblac=170 Ufr=1d518 Ugrave!d9 Umacr=16a UnderBar=5f UnderBrace=23df UnderBracket=23b5 " +
  "UnderParenthesis=23dd Union=22c3 UnionPlus=228e Uogon=172 Uopf=1d54c UpArrow=2191 " +
  "UpArrowBar=2912 UpArrowDownArrow=21c5 UpDownArrow=2195 UpEquilibrium=296e UpTee=22a5 " +
  "UpTeeArrow=21a5 Uparrow=21d1 Updownarrow=21d5 UpperLeftArrow=2196 UpperRightArrow=2197 Upsi=3d2 " +
  "Upsilon=3a5 Uring=16e Uscr=1d4b0 Utilde=168 Uuml!dc VDash=22ab Vbar=2aeb Vcy=412 Vdash=22a9 " +
  "Vdashl=2ae6 Vee=22c1 Verbar=2016 Vert=2016 VerticalBar=2223 VerticalLine=7c " +
  "VerticalSeparator=2758 VerticalTilde=2240 VeryThinSpace=200a Vfr=1d519 Vopf=1d54d Vscr=1d4b1 " +
  "Vvdash=22aa Wcirc=174 Wedge=22c0 Wfr=1d51a Wopf=1d54e Wscr=1d4b2 Xfr=1d51b Xi=39e Xopf=1d54f " +
  "Xscr=1d4b3 YAcy=42f YIcy=407 YUcy=42e Yacute!dd Ycirc=176 Ycy=42b Yfr=1d51c Yopf=1d550 " +
  "Yscr=1d4b4 Yuml=178 ZHcy=416 Zacute=179 Zcaron=17d Zcy=417 Zdot=17b ZeroWidthSpace=200b Zeta=396 " +
  "Zfr=2128 Zopf=2124 Zscr=1d4b5 aacute!e1 abreve=103 ac=223e acE=223e,333 acd=223f acirc!e2 " +
  "acute!b4 acy=430 aelig!e6 af=2061 afr=1d51e agrave!e0 alefsym=2135 aleph=2135 alpha=3b1 " +
  "amacr=101 amalg=2a3f amp!26 and=2227 andand=2a55 andd=2a5c andslope=2a58 andv=2a5a ang=2220 " +
  "ange=29a4 angle=2220 angmsd=2221 angmsdaa=29a8 angmsdab=29a9 angmsdac=29aa angmsdad=29ab " +
  "angmsdae=29ac angmsdaf=29ad angmsdag=29ae angmsdah=29af angrt=221f angrtvb=22be angrtvbd=299d " +
  "angsph=2222 angst=c5 angzarr=237c aogon=105 aopf=1d552 ap=2248 apE=2a70 apacir=2a6f ape=224a " +
  "apid=224b apos=27 approx=2248 approxeq=224a aring!e5 ascr=1d4b6 ast=2a asymp=2248 asympeq=224d " +
  "atilde!e3 auml!e4 awconint=2233 awint=2a11 bNot=2aed backcong=224c backepsilon=3f6 " +
  "backprime=2035 backsim=223d backsimeq=22cd barvee=22bd barwed=2305 barwedge=2305 bbrk=23b5 " +
  "bbrktbrk=23b6 bcong=224c bcy=431 bdquo=201e becaus=2235 because=2235 bemptyv=29b0 bepsi=3f6 " +
  "bernou=212c beta=3b2 beth=2136 between=226c bfr=1d51f bigcap=22c2 bigcirc=25ef bigcup=22c3 " +
  "bigodot=2a00 bigoplus=2a01 bigotimes=2a02 bigsqcup=2a06 bigstar=2605 bigtriangledown=25bd " +
  "bigtriangleup=25b3 biguplus=2a04 bigvee=22c1 bigwedge=22c0 bkarow=290d blacklozenge=29eb " +
  "blacksquare=25aa blacktriangle=25b4 blacktriangledown=25be blacktriangleleft=25c2 " +
  "blacktriangleright=25b8 blank=2423 blk12=2592 blk14=2591 blk34=2593 block=2588 bne=3d,20e5 " +
  "bnequiv=2261,20e5 bnot=2310 bopf=1d553 bot=22a5 bottom=22a5 bowtie=22c8 boxDL=2557 boxDR=2554 " +
  "boxDl=2556 boxDr=2553 boxH=2550 boxHD=2566 boxHU=2569 boxHd=2564 boxHu=2567 boxUL=255d " +
  "boxUR=255a boxUl=255c boxUr=2559 boxV=2551 boxVH=256c boxVL=2563 boxVR=2560 boxVh=256b " +
  "boxVl=2562 boxVr=255f boxbox=29c9 boxdL=2555 boxdR=2552 boxdl=2510 boxdr=250c boxh=2500 " +
  "boxhD=2565 boxhU=2568 boxhd=252c boxhu=2534 boxminus=229f boxplus=229e boxtimes=22a0 boxuL=255b " +
  "boxuR=2558 boxul=2518 boxur=2514 boxv=2502 boxvH=256a boxvL=2561 boxvR=255e boxvh=253c " +
  "boxvl=2524 boxvr=251c bprime=2035 breve=2d8 brvbar!a6 bscr=1d4b7 bsemi=204f bsim=223d bsime=22cd " +
  "bsol=5c bsolb=29c5 bsolhsub=27c8 bull=2022 bullet=2022 bump=224e bumpE=2aae bumpe=224f " +
  "bumpeq=224f cacute=107 cap=2229 capand=2a44 capbrcup=2a49 capcap=2a4b capcup=2a47 capdot=2a40 " +
  "caps=2229,fe00 caret=2041 caron=2c7 ccaps=2a4d ccaron=10d ccedil!e7 ccirc=109 ccups=2a4c " +
  "ccupssm=2a50 cdot=10b cedil!b8 cemptyv=29b2 cent!a2 centerdot=b7 cfr=1d520 chcy=447 check=2713 " +
  "checkmark=2713 chi=3c7 cir=25cb cirE=29c3 circ=2c6 circeq=2257 circlearrowleft=21ba " +
  "circlearrowright=21bb circledR=ae circledS=24c8 circledast=229b circledcirc=229a " +
  "circleddash=229d cire=2257 cirfnint=2a10 cirmid=2aef cirscir=29c2 clubs=2663 clubsuit=2663 " +
  "colon=3a colone=2254 coloneq=2254 comma=2c commat=40 comp=2201 compfn=2218 complement=2201 " +
  "complexes=2102 cong=2245 congdot=2a6d conint=222e copf=1d554 coprod=2210 copy!a9 copysr=2117 " +
  "crarr=21b5 cross=2717 cscr=1d4b8 csub=2acf csube=2ad1 csup=2ad0 csupe=2ad2 ctdot=22ef " +
  "cudarrl=2938 cudarrr=2935 cuepr=22de cuesc=22df cularr=21b6 cularrp=293d cup=222a cupbrcap=2a48 " +
  "cupcap=2a46 cupcup=2a4a cupdot=228d cupor=2a45 cups=222a,fe00 curarr=21b7 curarrm=293c " +
  "curlyeqprec=22de curlyeqsucc=22df curlyvee=22ce curlywedge=22cf curren!a4 curvearrowleft=21b6 " +
  "curvearrowright=21b7 cuvee=22ce cuwed=22cf cwconint=2232 cwint=2231 cylcty=232d dArr=21d3 " +
  "dHar=2965 dagger=2020 daleth=2138 darr=2193 dash=2010 dashv=22a3 dbkarow=290f dblac=2dd " +
  "dcaron=10f dcy=434 dd=2146 ddagger=2021 ddarr=21ca ddotseq=2a77 deg!b0 delta=3b4 demptyv=29b1 " +
  "dfisht=297f dfr=1d521 dharl=21c3 dharr=21c2 diam=22c4 diamond=22c4 diamondsuit=2666 diams=2666 " +
  "die=a8 digamma=3dd disin=22f2 div=f7 divide!f7 divideontimes=22c7 divonx=22c7 djcy=452 " +
  "dlcorn=231e dlcrop=230d dollar=24 dopf=1d555 dot=2d9 doteq=2250 doteqdot=2251 dotminus=2238 " +
  "dotplus=2214 dotsquare=22a1 doublebarwedge=2306 downarrow=2193 downdownarrows=21ca " +
  "downharpoonleft=21c3 downharpoonright=21c2 drbkarow=2910 drcorn=231f drcrop=230c dscr=1d4b9 " +
  "dscy=455 dsol=29f6 dstrok=111 dtdot=22f1 dtri=25bf dtrif=25be duarr=21f5 duhar=296f dwangle=29a6 " +
  "dzcy=45f dzigrarr=27ff eDDot=2a77 eDot=2251 eacute!e9 easter=2a6e ecaron=11b ecir=2256 ecirc!ea " +
  "ecolon=2255 ecy=44d edot=117 ee=2147 efDot=2252 efr=1d522 eg=2a9a egrave!e8 egs=2a96 egsdot=2a98 " +
  "el=2a99 elinters=23e7 ell=2113 els=2a95 elsdot=2a97 emacr=113 empty=2205 emptyset=2205 " +
  "emptyv=2205 emsp13=2004 emsp14=2005 emsp=2003 eng=14b ensp=2002 eogon=119 eopf=1d556 epar=22d5 " +
  "eparsl=29e3 eplus=2a71 epsi=3b5 epsilon=3b5 epsiv=3f5 eqcirc=2256 eqcolon=2255 eqsim=2242 " +
  "eqslantgtr=2a96 eqslantless=2a95 equals=3d equest=225f equiv=2261 equivDD=2a78 eqvparsl=29e5 " +
  "erDot=2253 erarr=2971 escr=212f esdot=2250 esim=2242 eta=3b7 eth!f0 euml!eb euro=20ac excl=21 " +
  "exist=2203 expectation=2130 exponentiale=2147 fallingdotseq=2252 fcy=444 female=2640 ffilig=fb03 " +
  "fflig=fb00 ffllig=fb04 ffr=1d523 filig=fb01 fjlig=66,6a flat=266d fllig=fb02 fltns=25b1 fnof=192 " +
  "fopf=1d557 forall=2200 fork=22d4 forkv=2ad9 fpartint=2a0d frac12!bd frac13=2153 frac14!bc " +
  "frac15=2155 frac16=2159 frac18=215b frac23=2154 frac25=2156 frac34!be frac35=2157 frac38=215c " +
  "frac45=2158 frac56=215a frac58=215d frac78=215e frasl=2044 frown=2322 fscr=1d4bb gE=2267 " +
  "gEl=2a8c gacute=1f5 gamma=3b3 gammad=3dd gap=2a86 gbreve=11f gcirc=11d gcy=433 gdot=121 ge=2265 " +
  "gel=22db geq=2265 geqq=2267 geqslant=2a7e ges=2a7e gescc=2aa9 gesdot=2a80 gesdoto=2a82 " +
  "gesdotol=2a84 gesl=22db,fe00 gesles=2a94 gfr=1d524 gg=226b ggg=22d9 gimel=2137 gjcy=453 gl=2277 " +
  "glE=2a92 gla=2aa5 glj=2aa4 gnE=2269 gnap=2a8a gnapprox=2a8a gne=2a88 gneq=2a88 gneqq=2269 " +
  "gnsim=22e7 gopf=1d558 grave=60 gscr=210a gsim=2273 gsime=2a8e gsiml=2a90 gt!3e gtcc=2aa7 " +
  "gtcir=2a7a gtdot=22d7 gtlPar=2995 gtquest=2a7c gtrapprox=2a86 gtrarr=2978 gtrdot=22d7 " +
  "gtreqless=22db gtreqqless=2a8c gtrless=2277 gtrsim=2273 gvertneqq=2269,fe00 gvnE=2269,fe00 " +
  "hArr=21d4 hairsp=200a half=bd hamilt=210b hardcy=44a harr=2194 harrcir=2948 harrw=21ad hbar=210f " +
  "hcirc=125 hearts=2665 heartsuit=2665 hellip=2026 hercon=22b9 hfr=1d525 hksearow=2925 " +
  "hkswarow=2926 hoarr=21ff homtht=223b hookleftarrow=21a9 hookrightarrow=21aa hopf=1d559 " +
  "horbar=2015 hscr=1d4bd hslash=210f hstrok=127 hybull=2043 hyphen=2010 iacute!ed ic=2063 icirc!ee " +
  "icy=438 iecy=435 iexcl!a1 iff=21d4 ifr=1d526 igrave!ec ii=2148 iiiint=2a0c iiint=222d " +
  "iinfin=29dc iiota=2129 ijlig=133 imacr=12b image=2111 imagline=2110 imagpart=2111 imath=131 " +
  "imof=22b7 imped=1b5 in=2208 incare=2105 infin=221e infintie=29dd inodot=131 int=222b intcal=22ba " +
  "integers=2124 intercal=22ba intlarhk=2a17 intprod=2a3c iocy=451 iogon=12f iopf=1d55a iota=3b9 " +
  "iprod=2a3c iquest!bf iscr=1d4be isin=2208 isinE=22f9 isindot=22f5 isins=22f4 isinsv=22f3 " +
  "isinv=2208 it=2062 itilde=129 iukcy=456 iuml!ef jcirc=135 jcy=439 jfr=1d527 jmath=237 jopf=1d55b " +
  "jscr=1d4bf jsercy=458 jukcy=454 kappa=3ba kappav=3f0 kcedil=137 kcy=43a kfr=1d528 kgreen=138 " +
  "khcy=445 kjcy=45c kopf=1d55c kscr=1d4c0 lAarr=21da lArr=21d0 lAtail=291b lBarr=290e lE=2266 " +
  "lEg=2a8b lHar=2962 lacute=13a laemptyv=29b4 lagran=2112 lambda=3bb lang=27e8 langd=2991 " +
  "langle=27e8 lap=2a85 laquo!ab larr=2190 larrb=21e4 larrbfs=291f larrfs=291d larrhk=21a9 " +
  "larrlp=21ab larrpl=2939 larrsim=2973 larrtl=21a2 lat=2aab latail=2919 late=2aad lates=2aad,fe00 " +
  "lbarr=290c lbbrk=2772 lbrace=7b lbrack=5b lbrke=298b lbrksld=298f lbrkslu=298d lcaron=13e " +
  "lcedil=13c lceil=2308 lcub=7b lcy=43b ldca=2936 ldquo=201c ldquor=201e ldrdhar=2967 " +
  "ldrushar=294b ldsh=21b2 le=2264 leftarrow=2190 leftarrowtail=21a2 leftharpoondown=21bd " +
  "leftharpoonup=21bc leftleftarrows=21c7 leftrightarrow=2194 leftrightarrows=21c6 " +
  "leftrightharpoons=21cb leftrightsquigarrow=21ad leftthreetimes=22cb leg=22da leq=2264 leqq=2266 " +
  "leqslant=2a7d les=2a7d lescc=2aa8 lesdot=2a7f lesdoto=2a81 lesdotor=2a83 lesg=22da,fe00 " +
  "lesges=2a93 lessapprox=2a85 lessdot=22d6 lesseqgtr=22da lesseqqgtr=2a8b lessgtr=2276 " +
  "lesssim=2272 lfisht=297c lfloor=230a lfr=1d529 lg=2276 lgE=2a91 lhard=21bd lharu=21bc " +
  "lharul=296a lhblk=2584 ljcy=459 ll=226a llarr=21c7 llcorner=231e llhard=296b lltri=25fa " +
  "lmidot=140 lmoust=23b0 lmoustache=23b0 lnE=2268 lnap=2a89 lnapprox=2a89 lne=2a87 lneq=2a87 " +
  "lneqq=2268 lnsim=22e6 loang=27ec loarr=21fd lobrk=27e6 longleftarrow=27f5 " +
  "longleftrightarrow=27f7 longmapsto=27fc longrightarrow=27f6 looparrowleft=21ab " +
  "looparrowright=21ac lopar=2985 lopf=1d55d loplus=2a2d lotimes=2a34 lowast=2217 lowbar=5f " +
  "loz=25ca lozenge=25ca lozf=29eb lpar=28 lparlt=2993 lrarr=21c6 lrcorner=231f lrhar=21cb " +
  "lrhard=296d lrm=200e lrtri=22bf lsaquo=2039 lscr=1d4c1 lsh=21b0 lsim=2272 lsime=2a8d lsimg=2a8f " +
  "lsqb=5b lsquo=2018 lsquor=201a lstrok=142 lt!3c ltcc=2aa6 ltcir=2a79 ltdot=22d6 lthree=22cb " +
  "ltimes=22c9 ltlarr=2976 ltquest=2a7b ltrPar=2996 ltri=25c3 ltrie=22b4 ltrif=25c2 lurdshar=294a " +
  "luruhar=2966 lvertneqq=2268,fe00 lvnE=2268,fe00 mDDot=223a macr!af male=2642 malt=2720 " +
  "maltese=2720 map=21a6 mapsto=21a6 mapstodown=21a7 mapstoleft=21a4 mapstoup=21a5 marker=25ae " +
  "mcomma=2a29 mcy=43c mdash=2014 measuredangle=2221 mfr=1d52a mho=2127 micro!b5 mid=2223 midast=2a " +
  "midcir=2af0 middot!b7 minus=2212 minusb=229f minusd=2238 minusdu=2a2a mlcp=2adb mldr=2026 " +
  "mnplus=2213 models=22a7 mopf=1d55e mp=2213 mscr=1d4c2 mstpos=223e mu=3bc multimap=22b8 " +
  "mumap=22b8 nGg=22d9,338 nGt=226b,20d2 nGtv=226b,338 nLeftarrow=21cd nLeftrightarrow=21ce " +
  "nLl=22d8,338 nLt=226a,20d2 nLtv=226a,338 nRightarrow=21cf nVDash=22af nVdash=22ae nabla=2207 " +
  "nacute=144 nang=2220,20d2 nap=2249 napE=2a70,338 napid=224b,338 napos=149 napprox=2249 " +
  "natur=266e natural=266e naturals=2115 nbsp!a0 nbump=224e,338 nbumpe=224f,338 ncap=2a43 " +
  "ncaron=148 ncedil=146 ncong=2247 ncongdot=2a6d,338 ncup=2a42 ncy=43d ndash=2013 ne=2260 " +
  "neArr=21d7 nearhk=2924 nearr=2197 nearrow=2197 nedot=2250,338 nequiv=2262 nesear=2928 " +
  "nesim=2242,338 nexist=2204 nexists=2204 nfr=1d52b ngE=2267,338 nge=2271 ngeq=2271 ngeqq=2267,338 " +
  "ngeqslant=2a7e,338 nges=2a7e,338 ngsim=2275 ngt=226f ngtr=226f nhArr=21ce nharr=21ae nhpar=2af2 " +
  "ni=220b nis=22fc nisd=22fa niv=220b njcy=45a nlArr=21cd nlE=2266,338 nlarr=219a nldr=2025 " +
  "nle=2270 nleftarrow=219a nleftrightarrow=21ae nleq=2270 nleqq=2266,338 nleqslant=2a7d,338 " +
  "nles=2a7d,338 nless=226e nlsim=2274 nlt=226e nltri=22ea nltrie=22ec nmid=2224 nopf=1d55f not!ac " +
  "notin=2209 notinE=22f9,338 notindot=22f5,338 notinva=2209 notinvb=22f7 notinvc=22f6 notni=220c " +
  "notniva=220c notnivb=22fe notnivc=22fd npar=2226 nparallel=2226 nparsl=2afd,20e5 npart=2202,338 " +
  "npolint=2a14 npr=2280 nprcue=22e0 npre=2aaf,338 nprec=2280 npreceq=2aaf,338 nrArr=21cf " +
  "nrarr=219b nrarrc=2933,338 nrarrw=219d,338 nrightarrow=219b nrtri=22eb nrtrie=22ed nsc=2281 " +
  "nsccue=22e1 nsce=2ab0,338 nscr=1d4c3 nshortmid=2224 nshortparallel=2226 nsim=2241 nsime=2244 " +
  "nsimeq=2244 nsmid=2224 nspar=2226 nsqsube=22e2 nsqsupe=22e3 nsub=2284 nsubE=2ac5,338 nsube=2288 " +
  "nsubset=2282,20d2 nsubseteq=2288 nsubseteqq=2ac5,338 nsucc=2281 nsucceq=2ab0,338 nsup=2285 " +
  "nsupE=2ac6,338 nsupe=2289 nsupset=2283,20d2 nsupseteq=2289 nsupseteqq=2ac6,338 ntgl=2279 " +
  "ntilde!f1 ntlg=2278 ntriangleleft=22ea ntrianglelefteq=22ec ntriangleright=22eb " +
  "ntrianglerighteq=22ed nu=3bd num=23 numero=2116 numsp=2007 nvDash=22ad nvHarr=2904 " +
  "nvap=224d,20d2 nvdash=22ac nvge=2265,20d2 nvgt=3e,20d2 nvinfin=29de nvlArr=2902 nvle=2264,20d2 " +
  "nvlt=3c,20d2 nvltrie=22b4,20d2 nvrArr=2903 nvrtrie=22b5,20d2 nvsim=223c,20d2 nwArr=21d6 " +
  "nwarhk=2923 nwarr=2196 nwarrow=2196 nwnear=2927 oS=24c8 oacute!f3 oast=229b ocir=229a ocirc!f4 " +
  "ocy=43e odash=229d odblac=151 odiv=2a38 odot=2299 odsold=29bc oelig=153 ofcir=29bf ofr=1d52c " +
  "ogon=2db ograve!f2 ogt=29c1 ohbar=29b5 ohm=3a9 oint=222e olarr=21ba olcir=29be olcross=29bb " +
  "oline=203e olt=29c0 omacr=14d omega=3c9 omicron=3bf omid=29b6 ominus=2296 oopf=1d560 opar=29b7 " +
  "operp=29b9 oplus=2295 or=2228 orarr=21bb ord=2a5d order=2134 orderof=2134 ordf!aa ordm!ba " +
  "origof=22b6 oror=2a56 orslope=2a57 orv=2a5b oscr=2134 oslash!f8 osol=2298 otilde!f5 otimes=2297 " +
  "otimesas=2a36 ouml!f6 ovbar=233d par=2225 para!b6 parallel=2225 parsim=2af3 parsl=2afd part=2202 " +
  "pcy=43f percnt=25 period=2e permil=2030 perp=22a5 pertenk=2031 pfr=1d52d phi=3c6 phiv=3d5 " +
  "phmmat=2133 phone=260e pi=3c0 pitchfork=22d4 piv=3d6 planck=210f planckh=210e plankv=210f " +
  "plus=2b plusacir=2a23 plusb=229e pluscir=2a22 plusdo=2214 plusdu=2a25 pluse=2a72 plusmn!b1 " +
  "plussim=2a26 plustwo=2a27 pm=b1 pointint=2a15 popf=1d561 pound!a3 pr=227a prE=2ab3 prap=2ab7 " +
  "prcue=227c pre=2aaf prec=227a precapprox=2ab7 preccurlyeq=227c preceq=2aaf precnapprox=2ab9 " +
  "precneqq=2ab5 precnsim=22e8 precsim=227e prime=2032 primes=2119 prnE=2ab5 prnap=2ab9 prnsim=22e8 " +
  "prod=220f profalar=232e profline=2312 profsurf=2313 prop=221d propto=221d prsim=227e prurel=22b0 " +
  "pscr=1d4c5 psi=3c8 puncsp=2008 qfr=1d52e qint=2a0c qopf=1d562 qprime=2057 qscr=1d4c6 " +
  "quaternions=210d quatint=2a16 quest=3f questeq=225f quot!22 rAarr=21db rArr=21d2 rAtail=291c " +
  "rBarr=290f rHar=2964 race=223d,331 racute=155 radic=221a raemptyv=29b3 rang=27e9 rangd=2992 " +
  "range=29a5 rangle=27e9 raquo!bb rarr=2192 rarrap=2975 rarrb=21e5 rarrbfs=2920 rarrc=2933 " +
  "rarrfs=291e rarrhk=21aa rarrlp=21ac rarrpl=2945 rarrsim=2974 rarrtl=21a3 rarrw=219d ratail=291a " +
  "ratio=2236 rationals=211a rbarr=290d rbbrk=2773 rbrace=7d rbrack=5d rbrke=298c rbrksld=298e " +
  "rbrkslu=2990 rcaron=159 rcedil=157 rceil=2309 rcub=7d rcy=440 rdca=2937 rdldhar=2969 rdquo=201d " +
  "rdquor=201d rdsh=21b3 real=211c realine=211b realpart=211c reals=211d rect=25ad reg!ae " +
  "rfisht=297d rfloor=230b rfr=1d52f rhard=21c1 rharu=21c0 rharul=296c rho=3c1 rhov=3f1 " +
  "rightarrow=2192 rightarrowtail=21a3 rightharpoondown=21c1 rightharpoonup=21c0 " +
  "rightleftarrows=21c4 rightleftharpoons=21cc rightrightarrows=21c9 rightsquigarrow=219d " +
  "rightthreetimes=22cc ring=2da risingdotseq=2253 rlarr=21c4 rlhar=21cc rlm=200f rmoust=23b1 " +
  "rmoustache=23b1 rnmid=2aee roang=27ed roarr=21fe robrk=27e7 ropar=2986 ropf=1d563 roplus=2a2e " +
  "rotimes=2a35 rpar=29 rpargt=2994 rppolint=2a12 rrarr=21c9 rsaquo=203a rscr=1d4c7 rsh=21b1 " +
  "rsqb=5d rsquo=2019 rsquor=2019 rthree=22cc rtimes=22ca rtri=25b9 rtrie=22b5 rtrif=25b8 " +
  "rtriltri=29ce ruluhar=2968 rx=211e sacute=15b sbquo=201a sc=227b scE=2ab4 scap=2ab8 scaron=161 " +
  "sccue=227d sce=2ab0 scedil=15f scirc=15d scnE=2ab6 scnap=2aba scnsim=22e9 scpolint=2a13 " +
  "scsim=227f scy=441 sdot=22c5 sdotb=22a1 sdote=2a66 seArr=21d8 searhk=2925 searr=2198 " +
  "searrow=2198 sect!a7 semi=3b seswar=2929 setminus=2216 setmn=2216 sext=2736 sfr=1d530 " +
  "sfrown=2322 sharp=266f shchcy=449 shcy=448 shortmid=2223 shortparallel=2225 shy!ad sigma=3c3 " +
  "sigmaf=3c2 sigmav=3c2 sim=223c simdot=2a6a sime=2243 simeq=2243 simg=2a9e simgE=2aa0 siml=2a9d " +
  "simlE=2a9f simne=2246 simplus=2a24 simrarr=2972 slarr=2190 smallsetminus=2216 smashp=2a33 " +
  "smeparsl=29e4 smid=2223 smile=2323 smt=2aaa smte=2aac smtes=2aac,fe00 softcy=44c sol=2f " +
  "solb=29c4 solbar=233f sopf=1d564 spades=2660 spadesuit=2660 spar=2225 sqcap=2293 " +
  "sqcaps=2293,fe00 sqcup=2294 sqcups=2294,fe00 sqsub=228f sqsube=2291 sqsubset=228f " +
  "sqsubseteq=2291 sqsup=2290 sqsupe=2292 sqsupset=2290 sqsupseteq=2292 squ=25a1 square=25a1 " +
  "squarf=25aa squf=25aa srarr=2192 sscr=1d4c8 ssetmn=2216 ssmile=2323 sstarf=22c6 star=2606 " +
  "starf=2605 straightepsilon=3f5 straightphi=3d5 strns=af sub=2282 subE=2ac5 subdot=2abd sube=2286 " +
  "subedot=2ac3 submult=2ac1 subnE=2acb subne=228a subplus=2abf subrarr=2979 subset=2282 " +
  "subseteq=2286 subseteqq=2ac5 subsetneq=228a subsetneqq=2acb subsim=2ac7 subsub=2ad5 subsup=2ad3 " +
  "succ=227b succapprox=2ab8 succcurlyeq=227d succeq=2ab0 succnapprox=2aba succneqq=2ab6 " +
  "succnsim=22e9 succsim=227f sum=2211 sung=266a sup1!b9 sup2!b2 sup3!b3 sup=2283 supE=2ac6 " +
  "supdot=2abe supdsub=2ad8 supe=2287 supedot=2ac4 suphsol=27c9 suphsub=2ad7 suplarr=297b " +
  "supmult=2ac2 supnE=2acc supne=228b supplus=2ac0 supset=2283 supseteq=2287 supseteqq=2ac6 " +
  "supsetneq=228b supsetneqq=2acc supsim=2ac8 supsub=2ad4 supsup=2ad6 swArr=21d9 swarhk=2926 " +
  "swarr=2199 swarrow=2199 swnwar=292a szlig!df target=2316 tau=3c4 tbrk=23b4 tcaron=165 tcedil=163 " +
  "tcy=442 tdot=20db telrec=2315 tfr=1d531 there4=2234 therefore=2234 theta=3b8 thetasym=3d1 " +
  "thetav=3d1 thickapprox=2248 thicksim=223c thinsp=2009 thkap=2248 thksim=223c thorn!fe tilde=2dc " +
  "times!d7 timesb=22a0 timesbar=2a31 timesd=2a30 tint=222d toea=2928 top=22a4 topbot=2336 " +
  "topcir=2af1 topf=1d565 topfork=2ada tosa=2929 tprime=2034 trade=2122 triangle=25b5 " +
  "triangledown=25bf triangleleft=25c3 trianglelefteq=22b4 triangleq=225c triangleright=25b9 " +
  "trianglerighteq=22b5 tridot=25ec trie=225c triminus=2a3a triplus=2a39 trisb=29cd tritime=2a3b " +
  "trpezium=23e2 tscr=1d4c9 tscy=446 tshcy=45b tstrok=167 twixt=226c twoheadleftarrow=219e " +
  "twoheadrightarrow=21a0 uArr=21d1 uHar=2963 uacute!fa uarr=2191 ubrcy=45e ubreve=16d ucirc!fb " +
  "ucy=443 udarr=21c5 udblac=171 udhar=296e ufisht=297e ufr=1d532 ugrave!f9 uharl=21bf uharr=21be " +
  "uhblk=2580 ulcorn=231c ulcorner=231c ulcrop=230f ultri=25f8 umacr=16b uml!a8 uogon=173 " +
  "uopf=1d566 uparrow=2191 updownarrow=2195 upharpoonleft=21bf upharpoonright=21be uplus=228e " +
  "upsi=3c5 upsih=3d2 upsilon=3c5 upuparrows=21c8 urcorn=231d urcorner=231d urcrop=230e uring=16f " +
  "urtri=25f9 uscr=1d4ca utdot=22f0 utilde=169 utri=25b5 utrif=25b4 uuarr=21c8 uuml!fc uwangle=29a7 " +
  "vArr=21d5 vBar=2ae8 vBarv=2ae9 vDash=22a8 vangrt=299c varepsilon=3f5 varkappa=3f0 " +
  "varnothing=2205 varphi=3d5 varpi=3d6 varpropto=221d varr=2195 varrho=3f1 varsigma=3c2 " +
  "varsubsetneq=228a,fe00 varsubsetneqq=2acb,fe00 varsupsetneq=228b,fe00 varsupsetneqq=2acc,fe00 " +
  "vartheta=3d1 vartriangleleft=22b2 vartriangleright=22b3 vcy=432 vdash=22a2 vee=2228 veebar=22bb " +
  "veeeq=225a vellip=22ee verbar=7c vert=7c vfr=1d533 vltri=22b2 vnsub=2282,20d2 vnsup=2283,20d2 " +
  "vopf=1d567 vprop=221d vrtri=22b3 vscr=1d4cb vsubnE=2acb,fe00 vsubne=228a,fe00 vsupnE=2acc,fe00 " +
  "vsupne=228b,fe00 vzigzag=299a wcirc=175 wedbar=2a5f wedge=2227 wedgeq=2259 weierp=2118 wfr=1d534 " +
  "wopf=1d568 wp=2118 wr=2240 wreath=2240 wscr=1d4cc xcap=22c2 xcirc=25ef xcup=22c3 xdtri=25bd " +
  "xfr=1d535 xhArr=27fa xharr=27f7 xi=3be xlArr=27f8 xlarr=27f5 xmap=27fc xnis=22fb xodot=2a00 " +
  "xopf=1d569 xoplus=2a01 xotime=2a02 xrArr=27f9 xrarr=27f6 xscr=1d4cd xsqcup=2a06 xuplus=2a04 " +
  "xutri=25b3 xvee=22c1 xwedge=22c0 yacute!fd yacy=44f ycirc=177 ycy=44b yen!a5 yfr=1d536 yicy=457 " +
  "yopf=1d56a yscr=1d4ce yucy=44e yuml!ff zacute=17a zcaron=17e zcy=437 zdot=17c zeetrf=2128 " +
  "zeta=3b6 zfr=1d537 zhcy=436 zigrarr=21dd zopf=1d56b zscr=1d4cf zwj=200d zwnj=200c";

let namedReferences: Map<string, string> | null = null;
function namedReference(key: string): string | undefined {
  if (namedReferences === null) {
    namedReferences = new Map();
    for (const entry of NAMED_REFERENCE_DATA.split(" ")) {
      const sep = entry.search(/[!=]/);
      const name = entry.slice(0, sep);
      const value = String.fromCodePoint(...entry.slice(sep + 1).split(",").map((h) => parseInt(h, 16)));
      namedReferences.set(name + ";", value);
      if (entry[sep] === "!") namedReferences.set(name, value);
    }
  }
  return namedReferences.get(key);
}

function decodeAttributeValue(value: string): string {
  if (!value.includes("&") && !value.includes("\u0000")) return value;
  const s = value.replace(/\u0000/g, "\uFFFD");
  const n = s.length;
  let out = "";
  let i = 0;
  for (;;) {
    const amp = s.indexOf("&", i);
    if (amp === -1) return out + s.slice(i);
    out += s.slice(i, amp);
    i = amp + 1;
    if (s[i] === "#") {
      let j = i + 1;
      const hex = s[j] === "x" || s[j] === "X";
      if (hex) j++;
      const digits = j;
      let code = 0;
      for (; j < n; j++) {
        const c = s[j]!;
        const d = c >= "0" && c <= "9" ? c.charCodeAt(0) - 48
          : hex && c >= "a" && c <= "f" ? c.charCodeAt(0) - 87
          : hex && c >= "A" && c <= "F" ? c.charCodeAt(0) - 55
          : -1;
        if (d === -1) break;
        code = Math.min(code * (hex ? 16 : 10) + d, 0x110000);
      }
      if (j === digits) { out += "&"; continue; }
      if (s[j] === ";") j++;
      if (code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) code = 0xfffd;
      else if (C1_REPLACEMENTS[code]) code = C1_REPLACEMENTS[code]!;
      out += String.fromCodePoint(code);
      i = j;
      continue;
    }
    // A name is at most 31 letters and digits, so the run is read no further than 32.
    let end = i;
    while (end < n && end - i < 32 && isAsciiAlphanumeric(s[end])) end++;
    let match: string | undefined, matchEnd = -1;
    if (end > i && s[end] === ";") {
      match = namedReference(s.slice(i, end) + ";");
      if (match !== undefined) matchEnd = end + 1;
    }
    for (let k = end; matchEnd === -1 && k > i; k--) {
      match = namedReference(s.slice(i, k));
      if (match !== undefined) matchEnd = k;
    }
    if (matchEnd === -1) { out += "&"; continue; }
    if (s[matchEnd - 1] !== ";" && (s[matchEnd] === "=" || isAsciiAlphanumeric(s[matchEnd]))) { out += "&"; continue; }
    out += match;
    i = matchEnd;
  }
}

// The head is where a real parser says it ends, not where the text "</head>" happens to
// appear. Erik's decision 2026-08-24: the two v2 checks describe what the page's HEAD
// points at, so a link element the parser moves into the body is not one of them. That is
// the strict reading, and it is what the HTML parsing spec's "in head" insertion mode
// does: whitespace, comments, doctype and the head-only elements keep the head open;
// the first text node, the first body-level element and </head>, </body>, </html> or
// </br> close it; any other end tag in the head is a parse error and is ignored.
var HEAD_ELEMENTS = ["base", "basefont", "bgsound", "link", "meta", "noframes", "script", "style", "template", "title", "noscript"];
// Once </head> has been seen the parser is in "after head", and that list is the one above
// WITHOUT noscript: a noscript there opens the body instead of staying in the head.
var AFTER_HEAD_ELEMENTS = ["base", "basefont", "bgsound", "link", "meta", "noframes", "script", "style", "template", "title"];
// Their content is not markup: script, style, title, noscript (a parser with scripting on
// reads it as raw text) and noframes are raw text or RCDATA, and template content is inert.
var HEAD_SKIPPED_CONTENT = ["script", "style", "title", "noscript", "noframes", "template"];

// True when the character ends a tag name: whitespace, "/", ">" or the end of the input.
function isTagBoundary(c: string | undefined): boolean {
  return c === undefined || c === ">" || c === "/" || c === " " || c === "\t" || c === "\n" || c === "\r" || c === "\f";
}

// The index just after "</name ... >", or -1 when that is not an end tag there, or -2 when it is
// one and the input ends before the tag does (a parser drops the rest of the document with it).
// A parser ignores the attributes of an end tag but still tokenizes them, so the end is found with
// tagEnd: a quoted ">" does not end the tag (LV-25, WL-18, round S3, Tek-546).
function endTagAt(lower: string, name: string, at: number): number {
  if (!lower.startsWith("</" + name, at) || !isTagBoundary(lower[at + name.length + 2])) return -1;
  const gt = tagEnd(lower, at);
  return gt === -1 ? -2 : gt + 1;
}

// The end of a raw text or RCDATA element: the first </name that is followed by optional
// whitespace, an optional "/" (a parser closes on </script/> too) and a ">". Returns the
// index after it, or -1 when the element never closes, which means the rest of the
// document is inside it.
function rawTextEnd(lower: string, name: string, from: number): number {
  for (let at = lower.indexOf("</" + name, from); at !== -1; at = lower.indexOf("</" + name, at + name.length + 2)) {
    const end = endTagAt(lower, name, at);
    if (end === -2) return -1;
    if (end !== -1) return end;
  }
  return -1;
}

// script is not plain raw text: <!-- puts the tokenizer in the escaped state, a nested
// <script there puts it in the double escaped state, and in THAT state </script only ends
// the escape, not the element. Without this the legacy shape
// <script><!-- ... <script>...</script> ... --></script> ended early and the rest of the
// script was read as markup, which is the wrong direction. 4 of 240 000 fuzz inputs.
//
// Round S3 (Tek-546): the scan stops at the next "-->" as well as at the next "<", because the
// comment close changes the state and text such as `<!-- -->` followed by a quoted "<script>"
// hid the real end of the element (LV-23, WL-17). Leaving the double escaped state needs a tag
// boundary after "</script": </scriptX> is script text and does not end it (LV-24). The next "-->"
// is searched once and kept until the cursor passes it, so the scan stays linear.
function scriptEnd(lower: string, from: number): number {
  let i = from, escaped = false, doubleEscaped = false, close = -2;
  while (i < lower.length) {
    if (!escaped && lower.startsWith("<!--", i)) {
      // "<!-->" and "<!--->" are over at once: the tokenizer reads the ">" that follows the two or three dashes as the end of
      // the escape start, so the script is not in the escaped state. Already escaped, "<!--" means nothing, and the "-->" that
      // overlaps it ends the escape through the search below.
      if (lower.startsWith("<!-->", i)) { i += 5; continue; }
      if (lower.startsWith("<!--->", i)) { i += 6; continue; }
      escaped = true; i += 4; continue;
    }
    if (escaped && lower.startsWith("-->", i)) { escaped = false; doubleEscaped = false; i += 3; continue; }
    if (escaped && !doubleEscaped && lower.startsWith("<script", i) && isTagBoundary(lower[i + 7])) { doubleEscaped = true; i += 7; continue; }
    if (lower.startsWith("</script", i) && isTagBoundary(lower[i + 8])) {
      if (doubleEscaped) { doubleEscaped = false; i += 8; continue; }
      const end = endTagAt(lower, "script", i);
      if (end === -2) return -1;
      if (end !== -1) return end;
    }
    let next = lower.indexOf("<", i + 1);
    if (next === -1) next = lower.length;
    if (escaped) {
      if (close !== -1 && close < i + 1) close = lower.indexOf("-->", i + 1);
      if (close !== -1 && close < next) next = close;
    }
    i = next;
  }
  return -1;
}

// The end of a nested template: templates count, so an inner </template> does not close
// an outer one. Returns the index after the closing tag, or -1 when it never closes. A comment
// or a raw text element inside the template is skipped whole before its markers are counted.
// Raw text and RCDATA elements whose content is text for the tokenizer, so a "<template" or a
// "</template" inside one is not a tag. script is read by scriptEnd, the others by rawTextEnd.
const TEMPLATE_RAW_TEXT = ["script", "style", "title", "noscript", "noframes", "textarea", "xmp", "iframe", "noembed"];
// One open element of foreign content (svg or math) and what its content is: html is true inside an
// HTML integration point, where the raw text rules of HTML apply again.
interface ForeignScope { n: string; ns: string; html: boolean }
// The HTML integration points of the HTML standard (parsing foreign content): svg foreignObject, desc
// and title, math mi, mo, mn, ms and mtext, and annotation-xml with an HTML encoding.
function htmlIntegration(ns: string, tag: string, lower: string, lt: number): boolean {
  if (ns === "svg") return tag === "foreignobject" || tag === "desc" || tag === "title";
  if (tag === "annotation-xml") {
    const a: Record<string, string> = {};
    readTag(lower, lt, a);
    return a.encoding === "text/html" || a.encoding === "application/xhtml+xml";
  }
  return tag === "mi" || tag === "mo" || tag === "mn" || tag === "ms" || tag === "mtext";
}
function templateEnd(lower: string, from: number): number {
  let depth = 1, i = from;
  const scopes: ForeignScope[] = [];
  const open = new Map<string, number>();
  // One forward scan: every "<" is looked at once and the cursor never moves back, so the cost
  // stays linear (restarting a search each round measured 15 686 ms on 1 MB of "</templateX").
  // Comments and raw text elements are stepped over whole, because the markers inside them are
  // text for a parser and counted before as if they were tags (Tek-560).
  for (;;) {
    const lt = lower.indexOf("<", i);
    if (lt === -1) return -1;
    if (lower.startsWith("<!--", lt)) {
      if (lower.startsWith("<!-->", lt)) { i = lt + 5; continue; }
      if (lower.startsWith("<!--->", lt)) { i = lt + 6; continue; }
      const cend = commentEnd(lower, lt + 4);
      if (cend === -1) return -1;
      i = cend;
      continue;
    }
    // Round S3 (Tek-546): every tag is read whole with the tokenizer's own states (tagEnd), so a "<"
    // or a ">" inside a quoted attribute value is part of the tag and not markup (LV-26, U-8,
    // WL-16), and the attributes of an end tag are read the same way (LV-25).
    // A template inside svg or math is an ordinary foreign element, not an HTML template: it opens no level of depth, and
    // its end tag closes it (through the scope stack below) and not the HTML template this scan is looking for.
    const foreign = scopes.length > 0 && !scopes[scopes.length - 1]!.html;
    if (lower.startsWith("</template", lt) && !(foreign && open.get("template"))) {
      const gt = tagEnd(lower, lt);
      if (gt === -1) return -1;
      // </templateX ...> is an end tag of another name: for the tokenizer it is one tag, and it
      // does not count.
      if (isTagBoundary(lower[lt + 10])) {
        depth--;
        if (depth === 0) return gt + 1;
      }
      i = gt + 1;
      continue;
    }
    if (lower.startsWith("<template", lt) && isTagBoundary(lower[lt + 9]) && !foreign) {
      const gt = tagEnd(lower, lt);
      if (gt === -1) return -1;
      depth++;
      i = gt + 1;
      continue;
    }
    const c = lower[lt + 1]!;
    const closing = c === "/";
    if (!(c >= "a" && c <= "z") && !(closing && lower[lt + 2]! >= "a" && lower[lt + 2]! <= "z")) {
      // "<!", "<?" and a "</" that no letter follows open a bogus comment, which the tokenizer ends
      // at the first ">", inside quotes or not. Any other "<" is text.
      if (startsTag(c)) {
        const bogus = lower.indexOf(">", lt + 2);
        if (bogus === -1) return -1;
        i = bogus + 1;
      } else {
        i = lt + 1;
      }
      continue;
    }
    const gt = tagEnd(lower, lt);
    if (gt === -1) return -1;
    const selfClosing = lastTagSelfClosing;
    const nameAt = lt + (closing ? 2 : 1);
    let nameEnd = nameAt;
    while (!isTagBoundary(lower[nameEnd])) nameEnd++;
    const tag = lower.slice(nameAt, nameEnd);
    const top = scopes[scopes.length - 1];
    // Foreign content (LV-27): inside <svg> and <math> a title, script or style element is not raw
    // text for the tokenizer, and a self-closing one opens nothing. Inside an HTML integration point
    // (foreignObject, desc, title, mi, mo, mn, ms, mtext, annotation-xml with an HTML encoding) the
    // HTML rules apply again, and a new <svg> or <math> there is foreign once more. Open elements are
    // kept on a stack and an end tag closes down to its match, found through a count, so the scan
    // stays linear. A start tag that breaks out of foreign content (a paragraph, say) is not modelled.
    if (closing) {
      if (open.get(tag)) {
        for (;;) {
          const s = scopes.pop()!;
          open.set(s.n, open.get(s.n)! - 1);
          if (s.n === tag) break;
        }
      }
    } else if (tag === "svg" || tag === "math" || (top && !top.html)) {
      if (!selfClosing) {
        const ns = tag === "svg" || tag === "math" ? tag : top!.ns;
        scopes.push({ n: tag, ns, html: tag !== "svg" && tag !== "math" && htmlIntegration(ns, tag, lower, lt) });
        open.set(tag, (open.get(tag) || 0) + 1);
      }
    } else {
      // Everything after <plaintext> is text, so the template never closes (LV-28).
      if (tag === "plaintext") return -1;
      if (TEMPLATE_RAW_TEXT.includes(tag)) {
        const rend = tag === "script" ? scriptEnd(lower, gt + 1) : rawTextEnd(lower, tag, gt + 1);
        if (rend === -1) return -1;
        i = rend;
        continue;
      }
    }
    i = gt + 1;
  }
}

// The index after the "-->" or "--!>" that ends a comment whose text starts at from, or -1 when
// the comment never ends. One forward pass over the "--" pairs. The earlier code searched for
// "--!>" separately from every comment, and on a page that never uses that ending, which is
// almost every page, each search ran to the end of the document: 100 KB of short comments
// measured 770 ms and each doubling took four times as long (found by a verifier, 2026-09-12).
function commentEnd(lower: string, from: number): number {
  for (let p = lower.indexOf("--", from); p !== -1; p = lower.indexOf("--", p + 1)) {
    if (lower[p + 2] === ">") return p + 3;
    if (lower[p + 2] === "!" && lower[p + 3] === ">") return p + 4;
  }
  return -1;
}

// One left to right scan by index that returns the head, with comments and the content of
// the raw text and template elements already removed. Why a scan and not a regex: a
// character class that reads a tag's attributes is quadratic on input the TARGET site
// controls (CodeQL js/polynomial-redos, alerts #4 and #5, 2026-08-24), and bounding the
// class trades that speed bug for a worse correctness bug, because an open tag longer than
// the bound stops being recognised and the element's own text is then read as markup. A
// scan has no bound and no backtracking, and it visits every character once.
//
// The shapes, all measured against a real HTML parser (parse5) rather than reasoned about.
// An unterminated <!-- comments out the rest of the document. <!--> and <!---> are EMPTY
// comments, not unterminated ones, and --!> ends a comment as well. A "<" that no letter,
// "!", "/" or "?" follows is text. A ">" inside a quoted attribute value does not end a
// tag. </script/> closes a raw text element as well as </script> does.
function headOfDocument(html: unknown): string {
  // A parser tokenizes an input stream whose CRLF and CR have already become LF, so a value read
  // from the head carries LF where the page wrote CR (measured against parse5, 2026-09-12).
  const text = String(html || "").replace(/\r\n?/g, "\n");
  const lower = asciiLower(text);
  const out: string[] = [];
  let i = 0, afterHead = false, headSeen = false;
  for (;;) {
    const lt = lower.indexOf("<", i);
    const gap = lt === -1 ? text.slice(i) : text.slice(i, lt);
    if (!isHtmlWhitespace(gap)) break;
    // LV-29 (round S3, Tek-546): white space is kept only inside the head. The cap on what is read
    // counts the head, and 65 536 spaces before the head or after </head> are not in it.
    if (!afterHead && (headSeen || out.length > 0)) out.push(gap);
    if (lt === -1) break;
    if (lower.startsWith("<!--", lt)) {
      if (lower.startsWith("<!-->", lt)) { i = lt + 5; continue; }
      if (lower.startsWith("<!--->", lt)) { i = lt + 6; continue; }
      const end = commentEnd(lower, lt + 4);
      if (end === -1) break;
      i = end;
      continue;
    }
    if (!startsTag(lower[lt + 1])) break;
    // "<!", "<?" and a "</" that no letter follows open a bogus comment or a doctype, and the
    // tokenizer ends each of them at the first ">", inside quotes or not.
    if (lower[lt + 1] === "!" || lower[lt + 1] === "?" || (lower[lt + 1] === "/" && !(lower[lt + 2]! >= "a" && lower[lt + 2]! <= "z"))) {
      const bogusEnd = lower.indexOf(">", lt + 2);
      if (bogusEnd === -1) break;
      i = bogusEnd + 1;
      continue;
    }
    const gt = tagEnd(text, lt);
    if (gt === -1) break;
    const head14 = lower.slice(lt, Math.min(lt + 14, gt + 1));
    if (lower[lt + 1] === "/") {
      // The name has to END where a tag name ends: </bodyx> is an unknown end tag, which the
      // head ignores, and not </body>.
      const endTag = (/^<\/([a-z]+)(?=[\t\n\f\r />]|$)/.exec(head14) || [])[1];
      // </body>, </html> and </br> start the body. </head> does NOT end the search: after
      // it a parser still puts base, link, meta, script, style, title and template into the
      // HEAD element until real body content starts, and every other end tag in the head is
      // a parse error that is ignored. Measured against parse5: without this, 2 660 of
      // 200 000 fuzz inputs lost a relation the head really carries.
      if (endTag === "body" || endTag === "html" || endTag === "br") break;
      if (endTag === "head") afterHead = true;
      i = gt + 1;
      continue;
    }
    const name = (/^<([a-z]+)(?=[\t\n\f\r />]|$)/.exec(head14) || [])[1];
    if (!name) break;
    if (name === "html" || name === "head") { if (name === "head") headSeen = true; i = gt + 1; continue; }
    if (!(afterHead ? AFTER_HEAD_ELEMENTS : HEAD_ELEMENTS).includes(name)) break;   // <body> and the first body level element
    if (HEAD_SKIPPED_CONTENT.includes(name)) {
      const end = name === "template" ? templateEnd(lower, gt + 1)
        : name === "script" ? scriptEnd(lower, gt + 1)
        : rawTextEnd(lower, name, gt + 1);
      if (end === -1) break;
      i = end;
      continue;
    }
    out.push(text.slice(lt, gt + 1));
    i = gt + 1;
  }
  return out.join("");
}

// Tags are found by index and not by /<link\b[^>]*>/g, on purpose. That regex is
// quadratic on input the TARGET site controls: every "<link" with no ">" after it makes
// the character class scan to the end of the document, and "<link" repeated 16 000 times
// measured 196 ms where this loop measures under 1 ms. CodeQL reports the same shape as
// js/polynomial-redos (alerts #4 and #5 on the package repo, 2026-08-24). This scan
// visits every character once: from each "<" it reads to the next ">" and then continues
// after it, which is what the regex meant to say.
function* htmlTags(text: string): Generator<string, void, undefined> {
  const lower = asciiLower(text);
  let i = 0;
  for (;;) {
    const open = lower.indexOf("<", i);
    if (open === -1) return;
    if (!startsTag(lower[open + 1])) { i = open + 1; continue; }
    const close = tagEnd(text, open);
    if (close === -1) return;
    yield text.slice(open, close + 1);
    i = close + 1;
  }
}

function tagAttributes(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  readTag(tag, 0, out);
  return out;
}

// RFC 8288 section 3: a Link header is a comma separated list, each value an angle
// bracketed URI reference followed by semicolon separated parameters, and a parameter
// value may be a quoted string that contains commas, semicolons and backslash escapes.
// Reading rel and type with one regex over the whole value read the CONTENT of
// title="note; rel=alternate; type=text/markdown" as parameters of the link.
function parseLinkHeader(header: unknown): LinkHeaderValue[] {
  const s = String(header || "");
  const space = " \t";
  const n = s.length;
  const out: LinkHeaderValue[] = [];
  let i = 0;
  while (i < n) {
    while (i < n && (s[i] === "," || space.includes(s[i]!))) i++;
    if (i >= n) break;
    if (s[i] !== "<") { i = nextLinkValue(s, i); continue; }
    const gt = s.indexOf(">", i + 1);
    if (gt === -1) break;
    // Only HTTP white space is trimmed: String.trim() also takes U+00A0, and the header is a ByteString, so it ate the last
    // byte A0 of a UTF-8 character (F10 of the Antigravity run, 2026-12-05).
    const href = trimChars(s.slice(i + 1, gt), " \t");
    i = gt + 1;
    const params: Record<string, string> = {};
    while (i < n) {
      while (i < n && space.includes(s[i]!)) i++;
      if (i >= n) break;
      if (s[i] === ",") { i++; break; }
      if (s[i] !== ";") { i = nextLinkValue(s, i); break; }
      i++;
      while (i < n && space.includes(s[i]!)) i++;
      const nameStart = i;
      while (i < n && s[i] !== "=" && s[i] !== ";" && s[i] !== "," && !space.includes(s[i]!)) i++;
      const name = asciiLower(s.slice(nameStart, i));
      while (i < n && space.includes(s[i]!)) i++;
      let value = "";
      if (s[i] === "=") {
        i++;
        while (i < n && space.includes(s[i]!)) i++;
        if (s[i] === '"') {
          i++;
          let buf = "";
          while (i < n && s[i] !== '"') {
            if (s[i] === "\\" && i + 1 < n) { buf += s[i + 1]; i += 2; continue; }
            buf += s[i];
            i++;
          }
          if (i < n) i++;
          value = buf;
        } else {
          const valueStart = i;
          while (i < n && s[i] !== ";" && s[i] !== "," && !space.includes(s[i]!)) i++;
          value = s.slice(valueStart, i);
        }
      }
      if (name && !(name in params)) params[name] = value;
    }
    out.push({ href: href, params: params });
  }
  return out;
}

// Move to the start of the next comma separated value without stopping inside a quoted
// string, so a comma in title="a, b" does not split one value into two.
function nextLinkValue(s: string, from: number): number {
  let quote = "";
  for (let j = from; j < s.length; j++) {
    const c = s[j];
    if (quote) {
      if (c === "\\") { j++; continue; }
      if (c === quote) quote = "";
      continue;
    }
    if (c === '"') { quote = c; continue; }
    if (c === ",") return j + 1;
  }
  return s.length;
}

// v2 of the llms.txt proposal (August 2026) left the file format alone and added one
// thing: a page should say where its markdown version and its llms.txt are, using
// rel="alternate" type="text/markdown" and rel="describedby", as HTML link elements or
// as a Link response header. That is a property of the site, not of the file, so these
// two carry their own status, "info". They are never a warn and never a fail, the
// summary line is unchanged, and --strict keeps exiting on warnings only.
// RFC 8288 section 3.2: the anchor parameter names the resource a Link value is about, and without
// one it is the page that sent the header. A value anchored to another resource describes that
// resource, so it says nothing about the home page (LV-30, round S3, Tek-546, Erik's decision). An
// absent or empty anchor leaves the value in use, and so does one that resolves to exactly the home
// page address. Without a home address to compare with, an anchored value is not used.
const MAX_ANCHORED_LINKS = 100;
function describesOtherResource(anchor: string | undefined, homeUrls: readonly string[]): boolean {
  if (anchor === undefined || anchor === "") return false;
  if (homeUrls.length === 0) return true;
  let resolved: string;
  try { resolved = new URL(anchor, homeUrls[0]).href; } catch { return true; }
  return !homeUrls.some((h) => { try { return new URL(h).href === resolved; } catch { return false; } });
}
// A relation target that points nowhere names no file: it is empty, holds only white space or characters a reader does not
// see (a no-break space from "&nbsp;"), or is a bare fragment, which stays on the page that carries it (K16 of the
// Antigravity review, 2026-12-01). Such a target is no relation. It applies to both relations read here, describedby
// and the alternate markdown link, in the link element and in the Link header. Mirrors worker.ts pointsNowhere().
function pointsNowhere(href: string): boolean {
  const t = trimEnds(href, isUrlEdge);
  return t === "" || t[0] === "#";
}
// The link elements of a home page are read only when it is served as HTML, as a browser makes none of a text/plain, a
// Markdown or a JSON response. The last media type of the header that parses counts, as in the Fetch standard. With no
// usable type a browser sniffs the body, and SNIFFED_HTML holds the openings that the MIME Sniffing standard reads as HTML.
const SNIFFED_HTML = ["!doctype html", "html", "head", "script", "iframe", "h1", "div", "font", "table", "a", "style", "title", "b", "body", "br", "p", "!--"];
function htmlBody(contentType: string, text: string): string {
  let essence = "";
  for (const value of contentType.split(",")) {
    const type = trimEnds(value.split(";")[0]!, isHttpSpace);
    if (/^[^\s\/]+\/[^\s\/]+$/.test(type) && type !== "*/*") essence = asciiLower(type);
  }
  const html = essence === "" ? SNIFFED_HTML.includes(asciiLower(/^[\t\n\f\r ]*<(!doctype html|[^ >]*)[ >]/i.exec(text)?.[1] ?? "")) : essence === "text/html" || essence === "application/xhtml+xml";
  return html ? text : "";
}
export function findLinkRelations(html: string, linkHeader: string, readCut: boolean = false, homeUrls: readonly string[] = []): LinkRelations {
  const found: LinkRelations = { describedby: null, markdown: null };
  // Only the head, and only what a parser would put there: a commented-out link element,
  // one inside a script or a template, and one the parser moves into the body are all not
  // what these two checks are about, and counting them would report a relation the site
  // does not serve. See headOfDocument above for the rules shape by shape.
  // The scan reads only the first 65,536 UTF-16 code units of what headOfDocument returns.
  // The cap applies after the head is collected, so it bounds this tag scan and not the head
  // parse, and a relation declared past it is not found here. The Link response header is
  // read separately below.
  const whole = headOfDocument(html);
  const head = whole.slice(0, 65536);
  for (const tag of htmlTags(head)) {
    // The name has to END at "link": a real parser reads "<link<link" as ONE tag whose
    // NAME is "link<link", not as a link element, so \b would count a relation the site
    // does not publish. Measured against parse5, 2026-08-24.
    if (!/^<link(?=[\t\n\f\r />])/i.test(tag)) continue;
    // Attributes come from ONE quote aware scan, not from three independent regex matches
    // over the whole tag. Those three could not tell an attribute from the quoted CONTENT
    // of another attribute, so data-note=" rel='alternate' type='text/markdown'
    // href='/fake.md'" reported a relation the page does not publish. The earlier
    // data-rel fix, 2026-08-29, moved the START of the name and does not reach this.
    // Measured and fixed 2026-09-09.
    const attrs = tagAttributes(tag);
    const rel = trimChars(asciiLower(attrs.rel || ""), HTML_WHITESPACE).split(/[\t\n\f\r ]+/);
    const type = trimChars(asciiLower(attrs.type || ""), HTTP_WHITESPACE);
    const href = trimChars(attrs.href || "", HTML_WHITESPACE);
    // text/markdown, not anything that starts with it, and a relation without a target is
    // not a relation: both passed until 2026-08-29.
    const isMarkdown = trimChars(type.split(";")[0]!, HTTP_WHITESPACE) === "text/markdown";
    if (!found.describedby && href && !pointsNowhere(href) && rel.includes("describedby")) found.describedby = href;
    if (!found.markdown && href && !pointsNowhere(href) && rel.includes("alternate") && isMarkdown) found.markdown = href;
  }
  // Every anchor is resolved against the home page address, and the site chooses the length of both that address and the
  // header. So an anchor is resolved only for a value that would be used, and only for the first MAX_ANCHORED_LINKS of those.
  let anchored = 0;
  for (const link of parseLinkHeader(linkHeader)) {
    // The header value is a ByteString, one code unit per byte, so a target that begins with an invisible character written
    // as UTF-8 bytes would pass the invisible-character trim of maskLocation and pointsNowhere undecoded (K3a of the
    // Antigravity run, 2026-12-02). It is read as UTF-8 text first, as a Location value is. Mirrors worker.ts.
    const href = headerText(link.href);
    const rel = trimChars(asciiLower(link.params.rel || ""), HTTP_WHITESPACE).split(/[\t\n\r ]+/);
    const type = trimChars(asciiLower(link.params.type || ""), HTTP_WHITESPACE);
    const isMarkdownHeader = trimChars(type.split(";")[0]!, HTTP_WHITESPACE) === "text/markdown";
    if (!href || pointsNowhere(href)) continue;
    const describes = !found.describedby && rel.includes("describedby");
    const markdown = !found.markdown && rel.includes("alternate") && isMarkdownHeader;
    if (!describes && !markdown) continue;
    if (link.params.anchor && ++anchored > MAX_ANCHORED_LINKS) continue;
    if (describesOtherResource(link.params.anchor, homeUrls)) continue;
    if (describes) found.describedby = href;
    if (markdown) found.markdown = href;
  }
  // A head longer than the cap was read in part, so a relation missing from that part is
  // reported as missing from the part read, not from the page (Tek-496).
  if (whole.length > 65536) found.headCut = true;
  // The home page itself is read up to the 256 KiB limit, and headOfDocument drops comments and
  // scripts before the head is measured, so a page cut inside one of those reaches this point with
  // a short head. Such a result reports what was read as well (Tek-745).
  if (readCut) found.readCut = true;
  return found;
}

// A caller that passes null without a reason gets a neutral one instead of an undefined detail (Tek-668,
// NULL-1, mirrored from worker.ts); validateHost always passes its own.
// readCap is the read limit in bytes the home page was read with, so the text about a cut page names the limit that was
// used: "256 KiB" for the default and the number of bytes for a limit a library caller set (n5, K2 reading 2026-11-22).
export function validateV2Discovery(found: LinkRelations | null, unreadReason: string = "the home page was not read, so this was not measured", readCap: number = 262144): LlmsCheck[] {
  const checks: LlmsCheck[] = [];
  const add = (id: string, status: CheckStatus, label: string, detail: string) => checks.push({ id, status, label, detail });
  if (!found) {
    add("v2-describedby", "info", "Home page points to its llms.txt (v2)", unreadReason);
    add("v2-markdown-alternate", "info", "Home page points to a markdown version (v2)", unreadReason);
    return checks;
  }
  // A target is shown through maskLocation, as a redirect target is, so a user name, a password,
  // a query value or a fragment in a published link stays out of the report; until 2026-09-27 it
  // was only cut (Tek-496). A relative target stays relative.
  const readLimit = readCap === 262144 ? "256 KiB" : readCap + " bytes";
  const where = found.headCut ? "in the first 65,536 UTF-16 code units of the head, the part that was read, or in the Link header" : found.readCut ? "in the first " + readLimit + " of the home page, the part that was read, or in the Link header" : "in the head or the Link header";
  add("v2-describedby", found.describedby ? "pass" : "info", "Home page points to its llms.txt (v2)",
    found.describedby ? 'rel="describedby" to ' + shownTarget(found.describedby) : 'no rel="describedby" ' + where + '. Version 2 of the format recommends it so an agent finds the file without guessing');
  add("v2-markdown-alternate", found.markdown ? "pass" : "info", "Home page points to a markdown version (v2)",
    found.markdown ? 'rel="alternate" type="text/markdown" to ' + shownTarget(found.markdown) : 'no rel="alternate" type="text/markdown" ' + where + '. Version 2 of the format recommends it so an agent finds the markdown form without guessing');
  return checks;
}

export function summarizeChecks(checks: LlmsCheck[]): ChecksSummary {
  if (checks.some((c) => c.status === "fail")) return "not valid";
  if (checks.some((c) => c.status === "warn")) return "valid with warnings";
  return "valid";
}

export async function validateHost(input: unknown, opts: ValidateHostOptions = {}): Promise<ValidationResult> {
  // The default above covers undefined only. A null from an untyped caller reached requestLimits(null) inside the try block
  // below and threw a TypeError there, so both discovery rows said the home page could not be read (0.10.5).
  opts = opts ?? {};
  const host = normalizeHostInput(input);
  if (!host || !isValidPublicHost(host)) {
    // The input is repeated only when it cannot carry a secret. An entry with an @, a ? or a #
    // can hold a user name, a password or a query value, and until 0.3.8 the message copied
    // its first 120 characters into stderr and the --json error (Tek-496). Such an entry is
    // named by the host the parser reads from it, or not at all, as the hosted form does.
    const raw = String(input ?? "");
    // The text of the error leaves without control, bidirectional or invisible characters, as the text quoted from a file
    // does (K20 of the Antigravity review, 2026-12-01).
    const shown = /[@?#]/.test(raw) ? typedHostEcho(raw) : cut(cleanSiteText(raw), 120);
    throw new Error(shown ? "not a public domain name: " + shown : "not a public domain name");
  }
  // opts comes from the caller, and path and accept exist for this function's own
  // second read. Forwarding them to the first read would let a caller point the
  // "llms.txt" result at any path on the host, so both are pinned here.
  const fetched = await fetchLlmsTxt(host, { ...opts, path: "/llms.txt", accept: undefined });
  let discovery: LlmsCheck[];
  try {
    const home = await fetchLlmsTxt(host, { ...opts, path: "/", accept: "text/html, */*;q=0.1" });
    discovery = home.redirect
      ? validateV2Discovery(null, homeRedirectNote(home))
      : home.status !== 200
        ? validateV2Discovery(null, "the home page returned HTTP " + home.status + ", so this was not measured")
        : validateV2Discovery(findLinkRelations(htmlBody(home.contentType, home.text), home.linkHeader, home.truncated, [home.finalUrl, "https://" + host + "/"]), undefined, requestLimits(opts).cap);
  } catch {
    discovery = validateV2Discovery(null, "the home page could not be read, so this was not measured");
  }
  const checks = validateLlmsTxt(fetched).concat(discovery);
  // A path in the typed address is not used, and the result says so first (mirrored from worker.ts
  // v3.176.0). Information moves no summary and no exit code.
  const unusedPath = enteredPath(input);
  // The typed path goes on its own field with the same 120 character cut it always had (VREG,
  // round 3 Tek-542, mirrored from worker.ts decision 19, Tek-526), instead of being built into
  // the sentence, so a JSON caller reads the raw value from one field instead of parsing it
  // back out of a message meant for people.
  if (unusedPath) checks.unshift({ id: "input-path", status: "info", label: "Path in the address you entered", value: cut(unusedPath, 120), detail: "This path is not used, because the validator always reads /llms.txt at the root of the host." });
  // Text quoted from the fetched file leaves without bidirectional controls (mirrored from
  // worker.ts), without C0 and C1 controls and without the invisible
  // formatting characters of stripInvisible: a site's own H1 or summary could otherwise read in
  // another order here than in the file itself, or carry text no reader sees. Up to 0.7.4 the
  // line and paragraph separators, the marks, the zero-width characters and the tag characters stayed.
  const stripped = checks.map((c) => (typeof c.detail === "string" ? { ...c, detail: stripInvisible(stripControls(stripBidi(c.detail))) } : c));
  return { target: "https://" + host + "/llms.txt", summary: summarizeChecks(stripped), checks: stripped };
}
