# ADR-025: Audit package, cloud trial and go-live

**Status:** Accepted, all four parts built · **Date:** 2026-12-23 · **Extends:** ADR-009 and ADR-011

## Context

Step 6 must show that an outsider can follow a change, that lost data can be restored, and that the software is validated. The owner answered the open points in an interview.

## Decision

**Audit package**

1. **It is one ZIP file** with a start page that opens in any browser without internet, the signed PDFs, the original evidence files, and a list of all files with their hashes.
2. **It can be made once a change is released.** Follow-up actions that are still open are listed as open. A newer package can be made after closing. Earlier ones are kept.
3. **For AI tasks linked to the change, it shows accepted and rejected suggestions** with the reasons. Cancelled and unanswered tasks are only counted.
4. **Outside auditors get the package, not an account.**

**Cloud trial**

5. **The MVP is a trial with invented data,** marked as a test installation. Real pilot data stays on a computer inside the company (ADR-018).
6. **It runs on Supabase for PostgreSQL and AWS for the application, files and sealed storage,** both in the EU.
7. **People sign in with username and password only.** This was decided for the MVP, not for real records.
8. **Only an IT Admin resets passwords.** The admin checks who is asking outside the QMS and gives a temporary password. It must be changed at the next sign-in. Existing sessions end, and the audit trail records the reset. There is no email and no second factor.
9. **Company IT holds the access to the sealed storage,** not the developer.
10. **At most one day of work may be lost.** Database and files are backed up together every day to a separate account.

**Validation**

11. **The validation report is approved outside the QMS,** in the company's current document process. The QMS supplies the test evidence as a file.

[ADR-026](ADR-026-files-without-malware-check.md) decides about malware scanning.

## Consequences

- The trial shows that the installation works. It doesn't make any record official.
- An IT Admin can still sign as someone else after a reset. Only the procedure and the audit trail protect against it. The real owner notices, because the old password stops working.
- With a password only, a stolen password is enough to sign. Before real records, Quality must accept this or a second barrier is needed (OD-13).
- After a loss, people repeat up to one day of work, including signatures.
- IT is independent only if the developer cannot use IT's accounts.
- Two suppliers must be assessed before real data is stored with them.

## Alternatives considered and why they were rejected

- **One long PDF:** hard to move around in. **Packages only on screen:** every auditor needs an account.
- **Package only after closing:** auditors wait for follow-up actions. **At any time:** an unfinished package could be taken for the final one.
- **All AI material:** long, and drafts reach outsiders. **Only what was used:** hides that people also said no.
- **Read-only accounts for auditors:** extra access to build and protect.
- **Company server:** more work for one operator. **AWS only:** gives up Supabase, although it means one supplier less.
- **Company accounts or app codes for sign-in:** stronger, but not needed for a trial with invented data.
- **A second person confirms each reset:** prevents misuse, but was left to the procedure.
- **Continuous backup:** loses only minutes, but costs more and makes a matching restore harder.
- **Approving the report inside the QMS:** relies on signatures that are not validated yet.

## Details accepted by the owner

The owner reviewed and accepted these before part 1.

- The restore is tested before the trial, before go-live and once a year.
- The IT Admin should be someone who never signs records.
- Start page in English. The package names files that were not checked for malware. This comes with part 2, when such files can exist.

## Details added while building part 1

The owner reviewed and accepted these before part 2.

- **Anyone who is signed in can make and download a package.** Making one is in the audit trail with its hash. Downloading is not recorded, as for other files.
- **The company decides who receives it.** The screen reminds people that it names persons and may hold confidential files. The start page names records marked as containing personal data.
- **It covers merged requests too,** and tests, deviations and design reviews of the released content, with every version.
- **The exact signed content is included as files.** Anyone can recalculate a signed hash from them, without the QMS.
- **The audit trail is a second page.** It shows all entries about the records involved, also those from before the change.
- **Previous revisions are shown beside the new ones** with what changed. Their old files are not included.
- **The system lists facts, not judgments,** such as a failed test, a risk control without a conclusion, or a record that was replaced since.
- **A file that is blocked because of malware, or no longer matches its hash, is left out and named.** If malware is found later in a file of an earlier package, that package is blocked too.
- **If recorded content or a signed PDF no longer matches its hash, no package is made,** and Quality is told to look.
- **The evidence files of one package may have 500 MB together.** A larger change is refused with a message.
- **The nightly file check also covers audit packages.**

## Details added while building part 2: accounts

The owner reviewed and accepted these before part 3.

- **The QMS makes the temporary password** and shows it once. The IT Admin cannot choose one.
- **An IT Admin cannot reset, deactivate or reactivate their own account.** Another one does it, so one always remains. The screen warns when there is only one, because nobody could help that person after a lockout.
- **A deactivated account can be reactivated.** A second account for the same person would count as a second person when independence is checked. A new account with the same full name is therefore refused.
- **The screen warns when an IT Admin is also in the approver list.** It doesn't prevent it.
- **When an account is deactivated, keys its owner made for AI assistants stop working.**
- **The page of an account shows how it was managed,** with reasons, but not sign-ins or signatures.
- **Names and the IT Admin role cannot be changed on an existing account.**
- **The approver list and delegations still have no screens.** They are changed through the API and, for the list, a package that Quality approves.

## Details added while building part 4: validation evidence

The owner reviewed and accepted these after part 4.

- **A version is one commit.** Evidence is made only for a version without uncommitted changes.
- **One command makes one file** with every rule, its tests and the results. It opens in any browser without internet.
- **Anything unclear makes the file unusable for a release:** a failed test, a test that could not run, or a rule without a passed test. Only the trials with a real AI assistant may be missing, and they are named.
- **The server builds its programs itself from the same version.** They are not the very same files as in the test, and system packages such as Chromium can be newer. An installation check on the server covers this and shows the versions. The alternative was to test one image and copy it to the server. It is stricter, but needs an image store and about 600 MB for each version.
- **Every page shows the version,** and so do audit packages. The audit trail records when another version started.
- **The report template is a Word file.** It holds no results, only fields, ten steps for people, and the known limits for the company to accept or not.
- **Someone who did not develop the QMS reads a sample of the tests,** because an AI assistant helped to write both the software and its tests.
