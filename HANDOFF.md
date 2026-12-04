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

### Now (updated 2026-12-04, evening)

**Live today:** N5 Blur or Black Out Part of a Photo (`2b2d65a`) and N2 Send a Password or Note That
Opens Once (`f3f4f75`) — both logged in `WORKLOG.md`.

| Task | State |
|---|---|
| Order (approved 2026-12-04) | M1 → L1 → G2 → batch 1 gate restart → batch 2 → G3 → BR → V9 → C1 → I1 (after V6 shows results); V7 restart fits in when a slot is free |
| UX review (Lakshay, 2026-12-04) | Three read-only critique agents on docukit.uk: phones (Android + iPhone, incl. the scrolling problem below), tablets (iPad + Android, both orientations), laptops (throttled low-end to 2560 px high-DPI, Firefox, WebKit) — every tool, online and offline. Reports → `D:/Project/docukit-wt/ux-review/<device>/report.md`, then into `docs/research/` and the queue |
| M1 Mobile scrolling | Diagnosed by the phone review (`D:/Project/docukit-wt/ux-review/phones/report.md`, 23 findings): `.ws-options` scroll trap (`overscroll-behavior: contain`), draw-by-default `touch-none` overlay on Black Out / Redact, on-mount `scrollIntoView` pushing the stage under the header, PageGrid `overscroll-contain`; also 14 px inputs (iOS zoom) and the "0 boxs" typo. Built: **`ea7a2d5`** (rebased on `ed3ec8d`) — `.ws-options` trap only ≥ 768 px; Black Out / Redact start with "Draw boxes"/"Draw marks" off on coarse pointers (desktop unchanged); no on-mount scroll, Black Out / Redact start with Options closed on phones; PageGrid `md:overscroll-contain`; 16 px inputs on phones; "0 boxes". Swipe on Pixel 7: image 0 → 105 px, options 1 → 85 px. New `workspace/touch-scroll.spec.ts`. **Gate PASSED** on `ea7a2d5`: Chromium 1035, Firefox+WebKit 1271 (1 known WebKit compress-preview load flake + 1 flaky, both pass alone), mobile 100/100, visual 17/17, 1178 unit. Test-change review: only Sign's panel check is slightly looser (panel top above the action bar), required by the new scrolling; Black Out / Redact assertions got stronger. **Held until CI1b makes main green**, then push |
| M2 Phone follow-ups | From the same review: **a file picked before the page has loaded is silently ignored** (10 of 15 tools on one Pixel run); tap targets 28–34 px (compare, zoom, pager, undo/redo, grid cards, "Make changes" link) → 44 px on coarse pointers. Tablet review (`D:/Project/docukit-wt/ux-review/tablets/report.md`: 0 Blocker / 3 Major / 4 Minor / 3 Polish) adds: pinch zooms the whole page — add in-document pinch-zoom or default to Fit width on tablets; the 768 px stacked breakpoint gives Galaxy Tab S4 portrait (712 px) the phone layout; the "Make this tool work offline" control is a 16 px link at the page bottom; One-Time Note's offline banner didn't show (maybe an emulation artefact — check) | After M1 |
| M3 Laptop follow-ups | Laptop review (`D:/Project/docukit-wt/ux-review/laptops/report.md`: 0 / 4 Major / 9 / 3). **Honesty first:** One-Time Note and View-Once show "Works offline." after opting in but need the server — fix the wording and the offline error. One-Time Note's "Create note link" sits ~1,330 px down, below the fold on every laptop — sticky action bar in `TextToolFrame`. PDF to Image: 120 pages took 163 s at 6× CPU with 1–2 s freezes and no estimate — add an estimate and a lower default DPI on slow devices; batch thumbnails for 100+ page PDFs (1.5–3.4 s main-thread stalls); megapixel guard + progress for huge photos (24 MP freeze unconfirmed); sticky header opaque (text bleeds through in all browsers) | After M2 — the honesty item may go first |
| L1 | Built: `572499b` on origin/main — title "Password Protect a Photo (JPG, PNG) — Lock Image", new first FAQ "Can you password protect a JPEG or PNG?" (no — the tool makes a locked copy: one HTML file holding the original image encrypted with AES-256-GCM, PBKDF2-SHA-256 600,000 rounds, opens offline in any browser). Pages `/password-protect-jpg/`, `/password-protect-png/`, `/encrypt-image-with-password/`, `/lock-photo-before-sending/` (vs View-Once). Search "encrypt"/"encrypt image" now → the encrypt-image page. 1178 unit, 246 Chromium. Ships after M1 (light gate) | Built |
| V3 fact-check | Done: **`3a20912`** on top of `1940d52` (batch 2 tip) — 13 WhatsApp claims: 9 confirmed, 4 corrected, 0 cut; sources opened: WhatsApp Help Center "About view once" (English via `?locale=en_US`), WhatsApp blog (3 Aug 2021), The Register (10 Dec 2024), SecurityWeek (18 Mar 2026). The fetch tool returns page summaries, so quotes are from summaries. Lakshay no longer needs to read it | Done |
| G2 | Built: **`f61d13b`** on `3a20912` (new batch 2 tip) — `/guides/jpg-vs-png/` (~850 words; measured on two synthetic 1200×800 images with Sharp q85: photo-like PNG ~2,700 KB vs JPG ~140 KB, text-on-flat PNG 104 KB vs JPG 96 KB; links Convert Image, PNG→JPG, JPG→PNG, Compress Image, which link back). No FAQPage JSON-LD. 1190 unit, 250 Chromium | Built |
| V6b | Done: **`e37b63a`** on `f0d1d0d` — 19 changes (13 naturalness/register, 3 meaning e.g. "the stored copy is deleted" not "the link", 2 digits, 1 search phrase «یک بار مصرف» in 7 places); no overclaims, no «رایگان»; verdict fit to publish; style doubts noted in `docs/i18n/fa-view-once-review.md`. Ships with the next batch | Done |
| Ship plan | M1 (gating) → L1 (light gate) → one big batch: rebase batch 1 `fa134d2` + V6 (`f0d1d0d`, `e37b63a`) + batch 2 chain (V3 … B6, fact-check `3a20912`, G2 `f61d13b` — still based on the pre-rebase `1b765fb`, so `rebase --onto`) onto main → one full gate → push → live checks | Plan |
| M3a | Built: **`b1ea1e4`** on origin/main — View-Once / One-Time Note offline control: "Make this page load offline (≈N MB)" → "The page loads offline. Creating or opening a link needs a connection." (`needsConnection` prop; privacy page matches); `TextToolFrame` action slot sticky at the viewport bottom (`overflow-clip`). Chromium 399, text-contract + note 66 on four engines. Gate together with L1 (both on main) | Built |
| CI1b audit fix | **First in line.** CI's audit step fails on `cross-spawn` 7.0.6 (critical, GHSA-ghv9-86vm-4v8m / GHSA-m6qr-m48x-3xhh; dev-only). Lock-file-only update in its own worktree, check `npm audit --audit-level=critical` passes and `npm ci` works, push to main, confirm CI green — before M1 is pushed | **Pushed 2026-12-05** as `1706e33` (only cross-spawn 7.0.6 → 7.1.2 in the lock file, 3 lines; `npm audit fix` would have rewritten ~2,000 lines, so not used). CI watched. The shared `D:/Project/DocuKit/node_modules` still has 7.0.6 — run `npm ci` there when no agent is testing |
| Chain to ship next | M1 `66df6b4` (same code as gated `ea7a2d5`) → L1 `935830b` → M3a `1ba8088`, on main `a79d493`. Full gate (with audit) running on `1ba8088` in `verify-batch`. Push M1 alone first once CI is green, then L1 + M3a after their gate |
| M2 | Built, rebased onto M3a as **`2a80d37`** (`7611c53` DropZone reads `input.files` on mount — files picked before hydration are used, `workspace/early-pick.spec.ts` on four engines, fails without the fix; `e8d5da9` 44 px on coarse pointers: compare toolbar, zoom/pager, undo/redo, file bar, grid S/M/L, Reset order, Preview quality, card actions, "Make changes", offline control — `mobile/tap-targets.spec.ts`; `2a80d37` touch screens ≥ 600 px open PageViewer at Fit width). Kept the 768 px breakpoint (phone layout gives Tab S4 portrait a bigger stage: 544 vs 480 px); pinch left to the browser; One-Time Note offline banner works live (emulation artefact). mobile 110, Chromium 842, no visual changes. Gate after L1+M3a | Built |
| G3 | Built: **`4a874c9`** on `f61d13b` (new page-chain tip) — `/guides/permanently-redact-pdf/` "How to Permanently Redact a PDF (and Check It Worked)" (~1,000 words). From the code: MuPDF `applyRedactions` removes text, image pixels and fully covered shapes under marks, then draws black; Info always cleared; "Full metadata strip" also removes XMP and attachments; output re-read for leftovers; flatten-to-image fallback. Says it does NOT remove unmarked repeats, scanned text (no OCR), bookmarks / form values / comments / hidden layers / JavaScript (untested), other copies. No real-world leak examples (no source opened). Redact PDF links to it. 1190 unit, 194 Chromium | Built |
| BR | Built: **`35e65d8`** on `4a874c9` (new page-chain tip). Why "docukit" ranks 4.4: a same-name developer brand (docukit.dev + github.com/docukit, JS local-first libraries) and docukit.com (a document-management product) — not fixable on-site. Changes: WebSite JSON-LD gets stable `@id`s and `alternateName` ["DocuKit","docukit.uk"]; Organization logo → 512 px PNG; homepage description starts "Docukit:"; spelling already consistent ("Docukit" ×95). New `tests/e2e/home-brand.spec.ts`. 1190 unit, 214 Chromium | Built |
| NAME | Lakshay (2026-12-05): "nobody is searching via docukit" — find a good, relevant, unique name; drop Docukit if a better one is found. Research agent running: ≥ 5 finalists with unregistered .com (RDAP-verified), free GitHub handle, no same-name product/trademark, plus a note on the cost of switching domains (301s, Change of Address, View-Once rankings at risk). Decision is Lakshay's. **Round 1 done** — results kept private in `D:/Project/docukit-wt/data/name-search-2026-12-05.md` (not in the public repo, so nobody grabs the names): 7 finalists with .com/.app/.io free, best scored 7.5/10, no trademark or other-language checks yet. Lakshay chose **round 2** (2026-12-05): looser rules (.app primary, for-sale .coms ≤ ~$3k, short coined words) + trademark and language checks. **Done: no name reached 8/10** (best: Fadepeek 7.5, Veilonce 7; details in the private file). Recommended keeping Docukit for now; offered round 3 (brokered premium .coms — needs a budget — or short two-word .app names) | Waiting on Lakshay |
| M1 | **LIVE 2026-12-05** (`66df6b4`), CI green, logged | Done |
| L1 + M3a | Gate PASSED on `1ba8088` (audit 0; Chromium 1045, Firefox+WebKit 1283 + 2 WebKit flaky in the new text-contract pinned-action / headings tests (passed on retry — tighten later), mobile 100, visual 17, 1178 unit). **Pushed 2026-12-05 as `a3c6b72`** (same code); CI watched, live check running | Live check |
| Big batch | Assembled: **`fec376a`** on `task/big-batch` (29 commits on `a3c6b72`): M2 (3), batch 1 (14; one conflict in `landing-pages.ts`, both kept, a dropped `}),` restored in a fix-up), V6 (2), page chain (7), Lock Image share images regenerated, abuse line + privacy: "Issues are public, so leave out the part of the link after the # (that part is the key)." Agent checks: 1190 unit, audit 0, Chromium 510 + 1 flaky. **Full gate running** in `verify-batch` | Gating |
| Note early typing | Built: **`8a27697`** on `fec376a` — text typed before hydration was ignored (React hydrates with empty state; no change event), so the counter stayed "0 of 5,000" and Create disabled on slow loads (seen on WebKit live). `TextToolFrame` now hands any pre-hydration text to each input's onChange on mount and sets `data-hydrated`; new `workspace/early-typing.spec.ts` (fails on every engine without the fix). `/sitemap.xml` → `/sitemap-index.xml` 301 in `public/_redirects`. note + text-contract + new spec ×3 on three engines 216/216, 0 flaky | Built |
| RPM mobile | 2 Remove PDF Metadata cases in `workspace/mobile.spec.ts` fail deterministically on the big-batch code (N7 built before M1/M2). Fixed: **`5651ffe`** on `8a27697` — test setup, not a tool bug: on phones the Options pane starts closed and `found-list` lives in it; `openRemoveMetadata` now waits for it attached on phones (visible elsewhere). mobile 117/117, Chromium 168. **Follow-up (UX):** on phones the "what was found / not removed" list — the tool's main value — is hidden until Options is opened; show it without the extra tap | Built |
| V9 + C1 | Built: **`74609c6`** on `5651ffe` — `/view-once-photo-discord/` ("Send a View-Once Photo on Discord", 24 h; no Discord view-once feature found — page says "could not find one"; prefer DMs) and `/unsee-alternative/` ("unsee.cc Alternative: Photo Link That Opens Once", 1 h; unsee.cc didn't resolve — page says only that). 1190 unit, audit 0, 301 Chromium | Built |
| M3b | Built: `5a9d454` on `74609c6` — opaque header (was 80% + blur; no visual change); PDF to Image "N of M done, about X left" + "Use 150/72 DPI" hint on slow devices with 30+ pages (default unchanged); lazy thumbnails via a `use-near-viewport` hook in PDF to Image / Split / Merge / Rearrange (small gain: Rearrange long tasks ~950 → ~835 ms; the grid mount is the rest); 120-page fixture; Remove PDF Metadata `found-list` shown under the page on phones. **Held:** its 40 MP refusal would break 48–50 MP phone photos that work today → fix agent reworking it to warn-and-continue, refuse only at real browser limits, offer downscale | Fixing |
| **Big batch LIVE 2026-12-05** | `bd1e07a` (32 commits) — CI green, live check passed, logged in WORKLOG (`0c495bc`). Finished worktrees removed safely; left: `m3b`, `v7` (old partial V7 work), `verify-m3b`. Shared `node_modules` still has cross-spawn 7.0.6 — `npm ci` in the main checkout when nothing is testing | Done |
| M3b ship | Gate on `90fb7c2`: audit 0, 1217 unit, Chromium 1159, Firefox+WebKit 1421 + 2 real (`pdf-doc-layer.spec.ts:183` expected 48 thumbnails, got 36) → **test-only** (lazy by design; all three engines draw 36 up front and 48 after scrolling, each once; Chromium had passed by timing luck) — fixed `7f309c4` (test scrolls the grid; once / no-rebuild assertions unchanged; 230/230 on four engines), mobile 117, visual 17. **Pushed 2026-12-05 as `7f309c4`**; CI watched, live check running | Live check |
| V7 gate | Rebased as **`8f6789a`** on `7f309c4`; full gate running in `verify-v7` (+ WebKit ×2 no-retry on view-once / note) | Gating |
| M3b gate | Rebased as **`90fb7c2`** (8 commits on `0c495bc`): + large-photo rework `0951f08` (no 40 MP refusal: > 24 MP shows "Large photo (N MP) — this may take a little while…" and continues; refused only above the canvas area limit — 16,777,216 px on iOS/iPadOS, 268,435,456 elsewhere — or on a real decode failure; Image to PDF offers "Shrink to 24 MP and continue"; limits from the canvas-size tables, not re-checked online). Full gate running in `verify-m3b` | Gating |
| V7 | Built: **`cd37d51`** on `0c495bc` in `docukit-wt/v7b` — up to 10 files / 10 MB per View-Once link; container: version byte 0x01 + uint32 manifest length + JSON `{items:[{t,n,s}]}` + bytes (single images still use the old 0x00 format; server unchanged; KV fits: 12 MiB ≈ 16 MiB base64 < 25 MiB); recipient: image gallery with "Save image", "Save PDF" per PDF (no viewer); old links proven by `view-once-bundle.test.ts` (two frozen ciphertexts, one with password); fixed two regex bugs from the old partial work. Unit suite not re-run after the last small fixes; no phone-project coverage of the new spec. Ships after M3b: rebase → full gate → push → live check with one real multi-file round trip | Built |
| Big batch gate | `fec376a` **FAILED only on the two known issues**: WebKit One-Time Note counter race (8 tests, load-sensitive, ~1/3 fail alone) and mobile Remove PDF Metadata `found-list` hidden (2 tests, deterministic) — both fixed by `8a27697` / `5651ffe`. Everything else passed: audit 0, 1190 unit, Chromium 1150 (1 flaky), Firefox+WebKit 1399 otherwise, mobile 115 otherwise, visual 17/17. **Targeted re-gate on `74609c6`** running (whole mobile; note/text-contract/early-typing/view-once/landing/remove-pdf-metadata on WebKit ×3 with no retries, Firefox, Chromium; parity/home-search/a11y/workspace) | Gating |
| Ship next | Big batch `fec376a` + `8a27697` + `5651ffe` on top → targeted gate on `5651ffe` (whole mobile project; note / text-contract / early-typing / remove-pdf-metadata on three engines; audit) → push all → live checks per feature | Plan |
| Batch 1 | N6 + N7 + D1 + V2/V4/V5 as **`fa134d2`** on `task/v2-view-once-growth` (14 commits on `f3f4f75`). Its gate was stopped by the node_modules incident (below) — **restart the full gate** in `docukit-wt/verify-batch`, then push and a live check per feature (V4's preview card can only be checked live) |
| V7 Several files in one View-Once link | Started on `fa134d2` in `docukit-wt/v7`, stopped by the incident with no commit — restart (the worktree may hold partial work: have the new agent look first) |
| Batch 2 | V3 guide `708d3d8` + B7 phone pages `9c3d52d` + B6 Signature to Transparent PNG `1940d52` (one chain on top of `fa134d2`) — rebase onto main after batch 1, one gate |
| V3 fact-check | Instead of Lakshay proofreading: an agent re-checks every WhatsApp claim in the guide against WhatsApp's own pages and cuts anything it cannot confirm, before batch 2's gate |
| V6 Persian page | Built and held: `f0d1d0d` on `task/v6-persian-view-once` (`/fa/view-once-image/`, review sheet `docs/i18n/fa-view-once-review.md`). Waiting on Lakshay's choice (see below) |
| V8 one-open guarantee | Parked by Lakshay ("keep it as is for now") |
| B4 20 / 30 KB pages | **Dropped** — Lakshay: the 50 / 100 KB pages get no traction |
| Search Console, 3 months (AI-features view, shared 2026-12-04) | `/view-once-image/` 706 clicks / 4,197 impr (+ `/view-once-image` 80 / 401); `/lock-image/` 14 / 298 (+ no-slash 2 / 17); home 7 / 151; every other tool ≤ 2 clicks; `/digital-signature-pdf/` 0 / 29 + 1 / 9, `/redact-pdf/` 0 / 22. No-slash URLs already 308 → slash with canonical (checked live) — historical, nothing to fix |
| Search Console export, 3 months (shared 2026-12-04) | Digest (private, not committed — repo is public): `D:/Project/docukit-wt/data/search-console-2026-12-04/digest.md`. Key: **73% of clicks are on phones** (M1 is top priority); clicks doubled since Nov; View-Once 2,051 of ~2,200 clicks; Lock Image 2,397 impr at pos 8.5 but CTR 3.5%; "what is a jpg vs png" 1,628 impr at pos 6.2 with 0 clicks; redaction "how to permanently…" questions ~110 impr at pos ~20; brand "docukit" at pos 4.4; many AI-mode follow-up queries in many languages cite us; Iran CTR 27.5% at pos 3.4 (supports V6), Indonesia 706 impr with Indonesian View-Once queries. This is also T7's missing `Queries.csv` |
| G2 Guide: JPG vs PNG | Approved ("go", 2026-12-04): 1,628 impressions at position 6 and 0 clicks for "what is a jpg vs png". A plain, honest guide linking Convert Image / Compress Image | S |
| G3 Guide: permanently redact a PDF | Approved: "how to permanently remove sensitive text from a pdf" and variants (~110 impr, pos ~20). How to redact properly and check it worked, linking Redact PDF | S |
| V9 View-Once on Discord page | Approved: "how to send view once photo on discord" and variants | S |
| I1 Indonesian View-Once page | Approved, after the Persian page shows results: Indonesia 706 impr, Indonesian "foto sekali lihat" queries | M |
| BR Brand position | Approved: "docukit" ranks 4.4 for our own name — find what outranks us and fix what we can (homepage title/description, Organization JSON-LD) | S |
| L1 Lock Image task pages | Second-best page by impressions. Same playbook as View-Once: "password protect a photo", "lock a picture before sending", "encrypt an image with a password", sharper tool title. Approved; next after M1 |
| C1 "unsee.cc alternative" page | Offered to Lakshay (he was researching "sites like unsee.cc"): honest comparison page for people searching alternatives. Approved |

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
