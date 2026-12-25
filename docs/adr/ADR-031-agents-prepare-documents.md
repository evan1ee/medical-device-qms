# ADR-031: Agents prepare controlled documents over MCP

**Status:** Accepted, built · **Date:** 2026-12-25 · **Extends:** [ADR-028](ADR-028-agents-work-on-assignments.md)

## Context

Under ADR-028, an external agent could read design records and prepare a Change Request and its engineering records, but it could not read document templates, see the authored text of controlled documents, or prepare new or updated controlled documents. Preparing new baseline records also required creating a Change Request first, even when nothing had been released yet.

## Decision

1. **Templates and documents over MCP.** An assignment exposes `list_templates`, `get_template`, `get_document` and `prepare_document` alongside the existing tools. Reading a template or document logs the exact revision read (AIW-8).
2. **No risk table data in `get_document`.** Linked tables (such as risk acceptability criteria, hazards, safety lines and overall residual risk) are returned only as placeholders naming the table, so ratings, conclusions and records marked as containing personal data are never exposed through a document read (AIW-3, AIW-7).
3. **Plain-text markup.** Authored text sections use the same plain-text markup as the screens (`**bold**`, `*italic*`, `- ` and `1. ` lists, `[KEY]` record references). The parser and writer live in the documents domain so the API validates references and pictures before acceptance.
4. **Template updates keep leftover text.** Revising a document with `takeNewestTemplate: true` moves it to the latest released revision of its template (DOC-3) while preserving any previously written text whose place the template removed (DOC-1).
5. **Pictures stay human-controlled.** Existing pictures in a document can remain when revised, but agents cannot add new pictures; people add them and preview the PDF in the draft.
6. **Baseline preparation without a Change Request.** Creating new records or controlled documents (and design review packages) no longer requires a Change Request first. Revising any already-released record still requires an accepted Change Request (CHG-1), and `change_plan` / `impact` still belong to a Change Request.
7. **Accepting stays explicit.** `prepare_document` writes a prepared record only. A person reviews the diff, edits if needed, and accepts it into a draft through the same transactional document use cases (`createIn` / `editIn`), becoming an author (AIW-1, IND-1).

## Consequences

- People can hand an intent and context to an MCP client (such as Claude Code or Antigravity) to draft both baseline and changed controlled documents while keeping approval, signing, pictures and risk conclusions human-only.
- Every `[KEY]` reference inside prepared document text is checked against what the assignment may read or reference, preventing probing of other products or personal-data-marked records.
- The plain-text markup logic exists in both `packages/contexts/documents/src/domain/text.ts` and `apps/web/src/lib/text.ts` to keep the web app free of backend package dependencies.

## Alternatives considered and why they were rejected

- **Include linked table rows in `get_document`:** would bypass the AIW-3/AIW-7 boundary and expose risk ratings and conclusions.
- **Let agents create templates:** templates are controlled settings approved by Quality; agents should fill released templates, not alter their structure.
- **Require a Change Request for brand-new baseline records:** blocks clean-start preparation of a new product's initial documentation.
