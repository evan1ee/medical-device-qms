# Foundational principles

This page is a summary. The linked document is authoritative for each principle.

| # | Principle | Authoritative home |
|---|---|---|
| 1 | **AI-era smart typist.** AI prepares; people verify and approve. | [AI work](domain/ai-work.md), AIW rules |
| 2 | **External agents first.** MCP and file handoff share the same contracts. | [ADR-006](adr/ADR-006-external-agents.md), [AI work](domain/ai-work.md) |
| 3 | **The QMS is the authoritative system of record.** Agent output, exports and local copies are not. This applies once the system is validated and approved for use. | This page |
| 4 | **FMEA Lines are individual Controlled Items.** | [Risk model](domain/risk-model.md) |
| 5 | **Released content is immutable.** | REL-1 |
| 6 | **Signatures bind to exact content.** A signature covers the exact content that is then released. | SIG-1, SIG-2 |
| 7 | **Audit entries are transactional** and protected by daily sealed digests. | AUD-1 to AUD-3, [ADR-008](adr/ADR-008-audit-integrity.md) |
| 8 | **Documents are template-based** with structured content blocks. | [ADR-003](adr/ADR-003-document-content-model.md) |
| 9 | **Minor changes use two gates; major changes use three.** | [Change workflow](domain/change-workflow.md) |
| 10 | **One real design-change lifecycle proves the MVP.** | [Product scope](product.md) |

Rule IDs are defined in [Invariants](invariants.md).

## Documentation rules

1. **Code becomes the specification.** Each invariant should become an executable test. Once it has one, the test is authoritative for detailed behavior and the prose stays a short summary.
2. **One home per decision.** Link instead of repeating.
3. **ADRs preserve reasoning,** including rejected alternatives and why.
4. **No invented decisions.** Unresolved matters stay **OPEN** in [Open decisions](open-decisions.md).
5. **No implementation before the owner starts it.** Only disposable [risk spikes](../spikes/README.md) exist so far; there is no application code, migration or infrastructure.
