# MVP roadmap

Each step ends with something demonstrable. No dates are given, because staffing and provider choices are open.

| Step | Build | Done when |
|---|---|---|
| **0. Risk spikes** | Local sign-in and signing re-authentication, agent access over MCP with a task token, template PDF, daily digest in write-protected storage | Each works locally, with at least one real agent client |
| **1. Kernel** | Access, items, packages, signatures, links, audit trail | REL, SIG, IND, DEL, TRC and AUD kernel rules pass, including concurrent edits |
| **2. Design, risk and V&V** | Product references, inputs, outputs, FMEA, protocols, test records | The pilot subsystem's baseline is loaded and reviewed |
| **3. Documents** | Templates, linked tables, controlled files, frozen PDF | One real document is released on the test system |
| **4. Change** | CR, administrative, minor and major paths | A completed past change is replayed |
| **5. Agent work** | Tasks, snapshots, proposals, review; MCP and file fallback | Three task types work and AIW rules pass |
| **6. Go-live** | Audit package, restore test, validation report | Pilot acceptance criteria are met |

After go-live, the first real change is run on the marketed product. The product in development then tests design control from a clean start.

**Status:** Step 0 is complete; see the [results](../spikes/README.md). Step 1 is built, apart from the rules planned for later steps in [`invariants.test.ts`](../test/invariants.test.ts). It still needs the quality lead's confirmation (OD-4).

Spike code is disposable and must not become the foundation without review.
