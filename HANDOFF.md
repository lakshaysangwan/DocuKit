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
- **Pre-push gate**, run by a verify agent from a clean worktree of the exact commit: the whole
  non-visual suite on Chromium (`--grep-invert "visual regression"`), plus `tests/e2e/tools
  tests/e2e/guards tests/e2e/xbrowser tests/e2e/ux` on Firefox and WebKit, plus the `mobile` project,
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
`git worktree remove --force "$WT"`.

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

### Now (updated 2026-12-04)

| Task | State |
|---|---|
| N2 One-Time Note | Rebased onto `f8ea433` as `949c56c` (one conflict in `landing-pages.ts`, both kept); task checks 1173 unit, 218/218 Chromium. Gate on `949c56c` FAILED on Chromium (979 pass, 2 real): `/one-time-note` heading skip h1→h3, and `one-time-note` missing from `workspace/migrated.ts`. Heading fix done (uncommitted in `docukit-wt/n2`: section `h3`→`h2`). **Lakshay decided (2026-12-04):** exempt it by name, with its own setup — a shared text-tool frame in `workspace/` for future text tools, a `TEXT_TOOLS` list held to its own `text-contract.spec.ts`, and the registry test requiring every tool to be in `MIGRATED` or `TEXT_TOOLS`. Built: `c6064ec` — `workspace/TextToolFrame.tsx` (input slot, options, result panel, action slot, skip links, `busy` inert), One-Time Note on it with unchanged copy, `TEXT_TOOLS` + `text-contract.spec.ts` (frame, labelled input, disabled action with reason, one filled button, headings, skip links, axe, 375 px). 1173 unit, 373 Chromium, 42 Firefox/WebKit/mobile. Ships last → rebase → gate |
| N5 Black out / blur a photo | Gate on `0c4f63f`: Chromium 984, Firefox/WebKit 1195 (19 skipped), visual 17, 1174 unit all pass; **mobile 81 + 1 real failure** — `workspace/mobile.spec.ts:86` no box drawn on a phone (3/3). Cause: a test-helper bug (on the phone viewport the drag began under the sticky header), fixed in `helpers/black-out-image.ts`; real phone touch not checked. With N5+ and rebased onto `e917fd3`: **`2b2d65a`**. Targeted re-gate running in `verify-n5` (mobile, Chromium tools/parity/a11y/workspace/ux, Firefox+WebKit black-out/landing/home-search, visual). N2 rebased onto it as **`ebb3ff7`** (conflicts in `coverage.ts`, `landing-pages.spec.ts`, both kept; 1178 unit, 380 Chromium) — gate it as soon as N5 is live. N6 rebased onto N2 as **`e41e4da`** (conflict in `landing-pages.ts`, both kept; 1178 unit, 395 Chromium, `/black-out-image/` link 200). N7 rebased onto N6 as **`0793db9`** (conflicts in `coverage.ts`, `migrated.ts`, `landing-pages.spec.ts`; a stray conflict marker fixed and folded into its commit; 1186 unit, 474 Chromium). **N5 LIVE 2026-12-04** (`2b2d65a`, logged in WORKLOG). **N2 gate PASSED** on `ebb3ff7` (Chromium 1035, Firefox+WebKit 1272 with 1 WebKit Compress-preview load flake 2/3 alone, mobile 83, visual 17, 1178 unit) → **pushed as `f3f4f75`** (same code, rebased onto doc commits); live check running. D1 being built on top of N7 (`docukit-wt/d1`). Built as `7d57295` on `task/n5-black-out-image` — new tool `/black-out-image/` (solid fill / pixelate / blur boxes, fresh encode without metadata); 1174 unit, 289 Chromium, new spec 28/28 Firefox+WebKit. Search tests now use "black out pdf" for Redact PDF. Waits for N2 to ship → rebase → gate |
| N6 Watermark an ID copy | Built: `efab03f` on `task/n6-id-copy-watermark` — `/watermark-id-copy/`, `/aadhaar-copy-watermark/`, `/passport-copy-watermark/` (Watermark PDF + optional preset: recipient + date fields rebuild "For verification only — … — …", tiled, 35%, −30°); 1169 unit, 207 Chromium, new spec 6/6 Firefox and WebKit. Ships after N5 → rebase → gate |
| N7 PDF metadata remover | Built: `4f60027` on `task/n7-pdf-metadata` — `/remove-pdf-metadata/` deletes the Info dictionary and catalog XMP (no Producer/ModDate added back), reports page/image XMP, attachments, comment authors, form values, JavaScript, PieceInfo and file ID as "not removed", re-reads the output; encrypted → Unlock PDF. 1177 unit, 376 Chromium, new spec 8/8 on three engines. Search: "metadata" now ranks it first (Remove Photo Location test uses "photo metadata"). Ships after N6 |
| R3 Product review | Lakshay asked (2026-12-04) for a senior product review of our picks, aimed at more traction: agent writing `docs/research/product-review-2026-12.md` in `docukit-wt/r3` (read-only on code) |
| Ship order | N5 → N2 → N6 → N7 (N2 moved up by the product review), each rebased onto the one before and gated on the rebased commit |

### Approved from the product review (Lakshay: "agreed to all", 2026-12-04)

Source: `docs/research/product-review-2026-12.md` (R3). His approval also settles the pending decisions it answered (below).
Additions to built branches go in **before** their gate, so each ships once.

| ID | Task | Size | State |
|---|---|---|---|
| N2+ | Retitle One-Time Note "Send a Password or Note That Opens Once"; task pages `/one-time-password-link/`, `/self-destructing-note/` (also covers review build #2) | S | Built: `211ca60` — title "Send a Password or Note That Opens Once" (slug and name unchanged); `/one-time-password-link/` (Wi-Fi/account details picked up later, 24 h), `/self-destructing-note/` (address/door code, 6 h); existing `/send-password-one-time-link/` = one password now, 1 h. 1173 unit, Chromium 436 + 2 fixed (76/76 re-run). Goes to N2's gate |
| N6+ | ID watermark pages accept a **photo** directly (option on the three pages, not a new tool); "Hide the digits first" link to N5 | M | Built: `ccf19ed` — a photo (JPEG/PNG/WebP/GIF/BMP/AVIF/HEIC) gives a watermarked JPEG (PNG stays PNG), upright, no EXIF/XMP/GPS, text and spacing scaled to the photo; no "Save as PDF"; "Hide the digits first" → `/black-out-image/` on all three pages. 1169 unit, Chromium 445 (1 Edit PDF flake), photo spec 10/10 Firefox and WebKit. WebKit PNGs carry an `iCCP` colour profile (not personal) |
| N7+ | Task page `/remove-author-from-pdf/` | S | Built: `064f12d` — "Remove Author Name from a PDF" (where the name comes from, how to see it, what stays); search "pdf author" → this page. 1177 unit, 284/284 Chromium |
| N5+ | Retitle "Blur or Black Out Part of a Photo"; task pages `/blur-face-in-photo/`, `/hide-text-in-screenshot/`, `/blur-number-plate/`, `/mask-aadhaar-number-in-photo/` ("hide digits in your copy", never "official masked Aadhaar") | S | Folded into the N5 fix (one gate) |
| D1 | Decisions batch: "No Uploads" → "Your files stay in your browser" on PDF/image tools, View-Once pages say an encrypted copy is stored until opened, share-image line "Private tools. Nothing leaves your browser unless you send a link."; Page Numbers "of N" = last number printed; Image to PDF Cover stops at the margins (label says so); plain contact line for abuse reports on View-Once / One-Time Note if missing | M | Built: `8b865bd` on `task/d1-decisions` (on N7) — tagline in JSON-LD/manifest/hero/footer/privacy, per-tool share images "Your Files Stay in Your Browser", default share image line as above; Page Numbers total = last number printed (`page-number-layout.ts`); Cover clips at the margin box, button "cover (cut at margins)"; `ReportAbuseLine` → the privacy page's GitHub issues link (no email in the repo). 1188 unit, Chromium 321, 72 on three engines |
| V2+V4+V5 | One task, built on D1 in `docukit-wt/v2` | — | Built: `1b765fb` — V5 tip under the new link (View-Once + One-Time Note); V4 `/view/<id>` and `/note/<id>` preview "A private link — Docukit / Opens once. Encrypted in your browser." + `/og/private-link.png` (unit test: functions never touch KV; serve-dist can't run Functions — check live); V2 `/send-photo-opens-once-chat/` (24 h), `/private-photo-link-that-expires/` (7 d), `/one-time-id-photo-link/` (password step, 1 h, → black-out + ID watermark), `/self-destructing-screenshot-link/` (6 h). 1190 unit, Chromium 357, Firefox 107, WebKit 106 |
| V3 | Guide "View Once on WhatsApp vs a view-once link" (first guide; sets up the guide pattern) | S | Built: `708d3d8` — `/guides/whatsapp-view-once-vs-view-once-link/`; guide setup `src/lib/guides.ts` + `GuideLayout.astro` (Article + Breadcrumb JSON-LD, share image, sitemap, footer Guides row, link from View-Once); no index page yet. Sources: WhatsApp Help Center, WhatsApp blog, The Register, SecurityWeek — the Help Center and SecurityWeek claims came partly via search summaries, so **Lakshay to read the WhatsApp section before it ships** |
| B7 | "Photos to PDF on a phone" pages (iPhone, Android) on Image to PDF | S | Built: `9c3d52d` — `/iphone-photos-to-pdf/` (HEIC as is; names iOS Print for one photo), `/android-photos-to-pdf/` (Gallery/Google Photos/Files; size tip → Compress PDF). Image to PDF has no presets; pages say A4 is preselected. 1190 unit, 133 Chromium |
| B6 | Signature to Transparent PNG (new tool, shares Sign PDF's F2 extraction) | M | Built: `1940d52` — `/signature-to-transparent-png/` → `name-signature.png`; reuses the shared extraction and `readSignaturePhoto`; re-clean logic + checkerboard moved to `signature-photo/use-ink-extraction.ts` (Sign PDF uses it too). 1190 unit, Chromium 458 + 2 own-spec fixes (5/5 alone), Firefox/WebKit 5/5. Firefox/WebKit PNG encoders add `deBG`/`sBIT`/`iCCP` (allowed) |
| Batch 1 | N6 + N7 + D1 + V2/V4/V5 rebased onto `f3f4f75` as **`fa134d2`** (14 commits, code identical) — full gate running in `docukit-wt/verify-batch` → push → live check per feature | — | Gating |
| Batch 2 | V3 guide (needs Lakshay's read) + B7 + B6 — rebase onto main after batch 1, one gate | — | Waiting |
| V2 | View-Once phrase task pages: "send photo that can only be opened once", "private photo link that expires", "one time link for ID / document photo", "self destructing link for screenshot" — distinct first paragraphs, linked from View-Once and the footer | S | Queued |
| V4 | Neutral link-preview card for `/view/<id>` and `/note/` links ("Open once. Encrypted in your browser."), reveals nothing about the content. Preview bots confirmed safe by V8 (`GET /view/<id>` only serves static HTML; KV is read only by the JS fetch after Open; bots never get the `#key`) | S | Queued |
| V5 | After creating a link: "Tell them: it opens once, so don't open it yourself to test" | S | Queued |
| V3 | Guide: "View Once on WhatsApp vs a view-once link: what each can and cannot stop" (honest; first T10 guide) | S | Queued |
| V6 | Persian View-Once page (RTL) — **built, then held until Lakshay has a native speaker check the copy** (review sheet `docs/i18n/fa-view-once-review.md`); Hindi after | M | **Built and HELD:** `f0d1d0d` on `task/v6-persian-view-once` — `/fa/view-once-image/` (`lang="fa" dir="rtl"`, hreflang en/fa/x-default both ways, copy in `src/lib/view-once-fa.ts`; `BaseLayout`/`ToolPageLayout` gained `lang`/`dir`/`alternates`). System Persian fonts (no Vazirmatn in repo); English share image (OG font has no Persian glyphs); tool buttons stay English, labels listed in Persian. 1190 unit, Chromium 246, WebKit 4, mobile no-overflow. Ships only after the native-speaker check |
| Cleanup | Old worktrees `docukit-wt/n6`, `n7`, `d1` (branches `task/n6-…`, `task/n7-…`, `task/d1-…`) are superseded by `task/v2-view-once-growth`; removing them was blocked by the permission check — Lakshay can delete them, or allow it | — | Leftover |
| V7 | Several images / small PDFs in one View-Once link, honest size caps, encrypted-copy wording updated | M | Agent building on `fa134d2` in `docukit-wt/v7` |
| B4 | 20 KB / 30 KB image-size pages — **only if** the 50 KB / 100 KB pages show impressions in Search Console (Lakshay to check) | S | Waiting on data |
| X1 | Draft one "Show HN" / privacy-subreddit post for Lakshay to post himself (we do not post) | S | Done: `docs/outreach/launch-post-draft.md` (Show HN + privacy-subreddit variants, "before you post" checklist) — for Lakshay to post himself. Check V4's preview-bot result before posting |
| V8 | View-Once delete-on-read is a KV get then delete (not atomic): two near-simultaneous opens could both get the ciphertext. Investigated (V8, read-only): two opens at one location within ms, or from another region within KV's ~60 s delete propagation, both get 200; also a dropped connection after delete loses the view. Options: Durable Object per link (L, needs a separate Worker + binding), **D1 `DELETE … RETURNING`** (M; dashboard: create DB, run schema, add Pages binding `VIEW_ONCE_DB`) — check D1's per-row size limit against 12 MB images first (may need chunking), KV claim-key (narrows, never closes), or state it plainly. **Lakshay, 2026-12-04: "keep it as is for now"** — no storage or copy change; revisit later | M | Parked |

Settled by the approval: ID photo watermark = option on the ID pages; date "4 December 2026" stays; Edit PDF
drag-to-draw shapes deferred; "sender sees opened" skipped (needs identifying data).
**Process change:** task-page-only / copy-only changes ship under a **light gate** (typecheck, lint, unit,
build; Chromium landing-pages + parity + a11y + home-search + workspace + touched tool specs; the touched
specs on Firefox and WebKit; mobile; visual). New tools or tool-code changes keep the full gate.
**Exam pages** (N4) go stale yearly: re-check every autumn (Lakshay's calendar).
| Check: no download before offline opt-in | Done — covered by F11 (production Cache Storage empty without opting in; prefetch now hover-only) |

### Waiting on Lakshay

- **Cloudflare dashboard:** switch off Web Analytics (Pages project → Metrics → Web Analytics) and the
  bot-detection script (zone → Security → Bots → Bot Fight Mode / JavaScript detections). Measured on
  2026-10-26 (F8): a plain homepage visit loads `/cdn-cgi/challenge-platform/.../jsd/main.js`, POSTs to
  `.../jsd/oneshot/...` and sets `cf_clearance` (`.docukit.uk`, httpOnly, one year). Until it is off,
  the privacy page says "Docukit's code sets no cookies…"; once it is off, simplify that wording.
- (Settled 2026-12-04 via the product review: "No Uploads" tagline, Page Numbers "of N", Image to PDF
  Cover, Edit PDF shapes — see D1 above.)
- **Search Console check for B4:** do `/compress-image-to-50kb/`-style and 100 KB pages get impressions?
- **Persian copy (V6):** a native speaker to read the page before it ships.
- **Abuse contact (from D1):** the "report abuse" line points to public GitHub issues (the only contact
  in the repo). Want a private address for reports instead?
- **Phone check for N5 (live now):** draw a box with a finger on `/black-out-image/` — the tests fixed a
  helper, not the tool; real touch was never tried.
- **Checks only he can do:** try Sign, Image to PDF, Edit PDF and Redact on his phone; open a
  protected PDF and a digitally signed PDF in Adobe Acrobat.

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
