# turva-llms-txt-validator changelog

## 0.10.24 (2027-01-02)
Maintenance release. Ordinary files get the same result as in 0.10.23. Some purposely built files get a different result.

- The link count now reads code spans, autolinks and inline HTML from left to right, whichever starts first, and all three take precedence over link brackets, as in CommonMark. A bracket inside a tag, a comment or an autolink no longer opens a link target, and a backtick inside one no longer opens a code span when the links are counted. The count can go down or up in such a file. The no-HTML check uses the link targets found in the count, so its result can change too.
- The command line tool breaks `##vso[` and `##[` in what it prints, because CI runners read them as commands. Text output shows `# #` and JSON output writes the second `#` as `\u0023`. The parsed JSON values are the same as before.
- docs/output-masking.md says that the H1 title and the summary are quoted as written, so an address in them is not masked.

## 0.10.23 (2027-01-01)
Documentation release. Every check works as in 0.10.22.

- The README is much shorter. It covers installing, the options, the exit codes and the checks.
- The full text moved to docs/reference.md in the repository. That covers the JSON output, the library options, the fetch limits and how to verify a release. The file is not part of the npm package, so the README links to it on GitHub.
- Links that opened a section of the old README may now open the top of the page.

## 0.10.22 (2026-12-31)
Memory fix. A site could make the validator use far more memory than its file needs. Update if you check sites that you do not control. Every check gives the same result as in 0.10.21.

- The validator now copies a response into one growing buffer while it arrives. Before, it kept every piece of the response as a separate object until the end. For a 256 KiB file that a server sent one byte at a time, that was about 55 MB of memory at the end of the read. It is now less than 1 MB.
- The read limit and the text that is read are the same as before.
- Five new tests cover responses cut into pieces, empty responses and the memory that the reader holds.
- The hosted validator on turva.dev has had the same change since site version 3.319.2.
- The README now says that `userAgent` and `accept` take `undefined` and `null`. The file docs/parsing.md names more numeric character references that are read as U+FFFD, and says that any Unicode number, not only a digit, is enough for an attribute name. All of this describes what 0.10.21 already did.
- The verify command in the README names 0.10.22.

## 0.10.21 (2026-12-30)
Maintenance release. Every check gives the same status as in 0.10.20.

- The detail of the `links` check says what the relative links of a file resolve against. A link with an empty name, or one that is neither relative nor a valid http or https URL, such as a mailto link, used to hide that note. The detail now carries it in those files too.
- The README and the documents under `docs/` give the length limits in UTF-16 code units.
- The verify command in the README names 0.10.21.

## 0.10.20 (2026-12-28)
Maintenance release. Every check gives the same result as in 0.10.19.

- The validator still reads a home page served without a content type as HTML only when it opens like HTML. It now compares the opening with a list. Before, a single regular expression made the whole check. Code scanning mistook that expression for an HTML filter.
- The test for a missing content type covers 14 more openings.
- The verify command in the README names 0.10.20.

## 0.10.19 (2026-12-28)
Security release. A purposely built file or header could make the validator run out of memory or take seconds of CPU time. Update if you check sites that you do not control. Ordinary files get the same result as in 0.10.18.

- A 256 KiB file with a long paragraph and many HTML blocks could end the Node.js process with an out-of-memory error, which a caller cannot catch. The validator now keeps less of such a file in memory and does not read the same paragraph again after each block.
- A link target or a `Base URL:` value whose host is longer than 1,024 characters no longer counts as an absolute URL, so the `links` check can warn where it passed. A DNS name has at most 253 characters.
- At most 100 anchors in the `Link` header of a home page are compared with the page address. Only values that would be used count toward the 100.
- In a purposely built file, a link reference definition that goes on after an HTML block can now be read as text. The `no-html` check can then warn where it passed.
- The test run has five more tests, and the timeout test no longer measures time.
- The hosted validator on turva.dev has the same changes from site version 3.319.4.
- The verify command in the README names 0.10.19.

## 0.10.18 (2026-12-27)
Nine findings of an outside audit fixed in the fetching, the masking and the Markdown reader. For some files a check gives a different status than 0.10.17 gave, in both directions. The package's test run has ten more tests.

- The `sections` check takes list items from the block reader, not from a line scanner of its own. A section no longer counts as having a file list when its only link is in no list item of its own and follows a `- - -` or `* * *` line, comes after an item has ended or stands under an empty marker inside a paragraph. The same goes for a link on a `2.` line directly under a paragraph line outside any list. The check warns when no section has a file list.
- A backtick in the destination or title of an inline link or image opens no code span. The `links` and `no-html` checks can now warn where they passed, and pass where they warned.
- A list marker, quote marker or fence on a line inside a raw HTML block no longer reaches past the block. The `no-html` status can change either way for a file with such a block.
- The discovery checks `v2-describedby` and `v2-markdown-alternate` read `link` elements from an HTML home page only. A home page served as `text/plain` or another non-HTML type now reads `info` unless its `Link` header has the relation.
- Only one byte-order mark is removed from a fetched file. A file that starts with two now fails `h1-title`.
- A refused `Location` with an invisible character between its slashes showed the password in the detail, the `location` field and the CLI output. It is masked now.
- A typed target with no scheme, a backslash before its first slash and an `@` only after that slash showed the password in the `target` of an error report. It reads `//***` now.
- docs/parsing.md and docs/output-masking.md list the further forms that are known to be read or masked differently.
- The hosted validator on turva.dev takes the same changes in its next site release, apart from the typed target, which it does not repeat.
- The verify command in the README names 0.10.18.

## 0.10.17 (2026-12-25)
The details of two checks read as two sentences each. No check, status, summary or exit code differs from 0.10.16.

- The checks `v2-describedby` and `v2-markdown-alternate` give an explanation when the home page lacks the link they look for. The explanation joined two sentences with a semicolon and called the format v2. The second sentence now starts with `Version 2 of the format recommends it`.
- One sentence of SECURITY.md is split the same way.
- The hosted validator on turva.dev carries the same two texts from site version 3.316.10.
- The verify command in the README names 0.10.17.

## 0.10.16 (2026-12-20)
Two more masking gaps closed. No check, status, summary or exit code differs from 0.10.15 for any accepted input, and the package's test run has six more tests. Only what a report shows, and what a direct call to `maskLocation` returns, changes.

- A combining mark, an enclosing mark or a lone surrogate at the start of an address that the checked site supplies, as in a `Location` header, the target of a `Link` header or the `href` of a `link` element, kept `//user:pass@example.com/x` behind it from being read as an address, so the report showed the user information. The start of such an address is now cleaned of these characters, and of the spaces and invisible characters of the edge set before the mask. The address is shown as it is without them. A spacing combining mark such as U+0903 at the start is still part of the path, as it is between two slashes. The start of the `target` of an error report, which is the operator's own argument, is not changed.
- `maskLocation` with three arguments removed a gap between two slashes from its first argument but not from the written form in its third. The written form is now cleaned the same way, so a direct call hides what a report hides. The call with two arguments is unchanged.
- A new test file covers both cases for a redirect that is followed, a redirect that is refused, a `Link` header, a `link` element, the typed target and the call with three arguments.
- The README and docs/parsing.md name two inline readings as known limits, and docs/parsing.md says that both differ from CommonMark. A numeric character reference to a noncharacter, or to a C0 or C1 control character other than a tab, a line feed, a form feed or a carriage return, is read as U+FFFD, so `[x](&#1;javascript:alert(1))` is read as a relative link and does not warn. Code spans are read before raw inline HTML and autolinks, while CommonMark gives the three the same precedence. The parser itself is unchanged.
- The verify command in the README names 0.10.16.

## 0.10.15 (2026-12-16)
Masking gaps closed for combining marks and for addresses typed with the scheme left out. No check, status, summary or exit code differs from 0.10.14 for any accepted input, and the package's test run has ten more tests. Only what a report shows changes.

- A non-spacing combining mark, an enclosing mark or a lone surrogate between two slashes, as in `/` U+0301 `/user:pass@example.com/x`, is now read as a gap like a space or an invisible character, so the user information is masked. A spacing combining mark such as U+0903 is not a gap, and neither is a mark that follows a letter inside the text between two slashes.
- `maskLocation`, which the package exports, now removes a gap between two slashes from its own input. Up to 0.10.14 only the report did that before it called the function, so a direct call showed what the report hid.
- The `target` of an error report is cleaned as an address, with the same gap rule, before it is masked.
- The `value` of the `input-path` check is also read from the address as it was typed, without the `https://` that the validator adds in front of it. When the typed address has no scheme that the validator accepts, starts with a word, a colon and a slash or a backslash, and holds a second colon before its last `@`, the value is `/***`. So `turva.dev:/user:pass@other.example/x` and `https:/user:pass@host.example/x` give `/***`, where 0.10.14 gave the path. An ordinary typed address gives the value it gave in 0.10.14. Among them are `turva.dev/user:pass@other.example/x`, `turva.dev/käyttö/@erik`, `turva.dev/a b/@erik`, `turva.dev:443/x@y` and `user:pass@turva.dev/x`, so a port after the host name or user information in front of it does not change the value. A typed address that holds a gap between two slashes before its `@`, and one such as `my_app://user:pass@host.example/p` whose user information 0.10.14 showed in the value, now give `/***` too.
- The documentation of output masking names the schemes shown in front of `//***`: http, https, ftp, ftps, sftp, ws, wss, file and mailto when a slash or a backslash follows their colon, or any scheme followed by two slashes. It also names the rule for characters between slashes and says that spacing combining marks stay. A combining mark at the start of the `target` of an error report is not removed, and the documentation now says so.
- A new test runs every code point from U+0000 to U+10FFFF between two slashes and at the start of an address through the masking functions. It requires that none of the 8216 characters of the gap class that the test itself defines shows the user information between two slashes. For every other code point it only checks that the functions run. At the start of a typed target a combining mark, an enclosing mark or a lone surrogate is still not trimmed, because the value is the operator's own argument.
- The hosted validator on turva.dev carries the same masking changes from site version 3.305.0.
- The verify command in the README names 0.10.15.

## 0.10.14 (2026-12-15)
Three more masking and display gaps closed. No check, status, summary or exit code differs from 0.10.13 for any accepted input, and the package's test run has eight more tests. Two displays change: the error text of an unknown option, and the scheme an ambiguous redirect target is shown with.

- The braille blank U+2800 was listed as an invisible edge character but not removed from an address from the checked site, so `/` U+2800 `/user:pass@example.com/x` in a Location or a Link header showed the user information. U+2800 is now removed with the other invisible characters. In an address, any run of invisible or white-space characters between two slashes is also removed before the mask, including U+200A, U+FFFD, U+00A0 and the rest of the edge characters. The text of the report outside addresses is untouched.
- An ambiguous redirect target such as `user_x:/pw@host` or `CANARY:\pw@host` showed its first word as if it were a scheme. The scheme is now shown only for http, https, ftp, ftps, sftp, ws, wss, file and mailto, or when two slashes follow it. So `my_app://user:pw?x@host` still shows `my_app://***`, and `https:/user:pw@host` still shows `https://***`. Any other word before a colon and one slash or a backslash shows `//***`.
- The CLI named the start of an unknown option that held `:`, `_` or `?` before an `@`, such as `-sk-CANARY` for `-sk-CANARY:pw@example.com`. An unknown option that holds any character other than a letter, a digit or a dash, or that is longer than 40 characters, is now reported as `unknown option (the argument is not shown)`. A plain typo such as `--jsn` is still named. An option followed by a colon or an equals sign, such as `--json=x`, is no longer named either.
- The hosted validator on turva.dev, which the README names as the canonical implementation, carries the same masking changes from site version 3.304.0.
- The verify command in the README names 0.10.14.

## 0.10.13 (2026-12-15)
One masking gap closed in the followed-redirect path. No check, status, summary or exit code differs from 0.10.12 for any other input, and the package's test run has two more tests.

- A followed redirect whose Location holds an invisible character between its two slashes, such as `/` U+200B `/user:pass@example.com/x` (U+200E or U+034F alike), was masked from the raw text, so the report showed the user information. The Location now goes through the same cleanup as every other address from the checked site before it is masked, so the final address is shown as its scheme, its host and `/***`. A schemeless path with a slash before its first `@` stays a path, as before.
- The hosted validator on turva.dev, which the README names as the canonical implementation, carries the same change.
- The verify command in the README names 0.10.13.

## 0.10.12 (2026-12-15)
Two detail texts changed. No status, summary or exit code differs from 0.10.11, and the package's test run has two more tests.

- The `size` check writes `1 byte` for a one-byte file, where it wrote `1 bytes`.
- The `links` check writes `1 that is not a valid http or https URL` when one link has a scheme and is not a valid http or https URL, where it wrote `1 that are not valid http or https URLs`. Two or more keep the plural.
- The hosted validator on turva.dev, which the README names as the canonical implementation, made the same two changes first, in site 3.300.0.
- The verify command in the README names 0.10.12.
- The `@types/node` development dependency range in package.json is `^22.20.8`, raised from `^22.20.5` on main after 0.10.11. A development dependency is not installed with the package.

## 0.10.11 (2026-12-13)
Documentation and one test file. No check result, status, summary or exit code changed from 0.10.10. The package's test run has two more tests.

- The README and docs/parsing.md now say that a task box under an H2 gets neither list-line warning: `[ ]`, `[x]` or `[X]`, then a space, a tab or the end of the line. Since 0.5.0 the code has skipped such a line, after a list marker and after an en dash, an em dash or a bullet alike, and the two documents named no exception.
- SECURITY.md said "Nothing is stored." after the sentence on the command and the hosted validator. It now says that neither stores the fetched documents or the result, and that the hosted validator's request log, which holds the address you enter, is described on its page. SECURITY.md is not in the npm package.

## 0.10.10 (2026-12-13)
Documentation and one test file. No check result, status, summary or exit code changed from 0.10.9. The package's test run has two more tests.

- The README and docs/parsing.md now say that the `##` line under an empty list marker or a numbered item whose number is not 1, after an indented code block, is a section when it is indented up to three columns. At four columns it is not. The sentence said only that a `##` line under either is a section.
- `test/outside-read-2026-12-13.test.ts` reads that README sentence and runs the package on a `##` line indented three columns and four columns. It also sets `cap: 1000` and pins that the size notice is the fixed text "over 256 KiB, read truncated" whatever `cap` is, as the README limits section says. The notice behaviour itself is unchanged.
- The verify command in the README names 0.10.10.

## 0.10.9 (2026-12-13)
Documentation only. No check result, status, summary or exit code changed from 0.10.8.

- The limits section of the README now says that off-site redirects, embedded credentials and unsupported ports are refused. It said rejected, which could be read as a rejected promise, while a refused redirect is returned with the summary `not valid`.
- The verify command in the README names 0.10.9.

## 0.10.8 (2026-12-13)
Documentation only. No check result, status, summary or exit code changed from 0.10.7.

- The JSON section of the README names the four `status` values: `pass`, `warn`, `fail` and `info`.
- The README says which failures reject and which return a result. `validateHost` rejects on invalid input or when the request fails at the network level or times out. An HTTP error status, too many redirects or a refused redirect is returned with the summary `not valid`. The exit code table and the JSON section name a network or timeout error where they said fetch error.
- The verify command in the README names 0.10.8.

## 0.10.7 (2026-12-13)
Documentation, comments and two tests. No check result, status, summary or exit code changed from 0.10.6. The package's test run has two more tests.

What changes in the documentation:

- docs/parsing.md and the README name two exceptions to "a heading inside a list item is not a section", where they named one: after an indented code block, an empty list marker and a numbered item whose number is not 1 both open no list item, so a `##` line under either is a section. Both readings are kept from 0.9.11 and the code already treated them the same way.
- The README and docs/output-masking.md say that the `input-path` check is added only for a path other than `/` or `/llms.txt`. They said that a path given with the domain adds it, which is not so for those two paths.

What changes in comments and tests:

- The comment in `src/index.ts` for the indent measurement says that the number of measurements no longer grows with the depth of nested list items, and that each matched `>` of a block quote still adds one.
- The comment above the shared body of `test/sol-s3b.test.ts` names the growth helper in both places: `test/growth.ts` in the package test and `test-support/growth.ts` in the hosted test.
- `test/docs-2026-12-13.test.ts` reads the README and docs sentences about `input-path` and the two list exceptions and compares each with what the code does.

## 0.10.6 (2026-12-12)
Documentation, test names and one hint string, from an outside read of 2026-12-12 checked against the source. No check result, status, summary or exit code changed from 0.10.5. The package's test run is unchanged in count.

What changes in an output text:

- The `fail` detail of check 3, when the first non-empty line is not an H1, now ends "(# Site name, or paragraph text underlined with =)". It said "one line of text underlined with =", which read as a limit, although a heading underlined over several lines passes. Only this one hint changes. The status, the summary and every other detail are the same, and the hosted validator carries the same wording.

What changes in the documentation:

- docs/parsing.md and the README name the one exception to "a heading inside a list item is not a section": an empty list marker after an indented code block opens no list item, so a `##` line under it is a section. That reading is kept from 0.9.11 and a test already pins it. The README no longer states the general rule without it.
- The README names www.turva.dev in the first sentence of the hosted-version paragraph, next to turva.dev, as the second sentence already described it.

What changes in test names and comments only:

- The test about a raw HTML block opener now says "a lazy continuation line of a block quote" where it said "a paragraph line". Under a top-level paragraph line an opener of types 1 to 6 does hide the lines after it, as docs/parsing.md says, and the test inputs never used that case.
- The control test in the raw HTML heading file now says that an H1 outside a block warns and an H3 passes, which is what its two assertions check.
- The comment in `src/index.ts` for the indent measurement says that "once" means once for the container loop, not once per line. The line is measured again after each matched quote marker, once after the loop and in a few later branches. What the 0.10.3 change removed is the growth with the nesting depth, and the entry of 0.10.3 below is left as written.
- The comment in `test/growth.ts` says that the four second limit is soft: it is read only after a whole round and once nine rounds are done.

## 0.10.5 (2026-12-11)
Two wrong messages and one dead helper. Findings of the outside reads of 2026-12-08, checked against the source.

What changes in a detail text only:

- When the home page answers with a redirect, the two discovery rows named only one reason for every refused target: "the home page redirects away from this host". That is true for a redirect to another host and wrong for the two other refusals. A `Location` that does not parse now says "the home page redirect has a Location that is not a valid address, so this was not measured". A redirect to an `http://` address, to a port, with user information or to a non-public host, on this host or another, now says "the home page redirects to an address the validator does not follow (not https, a port, user information or a non-public host), so this was not measured". A redirect to another host over https keeps the old text. Status `info` and the summary are unchanged. Other redirect reasons and the earlier S54 texts of 0.9.11 are unchanged.

What changes in a result:

- `validateHost(host, null)` now reads the home page as `validateHost(host)` does. A `null` options argument skipped the default, `requestLimits(null)` threw a TypeError inside the block that reads the home page, and the two discovery rows said "the home page could not be read" although it had been read. This only touches callers outside the types, since `null` is not a `ValidateHostOptions`.

No other check result, output format or exit code changed from 0.10.4. The package's test run is 561 tests. Three of them are new, and they failed before the change.

Code only: the unused helper `balancedDestination` is removed. Nothing called it, and the hosted validator no longer has it. A comment in `test/growth.ts` named the hosted tests as carrying the growth check inline, and they import it from `test-support/growth.ts`.

## 0.10.4 (2026-12-10)
Two error messages repeated part of a command-line argument that can hold a password. An outside security audit of 0.10.3 found both.

- A target that starts with a single backslash and holds an `@`, such as `\user:secret@example.com`, was repeated whole in the `target` field of an error report. It is now shown as `/***`, like a target that starts with a single slash.
- An unknown option whose name runs straight into an `@`, as in `-sk-token@example.com`, was named in the error. The error now reads `unknown option (the argument is not shown)`.

No check result or exit code changed from 0.10.3. Only the text of these two errors changed. A differential run over the inputs of the package's 558 tests, 6 752 calls, found no difference in any check. Among 400 000 random targets, every change turned a shown value into `/***`.

## 0.10.3 (2026-12-10)
The CommonMark block reader took time proportional to the square of the nesting depth. A line under many nested list items made it re-measure the same indent for every open container. A 256 KB file of deeply nested items took seconds. On the old code a reader pass took about 7 s at 64 000 nested items, and the validator can run the reader twice.

The reader now measures the indent once per line and subtracts the columns each list item takes.

No check result, output format or exit code changed from 0.10.2. A differential run of the old and new reader over the package source and the test-file strings, plus 300 000 random nested inputs, covered 602 646 documents counting both modes and found no difference.

## 0.10.2 (2026-12-10)
This release corrects the documentation after an outside documentation read. No check result, output format or exit code changed from 0.10.1.

- The README lists the `id` of every check, says that `input-path` comes first, and says which stream an error goes to in text mode and with `--json`.
- The README says again that a link in a four-space indented code block counts, and it no longer says that docs/parsing.md lists every case where the validator differs from CommonMark.
- docs/parsing.md names the prefix that makes a body an HTML page, the two forms the sections check reads as list items where CommonMark does not, the exact limit of the no-HTML check for a tag still open at the end of the file, and that a reference label has no 999-character limit.
- The README and docs/parsing.md give the indented code that check 8 skips. The README also gives the tab that check 6 reads after a dash or a bullet, the position of the `Base URL:` line, which limit the discovery text names, and that the home page is still read after an HTML response.
- Check 6 is described more exactly: only the first `Base URL:` line is read, a link entry in an indented code block is read too, and a target needs `http://` or `https://`, in any letter case, and a host.
- Other sentences are reworded to match the code: the masking of addresses in the README, the host check that `fetchLlmsTxt` runs before it reads the options, a backslash at the end of a label line, the warning for a file whose only lists sit in quotes, which is about the whole file and not one section, and the first sentence of the discovery limits.
- docs/output-masking.md gives the 40-character limit on a named unknown option, the single display of a repeated query key and the 120-character cut of an address that a host check message repeats.
- The README says where the npm version page shows the attestation's commit, as SECURITY.md already did.
- Code comments in `src/index.ts` and `bin/cli.ts` now match what the code does.

## 0.10.1 (2026-12-09)
The README is shorter: the exact masking and character-cleaning rules moved word for word to `docs/output-masking.md`, and the full check table and the Markdown reading rules moved to `docs/parsing.md`. It keeps a summary of each and links to both. No code changed, and the checks, the output and the exit codes are the same as in 0.10.0.

## 0.10.0 (2026-12-09)
This release reads links, headings and raw HTML blocks with one CommonMark 0.31.2 block reader. Results change in both directions. Some files gain links or a heading, and some gain a warning they did not have before. Where commonmark.js 0.31.2 and micromark 4.0.3 read a form differently, the validator keeps the reading of 0.9.11. The hosted validator on turva.dev has carried the same logic since site 3.288.0.

What can change a result:

- The links check counts an inline or definition title in parentheses, a title with a quote escaped by a backslash and a title that runs over several lines of one paragraph. A title that crosses a blank line is still no title.
- A full reference whose label spans lines resolves, and so does a definition whose label spans lines or whose destination stands on the next line. As in CommonMark, a label of more than 999 characters is no label.
- Block quotes and list items are read as containers, so a fence, a block boundary or a definition inside one is read as it is at the top level.
- The H1 and H2 checks read headings from the block reader. Paragraph text of several lines underlined with `=` or `-` is a heading, and so is text that starts with `#` without a space, such as `#Project` over `===`. A second H1 in that form now gets the out-of-place warning, and a file whose only title is such a heading now passes the H1 check. A heading inside a block quote or a list item is not counted.
- The no-HTML check reads inline HTML as CommonMark does. An HTML comment inside a paragraph counts only when it closes in that paragraph, so `text <!-- note` no longer warns, and an email autolink is not a tag.
- A raw HTML block of types 1 to 6 interrupts a paragraph and closes a list item whose content column is past the opener's indent, as CommonMark section 4.6 reads it. A heading or a link inside such a block is no longer counted, and a late summary under such a block keeps its line number. A fence opener inside an HTML block opens no fence. The no-HTML check now warns on a line that opens a block of type 1 or 6 without its closing `>`, such as `<div`, `</div` or `<pre`, when a blank line and more content come after it.

The new tests are in `test/ag-commonmark.test.ts`, 42 cases. Eight older expectations moved with the readings above, in `test/tek496.test.ts`, `test/tek562.test.ts`, `test/antigravity-2026-12-02.test.ts`, `test/hardening.test.ts` and `test/sl-2026-12-08.test.ts`.

## 0.9.11 (2026-12-08)
This release changes the warnings in two narrow shapes, one warning fewer and one more, and rewords two detail texts. Only the second shape can change a result. The hosted validator on turva.dev carries the same changes from site 3.287.2.

What can change a result:

- The links check ends the section under an H2 at an H1 underlined with `=`, as it already did at an H1 written with `#`. A list line that looks like a link entry but is not a Markdown link, such as `- [Name](https://example.com/b.md: notes)`, no longer warns when it stands after a second H1 underlined with `=`. The result stays "valid with warnings", because the sections check still warns about the second H1.
- The sections check no longer reads a list marker line inside a raw HTML block as a list item, and the block ends any list item that is open above it. A file whose only "file list" in a section was a marker line inside a raw HTML block followed by a paragraph of two or three columns of indent that holds a link, such as `<?x`, `- note`, `?>`, a blank line and `  [x](https://example.com/a)`, now gets the warning "no file list" in that section. Such a file read "valid" and now reads "valid with warnings". A block that the HTML check already flags, such as one opened with `<div>`, kept the file at "valid with warnings" before, and the file now carries one warning more.

What changes in a detail text only:

- When the home page answers with a redirect that has no `Location` header, the two discovery rows say "the home page answered with a redirect that has no Location header, so this was not measured". When it redirects more than four times inside the same host, they say "the home page redirects more than four times, so this was not measured". Both said "the home page redirects away from this host" before. Status `info` and the summary are unchanged. Every other redirect, to another host included, keeps the old text.
- The discovery rows say "in the first 65,536 UTF-16 code units of the head" where they said "characters". The limit counts UTF-16 code units, as the README already said, so a head of 33,000 emoji is over it. The limit itself is unchanged.

Text and comments only:

- A limit that stays on purpose: a raw HTML block that stands directly under a paragraph line is not read as a block, so a heading-like line inside it still ends the search for a late summary, and the warning then carries no line number. The same block after a blank line has kept the number since 0.9.10. The comment above the block reader says so.
- A comment said that the HTML attribute reader also reads the `Link` response header. The header goes through `headerText` and its character references stay as sent.
- The comment at the top of the command line tool says that the two discovery checks carry status "pass" or "info".
- The README limits the sentence about options that are rejected to options the called function reads, because `validateHost` ignores `path` and `accept`. It says that the shorthand `//***` for an ambiguous address needs a `/` before the `?` or `#`, so `my_app://user:pw?x@host.example/p` is shown as `my_app://***`, and names the UTF-16 code units. SECURITY.md says that 8 seconds and 256 KiB are the defaults.
- Tests: `test/sl-2026-12-08.test.ts`, twelve cases. Two older tests that locked the word "characters" now lock "UTF-16 code units".

## 0.9.10 (2026-12-08)
This release keeps the line number in one warning and corrects the reason the README and a code comment give for the largest read limit. No check changes its result.

- The summary check warns about a blockquote that comes after other text before the first H2, and names its line. A line that looked like a heading inside a raw HTML block, such as `## Docs` between `<div>` and `</div>`, ended that search, so the warning lost its line number. Lines of raw HTML blocks are now skipped in that search, as the sections check has skipped them since 0.8.6. The hosted validator on turva.dev made the same change.
- The README and the comment above the read limit said the 2 MiB maximum of `cap` exists because the HTML check reads the whole body with one pattern. That check reads tags in linear time since 0.9.5. The change was made for 0.9.4, which never reached npm. Both now say why the limit was set and that it stays as a bound on memory and time. The limit itself is unchanged.

## 0.9.9 (2026-12-07)
This release fixes a TypeScript type that refused what the README promises, and changes the wording of one check detail. No check changes its result.

What changes:

- The TypeScript types accept `null` for `userAgent` and `accept`, as they already did for `timeoutMs`, `cap` and `path`. The README and the code have always read `null` as the default, but until 0.9.8 a TypeScript caller got error TS2322 when it passed `null` for these two options.
- The detail text of the summary check, when a file has no blockquote summary, now reads "recommended by the format (> short summary), not required". It said "one-line summary" before. The hosted validator at turva.dev carries the same wording.
- Three comments in the source that described the code wrongly are corrected: how a redirect address is read before it is followed, where a title may stand in a link reference definition, and that a shortcut reference after a failed inline link still resolves. No behavior changes.
- Tests: a type test in `test/null-header-options-2026-12-07.test.ts`, compiled by the type check and the build.

## 0.9.8 (2026-12-06)
This release cleans every address from the checked site before it is masked, and it closes three masking gaps. Four checks also read invisible characters, slashes in tags, angle brackets and line breaks inside a scheme differently, so a file that passed in 0.9.7 can warn now. The hosted validator at turva.dev gets the same changes in site version 3.284.0. The `--json` target masking is package only.

What changes:

- A check's detail shows an address from the checked site, such as a redirect target, the target in a `Link` header or the address the file came from. That address now loses its control characters, format characters, default-ignorable characters, line and paragraph separators, Unicode noncharacters and U+FFFC before it is masked and cut to 120 characters. Until 0.9.7 such a character could hide the start of `//user:password@host` from the masking or change which part of the address the cut kept.
- The edge characters removed from both ends of an address now include the Unicode noncharacters and U+FFFC, the object replacement character.
- An address that starts with `//`, or with a prefix before `://` that a URL parser refuses as a scheme, is shown as `//***` when a `?` or `#` comes before its last `@`. In 0.9.7 `//user:pw/pass?x@host.example/p` was shown as `//user:pw/pass?***`, and `my_app://user:pw/pass?x@host.example/p` as `my_app://user:pw/pass?***`, so the password stayed in view.
- With `--json`, a target typed as a path is shown as `/***` when it holds an `@` before masking as well as after it. In 0.9.7 `/user:secret?q=1@example.com` was shown as `/user:secret?***`.
- The target of a refused redirect, to another host or to an unsafe address, is masked against the address of the request. Before, a protocol-relative `Location` such as `//evil.example/x@trusted.example` with an edge character after it was masked as plain text and shown as `//***@trusted.example`, which named the wrong host.
- The error for a domain that is not public cleans the typed text before it cuts it to 120 characters, and removes the noncharacters and U+FFFC too.
- `findLinkRelations` trims only spaces and tabs around the target in a `Link` header. `String.trim()` also removed U+00A0, and the header arrives as bytes read as Latin-1, so the trim removed the last byte of a UTF-8 character that ends in the byte A0.
- Behavior change: a title, a summary or a link name made only of invisible characters, such as U+200B, counts as empty.
- Behavior change: a tab, line feed or carriage return inside a link target, written as a character reference as in `java&#9;script:alert(1)`, is removed before the scheme is read, as a URL parser removes it. Such a target now has the scheme `javascript` and warns as a target that is not an HTTP or HTTPS URL. In 0.9.7 it counted as a relative link.
- Behavior change: the no-HTML check reads a `/` before an attribute as a separator, alone or next to white space. `<img/src=x onerror=alert(1)>` and `<img / src=x>` warn. An attribute right after a quoted value, as in `<img src="x"onerror=1>`, is still not read, and neither is one after a lone `!`.
- Behavior change: the no-HTML check skips a target in angle brackets, as in `[Guide](<https://example.org/a>)`, only when the `]` before it closes a `[` opened earlier on the same line. `](<img src=x onerror=alert(1)>)` with no link text and `[a] ](<img src=x>)` now warn.
- These four behavior changes move the set of files that pass. A title made only of invisible characters now fails the title check. A summary or a link name made only of them, and the other three shapes, now warn.
- A text that starts with no slash and has a `/` before its first `@`, such as `CORP/erik:secret/sub@example.com`, is still read as a relative path and shown as written. Masking it would also mask real paths such as `img/photo:1@2x.png`. A test now holds this rule.
- README: the passages on the `detail` text, masking, the edge set, check 8, empty titles and how links are read describe the new behavior.
- Tests: the new ones are in `test/antigravity-2026-12-05.test.ts`.

## 0.9.7 (2026-12-04)
This release makes the links check count Markdown links the way CommonMark does in the shapes listed below. A differential run against a CommonMark reference found all but the last one on 2026-12-04, the last one turned up while fixing them, and every case below was checked against micromark, a CommonMark implementation. The hosted validator at turva.dev gets the same change in site version 3.282.1.

What changes:

- Behavior change: an escaped `>` or `<` inside a target in angle brackets is part of the target. `[a](<\>>)` is now a link to `>`, and `[](<\>)` is no longer a link.
- Behavior change: a link text that holds an image whose description holds a link is not a link, as in `[a ![b [c](d)](e)](f)`. The links inside the image description still do not count.
- Behavior change: raw inline HTML and autolinks are read before the link brackets. A `]` inside `<a b=]>` or `<aa:]()>` closes no link text, and a `[` there opens none. A tag ends where its paragraph ends.
- Behavior change: a definition label may hold an escaped bracket and no unescaped one. `[\]]: x` now defines a label, and `[[]: x` no longer does.
- Behavior change: a `[label]:` that opens no definition is a use of the label and counts when the label has a definition. Examples are `[a]: x y` and a `[a]:` with nothing after it and no text on the next line.
- Behavior change: a destination that starts with `<` is read in angle brackets only, so `[x]: <>a` is no definition.
- Behavior change: the line of a definition holds no link. In `[a]: [b]` the destination is `[b]`, and a definition of `b` no longer turns it into a counted link.
- These changes move the set of files that pass. A file whose only links were counted through one of these shapes now warns, and a file whose links were missed now passes.
- README: the section on how links are read now describes the new rules. It also says that a list inside a block quote counts for the links check but is not a file list for the sections check. That was already the behavior but was not documented.
- Tests: the new ones are in `test/commonmark-links-2026-12-04.test.ts`.

## 0.9.6 (2026-12-04)
This release refuses a `userAgent` or `accept` option that is not a string, corrects one README sentence on masking and adds two tests. The checks and the command line behave as in 0.9.5, because the command line passes neither option.

What changes:

- `fetchLlmsTxt` refuses a `userAgent` or `accept` option that is not a string with a `TypeError`, and `validateHost` refuses a `userAgent` that is not a string, in both cases before any request is sent. In 0.9.5 a number or an object reached `fetch`, which sent it as text, while the README promised that a call rejects before any request when an option is outside its accepted values. `undefined` and `null` still mean the default, and the README now names both options there. This moves the set of calls that pass: a call from untyped JavaScript with such a value now rejects. The TypeScript types already allowed only a string. The new test `test/options-type-2026-12-04.test.ts` counts the requests of each refused call.
- The README sentence on text before `://` that a URL parser does not accept as a scheme now says what is shown: the prefix and `://` stay, and only the part up to the last `@` after them is shown as `***`, so `my_app://user:secret@host/p` is shown as `my_app://***@host/p`. The masking itself did not change.
- The README says how the hosted validator answers its own rate limit: a JSON `error` with HTTP 429 and a `Retry-After` header of 60 seconds, or HTTP 503 when its limiter is unavailable. It named only the plain-text 429 of the site-wide limiter.
- The new test `test/readme-promises.test.ts` checks the README's defaults, limits, redirect hops, refused host labels, tarball file list and CI matrix against the code and `ci.yml`. No README number was wrong.
- A comment in `src/index.ts` names the shape that the hosted validator uses to read H2 headings. A differential run over 1 611 366 generated documents that mix ATX and setext H2 headings with code fences found no difference between the two readers.
- The repository `.gitignore` lists `THREAT_MODEL.md`, `VULN-FINDINGS*`, `*.pem`, `*.key`, `.env` and `.dev.vars`. It does not change which files the tarball holds.

## 0.9.5 (2026-12-02)
Version 0.9.4 was tagged but never reached npm. Two of its new tests held a check to a fixed limit of 50 ms, the slower CI runners went over that limit, the test step of the publish run failed, and npm publish was skipped. This release carries every change listed under 0.9.4. The two tests now compare the time of one input with the time of an input eight times its size. The other linear-time tests in this repo already measure growth by such a ratio, so a slow machine no longer fails them by itself.

## 0.9.4 (2026-12-02)
This release fixes two quadratic-time scans, two places where an invisible character hid a link target from the masking, and one echo of text from the checked site. The hosted validator gets the same changes, except the `--json` target masking, which is in the package only.

What changes:

- A `Base URL:` line with a long run of spaces and tabs is read in linear time. A 256 KiB line took seconds before. The value read from the line is the same as before.
- The no-HTML check reads text with many tag starts and quoted attribute values in linear time. The verdicts are the same as before: the old and the new check were compared on several million generated and fixed inputs, and none differed.
- A `Link` header target that starts with an invisible or space character written as UTF-8 bytes, such as U+200B or U+3000, is read as text before it is masked and before it is tested for pointing nowhere. A user name, a password or a query value after such a prefix no longer reaches the report, and a target made only of invisible characters, or an invisible character followed by a bare fragment, no longer counts as a relation.
- `maskTypedTarget`, which names the address of a `--json` error report, removes invisible, control and bidirectional characters before it masks the address as well as after. An invisible character between the slashes of `//user:secret@host` no longer lets the password through.
- The detail of the content-type check holds at most 120 characters of the media type the server sent.

This moves the set of files that pass only in the informational v2 discoverability checks: a home page whose `Link` header target is made only of invisible or space characters, or of such a character and a bare fragment, now reads `info` instead of `pass`. The same holds for a target made only of bytes that are not valid UTF-8, which are read as U+FFFD and trimmed as edge characters, the way a `Location` value already was. A target in valid non-ASCII UTF-8 now shows its own characters in the detail line instead of their Latin-1 reading. The v2 checks stay informative and move no summary and no exit code.

## 0.9.3 (2026-12-01)
This release applies the 0.9.2 rule for an empty or fragment-only `describedby` target to the other v2 link relation as well. The hosted validator gets the same change.

What changes:

- The v2 Markdown alternate check no longer passes for a `rel="alternate"` link with media type `text/markdown` whose target is empty, holds only white space or invisible characters, or is a bare fragment such as `#top` or `#`. This holds for the link element in the head and for the HTTP `Link` header.

This moves the set of files that pass only in the informational v2 Markdown alternate check: a home page whose only Markdown alternate target points nowhere now reads `info` instead of `pass`. The v2 checks stay informative and move no summary and no exit code.

## 0.9.2 (2026-12-01)
This release fixes reading and reporting faults that an outside review found. The hosted validator gets the same reading changes. The `--json` target masking and the cleaned `validateHost` error text are in the package only, because the hosted tool reports neither.

What changes:

- A Location header whose bytes are UTF-8 text is read as UTF-8 when the validator follows it. The bytes of `/caf` followed by C3 A9 are requested as `/caf%C3%A9`, not as the double-encoded `/caf%C3%83%C2%A9`, and the address the redirect reached is shown. Pages whose Location is written as raw UTF-8 can now pass the first check.
- A closing or opening bracket inside the title or the address of an image in a link text no longer breaks the outer link, as in `[Guide ![icon](https://example.com/i.png "fig ]1")](https://example.com/guide)`.
- A link address in angle brackets, as in `[Guide](<guide (1).md>)` or `[Guide](<api>)`, is no longer read as an HTML tag, so the no-html check does not warn about it.
- A reference definition whose title stands alone on the next line no longer hides the definition after it, so a list line that uses it is a link and does not draw the look-alike warning.
- A file that opens with a code fence or a raw HTML block, such as an HTML comment, no longer gets a passing summary check from a quote written inside that block.
- The v2 `describedby` check no longer passes for a target that is empty, holds only white space or invisible characters, or is a bare fragment such as `#top`.
- The error of `validateHost` for an address it refuses carries no control, bidirectional or invisible character. The text after a typed `@` names the parsed host only when that host is the whole text after the last `@`, so `//admin?@admin.example.com` no longer names `admin`.
- With `--json`, the `target` of an error report shows `/***` for an address that starts with a single slash and still holds an `@`, such as `/user:secret@example.com`, because the text is the argument you typed.
- A read cancel that throws after the size cap no longer turns the result into a network error. The truncated result is returned.
- The README now names U+2800 and U+FFFD among the characters removed at the edge of an address, and SECURITY.md describes the 8 second budget as shared across a redirect chain.

These changes move the set of files that pass: files that drew a warning for the cases above now pass, and files whose first line opens a fence or a raw HTML block no longer pass the summary check on a quote inside that block. The v2 checks stay informative and move no summary and no exit code. The host guard is unchanged and now has a test for the eleven internal-use endings, `home.arpa` and a trailing-dot `localhost`.

## 0.9.1 (2026-11-30)
This release fixes how a link text with brackets in it is read. It mirrors the same change in the hosted validator.

What changes:

- A link text may hold a balanced pair of brackets, as in `[rewrite Optional[T] to T](https://example.com/a.md)`. It may also hold a backslash-escaped bracket. Both are links now, as CommonMark 0.31.2 reads them in section 6.3. Before, the link was not counted and the line drew the warning that a list line looks like a link entry but is not a Markdown link. The same holds for a reference-style link, `[a [b] c][label]`, and for a relative link such as `[/[...locale]](/[...locale])`.
- The link text ends at the closing bracket that matches its opening bracket. A bracket inside a code span does not count. An image inside the text is part of the text.
- A link text that holds a complete link of its own is not a link, so only the inner link counts, and the line still draws the warning. A shortcut or collapsed reference still needs a label without brackets.
- An opening bracket with no matching closing bracket is still not a link, and neither is a stray closing bracket. Those lines still draw the warning.
- The scan stays linear. The matching closing bracket of every opening bracket is paired once for the whole file.

Tests:

- test/nested-brackets-2026-11-30.test.ts is new. It has twelve tests: the minimal case, two patterns from real llms.txt files, an escaped bracket, a bracket in a code span, an image in the text, a reference-style link, two no-nesting cases, two unbalanced negative controls and a linear-growth check. The expected results of the link tests were confirmed with micromark, a CommonMark reference implementation, on the same lines.
- No existing test asserted the old behavior.

Documentation:

- The README paragraph on nested brackets in a link label describes the new reading.

## 0.9.0 (2026-11-30)
This release makes the checks follow llms.txt v2.1. It mirrors the same change in the hosted validator.

What passes or warns now:

- A relative link in a file list no longer warns. The links check passes. With a standalone `Base URL:` line in the top section, before the first H2, whose value is an absolute HTTP or HTTPS URL, the detail reads "N links, R relative and A absolute. The relative links resolve against the Base URL line". Without that line the check still passes, and the detail adds that the relative links resolve against the address the file was fetched from and break when the file is read from disk or a mirror, and that a Base URL line keeps them working.
- A `Base URL:` line whose value is not an absolute HTTP or HTTPS URL is a warning on the links check, and the detail names the line.
- A link with a scheme that is not a valid HTTP or HTTPS URL still warns, with the same detail as before.
- An H3 or deeper heading between the title and the first H2 no longer makes the sections check warn. A second H1 still does, and its detail now ends "because the format has one H1".
- A section may open with a summary paragraph before its file list, and a section named Optional is read like any other. Neither needed a code change.

Tests:

- test/v21-2026-11-30.test.ts is new. Seven existing test files changed because they asserted the old warning. validate.test.ts changed for relative links, tek560.test.ts for an escaped relative destination, hardening.test.ts for the relative count wording, round3.test.ts for the exact wording of two rows, tek496.test.ts and rawhtml-headings-2026-11-29.test.ts for an H3 in the top section, and sol-s3.test.ts for fifteen relative-link expectations that moved from warn to pass.

Documentation:

- The README check table and a paragraph under it describe the v2.1 reading of relative links, the Base URL line and the top-section headings.

Dependencies:

- The lockfile moves @types/node, a development dependency, from 22.20.5 to 22.20.7. The published files do not change with it.

## 0.8.6 (2026-11-29)
This release fixes one false warning of the sections check. It mirrors the same repair in the hosted validator.

What passes or fails now:

- A line that looks like a heading inside a raw HTML block no longer raises the warning "The heading at line N is out of place". A `# Inside` line or a `### Inside` line between `<div>` and `</div>`, or between `<?x` and `?>`, is part of the block and no heading, as the README already says. 0.8.5 warned about such a line because the sections check masked only fenced code and not the lines of a raw HTML block. The same lines outside a raw HTML block warn as before, and a heading-looking line in a fenced block stays no heading.

Tests:

- test/rawhtml-headings-2026-11-29.test.ts is new. It covers the H1 and H3 cases in a raw HTML block, the processing instruction block, the same lines outside a block and a fenced block.

Documentation:

- The README sentence on the `--json` error report now says that a network error adds `code` when the error carries one. The command line sets `code` only when a code is available.

## 0.8.5 (2026-11-28)
This release changes one detail of the links check for a file that was cut at the read limit. It mirrors the same repair in the hosted validator.

What passes or fails now:

- When the read was truncated, the last line read is no longer counted as a list line that looks like a link entry but is not a Markdown link, and no longer as a line that opens with a dash or bullet that is not a list marker. The read limit can cut that line in the middle of its link, so calling it malformed was unsupported. On such a file the links check can now pass where 0.8.4 warned about that one line. The summary of a truncated file does not change, because the size check already warns on it. A file that was not truncated keeps every answer it had.

Tests:

- test/truncation-2026-11-28.test.ts is new. It covers the truncated file, the same text without truncation, a malformed line and a line that opens with a dash before the last one in a truncated file, and a line of prose before the H1, which fails the H1 check as before.

Documentation and package metadata:

- The repository moved to the turva-dev organization on 2026-11-25. The README, SECURITY.md and the repository and issue addresses in package.json now point at github.com/turva-dev/llms-txt-validator. The README and SECURITY.md name the repository each release was built in: versions up to and including 0.8.4 in github.com/erekola/llms-txt-validator, and this release and every later one in github.com/turva-dev/llms-txt-validator.

## 0.8.4 (2026-11-23)
This release repairs two places where a result or an error still showed user information, after a further independent rerun against 0.8.3, and makes one structure check stricter. It mirrors the masking and setext repairs in the hosted validator. The read limit in the home page note and the `null` option types exist only in the package.

What passes or fails now:

- A title written as one line of text underlined with `=` fails when the text renders nothing, as the same text after `#` already did. `&#32;` above `=====` passed in 0.8.3. It now fails with "the H1 has no text". `# Example`, `Example` above `=====` and a line of spaces above `=====` keep their answers. No other check changes.

Text in results:

- A `Location` with a byte that is not valid UTF-8 before its first or after its last printable ASCII character, such as the Latin-1 byte 0xE9 at the end of `https://example.com/caf`, is shown as `https://example.com/***` when it is followed. 0.8.3 showed `https://example.com/caf%C3%A9`. A byte in the middle of the path shows as before. Redirects refused as one hop too many leave such a byte out of the address they show. Nothing changes in the request, the status or `finalUrl`.
- A redirect `Location` that starts with a Unicode space or an invisible character no longer shows the password. The header reaches the validator as bytes that the platform reads as Latin-1, so a U+3000, U+00A0 or U+200B at the start arrived as several other characters and was not removed. The validator now reads those bytes as UTF-8 when they form valid UTF-8, and removes the same edge characters in both forms. A byte that is not valid UTF-8 stays as it arrived between the first and the last printable ASCII character, and counts as an edge character outside them. The edge set is now defined by Unicode class: spaces, control characters, format characters and default-ignorable characters.
- The `target` in a `--json` error report no longer shows the password for `//user:secret@host` with a U+200E or a U+00AD in front. The command line uses the same edge set as the library.
- The note about a home page that was cut names the read limit the caller set, as a byte count, instead of always saying 256 KiB. The default is still named as 256 KiB.

Types:

- `timeoutMs`, `cap` and `path` in `ValidateHostOptions` accept `null`, which the README already described as meaning the default.

Tests:

- test/mask-2026-11-23.test.ts is new. It runs a seeded generator of user-information forms with invisible and Unicode-space characters at either end, as real characters and as UTF-8 read as Latin-1, through the shown address, the typed argument, the redirect and the command line, and it requires that the password never appears in any output.
- test/k2-2026-11-23.test.ts is new. It covers the setext title, the read limit in the note and the `null` options.

Documentation:

- The README states which forms of a multi-line link reference are read, how labels match, that a fragment in `path` is not sent, the default `user-agent` and `accept` values, where a result names a redirect target, that `--help` and `--version` win over argument errors, and that the `charset` parameter is not used.

## 0.8.3 (2026-11-22)
This release repairs four places where a result or an error showed user information, after an independent rerun against 0.8.1. It mirrors the same repairs in the hosted validator.

What passes or fails now:

- Nothing changes. Every check keeps the status 0.8.2 gave it, and the same inputs are refused.

Text in results:

- A followed redirect whose `Location` reads as user information no longer shows the password in the address it reached. In 0.8.2 a same-host `Location: user_name:secret@example.com` was resolved into `https://example.com/user_name:secret@example.com`, and the `http-status` detail showed that address. It is now shown as `https://example.com/***`. An address reached after it is shown the same way while its `Location` keeps part of the earlier path or query. An address whose `Location` keeps none of it, such as an absolute address or a path from the root, is shown as usual. `fetchLlmsTxt` returns the shown form in the new field `shownFinalUrl`, set only in that case, and `finalUrl` stays the address as the parser resolved it.
- A redirect refused as one hop too many after such a redirect is read without the hidden address as its base.
- The `input-path` value is `/***` when the address holds an `@` and its masked form does not show that path. In 0.8.2 `https://corp.example\erik:secret@host.example` gave the value `/erik:secret@host.example`.
- A refused address with an `@`, a `?` or a `#` names the host a URL parser reads from it only when that host is the text right after the last `@`, or when the address holds no `@`. In 0.8.2 `//user?@example.com` gave `not a public domain name: user`, with the user name.
- An unknown option is named by its dashes and the letters, digits and dashes after them. In 0.8.2 its first 40 characters were repeated, so a target typed with a leading dash, as in `-u:secret@example.com`, showed the password.

Tests:

- test/redirect-2026-11-22.test.ts is new. It covers each case above in the library and the command line, and a followed redirect that hides nothing, which 0.8.2 had no test for.

## 0.8.2 (2026-11-22)
Nothing changes in what the validator reports. This release replaces three trims whose time grew with the square of a run of spaces inside the value. CodeQL code scanning flagged two of them on 0.8.1, and the third, built from a string at run time, had the same form. The hosted validator gets the same change.

What passes or fails now:

- Nothing changes. Every result is the one 0.8.1 gave.

Speed:

- The ends of a value are trimmed with two index loops instead of a regular expression of the form `/^[set]+|[set]+$/g`. This covers the reading of an address in an error report or a redirect refusal, the check of the written form of that address, and the media type of the content-type check. In a run of characters from the set that did not reach the end, the regular expression tried its second alternative again at every position. A value with 50 000 spaces inside took 0.55 to 0.75 seconds in each place, and twice as many spaces took about four times as long. The loops take time in proportion to the length. A differential run over every UTF-16 code unit and 300 000 random strings gave the same output as 0.8.1.

Tests:

- A new test calls all three places on values with 200 000 spaces or ideographic spaces inside, and fails when the calls together take three seconds or more.

## 0.8.1 (2026-11-22)
This release repairs the masking of addresses in error reports and redirect refusals, and the content-type check, after an outside fuzz run of 0.8.0. It mirrors the same repairs in the hosted validator.

What passes or fails now:

- The content-type check lowercases ASCII letters only and removes only spaces, tabs and line breaks from the ends of the media type. A media type that matched `text/plain` or `text/markdown` only through Unicode lower-casing or Unicode trimming passed and now warns: a leading no-break space, byte-order mark or ideographic space, a trailing vertical tab or form feed, or a Kelvin sign in place of a `k`. A media type of ASCII letters in either case, with or without spaces, tabs or line breaks at its ends, keeps its status, so `text/plain`, ` text/markdown` and `TEXT/Plain; charset=utf-8` still pass.

Text in results:

- A backslash between a Windows domain and a user name no longer stops the masking. In 0.8.0 `CORP\erik:pa#ss@example.com` was shown as `CORP\erik:pa`, with the start of the password, in the `--json` error target and in a redirect refusal. It is now shown as `***@example.com` in the error target and as `***` in a redirect refusal, where the text after the `#` could also be read as a fragment.
- A scheme-less `user:password@host` given with a base address is masked from its text before the base is applied. In 0.8.0 a fifth redirect to such a value was refused as one hop too many with the password inside the path of the shown address, as in `https://example.com/user_name:secret@example.com`. It is now shown as `***@example.com`. A value such as `user?x:secret@example.com`, where a `?` or `#` comes before the colon, is shown as `user?***` with a base too. In 0.8.0 the text after the `?` reached the shown address, percent-encoded, as a query name. A relative target that holds no user information, such as `/next`, `@scope/pkg` or `p?mail=a@b.com`, is still shown resolved against the request address.
- C0 control characters and spaces at either end of an address are removed before it is read, as a URL parser removes them. In 0.8.0 a leading space hid a scheme with one slash from the check for ambiguous addresses, so ` https:/user:secret@@example.com` given with a base showed the password. It is now shown as `https://***`. A value such as ` u:secret@example.com/` now reads as a scheme with no authority and is shown as `//***`, as it is without the space.
- Unicode spaces, U+0085, U+180E, U+200B and U+FFFD at either end of an address are removed for the reading as well, because a reader does not see them. In 0.8.0 a value that started with U+2003 and then `https:/user:secret@example.com` showed the password.
- A word that a URL parser refuses as a scheme, followed directly by a slash or a backslash, as in `my_app:/user:secret@example.com`, is read as an ambiguous start and shown as `my_app://***`. In 0.8.0 it was shown as given.
- An address with a scheme and two slashes that a URL parser refuses, with a `?` or `#` before its last `@`, as in `https://user:pa/ss?secret@example.com`, is shown as `https://***`. In 0.8.0 the text before the `?` was shown, part of the password included. A refused address with no `?` or `#` before its last `@` is still shown with everything up to the last `@` as `***`.

Tests:

- test/mask-2026-11-22.test.ts is new. It covers each shape above in the library, the command line and the redirect refusal. test/round3.test.ts expects `//***` for the case with the leading space.

## 0.8.0 (2026-11-15)
This release mirrors repairs in the hosted validator. Verdicts move for a backslash before a line ending and for headings inside raw HTML blocks, and the library options `path`, `cap` and `timeoutMs` are stricter. The README describes each rule.

What passes or fails now:

- A backslash at the end of a line escapes nothing, so it no longer carries a link label into the next list item or heading. A link that passed can now warn, and one that warned can now pass.
- A heading inside a raw HTML block is no section. A file whose only H2 lines sat in such blocks now warns about missing sections, and its summary moves from `valid` to `valid with warnings`. A block opener hides headings only where its start is certain: on the first line, after a blank line or after a heading that stood at such a place, outside every list item. Under a paragraph, quote, list item or HTML line it hides nothing.
- The head scan reads `<!-->` and `<!--->` in a script, and a template inside svg or math, as the HTML tokenizer does. The two discovery lines can move between `info` and `pass`. The summary does not move.

Text in results:

- An address in an error report or a redirect refusal shows less. When a URL parser and a reader would split the user information differently, the report shows only `***`, with the scheme in front when a slash follows its colon, and names no host. `https://user:pa?ss@example.com/` shows as `https://***`, and `example.org:8443#a@b` shows as `//***`. Every refusal that prints a location follows the rule, `bad-location` and `too-many` included.
- The validator removes invisible characters from a `detail`. It chooses them by Unicode class. Joiners go from emoji sequences and from Persian, Malayalam and Devanagari words. Variation selectors, the soft hyphen and the Hangul fillers go as well.

Speed:

- The link scan is linear for nested image openers, for `![` followed by angle bracket targets and for many references to one long definition. A text of 65,536 nested openers took 3,791 ms and takes 9 ms.

Library options:

- `opts.path` must start with a single `/` and hold no C0 control character or DEL. Values such as `x`, `:8443/x`, `//host/x` and an absolute URL used to change the request. They reject with a `TypeError` now.
- `opts.cap` must be an integer from 1 to 2,097,152. `NaN` and `Infinity` used to switch the limit off. A numeric string such as `"1000"` or a fraction such as `1000.5` worked in 0.7.4 and rejects with a `RangeError` now, as does a value above the maximum.
- `opts.timeoutMs` must be an integer from 1 to 2,147,483,647. `NaN`, `Infinity` and fractions used to throw from `AbortSignal.timeout` at the top of the request loop. They reject with a `RangeError` before any request now.
- `undefined` and `null` mean the default. `validateHost` and the command line are unchanged for valid use.

Repository:

- `ci.yml` checks out with `persist-credentials: false`, and the test jobs of `ci.yml` and `publish.yml` have a 15 minute timeout.
- A new test file covers each change. The cost tests compare the run times of inputs that grow in size, and no test uses a limit in milliseconds.

## 0.7.4 (2026-11-13)
This release changes the README only. Long sentences and paragraphs in it are split so that each rule reads on its own, and no check, limit or default is changed. The validator, the command line and the exported functions are the same as in 0.7.3.

## 0.7.3 (2026-11-12)
This release closes a gap in the exported function `fetchLlmsTxt`. The function checked every redirect target for a public host name, but it did not check the host it was given, so a program that called it directly with `127.0.0.1`, `localhost` or `10.0.0.1` made the first request to that address. `validateHost`, which the command line uses, already refused such a host before it called the function, so the command line and the checks are unchanged.

- `fetchLlmsTxt` now reads its host argument the way `validateHost` does, with `normalizeHostInput` and then `isValidPublicHost`, before any request. A host that fails returns the same result the redirect guard returns for an unsafe target (`redirect: true`, `reason: "unsafe-target"`), with status `0` and an empty location, and `fetch` is not called. A public host name is fetched as before, in its normalised form: `Example.com` and `example.com.` are fetched as `example.com`, and `münchen.de` as its punycode name, so a direct caller gets the same accept or refuse answer as `validateHost`.
- When `validateLlmsTxt` is given that refusal, the http-status check now says that the host is not a public domain name and that no request was made, where it would have printed empty parentheses. Every other redirect message is unchanged.
- The check reads the shape of the name only, by the same rule as `validateHost`: it refuses IP literals, bracketed IPv6, ports other than 80 and 443, credentials and the internal-use endings such as `.local`. It does not resolve the name, so a public name that points at a private address still passes it. The README states the same limit, and this release does not claim that private addresses are refused.
- Test change: a regression test calls the function with `127.0.0.1`, `localhost`, `10.0.0.1`, `[::1]` and `intranet.local` and a stubbed `fetch`, and expects the refusal and zero calls, and a public host still calls `fetch` once. A second test checks that the upper-case, trailing-dot and raw IDN forms reach `fetch` in their normalised form.

## 0.7.2 (2026-11-10)
This release closes a gap that the 0.7.1 entry below describes as closed. 0.7.1 removed a tab, a carriage return or a line feed from the typed address in the function that reads the host, but the function that reads the path still received the address as typed, so the statement that the difference was closed held for the host and not for the path. The compiled package changes in two places: the path function, and an internal function that nothing called is removed. The checks, their results, the summary and the exit code are unchanged for every address except the one in the first item below.

- `ht<TAB>tps://example.com`, `https:<LF>//example.com` and the same with a carriage return validated example.com in 0.7.1 and also gained an information row, "Path in the address you entered", with the value `//example.com`. The function that finds the typed path read the address before the three characters were removed, so the scheme test did not match and the URL parser read the text as a path. The function now removes tab, CR and LF first, as the host function and the hosted validator do, and these addresses carry no path row. The 0.7.1 entry said the difference to the hosted validator was closed; for this one case it was not.
- An internal function that skipped whitespace was never called and is removed. Its comment, which describes the raw text scan, is back above the scan it belongs to.
- Test changes: the publish workflow test compares the value of each permission and not only its name, so `contents: write` in the test or build job fails, as does `id-token: read` in the publish job, and each case has a broken copy of the workflow that the test must reject. One test name now says what the test checks, a test host name is English, and the comment on the two shared test bodies says what differs from the hosted tests.

## 0.7.1 (2026-11-07)
This release closes one difference from the hosted validator. The usage text now names a flag that it already accepted, and the tests that assert a scan stays linear now compare how the time grows. The checks and their results are unchanged for every address except the one in the first item below, and the links check now words a single relative link as "1 link".

- A tab, a carriage return or a line feed anywhere in the typed address is removed before the address is read, as the hosted validator does. `ht<TAB>tps://example.com` and `https:<LF>//example.com` validate example.com. Until now the scheme test ran first and did not match, so the whole text was read as a host name and the run ended in "not a public domain name". Tabs and line breaks elsewhere in the address gave the same result as before, because the URL parser removes them.
- The links check says "1 link, 1 relative" for a single relative link, as its other results already said "1 link". The hosted validator changed the same way.
- `-h` already worked, but neither the usage text nor the README named it. The usage text now lists `--help, -h` and `--version, -V`, and the README option table lists `--help, -h`.
- The tests that assert a scan stays linear used to compare one timing against a limit of 20 times for four times the input. A quadratic scan grows 16 times for that input, so it passed. Other tests used a fixed number of milliseconds, which a slow runner fails. Each of these tests now times two input sizes several times, keeps the fastest run of each size and fails when the ratio is above the geometric midpoint between linear and quadratic growth. For four times the input that limit is 8, and for eight times the input it is about 22.6. The one test whose input is quadratic in its parameter (nested code span pairs, 24.3 times the characters) passes its own limit of twice the size ratio, about 48.7, because the shared limit would be about 120 there and would let a rescan per pair pass. The check is in `test/growth.ts`.
- Test fixes:
  - The H1 cut test now puts the surrogate pair at the last kept position.
  - In the head-only test, the only describedby link in the document is in the body, and the test checks that it is not read.
  - The redirect-body test covers every refusal reason.
  - The CLI tests find `bin/cli.js` from the test file instead of the working directory.
  - The network-error test checks that the target has a masked query.
  - The `-h` flag is tested.
  - A test checks the line numbers of a many-link document.
  - Test names and header comments that did not say what the test does were reworded.

## 0.7.0 (2026-11-05)
Changes to the checks and to the discovery lines, mirrored from the hosted validator as of site 3.224.0. This release changes which files pass in both directions. The changes come from an outside read of this repository, repeated against the current code before each fix. The README list of read forms covers the Markdown rules, one by one.

Reading links and file lists:

- A target keeps balanced parentheses, so `docs_(v2)` is read whole. A target or a definition destination with an unbalanced parenthesis is not a link.
- An empty target, `[a]()` or `[a](<>)`, is a link with an empty target and counts as relative, in a paragraph too. The list note no longer calls it "not a Markdown link".
- A bracket inside a code span neither closes nor breaks a label. `` [`Array[T]` reference](url) `` is a link and `` [not a `link](url`) `` is not. Text inside a code span no longer starts the "looks like a link entry" note.
- A label ends where its paragraph ends. A heading, a bullet or a number starting at 1, a quote, a fence, a thematic break or a setext underline that can interrupt the paragraph means there is no link.
- A link inside the description text of an image is not a link. A reference image whose label has a definition is skipped.
- A link reference definition opens only where a block starts, for example after a blank line, a heading, a fence or a thematic break, at the start of a quote, as a list item or right after another definition. A line that continues a paragraph or a list item is not a definition, and a definition line no longer starts the note.
- A shortcut reference is found after a colon in the same line and after an inline target that did not parse.
- Labels match by Unicode case folding, so `ẞ` and `SS` are one label. Label white space folds as ASCII only.
- A character reference in a target needs its semicolon, so `https&#58//` stays as written. The Link header and the HTML reading keep their own decoding.
- A no-break or ideographic space is part of a target. Only an ASCII space, a tab or another control character ends one.
- Indented code inside a list item no longer counts as a file list: five or more spaces after the marker, or six columns after a blank line under `- item`. The link still counts as a link.
- The lines of a raw HTML block, types 1 to 7 of CommonMark, hold no links, definitions or list items when the block starts at the start of a line outside quotes and list items. The no-HTML check still reads them.
- A block quote line ends a paragraph for backtick pairing. A pair inside one quote still pairs.

Titles and summaries:

- A thematic break, a link reference definition or an HTML line over a run of `=` no longer makes a setext title.
- A title, a link name or a summary whose text is only character references to white space, code spans of white space or empty quote markers counts as empty: `# &#32;`, `[&#32;](url)`, `>>` and `> >`.
- A line that holds only a no-break or ideographic space is not a blank line, so it can no longer stand in front of the H1.

Fetching and discovery:

- A redirect to the same site with one trailing dot in the host is followed. A second dot still fails.
- A `-->` closes the escaped state of a script, so a `<script>` in its text after a closed comment no longer hides the real end tag. `</scriptX>` no longer ends the double escaped state.
- End tags with attributes, such as `</script data-x>` and `</template data-x>`, end their element. A quoted `>` inside the end tag does not end the tag.
- Template scanning reads every tag whole, so a quoted `<` or `>` in an attribute is not markup, `title="<!--"` included. A bogus comment ends at the first `>`.
- Inside `<svg>` and `<math>` in a template, title, script and style are not raw text, except at the HTML integration points such as `foreignObject` and `mtext`. A self-closing `<svg/>` opens nothing. `<plaintext>` in a template makes the rest of the document text.
- White space before the head and after `</head>` no longer counts against the 65,536 character head limit. White space inside the head still does.
- A Link header value with a non-empty `anchor` that does not resolve to the home page is not used. `findLinkRelations` takes an optional fourth argument with the home page addresses, and without it an anchored value is not used. These discovery lines stay info and move no summary and no exit code.

Hostile input stays fast: hostile files at the 256 KiB read limit each ran in under 0.2 seconds in two independent runs.

Tests: new boundary tests at 51,200 and 262,144 bytes, a body in chunks, a timeout, home page errors and the CLI's `--json`, result line and exit codes. Two fixtures that passed for an unrelated reason now carry an href and a tab before `>`.

## 0.6.1 (2026-11-04)
One change to the checks, mirrored from the hosted validator as of site 3.222.0. This release changes which files pass in both directions.

The validator now has one reading of a fence, the same for every check. When a fence was opened on a list marker line, or indented past three columns inside a list item, its closing line at 0 to 3 columns read as a new opening fence, and the lines after it were skipped until the next fence. Those lines now count, unless the closing line sits left of the item's content column, where CommonMark also ends the item and opens a new fence. An unclosed fence inside a list item now ends when the item closes. In a nested list, a line after a blank line or a fence now counts when it is indented to the content column of any item still open. The link and section counts were compared with commonmark.js 0.31.2.

## 0.6.0 (2026-11-04)
Two changes to the checks, mirrored from the hosted validator as of site 3.221.0, and one change to the test matrix. This release changes which files pass in both directions, and it changes the wording of the sentences the validator wrote with a semicolon, except the two v2 discovery information lines.

Backtick pairs are now read closer to how CommonMark reads blocks. A heading line is a block of its own, so its backtick no longer pairs with the next line. An empty list item and a numbered item that does not start at 1 no longer end a paragraph. A backtick pair across such a line is now inline code, and a link inside it does not count. If such a line closes an open list item, it still starts a new item there. Thematic breaks and setext underlines now end a paragraph too. A fence indented past three columns inside a list item now hides what it holds, closed or not, in either fence character, as long as it sits less than four columns past the item's content column. Further in, CommonMark reads indented code, and this validator still counts a link in it. The link counts were compared with commonmark.js 0.31.2. Block quotes and HTML blocks are still not read as blocks here.

An older gap now shows more often. When a fence is opened on a list marker line, at four or more columns or by a tab, its closing line at 0 to 3 columns reads as a new opening fence, and the lines after it are skipped until the next fence. Earlier versions counted a link inside the first fence, and that count could mask the gap, so such a file can now warn that it has no links or no file list.

The sentences the validator writes in a check's detail no longer hold a semicolon, with one exception: the details of the two v2 discovery checks, `v2-describedby` and `v2-markdown-alternate`, still end in a clause after a semicolon that begins `v2 recommends it` when they are information lines. Everywhere else a sentence break stands there now, as in `no H2 sections found. Sections are the convention for grouping links`. This moves no status. A script that matches a detail as text has to follow, and `id` and `status` are the fields to read.

GitHub Actions now also tests Node.js 26 on Ubuntu, so the matrix runs Node.js 22, 24 and 26 on Ubuntu and Node.js 22 on Windows.

## 0.5.1 (2026-11-04)
Four changes to the checks, mirrored from the hosted validator as of site 3.220.0. This release changes which files pass in both directions.

A backtick that opens in one block and finds its match only in another block no longer uses up the closing backtick. Before, a stray backtick in one paragraph or list item moved the pairing by one, so a link inside the next real inline code span could count as a link and text after it could be read as code. Now the closing backtick stays free to open a span of its own in its own block. A file with a link inside inline code that follows a stray backtick in another block no longer gets credit for that link, so it can move from pass to warn on the links check. A file with a relative link inside inline code that follows a stray backtick in another block no longer warns about that relative link, and a real link that the shifted pairing had read as code now counts, so such files can move from warn to pass. A link inside inline code still does not count as a link in either case.

The note on the links check now has two kinds, each with its own sentence, its count and its first five line numbers. A list line whose entry has an unclosed destination reads "looks like a link entry but is not a Markdown link". A list line that opens with an en dash, an em dash or a bullet reads "opens with a dash or bullet that is not a Markdown list marker", even when its link parses and is counted as a link. The earlier sentence "so an agent will not follow it" is gone, because nothing here measures how agents treat such lines. The status and the files that warn are unchanged.

When the home page is cut at the 256 KiB read limit and no relation is found in the part that was read, the two discovery info lines say "in the first 256 KiB of the home page, the part that was read, or in the Link header". They stay info and move no summary and no exit code. A head that is itself over 65,536 characters keeps its own wording.

The size note for a file cut at the read limit now says "over 256 KiB, read truncated" instead of "over 256 KB". Only the unit in the text changes. The limit is 262,144 bytes and the status stays warn.

## 0.5.0 (2026-10-31)

Two changes to the checks, both mirrored from the hosted validator.

The HTML check no longer warns on angle brackets inside code. Inline code spans, fenced code and backslash-escaped angle brackets are blanked before the file is read for tags, so `https://example.com/models/<endpoint-id>/llms.txt` in a code span, `submit_<form>_form` and an escaped `\<node-name\>` pass. A real tag, a closing tag or a comment start in prose still warns, and an autolink is still not a tag.

The links check now warns when a list line under an H2 looks like a link entry but is not a Markdown link. Real llms.txt files show two shapes: an entry whose destination is not closed, such as `- [Name](https://example.com/a.md: notes)`, and an entry that starts with an en dash, an em dash or a bullet instead of a list marker. The warning is part of the existing links check, so the check count and the JSON shape are the same. Its detail names the count and the first five line numbers. A valid entry does not warn, with or without notes after the link. Neither does a task list box.

## 0.4.3 (2026-10-24)

The README gains a section on the move from JavaScript to TypeScript in 0.4.0 and the two fixes in 0.4.1. No code changed. The compiled files differ from 0.4.2 only in comments, which now name src/worker.ts and the .test.ts files of the hosted validator.

## 0.4.2 (2026-10-21)

The README is rewritten for the TypeScript package. It documents `validateHost` and its result types with a TypeScript example, and it adds sections on the release process and on local development. The sample output is the command-line output of a run on 2026-10-21. No code changed. The compiled files are the same as in 0.4.1.

## 0.4.1 (2026-10-21)

Two inputs that neither `fetchLlmsTxt` nor `validateHost` produces no longer leave `undefined` in a
check's detail. With no reason given, `validateV2Discovery` called with null now gives both v2 checks
the detail "the home page was not read, so this was not measured". Given a `redirectedFrom` without a
`finalUrl`, `validateLlmsTxt` now reports "HTTP 200, followed a redirect from" and the masked address it
was redirected from, where it used to end in "to undefined". Results for what `fetchLlmsTxt` and
`validateHost` return do not change, because `fetchLlmsTxt` always sets both fields and `validateHost`
always passes a reason. The hosted validator carries the same change. Two new tests cover the two inputs.

## 0.4.0 (2026-10-21)

The source is now TypeScript, compiled with tsc to dist/, and the package ships its type declarations.
Behind the same `exports` name, the entry point moved to dist/src/index.js. The `llms-txt-validate`
command keeps its flags, its output and its exit codes, and Node.js 22 stays the minimum.

No check logic changed. Compiled dist/src/index.js has the same 12 493 JavaScript tokens as
src/index.mjs in 0.3.21, except the relative path to package.json, which is one directory deeper. The
CLI differs in the same path and in its import of the library. A differential run compared 0.3.21
with 0.4.0 on 4 160 000 generated llms.txt inputs, 832 000 HTML heads with Link headers, 29 120
stubbed fetch scenarios for each of the two network functions and 445 CLI runs, and found no
difference. The same comparison caught both changes planted in copies as a control.

A new test, test/no-javascript.test.ts, fails if a .js, .mjs or .cjs file appears outside node_modules,
dist and .git.

## 0.3.21 (2026-10-05)

This release changes no check result. It replaces the end-marker regular expressions of the HTML block reader
with plain lowercase substring markers, so a code scanner that models them as an HTML tag filter no longer
reports them (CodeQL js/bad-tag-filter). The reader is a CommonMark structural reader and not a sanitizer:
an HTML comment block ends at `-->` only, as CommonMark defines it, so `--!>` is deliberately not an end
marker. The set of files that pass is the same as in 0.3.20. A differential run of 600 000 random lines
over every start and end pair found no difference between the old and the new matching. The hosted validator
carries the same change.

## 0.3.20 (2026-10-03)

This release is one repair from an outside re-check of 2026-10-03, tracked as Tek-565, made in the hosted
validator first and mirrored here. The hosted validator gets the same change in site 3.203.2. It narrows
which files pass the sections check. A file with a second H1 written as a setext heading right after an
indented code line, which was `valid` before, is now `valid with warnings`, and under `--strict` it exits 1.

- A line indented four columns or more that does not continue a paragraph is an indented code block in
  CommonMark. Text after it starts a new paragraph. A second H1 written as a line of text over a run of `=`
  after such a line is now out of place, like `# Second title`, with the same detail and the line number of
  the text line. A four-space line right after paragraph text is still a continuation line, so a paragraph, an
  indented line and then a line over `=` stay one paragraph and are not read as a second H1. Blank lines and
  indented lines inside a list item belong to the item, so they are not read as code either. In a block
  quote, in an HTML block that ends at a blank line and right after a link reference definition, an
  indented line is not read as code up to the next blank line. An HTML block that starts with a comment,
  `<pre>`, `<script>`, `<style>`, `<textarea>`, `<?`, `<![CDATA[` or `<!` followed by a letter runs to its
  end marker instead, even past blank lines.

## 0.3.19 (2026-10-03)

Two repairs from an outside re-check of 2026-10-03, tracked as Tek-564, made in the hosted validator first and
mirrored here. The first one narrows which files pass the sections check. A file with a second H1 written as a
setext heading, which was `valid` before, is now `valid with warnings`, and under `--strict` it exits 1.

- A second H1 written as a line of text over a run of `=` is now out of place, like `# Second title`. It warns
  between the title and the first H2 and after the last section, with the same detail and the line number of the
  text line, and it ends the section before it. A heading over several lines and text that starts with `#`
  are still not H1 headings, and the underline is never a heading or content. The new reading skips a thematic
  break, the start of an HTML block and a link reference definition over a run of `=`.
- The release check in the README named the tag of the previous release. It now names the tag of the version
  you installed, and a new test requires every version the README names in a tag, commit or install form to
  be the version in `package.json`.

## 0.3.18 (2026-10-03)

One repair from an outside read of 2026-10-02, tracked as Tek-562, made in the hosted validator first and
mirrored here. It widens which files pass the sections check. A valid file that warned before no longer does,
and under `--strict` it no longer exits 1.

- An H2 written as `##` and a tab now counts as a section. So does a one-line setext H2, which is a
  line of text followed by a line of hyphens. Both are H2 headings in CommonMark, and the validator warned "no H2 sections found"
  on a file that held one. The text line must follow a blank line or the start of the file. A list item
  above `---`, a thematic break, a bare `##` and anything inside a code fence are still not H2 headings.
  The links under a setext H2 count as that section's file list.
- The README now describes the H2 rule as the code applies it, where before it said a tab after
  the two hashes was not read.
- SECURITY.md names an encrypted route for reports: erik@turva.dev with the OpenPGP key at
  https://turva.dev/pgp-key.asc.

## 0.3.17 (2026-10-02)

No change to what the validator checks or reports. Documentation only.

- The README and SECURITY.md have a new section on verifying a release. It shows how to install a version in an empty directory and run `npm audit signatures`. It then compares the repository, the workflow and the commit in the provenance attestation with the release tag. It also says that provenance records where a release was built and does not show that the code is safe.

## 0.3.16 (2026-10-02)

Nine repairs from an outside read of this package on 2026-10-02, tracked as Tek-560, made in the hosted validator
first and mirrored here. Several of them change which files pass, so a file that passed before can now
warn, and the other way round. Under `--strict` a warning exits 1.

- A link label can no longer span a blank line. `[G`, a blank line and `H](https://example.com/g)` counted
  as one link before. It is not a link now.
- A backslash escape in a link target is resolved before the URL test, so `https\://example.com/g` is an
  absolute URL. It was counted as relative before.
- CR-only and CRLF line endings are turned into LF before the file is read. A file written with bare CR was
  one line before, and the whole document was read as the title.
- A setext title, one line of text underlined with `=`, now counts as the H1, and the summary is looked for
  after the underline. The failure message names both forms. A title over several lines is still not read.
- A link on a line that continues a list item, such as the line after a bare `-`, counts as that item's
  link for the sections check. After a bare marker the next line counts only when it is indented to the
  item's content column, which is 2 for `-` and 3 for `1.`, and a blank line right after a bare marker ends
  the item. A line after a blank line counts only when it is indented to the content column, where the
  content starts, so `-   item` needs 4 columns. A code fence indented less than the content column ends
  the item. A fence indented to it keeps the item open, and the line after the fence then counts only when
  it is indented to the content column too.
- The no-html check needs a real tag. `a <b + c` is prose and no longer warns. A tag still warns when it has
  its closing `>`, and so do a closing tag and an HTML comment. An attribute name can be any run of characters
  other than white space, quotes, `<`, `>`, `/` and `=` that holds a Unicode letter, a Unicode digit or the
  character `_`, so `<div @click="x">` and `<div *ngIf="x">` warn. A tag
  still open at the end of the file, such as `<div class="x"`, has no closing `>` and does not warn.
- The `<template>` scan for the discovery checks skips comments and the contents of elements such as script,
  style, title and textarea, so a `</template>` written inside one no longer ends the template early.
  A link relation placed after such a template is found now.
- `maskLocation` runs in linear time on a target with many query keys. Output is unchanged. A target with 8,000 query keys
  took about 2.8 seconds before and takes under 0.1 second now.
- An empty blockquote is not a summary. That is a block of `>` lines in which no line has text after the
  `>`. A block with any line of text is the summary, so `>` followed by `> Real summary` passes.

The README links to SECURITY.md and CHANGELOG.md now use absolute GitHub URLs, because neither file is in
the package. SECURITY.md now promises an initial response within one business day. Tests: sixteen new cases.

## 0.3.15 (2026-10-02)

The no-html check now also reports self-closing tags written without a space (`<br/>`, `<hr/>`), closing
tags (`</div>`) and HTML comments (`<!-- note -->`). Before, only an opening tag followed by whitespace or
`>` was found, so those three forms passed as plain markdown. The check reads the whole file as text and does
not skip code spans or fenced code, as before. Autolinks such as `<https://example.com>` are still not
tags. The change lets some files that passed fail the check with a warning, and under `--strict` such a file
now exits 1. Both the hosted validator and this package use the same pattern. The README now states what the check detects
and that the 65,536-character head read limit counts UTF-16 code units after comments and the contents of
script, style, title and template elements have been set aside. Tests: two new cases.

## 0.3.14 (2026-09-29)

A fifth outside read found that the CLI printed the password of a target with no scheme and no slash.
`llms-txt-validate "user_name:secret@example.com" --json` exited 2 and returned the target unmasked,
because the masking returned early when the value held no slash. Now a colon ahead of the last `@` in such a
value is read as user information and masked, so the target is `***@example.com`. Such a value is still
shown as given when its `@` has no colon ahead of it, as in `path@2x.png`. The README now states this rule
and the parser's limits: an escaped quote or a line break in a link title, nested brackets in a link
label and `##` followed by a tab are not recognised, and a link in a four-space indented block is counted
as a link but not as a file list. The `--json` usage text and the README now say the hosted JSON shape is
the same for a completed validation only, and that the hosted site's rate limiter can answer HTTP 429 as
plain text before the validator runs. Parser behaviour is unchanged. Tests: two new cases.

## 0.3.13 (2026-09-29)

A README-only release, after a fourth outside read. The README said input errors with `--json` return
`{ "error", "target" }`, but an unknown option, a second domain and a missing domain return `error` only.
It now separates the two shapes. It also states that a link title in parentheses is not read and that an
unbracketed link target ends at its first closing parenthesis, and that the hosted JSON has the same shape
only for a completed validation. No code or test changed.

## 0.3.12 (2026-09-29)

A README-only release. The README said links are read the way CommonMark reads them, while 0.3.11's own
notes state that link reference definitions and labels spanning several lines and an image used as a
reference are not handled. The README now limits the statement to the forms it lists and names the two
that are not handled. No code or test changed.

## 0.3.11 (2026-09-29)

A third outside re-check, run against 0.3.10, found a secret leak in the CLI, three regressions
that 0.3.10's own reference-link and code-span changes introduced, one more reference-link gap and
a diagnostic that put user input inside its sentence. Its finding codes are VN1, VREG1, VREG2,
VREG3, VN3, VN2 and P3-01. Every logic change landed in the hosted validator first and is mirrored
here.

`maskLocation` returned a target that had no recognized scheme and no `//` unchanged. Passed to the
CLI with `--json`, a target such as `user:secret@example.com/?token=x` came back in full, with its
username and password, in the JSON `target` field. When such a string has an `@` before its first
`/`, everything up to the last `@` is now masked as user information. A string with no `/` at all,
such as `path@2x.png`, is still read as a path.

The validator accepted a link reference definition in three places where CommonMark does not: on
the continuation line of a paragraph, inside inline code, and with any trailing text taken as its
title. A definition now has to follow a blank line, a heading, a list item or another definition.
It must not sit inside inline code, and its title is either absent or written in double quotes,
single quotes or parentheses. Separately, the text the links check reads was built by dropping the
lines of fenced code blocks and joining what remained, so a link destination could run on across a
fence. Fenced lines are now blanked where they stand.

An inline code span could cross a block boundary unless that boundary was a literally empty line. A
backtick in one list item then paired with a backtick in the next, and the link between them was
read as code. A line holding only spaces or tabs, a new list item and a heading now end the search
for the closing backtick.

Mapping each link back to its source line restarted the line scan for every link, so in the outside
measurement the work grew about three times with each doubling of the link count, where linear work
would only double. The scan now moves forward once over the links, which are already in document
order. Measured locally at 1 000, 2 000, 4 000 and 8 000 links, the median run took about 2, 4, 7
and 13 ms.

A shortcut reference link, `[label]` on its own with a matching definition, is now resolved, with
the link text as its label. A definition line's own text is never read as a use of that label. The
collapsed form `[label][]` already worked and now has a regression test. The re-check also listed
definitions and labels that span several lines and an image used as a reference, and this release
does not handle those.

When `validateHost` is given an address with a path, the `input-path` check used to put that path
inside its sentence. Its path now travels in its own `value` field, cut to 120 characters, and the
sentence is fixed. The CLI's text output prints the value in front of the sentence, where the path
appeared before.

`test/round3.test.mjs` holds the 17 new cases. The suite now runs 120.

## 0.3.10 (2026-09-28)

An outside re-check of this package against its 0.3.9 release found six more gaps, all mirrored
from the hosted validator, and one place where the changelog claimed more than this repository
publishes. Its finding codes are R1, R2, V1, V2, V3 and N03.

`maskLocation` left the text after an opaque scheme, such as a bare "u:", untouched: the URL
parser accepts it without a host, so clearing the (nonexistent) username and password was a
silent no-op, and the CLI's JSON `target` field printed it back in full. Such a target now goes
through the same string-based mask an unparseable one already used.

A link whose text contains an image, `[Guide ![icon](x)](y)`, was not recognized as a link at
all: any nested `[` ended the scan, image or not. An image nested in link text is now skipped
whole, so the outer link is found; the image itself still does not count as a link of its own,
and a link nested in a link, which CommonMark does not allow, still ends the scan as before.

A link target was checked in its literal source spelling, so a character reference such as
`&#58;` or `&#37;` hid a malformed destination (`https://host&#58;99999/`, an invalid port once
decoded) from the URL check. A target is now decoded the same way an HTML attribute value is
before it is checked.

A markdown reference link, `[text][label]` or the collapsed `[text][]`, was not resolved at all:
both checks read the pair as plain brackets, whether or not a `[label]: target` definition existed
elsewhere in the document. It is now resolved the way CommonMark expects,
against a definition written anywhere in the same document, before or after its use, in both the
links check and the section-list check. Inline code that crosses a real line ending, such as a
backtick-fenced link split over two lines, used to be masked only on its own line, so the second
line's content escaped the mask; the code span scan now covers the whole document and a link
inside such a span is correctly read as code, not as a link, in both checks.

A document read through the direct `validateLlmsTxt` API failed its H1 check on a leading
byte-order mark, while the same bytes read over HTTP already had it removed by the fetch path's
own decoder. A leading BOM is now stripped the same way in both.

The blockquote summary check required a literal space after `>`, so `>Summary` and a tab after
`>` warned as a missing summary although both are valid CommonMark blockquotes. The check now
accepts `>` followed by a space, a tab, or nothing; four or more leading spaces before `>` still
read as indented code, not a blockquote, as before.

The 0.3.4 entry below said a differential fuzz run found 0 of 390 000 generated documents
reading differently from parse5. That count came from one run in this repository's own history;
the generator, its seeds and the run's log were never published here, so the figure is not
independently reproducible from what this repository carries, and the entry now says so.

Node 18 and 20 are dropped from `engines.node` and from the CI matrix; the supported minimum is
now Node 22, the same floor markdown-parity-check already carries.

## 0.3.9 (2026-09-27)

An outside audit of this package found one more format gap mirrored from the hosted validator,
two missing CLI conveniences, an overbroad security claim and an incomplete third-party
attribution. Its finding codes are F08, V-04, V-05, SC-09 and E01.

The blockquote summary check now applies the same at-most-three-space rule as the H1 check and
the sections check. A trim-first prefix test used to erase the difference, so a code block
indented by four spaces or a tab, placed right after the title, passed as the summary.

The CLI now takes `--version`/`-V`, printing the installed package's own version from its
package.json and exiting 0, without a network read. `--help` still wins when both are given.

A fetch or network error under `--json` now carries `target`, the address given on the command
line with any user name, password and query value masked. When the underlying error names an
errno-style code, such as EAI_AGAIN, the object also carries it as `code`, read from the error's
cause first and from the error itself second. `error` is unchanged. An input validation error
still carries no `code` field.

SECURITY.md's provenance claim is scoped to versions 0.1.3 and later. Versions 0.1.1 and 0.1.2
were published from a maintainer machine before npm trusted publishing was set up for this
package, and they carry no attestation. Check the version page on npmjs.com for a given version.

The generated character-entities reference table, `NAMED_REFERENCE_DATA`, now names its source
package, its version and URL and its copyright holder in its own comment. The full MIT license
text of character-entities 2.0.2, copyright 2015 Titus Wormer, is recorded in a new
THIRD-PARTY-NOTICES.md, which ships in the tarball.

5 new tests, 89 total.

## 0.3.8 (2026-09-27)

An outside audit of this package and of the hosted validator found checks that read the format more loosely than CommonMark does, and output that could carry more than it should. This release mirrors the hosted validator in worker.js.

The H1 check now reads the heading as CommonMark does. `#  Example` and a tab after the marker pass, and `# ###`, a heading whose text is only its closing sequence, fails.

Inline code, an escaped bracket or an image no longer turns its text into a link. Links in an ordered list, after a tab, with a title or with a target in angle brackets now count.

The sections check now warns about a heading between the title and the first H2, or a second H1, and names its line.

Every link target has to parse as an HTTP or HTTPS URL with a host. `https://%` and `https://example.com:99999/` passed as absolute links before.

The content type is compared as a whole media type. `application/x-text/plain` and `text/markdownish` passed before.

`localhost.localdomain` is refused, because many hosts files point it at the loopback address.

An input error no longer repeats an address that holds `@`, `?` or `#`. The discovery targets are masked like redirect targets, every check detail is cleared of control characters, and a head longer than 65,536 characters is reported as read in part.

The CLI refuses an unknown option and a second domain with exit code 2. A missing domain returns JSON under `--json`, and `--help` exits with code 0.

On 49 real llms.txt files no summary changed. The heading rule adds a warning to the sections check of four files that already carried another warning. 12 new tests, 83 total.

## 0.3.7 (2026-09-26)

An outside retest of the hosted validator found two gaps. This release mirrors both fixes.

A path in the supplied address was dropped without a word. `validateHost("https://www.mintlify.com/docs/llms.txt")`
read `https://www.mintlify.com/llms.txt`, as the README says, but the result did not show that the
typed file was not the one checked. Both reads stay pinned to `/llms.txt` and the home page, because a
fixed path is part of the guard that keeps the validator from being used as a fetch proxy. Now the
result opens with an `info` check, `input-path`, that names the unused path. Neither the query nor the
fragment is shown, and an `info` check moves no summary and no exit code. A new export,
`enteredPath`, returns the path.

One detail in the `summary` warning covered two cases. A file with no blockquote and a file whose
blockquote comes after an introductory paragraph both read "recommended by the format (> one-line
summary), not required". The format places the summary directly after the title, so the status stays
`warn` in both cases, and the second case now names the line where the blockquote starts. A blockquote
after the first H2 or inside a fence is not read as a late summary.

Both changes mirror the hosted validator in worker.js. 3 new tests, 71 total.

## 0.3.6 (2026-09-23)

Turva's own internal audit round 19 of the hosted validator found two gaps this package still had,
and the same round changed the host check in two places.

K7-2: an accepted same-host redirect showed its target as sent, not masked. The `http-status`
check's detail for a followed redirect read "HTTP 200, followed a redirect from X to Y", and Y could
carry a query value or a fragment untouched, while a refused redirect was already masked in the
previous release. Both X and Y now go through `maskLocation`.

V6-U1: text quoted from the fetched file, today the `h1-title` and `summary` checks, kept the
bidirectional control characters U+202A to U+202E and U+2066 to U+2069. A site's own H1 or
blockquote summary could use one of these, the right-to-left override being the common case, to make
a check's detail read in a different order than the line it quotes. `validateHost` now passes every
check's detail through the new export `stripBidi` before it returns.

P3: the host check refuses two more TLDs, `arpa` and `onion`. RFC 8375 reserves `home.arpa` for home
networks, `in-addr.arpa` and `ip6.arpa` name addresses and not sites, and an onion name does not
resolve on the public web.

K7-P5: a host given with one trailing dot, such as `example.com.`, is the same host in its absolute
form. It was refused as not a public name and is now read as `example.com`. Only one dot is removed,
and a redirect target that ends in a dot is still refused.

All four changes mirror the hosted validator in worker.js. 8 new tests, 68 total.

## 0.3.5 (2026-09-22)

An outside review of the public repos found that a refused redirect could repeat credentials from
its target. A site can answer the llms.txt request with a redirect to an address such as
`https://user:password@host/llms.txt`. The fetch refused that redirect as it should, but the user
name and the password stayed in the returned `location` and in the detail of the first check, and a
shared report or a CI log would carry them from there.

A refused redirect target is now masked before it is cut to 120 characters, because a cut is not a
mask. The user name and the password are removed, the query values are masked as `***` and the
fragment is dropped. The same masking covers all four refusals: the unsafe target above, a target on
another host, a target the URL parser cannot read and the last hop of a chain that stops because it
has more than four redirects. When the parser cannot read a target, nothing tells which `@` ends the
user information, so everything up to the last `@` before the query is shown as `***`, and so is the
whole query. The new export `maskLocation` does the masking. Redirects are still refused and never
followed.

## 0.3.4 (2026-09-12)

A second outside review of the public repos found that the two v2 discovery checks read some pages
differently from an HTML parser. A differential fuzz against parse5, run while fixing those cases,
found more of the same kind, and an independent verifier of the fix found two more faults in the
same scan. This release fixes all of them.

Attribute values are now decoded the way the HTML tokenizer decodes them. `rel="described&#98;y"`
used to read as no relation, and `href="/llms.txt?a=1&amp;b=2"` was reported with `&amp;` still in
it. Named references come from the full WHATWG list and follow the attribute rule for a name
without its semicolon, and numeric references follow the replacement rules. The Link response
header is not HTML, so it is read as before.

Lowercasing and whitespace follow the tokenizer's ASCII rules. JavaScript's `toLowerCase` turns
U+0130 into two code units, which moved every index after it, so a relation after
`<title>İ</title>` was lost. A no-break space between head elements counted as whitespace, but a
parser starts the body there, so a link after it was reported even though the head does not carry
it. A carriage return inside a value is now read as a line feed, because a parser turns CRLF and CR
into LF before it tokenizes anything.

A tag now ends where the tokenizer ends it. An `=` where an attribute name is expected starts a
name, and so does a second `=` right after a quoted value, so a quote after it no longer hides a
`>`. A bogus comment or a doctype ends at its first `>`, and an end tag such as `</bodyx>` is no
longer read as `</body>`.

The search for the end of a comment was quadratic on a page that never uses the `--!>` ending,
which is almost every page. 100 KB of short comments took 770 ms, and the search is now one linear
pass.

After the fix, a differential run against parse5 across roughly 390 000 generated documents found
no more disagreements in that round, and the generators were written by two people, one of them
reviewing the fix separately. That run's generator, seeds and log were not published with this
repository, so the count is a record of what was done, not a figure this repository lets anyone
reproduce (2026-09-28: an outside re-check found the earlier wording overstated that; see 0.3.10).
The two checks still report only pass or info, and the summary line and the `--strict` exit code
are unchanged. Nothing else changed.

## 0.3.3 (2026-09-09)

An outside code review of the four repos found that the two llms.txt v2 discovery checks could
be told a link relation the page does not publish, and this release carries the fix.

`findLinkRelations` used to read `rel`, `type` and `href` with three independent regular
expressions over the whole tag, and the Link response header the same way. Neither knew where a
quoted value starts and ends, so `<link data-note=" rel='alternate' type='text/markdown'
href='/fake.md'">` reported a markdown alternate, and so did a Link header whose `title`
parameter happened to contain `rel=alternate; type=text/markdown`. Both now read null. HTML
attributes come from one forward scan that tracks quotes and keeps the first declaration of a
name, the way the HTML tokenizer does, and the Link header is parsed per RFC 8288 with quoted
strings, quoted pairs and commas inside a quoted value handled where they occur.

The two checks stay pass and info, the summary line and the `--strict` exit code are unchanged,
and a real relation reads exactly as before, quoted, single quoted or bare. What changed is that
a page can no longer claim one it does not serve.

The CI matrix now also runs Windows and Node 24, and the publish workflow refuses to run when
the version tag and package.json name different versions.

## 0.3.2 (2026-09-03)

A hostile reading of the package and of the hosted validator, round 16 of turva.dev's own
audits, found four things and this release carries them.

`--json` now answers every failure as JSON on stdout, `{"error": "..."}` with exit code 2, the
way the hosted validator answers `Accept: application/json`. Before this, a rejected host or a
failed first fetch printed plain text to stderr and nothing to stdout, so a CI step that parsed
the output as JSON got an empty document on exactly the run it needed to read.

A detail that is cut to 80 or 120 characters is now cut on a code point boundary. `slice`
counts UTF-16 code units, and a cut that landed inside a surrogate pair left a lone high
surrogate that serialises as bytes that are not valid UTF-8. The hosted validator had the same
cut on the requester's own input and served invalid UTF-8 under a `charset=utf-8` header,
measured on 3 September; both copies now share one `cut()` helper.

The two GitHub Actions workflows pin `actions/checkout` and `actions/setup-node` to commit
SHAs instead of the moving `v7` tags, so a moved tag upstream cannot run foreign code with the
publish job's `id-token: write` permission.

The README's first paragraph said the two v2 discovery checks are reported as information. They
read `pass` when the relation is there and `info` when it is not, and neither moves the summary;
the sentence now says that. The 0.1.1 entry below carries a dated correction about 0.1.0.

## 0.3.1 (2026-08-29)

A code scanning alert said the new section check runs in quadratic time on input the audited
site chooses, and it was right. The check tested every line with a regular expression that
rescanned the link target to the end of the line for each candidate on that line. A 300 kB
llms.txt built from a list marker and `[a](` repeated took 8 563 ms to read before and takes
17 ms now.

The link check had the same shape with a bound in place of a fix. Its pattern stopped a target
at 2 048 characters, which kept the pattern fast but dropped a longer target from the count, so
a file whose only link carries a very long URL was told it has no links at all. Both checks now
scan by index: every character is read once, there is no bound and no backtracking.

One behaviour changed with it. A link whose target is longer than 2 048 characters now counts
as a link. Fuzzing put both scans against the old patterns on 200 000 inputs each, and that is
the only difference either one produces.

## 0.3.0 (2026-08-29)

Six inputs that break the format used to pass. They fail or warn now, and the hosted
validator at turva.dev carries the same change, because it is the canonical copy and this
package mirrors it.

An indented line was read as a heading. The first non-empty line was trimmed before the H1
test, so `    # Site` passed as the title even though four spaces of indent make it a code
block. The line is now tested as markdown, with the three spaces CommonMark allows.

A section without a file list counted as a section. The check matched `## ` and the link
check scanned the whole file, so an H2 followed by a paragraph with a link in it satisfied
both. A section now counts when it carries a markdown list with a link in it, and the detail
line says how many of the sections do.

An entry with an empty name and a target with no host counted as a link. `[](https://x/y)`
gives an agent nothing to show and `https://` is a scheme without a host. Both warn now.

The v2 discovery checks claimed relations the page does not publish. The attribute readers
used `\b`, which matches inside `data-rel`, `data-type` and `data-href`, so a page could
pass on attributes a browser never reads. A relation without a target passed as a relation.
A media type only had to start with `text/markdown`, so `text/markdownish` passed. All three
are fixed, and a media type parameter such as `text/markdown;charset=utf-8` still passes.

Every one of the six carries a test with a positive control, and the six were run against
the old code first to prove they go red on it.

## 0.2.1 (2026-08-24)

The two v2 discovery checks now read the head a real HTML parser builds, and the code that
finds the link relations no longer uses regular expressions that a target site can make
quadratic.

Three code scanning alerts started this. One said the comment strip could leave a bare
`<!--` behind, and two said a character class that reads a tag's attributes runs in
quadratic time on input the target site chooses. All three were true. A page made of 256 KB
of unclosed `<script` tags took 2 383 ms to read before and takes 1 ms now.

The reader is one left to right scan by index. It removes comments and the content of the
script, style, title, noscript, noframes and template elements, and it stops where the head
ends: at the first text node or the first body level element, which is what the HTML parsing
spec describes in its "in head" and "after head" insertion modes. A `</head>` end tag does
not stop it, because a parser still puts link, meta, script, style, title and template into
the head element after one.

What this changes in a result: a link element that a parser moves into the body used to
count as a published relation and no longer does. Both checks stay information, never a
warning and never a failure, so the summary line and the `--strict` exit code are exactly
what they were in 0.2.0, and the eight structural checks on the llms.txt file did not move.

The behaviour was measured against parse5, a real HTML parser, on 200 000 generated
documents with four different seeds: identical on every input, in both directions. The
hosted validator at turva.dev/llms-txt-validator carries the same code and stays canonical.

## 0.2.0 (2026-08-24)

v2 of the llms.txt proposal was published on 2026-08-10. It left the file format
untouched and added discovery: a page names its markdown version with
`rel="alternate" type="text/markdown"` and the llms.txt that covers it with
`rel="describedby"`, either as HTML link elements or as a Link response header.

Two checks report those relations from the target site's home page. They report
`pass` when a relation is there and a new status, `info`, when it is not. Neither
is ever `warn` or `fail`, so the summary line and the `--strict` exit code are
exactly what they were in 0.1.8. The relations belong
to the site rather than to the file, and v2 is two weeks old, so scoring them as
warnings would have moved which files pass instead of measuring something new. How
common the relations are in the wild is not measured here and nothing claims it.

The fetch now reads two documents from the target, `/llms.txt` and `/`, each under
the same guards as before: https only, redirects only to the same host or its
www/apex twin, 8 second timeout, 256 KB cap. Nothing else is requested and the site
is still never crawled. `fetchLlmsTxt` takes `opts.path` and `opts.accept` for that
second read, and returns the response's Link header alongside the body.

The hosted validator at turva.dev/llms-txt-validator is canonical as always and
carries the same two checks.

## 0.1.8 (2026-08-04)

The 0.1.7 fix was incomplete. It bounded the label class and left the URL class
unbounded, and that class can still cross an opening bracket, so input shaped like
an unterminated link repeated over and over gave every position a fresh scan. 256 KB
of it took 6 410 ms after 0.1.7 and 6 182 ms before it, so that shape was never fixed.
CodeQL reopened the alert on the same line within the hour and it was right to.

The URL class is now bounded to 2 048 characters, which is longer than any link this
tool has any business reading, and the worst case drops to 172 ms. Behaviour is
identical to 0.1.6, measured across 200 000 fuzzed inputs on both the match count and
every captured URL.

## 0.1.7 (2026-08-04)

A ReDoS in the markdown link scan, reported by CodeQL against this package and
present in the hosted validator in the same words. The label class could cross an
opening bracket, so a run of unmatched `[` characters made the engine restart from
every position. 256 KB of them, which is this tool's own read cap, took 17,2 seconds
of CPU in one regex; after the fix the same input takes 0,5 ms. The input is fully
attacker controlled, because the validator fetches whatever URL it is given.

The label class now excludes the opening bracket as well, which makes the scan linear.
Behaviour is unchanged and that was measured rather than reasoned: across 200 000
fuzzed inputs the match count and every captured URL are identical, and the only
capture group that differs is the one this file never reads.

The CI workflow also declares `permissions: contents: read`, which it did not before.

Fixed in the hosted validator first, as the parity rule requires.

## 0.1.6 (2026-08-01)

Two corrections found by an audit of the hosted validator, mirrored here because
the hosted version is canonical.

The redirect chain now has one timeout budget instead of one per hop. `timeoutMs`
meant 8 seconds per redirect, so a file behind the maximum five hops could take
five times the value the caller passed. The budget is now taken once before the
loop and each hop gets what is left of it.

The check list said "Starts with a single H1 title". The check has never counted
H1 headings; it tests that the first non-empty line is one. The wording now says
what the code does. No behaviour change in that check.

## 0.1.5 (2026-07-26)

Documentation only. The README now states what the host check covers and
what it does not: IP literals, bracketed IPv6, ports, credentials and the
internal-use TLDs are refused before any request goes out, and every
redirect hop is checked by the same rule, but names are not resolved here,
so a public name pointing at a private address is stopped by the network
the fetch runs on rather than by this code. The repository also gained a
SECURITY.md covering the supported version, the trusted-publishing supply
chain and where to report a vulnerability. It stays out of the npm
tarball, which carries src, bin, README.md and LICENSE. No check logic
changes: src/index.mjs is identical to 0.1.4.

Correction 2026-08-16: the entry above overstates what the README says. The
README's host paragraph names IP literals, bracketed IPv6, localhost and the
internal-use TLDs; it does not name ports or credentials, although the code
refuses both (src/index.mjs rejects any port other than 443 or 80, rejects a
username or password, and re-checks every redirect hop by the same rule). The
published 0.1.5 tarball's README reads the same as the one on disk, so this
was wrong on the day it was written rather than gone stale. The README
paragraph is deliberately not being widened to match: it describes the check
as a host-shape check, which is what the code is, and claiming more there is
the direction this project avoids.

## 0.1.4 (2026-07-24)

VERSION is now read from package.json at module load, so the exported
VERSION and the HTTP User-Agent can no longer drift from the published
version (0.1.1 and 0.1.3 both shipped with a stale hardcoded string).
README and the package description now say eight checks, matching the
hosted validator page. The no-html check moved from a footnote into the
checks table as row 8. Bugs URL moved to GitHub issues (the repository
has been GitHub-canonical since 2026-07-21), and the README no longer
names a Codeberg mirror (the mirrors were removed 2026-07-24 after
Codeberg's Terms of Use change). No check logic changes.

## 0.1.3 (2026-07-21)

First release published from GitHub Actions with OIDC trusted publishing,
so npm carries a provenance attestation of where and how the package was
built. The repository URL moved to GitHub, which had become the canonical
host for the source. No check logic changes: src/index.mjs is identical
to 0.1.2, and only the version field, the repository URL and one README
sentence differ. The exported VERSION string still read 0.1.2 here, which
is the drift 0.1.4 removed.

## 0.1.2 (2026-07-21)

Check 1 now follows a redirect when the target is the same host or its
www/apex twin. Before this, a site that keeps llms.txt at the apex and
redirects www to it failed the first check even though the file was
there. The original rule refused every redirect, and that was an SSRF
control as much as a reading of the spec, so the follow is fenced in:
https only, no port, no credentials in the URL, a public hostname, at
most four hops, and the twin test on every hop. An off-site target, an
unsafe target, a missing Location header and a malformed one all still
fail the check. Four unit tests cover the new paths with a stubbed
fetch. The hosted validator at turva.dev/llms-txt-validator got the same
change the same day and stays canonical. The exported VERSION string,
which had read 0.1.0 since the first release, was corrected here.

## 0.1.1 (2026-07-18)

Restores the llms-txt-validate CLI command. npm rejected the ./-prefixed bin
path at publish time and stripped the bin mapping from 0.1.0, so 0.1.0
installs without the command. No code changes.

Corrected 2026-09-03: the 0.1.0 publish never completed, so there is no 0.1.0 on
the registry and nothing installs it; 0.1.1 is the first published version. The
two sentences above describe what npm did to the attempted 0.1.0 tarball, not
a version anyone can install.

## 0.1.0 (2026-07-18)

Never published: see the correction under 0.1.1. First release as written at the time. The seven structural checks of the hosted validator at
turva.dev/llms-txt-validator, extracted as an ES module with a CLI
(llms-txt-validate), a node:test suite, and the same JSON result shape as the
hosted endpoint.
