# Demo

The demo shows three things with an invented product, in about 20 minutes: an agent prepares a change under a released procedure, people sign and release another change, and one product collects its evidence for three markets. It runs on one computer and only that computer can reach it.

## Start

You need Docker with Compose, a signed-in Claude Code and this repository. Ports 3000 and 3001 must be free. The first start builds the program, which takes several minutes and needs the internet, so do it before the day. Start Claude Code once before the day too, so that its first questions are done.

```bash
docker compose -f deploy/demo/compose.yaml up --build --detach
```

Open <http://localhost:3000> in Chrome or Firefox. The password is `demo-password` for everyone.

| Username | Who | Does |
|---|---|---|
| `ada` | Ada Author | Gives the agent its assignment, checks and submits its work |
| `eva` | Eva Engineer | Approves for Engineering, Risk and Regulatory |
| `quinn` | Quinn Quality | Decides at triage, approves for Quality, releases |

Use a separate browser profile for each person, so that all three stay signed in. Private windows of one browser share their sign-in.

## Part 1: the agent prepares a change

1. **Ada** opens **AI** in the bar on the left, then **Assignments** and **New assignment**. Choose the product and write what should be done:
   > Change Part A's drawing tolerance from ±0.10 mm to ±0.05 mm. Reason: the tube slipped in a trial with a prototype. There is no NCR.

   As the first assessment, write:
   > The drawing of Part A and its requirement change. The tube may be harder to insert, so risk has to be checked.
2. Press **Make key** and follow the steps on the page, in a new, empty folder. Start Claude Code with the command shown there. Without it, Claude Code asks again for each of about twenty tools.
3. The agent works for one to two minutes. Show **Procedures** and QP-001 meanwhile: a person wrote these rules, and the agent follows them.
4. Reload the assignment. The agent asks for what no record states. Answer on the page, then write "I answered your questions. Go on." in Claude Code. It needs up to another minute. These answers fit what it asked in rehearsals:

   | It asks about | Answer |
   |---|---|
   | The next revision of drawing D-100 | C |
   | The trial, the slot that was measured or the nominal width | The slot of the prototype measured 10.08 mm. The nominal width stays at 10.00 mm. |
   | Samples and measuring equipment | Three samples as before. Engineering checks before the test whether the caliper is good enough. |
   | Anything else | Not known. Leave it open for the reviewer. |

5. Open the Change Request that it prepared. **Ada** checks the text, answers the classification questions, fills in what is missing and presses **Submit**.
6. **Quinn** opens the request and accepts it on the major path.
7. **Ada** returns to the assignment, opens the prepared design input DI-001 that is still marked **Open**, corrects it if needed and accepts it. Only now does a draft exist. Versions that the agent replaced after the answers stay in the list.

What to point out: the agent asks instead of inventing, every value names its source or is marked as having none, and nothing was submitted, accepted or signed by it. **Everything the agent did** lists each step. It often remarks that a tighter tolerance alone may not stop the slipping. It may also report that DT-001 and DI-002 don't match: DT-001 belongs to CR-001, which isn't released yet. Its words differ each time.

## Part 2: people release a change

CR-001, a thicker clip on Part B, was prepared by people up to its last signatures.

1. **Eva** opens **CR-001** from the overview. Show the plan, the evidence and the links between requirement, drawing and risk control.
2. **Eva** opens the package **Release of CR-001** on the overview. It shows each value before and after. She signs for Engineering, then for Risk, with her username and password each time.
3. **Quinn** signs for Quality and presses **Release**. Before the last signature, the page says what is missing and offers no release.
4. **Quinn** opens CR-001, presses **Make audit package** and downloads it. Unpack it and open `index.html`: it reads without this system.

## Part 3: one product, three markets

1. **Ada** opens **Markets** in the bar on the left. The tube holder is meant for the EU, the United States and China, and the page shows how far each is.
2. She opens the file of the EU. Some requirements are marked **Shown**. Open one to see the exact revision that shows it.
3. She goes back and presses **Start the file** for the United States. Every topic is still **Not decided**. Open the first one: the evidence of the EU for the same topic is already offered, but she has to decide.
4. Open CR-001 and press **Released. See from when it applies**. In the Release Decision, the Regulatory Lead answered for each authority.

If the agent or the network fails, show Parts 2 and 3 first. They need neither.

## Say openly

- The requirements of the markets are a proposal. Nobody has compared them with the law.
- This is a test installation with invented data. Every page says so. Never enter real records.
- The system is not validated yet, and the demo doesn't prove compliance with any standard.
- Files are not scanned for malware here, and there is no backup. The overview says that no backup has run.
- Claude Code sends what the agent reads to Anthropic. Real QMS data needs an [authorization](domain/ai-work.md) first.

## Start again

This removes everything in the demo, and the next start loads it fresh. Do it after each rehearsal. Numbers start again too, so take a new, empty folder for Claude Code: an old one may still hold the connection of the same name.

```bash
docker compose -f deploy/demo/compose.yaml down --volumes
```

The database is PostgreSQL 17 and the file store is [RustFS](https://rustfs.com). A demo that was first started with an earlier file store must be removed with `--volumes` once.

To stop without losing anything, leave out `--volumes`. If the start fails, `docker compose -f deploy/demo/compose.yaml logs load` says why.
