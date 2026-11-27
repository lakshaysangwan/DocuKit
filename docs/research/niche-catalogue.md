# Niche search opportunities catalogue

Task R2. Written 2026-11-27. A living list of low-competition search ideas for DocuKit. Add to it; do not rewrite history.

## Method and limits

- About 30 web searches (standard mode) on 2026-11-27, covering English, German and Persian phrasing, plus the existing tool list in `src/lib/tools-registry.ts` and `src/lib/landing-pages.ts`.
- **No search volumes were available.** "Evidence" below is only what the results page showed: who ranks (big vendors, thin tools, app-store listings, forum threads), whether people ask for it plainly, and whether current answers need an upload or an app. Treat every ranking as a hypothesis to check in Search Console after launch.
- Competition rating is a judgement from the first results page: weak (apps, blogs, or upload tools only), medium (a few dedicated browser tools), strong (big vendors or many dedicated tools).
- Many competitor privacy claims ("no upload") are their own and were not verified.

## Search Console snapshot (28 days to 2026-11-27)

820 clicks, 7.81k impressions. `/view-once-image/` has 756 clicks. Top queries: "self-destruct image link" 34, "self destruct image link" 32, "one time photo link" 10, "view once link" 7, "one time image view link" 4, "one time photo" 3, "one time view" 3. Countries: India 14%, Iran 9%, US 8%, UK 6%, Germany 5%. Generic tools (merge, compress) get almost nothing.

Reading of this: the traffic is **plain-worded task phrases** ("link", "one time", "photo") rather than tool names. The ideas below follow that pattern.

## How to use this file

1. Pick from the Candidates table by rank, then read the fuller note under it.
2. Before building, re-check the live results page (see "How to re-check").
3. Copy rules (`HANDOFF.md` section 2) apply to every page: never the word "free" in visible copy, claim only what the tool really does, keep the privacy promise.
4. Change the Status column when something ships or is dropped; add the date.

Effort: S = a landing page on an existing tool (hours). M = a small new mode or tool (a day or two). L = a new tool plus content, or a language/RTL effort.

## Queued (chosen by the owner; not re-pitched)

| ID | Idea | Status |
|---|---|---|
| N1 | View-Once task pages plus a password option | queued |
| N2 | One-time note link | queued |
| N3 | Photo location (EXIF/GPS) remover | queued |
| N4 | India exam and government form photo and signature presets | queued |

Notes added from this research, for whoever builds them:

- N2: the market has many tools (Privnote, Onetime Secret, BurnLink and others appeared). Standing out means the in-browser encryption story and the plain phrases, not the feature. State clearly that a recipient can still copy or screenshot the text.
- N3: results show the usual answer is "use Windows Properties / Mac Preview / iPhone Photos", plus a W3Schools in-browser remover. Weak-to-medium competition; the phrase "before posting" and per-platform pages (WhatsApp, Instagram, Marketplace listings) are the angle. Say what is removed (the EXIF block) and that re-encoding is how it is done.
- N4: more crowded than expected. Several client-side resizers for SSC/UPSC/bank presets already rank (onlineresult.in, globaldrishti.in, sahisarkarijobs.in, testbook). Their spec lists disagree with each other (the UPSC photo size was quoted three different ways), so the winning move is accurate, dated, per-exam presets with a note to confirm against the official notice. Do not promise acceptance by any portal.

## Candidates (ranked)

Rank is by expected value: demand shape, weak competition, cheap build, honesty risk. Ranks 1-5 are the recommended next builds after N1-N4.

| Rank | Idea | Example searches | Competition | Fit | Effort | Status |
|---|---|---|---|---|---|---|
| 1 | Watermark an ID or document copy ("for verification only", recipient and date) | add watermark to ID card copy; watermark Aadhaar copy; watermark passport scan for landlord | weak-medium | Reuses Watermark PDF and its image support; needs a tiled/diagonal repeat and a purpose-text preset | S-M | candidate |
| 2 | Black out or blur part of an image or screenshot (redact image) | blur face in photo; hide text in screenshot; blur number plate; black out Aadhaar number | medium (apps, Snagit, a few web tools, many upload ones) | New image tool; the redaction idea exists for PDFs (Redact PDF) | M | candidate |
| 3 | Image size pages by KB: 10, 20, 30, 200, 500 KB, plus pixel presets for visas | compress image to 20kb; reduce photo to 30kb; resize to 600x600 | medium-strong (Cloudinary, Zamzar, Wondershare, W3Schools all have pages) | Reuses Compress Image target-size mode; existing pages are 50 KB and 100 KB | S | candidate |
| 4 | Remove metadata from a PDF (author, software, dates) | remove metadata from PDF; remove author name from PDF | medium (pdf24 upload, Adobe, Smallpdf, Sejda) | New small tool using the PDF library already in use; no re-render needed | S-M | candidate |
| 5 | Make a signature image with a transparent background | signature transparent background; photo of signature to PNG | strong in general (remove.bg, Canva, Fotor, Picsart) but all upload-based AI | Sign PDF already cleans paper from a signature photo; needs a PNG download path | M | candidate |
| 6 | Mask Aadhaar number (first 8 digits) | mask aadhaar online; hide aadhaar number in pdf | weak for individuals (results were business APIs, the UIDAI download, one promo tool) | Image redact (rank 2) plus Redact PDF; a task page for each | S once rank 2 exists | candidate |
| 7 | Combine photos into one PDF on a phone | photos to pdf iphone; combine pictures into one pdf android | medium (blogs, app listings; built-in routes exist) | Reuses Image to PDF; landing pages per device | S | candidate |
| 8 | Photo that looks like a scan (grayscale, high contrast, optional straighten) | make photo look scanned; black and white document photo for upload | weak (apps and Adobe) | New image tool; straightening is the hard part, grayscale and contrast are easy | M | candidate |
| 9 | Compress a PDF to fit an email limit (25 MB Gmail, 10 MB corporate) | reduce pdf size for email; pdf too large to email | strong (Adobe, Smallpdf, many blogs) | Reuses Compress PDF with 10/20 MB targets | S | candidate (low) |
| 10 | Split a PDF by file size | split pdf by size; split pdf under 10 MB | medium (iLovePDF, Wondershare; Acrobat only 0.5-10 MB) | Extends Split PDF with a size mode; needs a per-page size estimate | M | candidate |
| 11 | German "ohne Upload" task pages (resize image, PDF to image, compress) | Bild verkleinern ohne Upload; PDF in Bild umwandeln ohne Upload DSGVO | medium (techtest.org, Squoosh, mousePDF, Filee; German tech press covers local tools) | Needs German copy; tools reused | M-L | candidate |
| 12 | Persian image-to-PDF and image size pages | تبدیل عکس به پی دی اف; کم کردن حجم عکس | weak-medium (Persian blogs and a few tools; mostly articles, not tools) | Needs Persian copy and RTL layout; tools reused | L | candidate |
| 13 | HEIC to JPG on Windows 11 ("can't open HEIC") | open heic windows 11; heic to jpg windows | strong (Microsoft forums, Tom's Hardware, Laptop Mag) | HEIC to JPG already live; landing wording only | S | candidate (low) |
| 14 | Flatten a PDF so text can't be edited (page-image copy) | flatten pdf; make pdf non-editable | strong (Adobe, Smallpdf, Sejda) | Could be built from PDF to image and Image to PDF; text becomes pixels | M | candidate (low) |
| 15 | Passport and visa photo to exact pixel size (US 600x600, 240 KB; 35x45 mm) | us visa photo 600x600; passport photo resize 35x45 | strong (passport-photo.online, PhotoAid, Cloudinary, ezgif) | Resize plus compress with presets; cannot check face rules | S-M | candidate (low); fold into the N4 presets work instead |
| 16 | White-paper look for a document photo (remove shadows and background tint) | document shadow removal; scan background white | weak (apps) | Overlaps rank 8 | M | merge into rank 8 |

### Notes on the top candidates

**1. Watermark an ID copy.** Demand shape: people must send an ID scan to a landlord, bank or employer and are told to watermark it. Results showed a mix of tiny dedicated tools (an Indonesian KTP watermark tool, a generic "watermark ID document" page, iPhone apps) and a how-to blog, so there was no clear winner for the plain phrase. Honesty: say a watermark discourages misuse and does not prevent it; suggest redacting fields that are not needed first, and keeping the original. Do not call the result "secure". Wording the tool can truthfully use: tiled, diagonal text of the user's choosing.

**2. Redact an image.** Results: iOS apps dominate "blur face"; web results were an upload tool (Cloudinary) and vendor tutorials. The advice sources agree on one point that shapes the tool: **blur and pixelate can sometimes be reversed and semi-transparent marks can be brought back, so the default must be a solid opaque box, and the export must be a freshly encoded image with metadata removed.** A blur mode may exist but must be labelled as hiding from casual viewers only. Do not claim automatic face detection unless it is built and tested.

**3. KB pages.** Competitors have the pages, but several upload. DocuKit's edge is in-browser and showing the quality it had to use. Add dimension guidance, because sources say a form often checks pixels as well as KB and that resizing before compressing gives a cleaner result. Pages for 20 KB and 30 KB are the new ones; 10 KB is probably too small for anything but a signature.

**4. PDF metadata remover.** Demand is "before sending" (job applications, court filings; a court-site guide was among the results). Be exact: it clears the document information fields (author, title, creator, producer, dates) and XMP metadata; it does not remove hidden text, comments or embedded files unless built to. Name what it did and did not clear on the result screen.

**5. Transparent signature PNG.** Competitors are AI background removers behind uploads. A threshold method suits dark ink on white paper and runs locally. Caveat: it works best on a clear photo; say so. The output must be a PNG (a JPG would fill the area with white).

**6. Aadhaar mask.** Sources: UIDAI offers an official masked Aadhaar download, and the usual rule is to hide the first eight digits. Offer it as "hide digits in your copy" with a solid fill, not as legal or official masking. Never describe the output as a UIDAI masked Aadhaar.

**9. PDF for email and WhatsApp.** The Gmail 25 MB limit is real (attachments grow by about a third when encoded, so aim lower). The WhatsApp idea is weaker than R1 assumed: most sources say a PDF sent as a document can be up to 2 GB; the 16 MB figure applies to photos and videos sent as media. Do not build a "PDF for WhatsApp" page on a size claim. (One source gave different video figures; unresolved.)

**15. Passport and visa sizes.** The US State Department page, as quoted in the search summary, says digital photos are JPEG, 600x600 to 1200x1200 pixels, 240 kB or less, colour, sRGB (re-read the official page before shipping a preset). A 35x45 mm photo is not 600x600; at 300 DPI it is about 413x531 pixels. R1's pairing of "35x45 mm" with "600x600 px" mixes two different formats, so presets must be per country. The market is strong and sells face-compliance checking, which DocuKit cannot honestly offer.

## Country angles

**India.** Strongest signal in current traffic besides view-once links. Form chores: exam photo and signature size (N4), Aadhaar masking (candidate 6), KB-limited uploads (candidate 3), scanned-look documents for upload portals (candidate 8). Results include many "Sarkari" job sites with client-side resizers, so compete on accuracy and trust, not novelty. Hindi pages were not tested; consider later.

**Iran / Persian.** 9% of clicks, from an audience that may be searching in English or Persian (unknown). A Persian search for image to PDF returned Persian blog articles (Technolife, Digikala Mag, Digiato) and one named converter, with no dominant tool; a Persian image-size query returned articles and one example form limit (400x300 px, 70 KB), unverified for any specific portal. So a Persian page is plausible but needs RTL support and real Persian copy checked by a native reader. Two caveats: reachability from Iran depends on hosting and network conditions outside this research; and Persian view-once and sharing pages may suit this audience best, since the existing traffic comes from there. Candidate 12.

**Germany.** 5% of clicks. German results for "ohne Upload" show an active theme: tech press (borncity.com, netzwelt) writes about local PDF tools and warns that "in the browser" claims can hide uploads. That favours a clear privacy explanation and German copy. The tip repeated in the press (check the network tab) can be used as a trust point. Competitors exist (techtest.org, Squoosh, mousePDF and others), so medium. Candidate 11.

**United States and UK.** Visa and passport photo (candidate 15) and email-size pages (candidate 9) are relevant, both with strong competition; view-once phrases are the live demand.

**Other.** Indonesia: a KTP watermark tool exists on GitHub, suggesting the ID-copy watermark idea (candidate 1) travels. Not researched further.

## Rejected or not worth it

| Idea | Reason |
|---|---|
| "PDF for WhatsApp" size page | PDFs sent as documents can be up to 2 GB per most sources; the 16 MB limit is for media. A size claim would mislead. |
| View-once that blocks screenshots or "can't be saved" | Impossible in a browser; even WhatsApp and Signal do not stop a second phone. Keep the existing honest wording. |
| Automatic passport-photo compliance checking (face position, background) | Cannot be claimed truthfully without a tested model; strong competitors sell it; a wrong "approved" is harmful. |
| Official-looking masked Aadhaar or any government-format output | Would imply authority; UIDAI provides its own. Only "hide digits" with a plain label (candidate 6). |
| AI background removal for photos | Needs a heavy model, strong competition (remove.bg, Canva, Picsart), weak fit for a small browser tool. |
| OCR / scanned-PDF to text | Large download and quality burden; heavy competition; outside plain photo and document chores. |
| Sending large files via link (a Gmail alternative) | Needs storage and bandwidth; competes with Drive and WeTransfer; strains the in-browser promise. |
| Video view-once or video tools | Out of scope; different engineering and storage cost. |
| Generic merge, compress and split head terms | Dominated by Adobe, Smallpdf and iLovePDF; Search Console shows almost no return. |
| Upload-to-Drive-to-view answers for HEIC | Not a DocuKit fit; HEIC is already covered. |

## How to re-check

Repeat every 4 to 6 weeks, and before building any candidate.

1. **Search Console, Performance, Queries**: filter by Country (India, Iran, Germany, US, UK), then by Page. Look for queries with impressions but average position worse than 20; those are the ideas worth a page. Sort by impressions, not clicks. Compare 28 days against the previous period.
2. **Wording to scan for**: queries containing "link", "one time", "photo", "kb", "size", "mask", "blur", "watermark", "metadata", "location". Add new phrasings to the example-searches column.
3. **Search Console, Pages**: check whether the existing size pages (compress-image-to-50kb, compress-image-to-100kb) get impressions at all; if not, size pages are not pulling and rank 3 should drop.
4. **Live results check** for each candidate before building: search the exact phrase in English and the local language (private window, target country where possible). Record who is in the top 5, whether they upload, and whether a forum thread ranks (a forum in the top 5 suggests weak competition).
5. **Searches to repeat**: "blur face in photo without uploading", "add watermark to ID card copy", "reduce photo to 20kb", "remove metadata from PDF", "mask aadhaar online", "Bild verkleinern ohne Upload", "تبدیل عکس به پی دی اف", "make photo look scanned".
6. **Verify specs before publishing a preset**: official pages only (for example the US State Department photo page, each exam's current notification). Date every preset and say to confirm with the official notice.
7. **Not yet checked** (worth a future round): Hindi, Turkish and Arabic phrasing, Reddit and Quora threads read directly (the search tool returned few), "people also ask" boxes, and Bing results.
