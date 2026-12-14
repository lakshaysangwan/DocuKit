# DocuKit — handoff for the coordinator session

Rewritten 2026-10-23 at the end of the second coordinator session (11–23 October); brought up to date
2026-10-26 at the end of the third (24–26 October), which stopped at Lakshay's request after T3. The next session
runs as a **coordinator** that gives every task to a sub-agent, **one sub-agent at a time**, and ships
each verified task to production. This file is the brief; `WORKLOG.md` is the running log (read it
from the 2026-10-11 heading); `docs/design/tool-workspace.md` is the workspace design.

Read sections 1–5 before spawning anything. Section 6 is the queue.

---

## 1. Where things stand

- **Production** is `https://docukit.uk`, deployed by Cloudflare Pages from `main`. Builds now start
  up to ~10 minutes after a push; allow 15 minutes before calling a deploy stuck.
- **`main` is `f8ea433`** (2026-12-04). Everything in `WORKLOG.md` through N4 (2026-11-28) is pushed,
  verified in a clean worktree and checked on the live site.
- **In flight (fifth session, started 2026-12-04)** — see section 6 "Now":
  - N2 One-Time Note — committed `fd3d07d` on `task/n2-one-time-note` (worktree `docukit-wt/n2`),
    based on the pre-N4 `abe536e`; being rebased onto `main` and re-tested, then the gate.
  - N5 Black out / blur a photo — was uncommitted in `docukit-wt/n5` (`task/n5-black-out-image`);
    being finished, tested and committed, then the gate.
- Empty leftover folders under `D:\Project\docukit-wt\` (`verify`, `ci1`, `*-out`) are harmless;
  verify agents use `verify-<task>` folders.
- **The main tree** at `D:\Project\DocuKit` shows only `.claude/settings.local.json` in `git status`
  (never stage it). Since F8 the generated fixtures under `tests/e2e/fixtures/files/` are git-ignored. `remediation/phases-0-3` is an old unused branch.
- **CI** (`.github/workflows/ci.yml`): job `ci` = typecheck, lint, unit tests, build, Lighthouse
  (non-blocking), `npm audit --audit-level=critical`; job `e2e` = Playwright suite sharded into 9 jobs (Chromium+mobile ×2, Firefox ×3, WebKit ×4) in the Playwright Docker image against a production build, ~15 min (CI3). `gh run list --branch main --limit 5`.
- **Stack:** Astro 7 (static output) + React islands + Tailwind 4, Vite 8. PDF work via pdf-lib,
  pdf.js, MuPDF and qpdf (all WASM, in Web Workers). Image codecs via jSquash; HEIC via `heic-to/csp`.
  Cloudflare Pages Functions in `functions/` back the view-once tool.

---

## 2. Standing instructions from Lakshay

1. **Ship verified work straight to production.** Verify, commit, push to `main`, confirm on
   docukit.uk, move to the next thing. Do not stop to ask between changes.
2. **Never show the word "free"** in visible copy: titles, descriptions, headings, FAQs, share images.
   The no-cost signal lives only in structured data (`offers.price: 0`). No hidden keyword text.
3. **Only claim what the tools really do.** Read the code before writing any feature claim; existing
   copy is not evidence. The parity gate (`tests/e2e/parity`) enforces that every bullet in
   `tools-registry.ts` is accounted for in `coverage.ts`.
4. **Keep the privacy promise.** The privacy page says no analytics or tracking scripts. The CSP
   blocks the Cloudflare Web Analytics beacon on purpose; Lakshay will switch the beacon off in the
   Cloudflare dashboard himself. Do not allowlist it.
5. **Explain plainly.** Lakshay is comfortable in the codebase but newer to infrastructure; give
   step-by-step instructions for anything he has to do in a dashboard.
6. Commit messages: a short imperative subject that says what changed for the user, a body that says
   why, ending with the `Co-Authored-By:` line the session supplies.
7. **At most two sub-agents at a time** (since 2026-11-27: "you can run 2 agents in parallel"; it was
   one at a time from 2026-10-11 for token cost). Build and verify agents run on Sonnet. See section 4.
8. **Keep the notes current** (2026-12-04): log what is to be done and what is done here (section 6)
   and in `WORKLOG.md` as the work moves — when a task starts, when it ships, when something is queued.

Lakshay tests the live site himself and reports what he finds, usually with a screenshot or one of his
own files. Those reports are where T4, T14 and most of the current queue came from. The practice so
far when a task needs one of his files: the agent reads it in place and never copies it into the repo,
commits it or quotes its content.

---

## 3. How to verify and ship (the procedure that worked)

```bash
cd /c/ && cd "D:/Project/DocuKit"                  # exact case — see gotchas
npm run typecheck && npm run lint && npm test      # lint: 0 errors, 3 known warnings; 94 unit tests
npm run build                                      # ~12s on Astro 7
node scripts/serve-dist.mjs                        # serves dist/ on :4322 WITH the real _headers/CSP
E2E_BASE_URL=http://localhost:4322 npx playwright test <specs> --project=chromium --reporter=line
```

- Always test against the **production build via `serve-dist.mjs`**, not `astro dev`: it applies
  `dist/_headers`, so a CSP that breaks a tool breaks the test. (That is how the HEIC regression was
  eventually caught.)
- **Push only what CI will pass** (Lakshay, 2026-12-04: "only push if builds gonna succeed"). The gate
  includes CI's own last step, `npm audit --audit-level=critical`, and before every push the coordinator
  checks `gh run list --branch main --limit 3` is green. CI went red on every push from `a46305a`
  (2026-12-04) because a critical advisory for `cross-spawn` (dev-only: ESLint, unused `@vite-pwa/astro`)
  was published — not our code; fixed by a lock-file-only update (`npm audit fix --package-lock-only`).
- **Pre-push gate**, run by a verify agent from a clean worktree of the exact commit: the whole
  non-visual suite on Chromium (`--grep-invert "visual regression"`), plus `tests/e2e/tools
  tests/e2e/guards tests/e2e/xbrowser tests/e2e/ux tests/e2e/workspace tests/e2e/a11y` on Firefox and
  WebKit (workspace + a11y added 2026-12-05: CI runs them on Linux WebKit and an axe failure there
  slipped past a gate that skipped them), plus the `mobile` project,
  plus the visual specs on Chromium. At `491dcb4` that is about 354 tests on Chromium, 357 across
  Firefox and WebKit, 22 mobile, 9 visual and 94 unit. A verify agent took 20–35 minutes this
  session, gate and live check together.
- **After pushing, check the live site**, not just CI: load the changed pages in Playwright against
  `https://docukit.uk` and run the changed tool end to end, reading the downloaded file.

### Worktree for a task agent (the brief that worked, verbatim)

```bash
WT="D:/Project/docukit-wt/<id>"
git -C D:/Project/DocuKit fetch -q origin
git -C D:/Project/DocuKit worktree add -b task/<id>-<slug> "$WT" origin/main
cd "$WT" && cmd //c "mklink /J node_modules D:\\Project\\DocuKit\\node_modules"
node scripts/sync-pdfjs-worker.mjs        # REQUIRED — see gotchas
```

When it finishes, the agent stops its server and removes **only the junction**, leaving the worktree:

```bash
cmd //c "rmdir D:\\Project\\docukit-wt\\<id>\\node_modules"
ls D:/Project/DocuKit/node_modules | wc -l     # must still be populated (746 entries on 2026-10-11)
```

`rmdir` only. A recursive delete of a worktree that still has the junction deletes the real
`node_modules`. The coordinator checks that `<worktree>/node_modules` is gone before running
`git worktree remove --force "$WT"` — as a hard stop in the same command
(`[ ! -e "$WT/node_modules" ] && git worktree remove --force "$WT"`), never a printed warning. Ignoring
that emptied the real `node_modules` on 2026-12-04 (recovered with `npm ci`).

### Clean worktree for the verify agent (tests exactly what is committed)

```bash
WT="D:/Project/docukit-wt/verify"
git -C D:/Project/DocuKit worktree add -q --detach "$WT" <sha>
cd "$WT" && cmd //c "mklink /J node_modules D:\\Project\\DocuKit\\node_modules"
node scripts/sync-pdfjs-worker.mjs
npm run build && PORT=4323 node scripts/serve-dist.mjs &
E2E_BASE_URL=http://localhost:4323 npx playwright test ... > gate-chromium.log 2>&1
# teardown — stop the server, junction FIRST, then the worktree:
cmd //c "rmdir <full windows path>\\node_modules" && git -C D:/Project/DocuKit worktree remove --force "$WT"
```

### Integration (coordinator)

The task branch is already rebased on `origin/main` and the verify agent passed exactly `<sha>`:

```bash
git -C D:/Project/DocuKit push origin <sha>:refs/heads/main
cd /c/ && cd "D:/Project/DocuKit" && git merge --ff-only origin/main
```

Then the live check, then the `WORKLOG.md` entry (its own commit on `main` in the main tree, pushed),
then worktree and branch cleanup.

### Gotchas that cost time

- **pdf.js assets are gitignored** (`public/pdfjs/{standard_fonts,cmaps,wasm,iccs}`) and copied by
  `postinstall`. A worktree that reuses `node_modules` must run `sync-pdfjs-worker.mjs`, or nine
  WebKit PDF tests fail on a font 404 that looks like a real regression.
- **`sync-pdfjs-worker.mjs` leaves `public/pdfjs/pdf.worker.min.mjs` modified** (line endings only) in
  a worktree. Never stage it.
- **Every file under `tests/e2e/fixtures/files/` is generated** by `tests/e2e/fixtures/generate.ts`
  from Playwright's `globalSetup`, including the untracked ones. Since F8 the folder is git-ignored and none are tracked; a clean checkout generates all of them. New fixtures are added to `generate.ts` (seeded, so identical on every run), not checked in.
- **A lower-case drive letter in the shell's working directory** (`d:\…`) makes `npm test` fail in
  every file with "Cannot read properties of undefined (reading 'config')". `cd /c/ && cd
  "D:/Project/DocuKit"` fixes it. It happens after an agent is resumed.
- **WebKit "waiting for event download" timeouts appear under load** and pass when the spec runs
  alone. They hit Page Numbers and Crop PDF this session while other agents were testing. Run the gate
  with nothing else running; re-run a failing WebKit download test solo before calling it a regression.
- **The scratchpad directory is shared between agents.** One agent overwrote another's throwaway
  script. Tell each agent to use its own subfolder.
- **`npm install` mutates the shared `node_modules`.** Run through a junction it changes the real one
  for every worktree, so never run it while anything is testing. A task that needs a new package says
  so before installing it.
- **Git Bash heredocs** containing JS template literals or stray quotes fail to parse. Write edit
  scripts to a file with the Write tool and run them with `node`.
- **GitHub:** `gh` is installed and logged in as `lakshaysangwan`, so use `gh run list` / `gh run view`
  for CI. The unauthenticated API (60 requests/hour) is no longer needed; still do not poll in a loop.
- **Line endings:** files are LF in git, some are CRLF on disk. Preserve whatever the file uses.
- **Known flaky tests** (pre-existing, not regressions): `a11y/keyboard.spec.ts` keyboard reorder on
  Chromium; `ux/large-file.spec.ts` on WebKit (`EBUSY` unlinking a temp file on Windows). CI runs with
  `retries: 2`.
- **A green suite is not proof the output is right.** The old Compress PDF compare-slider test passed
  on a black page, and Protect PDF's tests passed while the permission checkboxes did nothing. Tests
  for a tool must read the downloaded file (pixels, `/P`, content streams), not only the screen.
- Astro's `trailingSlash` is deliberately left at the default: every URL the site emits has a trailing
  slash, but dev/preview accept both so tests can `goto('/merge-pdf')`.
- **Worktrees live under `D:/Project/docukit-wt/<task-id>`, never under `%TEMP%`.** Windows cleaned
  Temp mid-task on 2026-10-20 and deleted a worktree's files (the commits survived).
- **Laptop sleep pauses runs.** One gate took 8 hours of wall time with nothing failing.
- **Cloudflare Pages build delay:** a build can start ~10 minutes after the push; allow 15.
- **Cloudflare-injected scripts on the live site** (the Web Analytics beacon the CSP blocks, and the
  bot-detection `/cdn-cgi/challenge-platform/.../jsd/oneshot` script) make live runs fail their "no
  console errors" checks. Count those as passes.
- **The Playwright line reporter can hang after the last test** (seen once on WebKit). If a step
  stalls >10 minutes after its last test, stop only that run's own processes and re-run what has no
  result. Never kill the user's own Firefox (Program Files).
- **dnd-kit** swallows clicks ~50 ms after a drop and attaches its keyboard listener a tick after
  Space; tests must wait for both.
- **`signature_pad` throttles moves at 16 ms**; pace synthetic moves ≥20 ms.
- **The suite runs with reduced motion**; animations do not play in tests.

---

## 4. Coordinator protocol

These are the rules in force (Lakshay's, as of 2026-10-23).

- **The coordinator does no work itself.** It briefs and spawns sub-agents, reads their reports,
  rebases/merges and pushes to `main`, logs in `WORKLOG.md`, keeps section 6 current, and talks to
  Lakshay.
- **At most two sub-agents at once** (e.g. two task agents on separate worktrees and server ports, or
  a task agent plus a verify agent). Treat WebKit download timeouts during overlapping runs as load
  until re-run alone.
- **Per task:** task agent (own worktree and branch) → a **fresh** verify agent runs the gate in a
  clean worktree → coordinator pushes to `main` → **the same** verify agent checks the live site →
  coordinator logs it in `WORKLOG.md` and updates section 6 → next task.
- **Effort and model:** medium at most, Sonnet. Task agents medium; verify and doc agents low.
- **Keep going through the queue until Lakshay says stop.** There is no self-initiated handoff at
  half context; that rule is gone. If Lakshay raises something while an agent runs, queue it.
- **Worktrees** under `D:/Project/docukit-wt/<task-id>`, never under `%TEMP%`.
- **Verify agents:** if a Playwright step stalls >10 minutes after its last test, stop only its own
  processes and re-run what has no result; never kill the user's own Firefox (Program Files). Live-run
  "no console errors" failures caused by Cloudflare's injected scripts count as passes. Allow 15
  minutes for a Cloudflare build before checking the live site.
- **Rules for the work:** copy says only what a tool really does and never shows the word "free";
  tests read the downloaded file, not just the screen; new fixtures go in `generate.ts`.

---

## 5. What has shipped (all live)

The headline: **all 20 tools run in the shared workspace** (W13–W15 finished the image tools)
(`src/components/islands/workspace/`). `docs/design/tool-workspace.md` is the design; the component
contract lives in the files themselves; `tests/e2e/workspace/migrated.ts` lists migrated tools.
Commits, verification figures and per-task notes are in `WORKLOG.md`.

- **T0** — source-check batch: Split/PDF to Image thumbnails, Watermark pages and layer, Page Numbers font, Image to PDF units, Sign on all pages.
- **T4** — Compress PDF no longer blackens pages or garbles images (allow-list of image shapes).
- **T14** — Protect PDF writes the ticked permissions; separate open/permissions passwords; restrictions-only mode.
- **T11** — homepage tool search.
- **T16** — Crop PDF handles, cursors, keyboard nudging, size readout.
- **T15** — PDF to Image hands over the images without a forced ZIP (`MultiFileDownload`).
- **W1** — workspace step 1a: `src/lib/pdf/` document handle, page geometry, render scheduler; one shared `PDFWorker`.
- **W2** — the workspace itself, and Sign PDF in it.
- **W3** — Image to PDF in the workspace (true-proportion page previews, Orientation Auto).
- **T19** — Edit PDF in the workspace with resizable objects.
- **T1** — Merge PDF page-level view.
- **T2** — Split PDF shows the document and the result in every mode.
- **T12** — Compress PDF with a quality preview and `CompareView`.
- **W4** — Watermark PDF. **W5** — Add Page Numbers. **W6** — Crop PDF. **W7** — Rearrange / Rotate.
- **W8** — PDF to Image. **W9** — Redact PDF. **W10** — Protect and Unlock PDF. **W11** — Digital Signature PDF.
- **W12** — Compress Image with the new shared `workspace/ImageStage.tsx` and `CompareView`.
- **W13** — Resize Image. **W14** — Convert Image. **W15** — Lock Image and View-Once (two View-Once security fixes).
- **CI1, CI2, CI3** — CI green again; Linux WebKit black page renders fixed; e2e sharded to ~15 min; Firefox HEIC-cancel crash fixed.
- **F1** — signature fonts with Latin letters. **F2** — signature picked out of an uploaded photo. **F3** — sign all or chosen pages, linked copies.
- **F4** — result gallery, Sign legal FAQ, search synonyms. **F5** — Fit Image page size, phrase-only redaction. **F6** — Compress PDF dedupe, real DPI, soft-masked images.
- **F7** — Watermark drag-to-position. **F8** — copy-truth sweep, free-word guard, fixtures untracked. **F9** — search test retry pattern, design doc refresh.
- **T3** — HEIC / AVIF / GIF / BMP in every tool that takes an image, `.heic` recognised by extension.

Dropped: workspace step 1c (splitting `pdf-worker.ts`) — it only served parallel agents.

---

## 6. Queue

### Now (updated 2026-12-15)

**2026-12-15 (sixth session):** WF1, F2, F3, S7, F1 and S8 are **live** (`3b8a7c0`, then `598863b`; see WORKLOG "2026-12-15 — sixth coordinator session"). Branches stack: F4 sits on `598863b`, L3 on F4.

| Task | State |
|---|---|
| F4 image-tool fixes | **Built, waiting for its gate** (task/f4-image-fixes, tip `43cc0cb`): size targets also shrink pixels and say so (tick box, on by default on the 100/50 KB pages); Blur/Pixelate/Black Out in the worker (12 MP at 4x throttle: 57/40/44 s → 1–5 s; browser JPEG q90); Compress keeps each image's format; Convert defaults to PNG for JPG and JPG for everything else (coordinator's choice, Lakshay may change it); Lock Image 8+ chars or a tick; unsupported-file message lists formats; 44 px targets, 2-line hint, phone landscape layout; GPS note when Compress returns the original |
| L3 Locked PDFs in every tool | **Building** (task/l3-locked-pdfs, on F4): inline password, unlock in memory, re-lock with the same password and /P bits, link to Unlock PDF via the handoff |
| F3b AVIF offline on WebKit | **Queued**: F3 only shows the plain message; find the real failure first, then decide whether to hide AVIF offline |
| Decisions taken by default (Lakshay may overrule) | Crop refuses margins that leave nothing (spec said clamp); Merge always keeps bookmarks (switch removed); Convert default as above; PNG with a size target saves JPEG |
| Cleanup waiting on Lakshay | Worktrees `D:/Project/docukit-wt/verify` (junction still inside: rmdir it first) and `verify3` (junction gone, Windows refused the delete): their agents were blocked; Lakshay was given the commands |

**Everything built this session is live** (see WORKLOG from "2026-12-04 — fifth coordinator session"): N5, N2, the CI audit fix, M1 phone scrolling, L1 Lock Image, M3a offline honesty, the big batch (M2, N6, N7, D1, View-Once pages + preview card + sender tip, Persian page, three guides, phone photo-to-PDF pages, Signature to Transparent PNG, brand JSON-LD, Discord + unsee.cc pages, early-typing fix), M3b and V7. CI is green on main; only the main worktree remains; shared `node_modules` synced (`npm ci`, cross-spawn 7.1.2).

| Task | State |
|---|---|
| S2 ranking research | **Done** (2026-12-05; private notes `D:/Project/docukit-wt/data/seo-ranking-plan-2026-12-05.md`). Head terms not winnable soon; win long-tail "without uploading / offline" queries, convert queries we already rank for, earn links. Proposed to Lakshay: S3 (titles lead with "nothing uploaded", View-Once "Before you send it" links, redaction guide direct answer), S4 ("Prove it yourself" block on every tool page + real depth on the 5–6 top-impression tool pages, split vs extract / pdf-to-jpg vs pdf-to-image differentiated), S5 (agent prepares AlternativeTo / awesome-list / OpenAlternative submissions + a dev.to write-up for Lakshay to post); Lakshay posts the launch post. Results check (S2b, 2026-12-05): Google could not be read directly; another engine did not show docukit for any of 13 queries (it also missed our #2 View-Once query, so it is not Google). Confirmed thin competition for "without uploading" / "permanently remove sensitive text" and a brand collision with docukit.dev |
| SEO batch (S1, S5, L2, S3, CI4) | **Live** 2026-12-05 (`33e8467`): see WORKLOG. Lakshay to submit the listings in `docs/outreach/listings.md` and post the launch post when ready |
| S4 pilot | **Live** 2026-12-05 (`ad2c33f`): "Check that nothing is uploaded" on Crop, Compress PDF, Redact; Split vs Extract and PDF to Image vs PDF to JPG told apart. Roll the section out wider only if the 3 pages move in Search Console (check with the 4–8 week export) |
| QA round (2026-12-05) | Lakshay asked for senior QA on every option, devices, real simulation and long chained workflows. QA1 **done** (0 blocker, 3 major, 8 minor, 6 polish), QA2 **done** (0 blocker, 2 major, 5 minor), QA3 **done** (0 blocker, 3 major, 8 minor, 6 polish; `qa3/report.md`); QA4 (9 chains) **done** — private report `D:/Project/docukit-wt/qa-2026-12-05/qa4/report.md`: M1 every tool silently breaks a digital signature, M2 Blur on 12 MP photo 74 s on low-end + file grows, M3 Compress Image turns JPG into WebP by default; 6 minor |
| WF1 Continue with this file | **Building** (task/wf1-continue): Lakshay chose result-screen chips + confirmation in the next tool; file kept in this tab's IndexedDB as ArrayBuffer (WebKit cannot store Blobs), fragment token, deleted on use, 10-min expiry. Includes M1 signature warning, Remove Metadata false message fix, one-suffix file names |
| F1 page tools fixes | **Building** (task/f1-page-leak) from QA1 (private report `D:/Project/docukit-wt/qa-2026-12-05/qa1/report.md`): **QA1-01 privacy — pages removed or not picked stay inside the output** (Split/Extract/Delete, Rearrange delete, Merge leave-out; pdf-lib copyPages drags link targets in as orphan pages); QA1-02 fields and bookmarks dropped by Split/Rearrange/Merge; QA1-03 Crop accepts margins bigger than the page; QA1-04 Merge blank page always A4; QA1-05 Merge claims bookmarks kept but the option is off. QA1 minors (target-size coarseness, Latin-1 watermark, huge image watermark, landing modes, rounding…) queued for a later batch |
| F2 QA2 fixes | **Building** (task/f2-qa2-fixes) from QA2 (private report `D:/Project/docukit-wt/qa-2026-12-05/qa2/report.md`): M1 PDF to Image promises sizes past the canvas limit then shows a raw out-of-memory error (+ rerun the 250-page low-end crash alone); M2 Remove Metadata leaves author/title in page-level XMP; EC certificate message; scan hint in Redact; tiny-image page in Image to PDF; .jpg extension |
| L3 Locked PDFs in every tool | **Queued after WF1** (Lakshay, 2026-12-05; same loading code): a locked PDF dropped into any PDF tool asks for its password inline, is unlocked in memory, processed, then locked again with the same open password and the same restrictions; result says "Still locked with the same password. To remove the password for good, use Unlock PDF" (link carries the file via WF1). Separate permissions password: optional field; if empty, restrictions kept and the open password also becomes the permissions password, said plainly. Restrictions-only files: restrictions re-applied. Uses the existing qpdf engine. Tests read the output: still encrypted, same password opens it, same /P bits |
| F3 Offline banner + offline errors | **Building** (task/f3-offline): shared OfflineBanner (amber on View-Once/Note + recipient pages, slim note on other tools only when a needed part is not downloaded, "Back online."), plain message instead of "Failed to fetch dynamically imported module" / "Worker error" (QA3 M3), AVIF offline on WebKit (m2), one offline message instead of three (m7) |
| F4 image-tool fixes | **Queued** (next free slot): 100 KB / 50 KB targets also shrink pixels when needed (QA3 M2); Blur/Black Out speed + JPEG q≈90 (QA4 M2); Compress/Convert default to the input format, not WebP (QA4 M3, QA3 p2); Lock Image password ≥ 8 or tick (m3); unsupported-file message says what works (m4); 44 px tap targets (m5); 2-line hint (m6); big-phone landscape layout (m1); Compress-kept-original GPS note (m8). Then QA1 minors |
| Domain | Lakshay suggested moving to a lakshaysangwan.dev subdomain; recommended against (rankings reset, subdomain has no authority, name is not the bottleneck) — awaiting his reply |
| S6 Split opens on "Split by Range" | **Proposed** (from S4): /split-pdf/ and /extract-pdf-pages/ both open the tool in Extract Pages mode, so the pages look the same until a mode is picked. Small in the tool, medium in tests (many split specs assume the default) |
| Dropped as waste (2026-12-05) | Depth on head-term tool pages, page-speed work without a measured problem, more exam pages, Indonesian page now, chasing "crop pdf"/"pdf to jpg", a PKCS7 tool |
| NAME | Two research rounds (private notes: `D:/Project/docukit-wt/data/name-search-2026-12-05.md`) found no name clearly better than Docukit (best: Fadepeek 7.5, Veilonce 7). Waiting on Lakshay: keep Docukit (recommended), round 3 with paid premium domains (needs a budget), or round 3 with two-word .app names |
| I1 Indonesian View-Once page | After the Persian page shows results in Search Console (give it 4–8 weeks) |
| V8 one-open guarantee | Parked by Lakshay — **QA3 (2026-12-05) proved it: 4 parallel GETs of one link all returned the file**, plus a possible real double open across Cloudflare locations. Asked Lakshay to un-park (D1 atomic claim) |
| Follow-ups noticed | Abuse contact address (Lakshay: no for now); tighten WebKit text-contract test flakiness if it returns; Rearrange grid-mount stall (~440–690 ms on 120 pages); downscale offer for huge photos in tools other than Image to PDF; recheck exam pages each autumn |
| Measure | In 4–8 weeks: Search Console for Lock Image (CTR was 3.5%), "what is a jpg vs png" (1,628 impr, 0 clicks), redaction questions, the new View-Once pages, Iran / Persian page, brand query |

**Incident 2026-12-04:** removing the old n6/n7/d1 worktrees while their `node_modules` junctions were
still in place emptied the real `D:/Project/DocuKit/node_modules` (the coordinator ran the remove after a
check printed a warning instead of stopping). Recovered with `npm ci` (743 packages, pdf.js assets
restored); the batch 1 gate and V7 were stopped and must restart. No commits were lost. Rule: the
junction check must abort the command, never just print.

Done earlier today and recorded in WORKLOG / below: the product review (R3), the launch-post draft
(X1, `docs/outreach/launch-post-draft.md` — preview bots confirmed not to use up a view), the V8
investigation. Settled by Lakshay's approval of the review: ID photo watermark is an option on the ID
pages; date "4 December 2026" stays; Edit PDF drag-to-draw deferred; "sender sees opened" skipped.
**Process:** task-page-only / copy-only changes ship under a light gate; new tools and tool-code
changes keep the full gate; several finished branches may share one full gate on their chain tip, with
a live check per feature. **Exam pages** (N4) go stale yearly: re-check every autumn.

### Waiting on Lakshay

Lakshay asked (2026-12-04) for every ask to be explained with a recommendation and the effort. Do not
raise the Cloudflare dashboard settings (analytics, bot detection, Speed Brain, cache TTL) again.

- **Persian page (V6): decided 2026-12-04 — (a)** independent second-agent translation check, then ship.
  Queued as V6b.
- **Abuse-report contact (from D1):** 2026-12-05 Lakshay: "no for now" — no address. Keep D1's
  `ReportAbuseLine` → GitHub issues, but add "don't include the part of the link after #" when the big
  batch is assembled (before its gate). Revisit later.
- **Checks only he can do:** try Sign, Image to PDF, Edit PDF and Redact on his phone; open a
  protected PDF and a digitally signed PDF in Adobe Acrobat. (N5 finger drawing: done — works.)

### 1. Done on 2026-10-24/25 (third session)

W13 Resize Image, W14 Convert Image, W15 Lock Image + View-Once — **all 20 tools are in the
workspace**. CI1 + CI2 made the CI `e2e` job green again (90-minute limit; Linux WebKit black page
renders fixed in `src/lib/pdfjs.ts`). Details in `WORKLOG.md`.

### 1b. Lakshay's Sign PDF requests (2026-10-25) — both shipped (F2 `9187f2c`, F3 `5ecf3f6`)

- **F2** — uploaded signature photo: pick out only the signature (paper → transparent with soft edges, crop to the ink, keep or darken ink colour, sensitivity slider, before/after on a checkerboard). All in the browser.
- **F3** — "Add to pages: This page / All pages / Choose pages" in the controls pane (rail checkboxes), same place relative to each page, copies stay linked (move one, all follow; Unlink), rail ticks and "Signature on N pages". Today "Copy to all pages" exists only in the selection bar under the page.

### 2. Follow-ups found during the migration

- Done: signature fonts (F1); result gallery, Sign legal FAQ, search synonyms, unused `redact` op, large-file test (F4); Fit Image page size, Redact phrase-only marks (F5); Compress PDF dedupe, real DPI, soft-masked images, fonts option removed, preview copies once (F6); Watermark drag-to-position (F7); copy-truth sweep, free-word guard, fixtures untracked (F8); home-search retry pattern, design doc refreshed (F9).
- CI flakes still unexplained (e2e is now sharded, ~15 min — CI3): Chromium `sign-pdf-all-pages.spec.ts:164` (drag not registered). The CI container tag `mcr.microsoft.com/playwright:v1.62.1-noble` must be bumped together with `@playwright/test`. Pushing a `task/**` branch runs CI.


### 2b. Niche-traffic builds chosen by Lakshay (2026-11-27, from research R1)

Search Console (28 days to 2026-11-27): 820 clicks / 7.81k impressions, 756 of the clicks on /view-once-image/ ("self destruct image link", "one time photo link"...). Plain-worded niche needs with weak competition win; generic tools do not. Lakshay picked, in this order:

- **N1** — View-Once task landing pages ("self destruct photo link", "disappearing photo link, no app", "one time photo link for WhatsApp/Instagram"...) plus an optional password on the link. Honesty: the link opens once; screenshots cannot be stopped.
- **N2** — One-time note link: text / a password that opens once, reusing the View-Once encrypted backend; says plainly the server holds an encrypted copy and the recipient can copy the text.
- **N3** — Photo location remover: strip GPS / camera EXIF in the browser, losslessly (segment strip) where possible.
- **N4** — India exam / government form photo & signature presets (SSC, UPSC, NEET, PAN…) as task pages on resize/compress image, each citing the official notice; needs yearly re-checking.
- Status 2026-11-28: N1, N3, N4 shipped; N2 in progress. Lakshay then picked from the catalogue (status in "Now" above):
- **N5** — Black out / blur part of a photo or screenshot (solid fill by default; blur can sometimes be reversed), fresh encode with metadata removed.
- **N6** — Watermark an ID copy ("For verification only — <recipient> — <date>") as task pages on Watermark, PDF and image; deters misuse, does not prevent it.
- **N7** — PDF metadata remover (author, dates, creator, producer, XMP), showing what was and was not cleared.
- A wider catalogue of such ideas: `docs/research/niche-catalogue.md` (research R2).

### 3. Older backlog still open

- **T6** — PWA / offline.
- **T7** — titles; needs `Queries.csv` from Lakshay.
- **T9** — new tools (now driven by section 2b and the niche catalogue).
- **T10** — guides.

T9 and T10 are open-ended: ask Lakshay which tools or guides he wants before briefing them.
Small leftovers from T3: no AVIF fixture (AVIF input untested end to end); Sign's decode error
message suggests only four formats.

---

## 7. Map of the code

| Path | What it is |
|---|---|
| `docs/design/tool-workspace.md` | The shared-workspace design (T13): audit, layouts, component contract, per-tool mapping, rollout. |
| `docs/design/compress-preview.md` | The compression quality preview design (T12), and a list of Compress defects (T17). |
| `src/lib/tools-registry.ts` | The 20 tools: copy, FAQs, steps, feature bullets. Marketing claims live here. |
| `src/lib/landing-pages.ts` | Task pages = an existing tool + a preset. May only repeat the base tool's bullets. |
| `src/components/tool-page/ToolPageLayout.astro` | Every tool and task page: JSON-LD, hero, island, popular tasks, related, FAQ. The workspace's `:has()` hook goes here. |
| `src/components/home/ToolGrid.astro` | The homepage tool grid (T11 adds the search island to it). |
| `src/components/islands/<tool>/` | The interactive tools (React). |
| `src/components/islands/workspace/` | The shared tool workspace: frame, action slot, PageViewer, PageRail, PageGrid/PageCard, overlay boxes, CompareView, ImageStage, use-history. The contract is in these files. |
| `src/components/islands/shared/` | DropZone, FileList, PageSelectorGrid, MultiFileDownload, DownloadButton, BeforeAfterSlider… |
| `src/lib/pdf/` | Document handle, page geometry, render scheduler (W1); `src/hooks/use-pdf-document.ts`, `use-page-thumb.ts` on top. |
| `src/workers/pdf-worker.ts`, `worker-pool.ts` | PDF operations; the pool falls back to inline on engines without OffscreenCanvas. |
| `src/workers/qpdf-helper.ts`, `src/lib/pdf-protect.ts`, `src/lib/pdf-encryption-info.ts` | Protect / Unlock: qpdf arguments, permission bits, reading `/P` back. |
| `src/lib/pdf-compress.ts`, `image-ops.ts`, `image-codec.ts` | Plain functions shared by worker and main thread. `planImagePass` is the Compress PDF allow-list. |
| `public/_headers` | Deployed security headers and CSP. A `_headers` at the repo root is never deployed. |
| `tests/e2e/parity/coverage.ts` | Every advertised bullet → the test that proves it, or an honest "unproven". `parity.spec.ts` enforces it. |
| `tests/e2e/parity/source-check-closures.spec.ts` | T0's tests; pins the Image to PDF margin geometry the workspace refactor must not change. |
| `tests/e2e/tools/compress-pdf-image-safety.spec.ts` | The pixel guard for Compress PDF (renders the download with MuPDF). |
| `tests/e2e/tools/protect-pdf-permissions.spec.ts`, `tests/e2e/helpers/pdf-security.ts` | The permission truth table, read from the downloaded file. |
| `tests/e2e/fixtures/generate.ts` (+ `masked-images.ts`) | Writes every fixture in `fixtures/files/` at `globalSetup`. `fixtures/static/` holds the checked-in ones. |
| `tests/e2e/helpers/harness.ts` | Upload/download helpers; `uploadFiles` waits for island hydration. |
| `tests/e2e/visual/snapshots.spec.ts` | Nine Chromium element baselines. |
| `scripts/serve-dist.mjs` | Static server that applies `dist/_headers`. |
| `scripts/sync-pdfjs-worker.mjs` | Copies the gitignored pdf.js assets; required in every worktree. |
| `scripts/generate-og-images.ts` | Regenerate share images after adding a tool or task page. |
| `FIX-PLAN.md` | Older fix plan; T0 recorded the source-check sweep and the parity figures there. |

---

## 8. Kickoff prompt for the next chat

Paste this as the first message of a new session opened in `D:\Project\DocuKit`:

```text
You are the coordinator for DocuKit. Before doing anything else, read HANDOFF.md, WORKLOG.md (from
the 2026-10-11 section) and docs/design/tool-workspace.md, and follow HANDOFF.md section 4 exactly.

You only coordinate; you do no work yourself. Every task goes to a sub-agent in its own worktree under
D:/Project/docukit-wt/<task-id>, and only one sub-agent runs at a time. Spawn sub-agents at effort
medium at most: task agents medium, verify and doc agents low. When a task agent reports, spawn a
fresh verify agent to run the gate; if it passes, push the task straight to production, and have that
same verify agent check the live site. Then log it in WORKLOG.md and start the next task.

Keep going through the HANDOFF.md section 6 queue until I say stop — do not hand off on your own.
Start with the remaining image tools (Resize, Convert, Lock Image, View-Once) in the workspace. If I
raise something new while an agent is running, add it to the queue.
```
