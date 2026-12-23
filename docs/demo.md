# Demo

The demo shows two things with an invented product, in about 15 minutes: an agent prepares a change under a released procedure, and people sign and release another change. It runs on one computer and only that computer can reach it.

## Start

You need Docker with Compose, a signed-in Claude Code and this repository. Ports 3000 and 3001 must be free. The first start builds the program, which takes several minutes and needs the internet, so do it before the day.

```bash
docker compose -f deploy/demo/compose.yaml up --build --detach
```

Open <http://localhost:3000> in Chrome or Firefox. The password is `demo-password` for everyone.

| Username | Who | Does |
|---|---|---|
| `ada` | Ada Author | Gives the agent its assignment, checks and submits its work |
| `eva` | Eva Engineer | Approves for Engineering, Risk and Regulatory |
| `quinn` | Quinn Quality | Decides at triage, approves for Quality, releases |

Use a separate browser profile or private window for each person, so that all three stay signed in.

## Part 1: the agent prepares a change

1. **Ada** opens **Assignments**, then **New assignment**. Choose the product and write what should be done:
   > Change Part A's drawing tolerance from ±0.10 mm to ±0.05 mm. Reason: the tube slipped in a trial with a prototype. There is no NCR.

   As the first assessment, write:
   > The drawing of Part A and its requirement change. The tube may be harder to insert, so risk has to be checked.
2. Press **Make key**. Follow the three steps on the page in an empty folder. When Claude Code asks whether it may use the QMS tools, allow them for this session.
3. The agent works for one to two minutes. Show **Procedures** and QP-001 meanwhile: a person wrote these rules, and the agent follows them.
4. Reload the assignment. The agent asks for the next revision of the drawing, because no record states it. Answer `C` and tell Claude Code to go on.
5. Open the Change Request that it prepared. **Ada** checks the text, answers the classification questions, fills in what is missing and presses **Submit**.
6. **Quinn** opens the request and accepts it on the major path.
7. **Ada** returns to the assignment, opens a prepared record, corrects it if needed and accepts it. Only now does a draft exist.

What to point out: the agent asks instead of inventing, every value names its source, and nothing was submitted, accepted or signed by it. **Everything the agent did** lists each step. The agent's words differ each time. It may ask something else, or more.

## Part 2: people release a change

CR-001, a thicker clip on Part B, was prepared by people up to its last signatures.

1. **Eva** opens **CR-001** from the overview. Show the plan, the evidence and the links between requirement, drawing and risk control.
2. **Eva** opens the package **Release of CR-001** on the overview. It shows each value before and after. She signs for Engineering, then for Risk, with her password each time.
3. **Quinn** signs for Quality and presses **Release**. Before the last signature, the page says what is missing and offers no release.
4. **Quinn** opens CR-001, presses **Make audit package** and downloads it. Unpack it and open `index.html`: it reads without this system.

If the agent or the network fails, show Part 2 first. It needs neither.

## Say openly

- This is a test installation with invented data. Every page says so. Never enter real records.
- The system is not validated yet, and the demo doesn't prove compliance with any standard.
- Files are not scanned for malware here, and there is no backup. The overview says that no backup has run.
- Claude Code sends what the agent reads to Anthropic. Real QMS data needs an [authorization](domain/ai-work.md) first.

## Start again

This removes everything in the demo, and the next start loads it fresh. Do it after each rehearsal.

```bash
docker compose -f deploy/demo/compose.yaml down --volumes
```

To stop without losing anything, leave out `--volumes`. If the start fails, `docker compose -f deploy/demo/compose.yaml logs load` says why.
