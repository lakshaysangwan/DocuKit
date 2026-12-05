# Listings and outreach drafts

For Lakshay to submit himself. Nothing here has been submitted or posted. Voice and facts match `launch-post-draft.md`.

Facts used (checked against the repo on 2026-12-05): DocuKit's own code is MIT (`LICENSE`); the site ships `mupdf` 1.28.0 (AGPL-3.0-or-later, used by Redact PDF) and `heic-to` 1.5.2 (LGPL-3.0), site https://docukit.uk, repo https://github.com/lakshaysangwan/DocuKit, first commit 22 March 2026 (about 8.5 months old), 1 GitHub star at check time, no analytics, no accounts. 15 PDF tools and 5 image tools (see `src/lib/tools-registry.ts`). Only server part: View-Once links (encrypted data in Cloudflare KV).

Licence: do not call the whole site MIT. DocuKit's code is MIT; the bundled `mupdf` is AGPL-3.0-or-later and `heic-to` is LGPL-3.0 (checked in `node_modules/*/package.json`). Directories that show a single licence field will show MIT, so use the wording "Open source — MIT for DocuKit's code; includes MuPDF (AGPL-3.0)" wherever a text box allows it. Licence wording depends on Lakshay's decision on the MuPDF notice; confirm before submitting.

---

## 1. AlternativeTo

Where: https://alternativeto.net (sign in with GitHub/Google, then "Add application"). The form is behind sign-in, so the fields below are the usual ones and may differ slightly.

- **Name:** DocuKit
- **Website:** https://docukit.uk
- **Source code:** https://github.com/lakshaysangwan/DocuKit
- **One-line:** PDF and image tools that run in your browser, so your files are not uploaded.
- **Description (about 150 words):**
  DocuKit is a set of PDF and image tools that run in your browser. Your files are processed on your own device using WebAssembly and the Canvas API, and they are not uploaded to a server. There are no accounts and no analytics.

  PDF tools: merge, split, compress, edit (add text, images, shapes, highlights and stamps), sign, digital signature, password protect, unlock, watermark, redact, rearrange pages, crop, add page numbers, PDF to image and image to PDF. Image tools: compress, resize, convert, lock with a password, and View-Once links.

  Redact PDF removes the text and image pixels under each mark from the file instead of only covering them. View-Once sends one image by a link that opens once; the image is encrypted in your browser and the key stays in the part of the link after the #.

  Each tool page can be saved for offline use with a button at the bottom of the page. The source code is open: MIT for DocuKit's code, and it includes MuPDF (AGPL-3.0).
- **Platforms:** Online / Web (works in current desktop and mobile browsers). The site has a web manifest and a service worker, so it can be installed from the browser menu; offline use is per tool page, opt-in.
- **Licence:** Open source — MIT for DocuKit's code; includes MuPDF (AGPL-3.0). Pricing: choose the option for "no payment needed" if the form offers it.
- **Tags:** pdf, pdf-editor, pdf-merge, pdf-compress, redact, privacy, client-side, webassembly, image-compressor, open-source
- **List it as an alternative to:**
  - iLovePDF: same kind of everyday PDF tasks, but DocuKit does them in the browser and never uploads the file. It has fewer tools (no OCR or Office conversion).
  - Smallpdf: same overlap on merge, split, compress, sign and protect. DocuKit has no accounts or task limits and no upload; it does not convert Word or Excel files.
  - Sejda: Sejda also offers a desktop app and handles very large files and more edit types. DocuKit is browser-only and keeps files on your device, but it cannot edit existing text in a PDF.
  - unsee.cc: unsee.cc is built for sending images that vanish. DocuKit's View-Once is similar for one image (and several images or small PDFs) but is one tool among others and does not stop screenshots either. Check how unsee.cc is described on AlternativeTo before claiming the specifics of it.

Check the exact current feature list on the live site before pasting (the several-files View-Once change landed recently).

### How to submit
1. Sign in, click "Add application" (top right menu), fill the fields above. About 15-20 minutes.
2. Add 3-5 screenshots (Redact PDF, Merge PDF, View-Once). Use the real site, no mock-ups.
3. In the "alternative to" box, add the four apps one by one.
4. Watch for: editors may ask you to disclose that you are the author (do it). Reviews and votes from you or friends are against their rules; do not ask for them. Reply politely to any editor message within a day or two.

---

## 2. OpenAlternative and similar open-source directories

### OpenAlternative (https://openalternative.co)
- Submit at https://openalternative.co/submit (sign-in needed to see the form).
- Criteria as far as I could verify (third-party write-ups only, the site does not publish them in a page I could read): open source, actively maintained, English, a clear alternative to a proprietary product. Form fields reported: your name and email, project name, website, repository URL, and the proprietary product it replaces. It may pull extra detail from the repo.
- **Name:** DocuKit
- **Website:** https://docukit.uk
- **Repository:** https://github.com/lakshaysangwan/DocuKit
- **Tagline:** Private PDF and image tools that run in your browser.
- **Description (about 60 words):** DocuKit does PDF and image jobs (merge, split, compress, edit, sign, redact, protect, convert) inside your browser using WebAssembly, so files are not uploaded. No accounts, no analytics. Redaction removes the text and pixels under each mark. Optional View-Once links send one image encrypted in the browser.
- **Licence:** Open source — MIT for DocuKit's code; includes MuPDF (AGPL-3.0). **Alternative to:** iLovePDF, Smallpdf, Adobe Acrobat online (only if the form lists it; do not list Sejda as proprietary-only if they ask for one).
- **Categories/tags:** PDF tools, privacy, productivity, local-first, WebAssembly.
- **Watch for:** the MuPDF licence wording above; listing quality is often judged on stars and activity, and the repo has very few stars, so a rejection or a long wait is possible.

### Similar directories that fit
- **Open Source Alternative To** (https://www.opensourcealternative.to): lists open-source replacements for named paid products. I could not verify its form. Check the page for a "submit" or "suggest" link first.
- **LibHunt / Awesome lists on ecosyste.ms**: indexed automatically once the repo is in a list; nothing to submit.
- Dropped: Product Hunt (a launch, not a directory; separate decision), SaaSHub (does not have an open-source test I could verify).

### How to submit
1. Open the submit page, sign in with GitHub, fill the fields. 10 minutes.
2. Watch for: wait times (reviewed by hand), a request to fix the README or add topics. Do not resubmit while pending.

---

## 3. GitHub awesome lists

Qualifying note: the repo is about 8.5 months old with about 1 star. I only kept lists with no hard star minimum that I could find. Open each list's CONTRIBUTING page once more on the day: I could not read recent-commit dates for any list through the tools I had, so check the last commit date is within the last year before you submit.

### a) Lissy93/awesome-privacy
- URL: https://github.com/Lissy93/awesome-privacy
- Section: no clear PDF section found in the part of `awesome-privacy.yml` I could read (about a third of it). Closest seen: Essentials > File Encryption. Search the yml for "PDF" and "metadata" first. If there is no fitting section, do not submit; open an issue asking where a client-side PDF tool belongs only if you want to.
- Rules: edit only `awesome-privacy.yml` (README is generated), add at the bottom of the section, description 50-250 characters, run `make validate`, PR title "Adds DocuKit to [section]". Open source, repo not new and first stable release older than 4 months, actively maintained, privacy-respecting, funding/ownership transparent, disclose that you are the author. Automated check warns (does not block) under 100 stars.
- Qualifies today: age yes, open source yes, privacy yes. Stars: below the soft warning. Section: unknown. Submit only if a section fits.
- Entry:
```yaml
      - name: DocuKit
        url: https://docukit.uk
        github: lakshaysangwan/DocuKit
        description: |
          Merge, split, compress, edit, sign and redact PDFs, and process images, in the browser using WebAssembly.
          Files are not uploaded, and there are no accounts or analytics.
```
(The description above is about 190 characters; recount after editing.)

### b) mbasso/awesome-wasm
- URL: https://github.com/mbasso/awesome-wasm
- Section: Projects or Examples/Demos (I saw no section just for finished apps; pick the closest after reading the page).
- Rules: one pull request per suggestion, AP-style title case, entry as `[Name](link)` with a succinct description, add at the bottom of the category, check spelling, useful PR title, put the repo link in the commit message body.
- Qualifies: no stated star or age minimum. Fit is reasonable (WebAssembly app) but it is mostly a list of libraries and tools, so the maintainers may say no.
- Entry: `- [DocuKit](https://docukit.uk) - PDF and image tools that run in the browser with WebAssembly, without uploading files.`

### c) mcuking/awesome-webassembly-applications
- URL: https://github.com/mcuking/awesome-webassembly-applications
- Section: Inside the browser > Online Productive Tools.
- Rules: "Welcome PR"; no written rules. Follow the existing line style.
- Qualifies: yes, no minimums stated. Check the last commit date before submitting; skip if nothing has moved in over a year.
- Entry: `*   [DocuKit](https://docukit.uk) — PDF and image tools compiled to WebAssembly that run in the browser, with no uploads.`

### d) hemanth/awesome-pwa
- URL: https://github.com/hemanth/awesome-pwa
- Section: Apps > Tools and Utilities.
- Rules: "check the guidelines and open a PR" (read its contributing file on the day).
- Qualifies: checked in code. The site has `public/manifest.webmanifest` (standalone, 192/512 and maskable icons, linked in `BaseLayout.astro`) and registers `/sw.js` in production. Offline is opt-in per tool page: the "Make this tool work offline" button (`OfflineControl.astro`) downloads that tool; nothing is kept for offline until the visitor clicks it, and View-Once and One-Time Note still need a connection for their server call. Test install and offline on your phone first.
- Entry: `- [DocuKit](https://docukit.uk): PDF and image tools that run in the browser. Installable, and each tool can be saved for offline use on request.`

### Dropped
- sindresorhus/awesome (list of lists, only accepts lists, not apps).
- py-pdf/awesome-pdf: sections are file format, viewers, extraction, generators, manipulators, libraries. It is for developers and libraries; no online-tool section.
- karllhughes/awesome-pdf: appears inactive (last push reported 2021).
- xajkep/awesome-client-side: has a PDF section and fits the idea, but I saw about 2 stars, 12 commits and no rules, so it looks near-abandoned. Optional if you check it and it has recent commits.
- OneOffTech/awesome-pdf: lists libraries and services; I could not confirm a section for browser tools.
- awesome-selfhosted: DocuKit is not run as a self-hosted service with install docs (DEPLOY.md is for Cloudflare).

### How to submit (each)
1. Fork, edit the README (or the yml for awesome-privacy), commit, open a PR. About 15 minutes each.
2. One PR per list. Title and description in the list's style. Mention that you are the author.
3. Do not submit to all on one day. Answer maintainer comments the same day and fix style requests quickly. Expect some PRs to sit unanswered for weeks.

---

## 4. GitHub repo settings

Settings > About (gear icon).

**Description (about 250 characters):**
PDF and image tools that run in your browser using WebAssembly. Merge, split, compress, edit, sign, redact, protect and convert without uploading files. No accounts, no analytics. Optional encrypted View-Once image links. MIT for DocuKit's code; includes MuPDF (AGPL-3.0).

**Website:** https://docukit.uk

**Topics (12):** `pdf`, `pdf-tools`, `pdf-editor`, `redact-pdf`, `privacy`, `client-side`, `webassembly`, `astro`, `react`, `typescript`, `cloudflare-pages`, `image-tools`

---

## 5. dev.to article draft

Where: https://dev.to/new. Tags (max 4): `webdev`, `privacy`, `webassembly`, `javascript`. Canonical URL: leave blank unless you also publish on docukit.uk.

---
title: How we redact PDFs in the browser without uploading them
published: false
tags: webdev, privacy, webassembly, javascript
---

Most online PDF tools ask you to upload the file. For a contract or a form with an ID number on it, that is the part people dislike. We built the redaction tool on DocuKit so the file never leaves the browser tab. This post explains how it works and, more usefully, how you can check that for yourself.

## Covering text is not redacting it

A black rectangle drawn on top of a PDF page is only a picture of a rectangle. The text under it is still in the file, and anyone can select it, copy it or read it with a script. Edit tools that offer a "whiteout" box have the same property. A redaction has to remove the content from the file.

We use MuPDF, compiled to WebAssembly, for this. For each box you draw, the code adds a Redact annotation at that position and then asks MuPDF to apply the redactions on the page. We pass flags so that the text under the box is removed, the image pixels under it are blanked (the pixels under the box, not the whole image), and vector shapes are removed if the box covers them completely. A black box is drawn where the content was. The rest of the page keeps its text, so it stays selectable.

## Getting the rectangle right

The hard part is not the removal call, it is where the box goes. What you draw on screen is in the displayed page's coordinates. A PDF page may be rotated, may have a crop box that does not start at the origin, and may use a different unit scale. We store each mark as a fraction of the displayed page and convert it into the PDF's own coordinate space only when the file is written. Then MuPDF's page transform maps that rectangle into its own page space, so a mark on a rotated scan removes the area you saw covered.

You can also find a phrase instead of drawing: the tool searches the document with MuPDF, case-insensitively, and puts one mark over each line of each match, only over the phrase and not the whole line. You can look at every mark before applying.

## Metadata is a second leak

Removing the visible text does not remove the document's title, author or creator fields. After the redactions the tool blanks these fields. There is also an option for a full strip that goes further: it removes the XMP metadata packet (a separate copy of the same fields) and deletes embedded file attachments. Both can survive a strip of the basic fields alone.

If MuPDF cannot read a particular file, the tool falls back to turning every page into an image with the marks burned in. That removes the text too, but you lose selectable text for the whole document, and the interface shows a note when this fallback was used (it shows nothing extra when MuPDF worked).

## Keeping the work off the network

The MuPDF module is about 10 MB, so it is only loaded on the redaction page, and it runs inside a Web Worker so the page stays responsive. The worker receives the file's bytes from the page, returns the redacted bytes, and is terminated once the job is done, which frees the memory. Nothing in that path calls the network.

The site is served with a Content Security Policy that includes `connect-src 'self' blob: data:`. In plain terms, scripts on the page are only allowed to make requests to the site's own origin, blob URLs and data URLs. If a bug or a bad dependency tried to send your file to another domain, the browser would block it. This does not stop the site's own server from receiving a request, which is why the next section matters.

## How to check it yourself

You do not have to take our word for it.

1. Open the redaction page, then open your browser's developer tools and go to the Network tab. Clear it.
2. Add a PDF, draw a mark and apply it. You will see the page's scripts and the MuPDF module load (these come before or when you start). You should see no request that carries your file.
3. Look at the Response Headers of the page document and find `Content-Security-Policy`.
4. Turn on offline mode in the Network tab (or switch off Wi-Fi) after the page has loaded and redact a file again. It still works, because the work happens on your device.
5. Download the result and test it: open it, select all, and search for a word you removed. Or run `pdftotext` on it and look for the text. A covered-but-not-removed file would still show it.

Our site also has a "Make this tool work offline" button at the bottom of each tool page (it uses a service worker and only downloads when you click it), so you can try step 4 with a cold start too.

## What this does not do

- It cannot remove what is not on the page. If the same sentence is in a bookmark, a form field or a note, you need to deal with those too. Check the result in a viewer and search for the words.
- It removes text and pixels under the area you marked. It does not detect sensitive data for you. You choose what to mark.
- You still trust the page's JavaScript each time you load it, as with any web app. The code is open source, so you can read what runs: DocuKit's own code is MIT. A browser-only tool lowers exposure; it does not make trust unnecessary.
- The MuPDF engine we bundle is AGPL-3.0-or-later, separate from DocuKit's MIT code; check its terms if you plan to reuse the approach.

## Why do it this way

The same idea runs through the other tools on the site: merge, split, compress, sign and others use WebAssembly and the Canvas API on your device. The one exception is the optional View-Once image link, which stores an encrypted copy on a server and deletes it when it is opened. For that, the key is in the part of the link after the #, which browsers do not send to servers.

The source is at https://github.com/lakshaysangwan/DocuKit and the tool is at https://docukit.uk/redact-pdf/. I would like to hear where the checks above fall short, especially from people who redact documents for work.

<!--
Owner reference, delete before publishing. Claims and their code:
- Redact annotation + applyRedactions with REDACT_IMAGE_PIXELS, REDACT_LINE_ART_REMOVE_IF_COVERED, REDACT_TEXT_REMOVE, black boxes: src/workers/mupdf-worker.ts
- Rotation / CropBox / UserUnit mapping, page.getTransform(): src/workers/mupdf-worker.ts (toPageSpace), src/lib/pdf/page-geometry.ts
- Marks stored as fractions of displayed page, converted at write time: src/lib/redact/marks.ts
- Find phrase, one rectangle per line of each match: src/lib/redact-with-mupdf.ts (findPhraseWithMupdf), src/lib/redact/find-phrase.ts
- Info fields blanked; stripMetadata deletes Root/Metadata (XMP) and embedded files: src/workers/mupdf-worker.ts
- Raster fallback if MuPDF fails: src/components/islands/redact-pdf/RedactPdfTool.tsx (method 'mupdf' | 'raster')
- Worker spawned per job and terminated; ~10 MB WASM lazy-loaded: src/lib/redact-with-mupdf.ts, worker header comment
- CSP connect-src 'self' blob: data: : public/_headers
- Offline service worker: scripts/offline/offline-worker.mjs
- VERIFIED: the UI shows a raster-note only when method is 'raster' (RedactPdfTool.tsx); the offline control is on every tool page via ToolPageLayout (redact-pdf.astro uses it); mupdf is AGPL-3.0-or-later.
- "You see the redacted pages before you download": tools-registry.ts redact-pdf longDescription.
-->

### How to submit
1. dev.to > Create Post, paste the article body (the front matter block sets title and tags). Save as draft and use Preview. About 30 minutes including a final read-through.
2. Before publishing: run steps 1-5 yourself on the live site so every sentence is true, and remove the HTML comment at the end. Add a cover image only if it is a real screenshot.
3. Watch for: dev.to allows posts about your own project but expects them to teach something; do not paste only a link. Say you built it (the post does). Reply to every comment in the first day, and fix any factual error the commenters find, in the post.

---

## Order and pacing

1. Confirm the MuPDF licence wording with Lakshay: licence wording depends on Lakshay's decision on the MuPDF notice, so confirm before submitting.
2. AlternativeTo and OpenAlternative (slow to be approved, so start first).
3. dev.to article, then the two WebAssembly lists and awesome-pwa one at a time, a few days apart.
4. awesome-privacy only if a fitting section exists.
