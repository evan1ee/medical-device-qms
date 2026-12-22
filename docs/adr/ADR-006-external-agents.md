# ADR-006: External agents and human review

**Status:** Accepted · **Date:** 2026-12-22

## Context

The QMS needs AI assistance without giving AI control of official records or requiring its own AI API in the first release.

## Decision

Users run external agents, which receive frozen context and submit proposals. People review by risk: item by item for requirements, risks, impacts and conclusions; by section for prose. Cloud AI is allowed under company controls. The architecture review recommended running AI inside the QMS; the project owner chose external agents.

## Consequences

- No AI provider, key or orchestration to operate.
- Model identity and extra sources are declared, not proved.
- Tool choice and personal data rules depend partly on company procedure.
- Human review carries more of the safety argument.
- A built-in agent can later use the same contract.

## Alternatives considered and why they were rejected

- **AI inside the QMS:** better control and records, with more to build and operate.
- **Review of the whole document only:** fast, but likely to become rubber-stamping.
- **Item-by-item review of everything:** likely to cause click fatigue.

## Details still proposed

MCP first with file fallback, only three MCP operations, the three task types, and a human first assessment before hazard or impact work.
