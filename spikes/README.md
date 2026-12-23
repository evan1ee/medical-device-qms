# Step 0 risk spikes

Disposable experiments with invented data. **This is not production code** and must not be copied into the application without review. Test names use invariant IDs to show what was explored; they do not count as validation evidence.

## Results (2026-12-22)

| Spike | Question | Answer |
|---|---|---|
| **1. Signing** | Can local accounts support re-authentication for one signature? | Yes, on PostgreSQL 17. One confirmation gives one signature, even under parallel attempts |
| **2. Agent handoff** | Can a real agent work through MCP with a token for one task? | Yes. A scripted client and Claude Code both completed it; file handoff uses the same checks |
| **3. PDF** | Can a template with linked tables become a reliable PDF? | Yes. 210 rows over 15 pages, each present once, with repeated headers and page numbers |
| **3b. Pictures and long tables** (for Step 3) | Can one PDF hold pictures, very long tables and landscape pages? | Yes. 2000 rows over 154 pages took about 3 seconds, each present once. Wide tables get landscape pages inside a portrait document |
| **4. Audit digest** | Can a daily digest reveal changed audit entries? | Yes. Editing, deleting and backdating sealed entries were all detected |

## Findings to carry into Step 1 and later

1. **An administrator can reset a password and sign as that user.** The test demonstrates it. OD-13 must be decided before real signatures.
2. **A PDF cannot be regenerated identically.** The text is the same, but the file hash differs. Store the signed PDF; never rebuild it.
3. **The seal must wait for unfinished transactions.** Otherwise a slow one could add an entry behind the seal. The spike uses a brief table lock, which delays writers while it waits.
4. **Write-protected storage protects versions, not names.** Someone can still place a newer version or delete marker over a digest. Verification must read the original version and report the extra one.
5. **Changes made before the daily seal are not detected.** This is the accepted limit in ADR-008, confirmed by a test.
6. **The MCP library does not check host, origin or token.** The application must do so before passing on a request.
7. **A failed sign-in limit must count before checking the password.** Counting afterwards would let parallel guesses exceed it.
8. **The browser that makes the PDF does not report damaged pictures.** It leaves a gap. The program must check each picture itself.
9. **A photo's private details, such as its location, can reach the PDF.** This happens when the browser does not have to turn the photo. They must be removed from the copy used for the PDF, while the original stays unchanged.
10. **Photos make large PDFs.** Twenty photos of 12 megapixels gave 49 MB. Part 2 of Step 3 needs a limit or smaller copies.

## Not proved

- Agent clients other than Claude Code, or a remote connection over HTTPS
- Reliable resistance to hostile text: in one run the agent noticed and reported it, but the real protection is that no harmful operation exists
- The production storage provider's write protection; the test used a local S3-compatible server
- Attachments and Asian scripts in PDFs
- Whether account lockout allows someone to block a colleague deliberately (part of OD-13)

## Run

Needs Linux x64, Node.js 22.18 or later, Playwright 1.63 with Chromium, `pdftotext`, and Versity S3 Gateway. The tests download PostgreSQL 17 through npm and start temporary servers on this machine only.

```bash
npm ci
```

```bash
VERSITYGW=/path/to/versitygw npm test
```

The real agent check uses the signed-in Claude Code account and its usage allowance:

```bash
node 02-agent-handoff/real-client.ts
```
