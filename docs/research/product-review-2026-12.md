# Product review: our picks and what to build next (R3)

Written 2026-12-04. Evidence: Search Console (28 days to 2026-11-27: 820 clicks, 756 on `/view-once-image/`), the niche catalogue (R1/R2), the code, and a few web searches today. No search volumes are available anywhere, so "demand" below is a judgement from who ranks and how people phrase things. Treat it as a bet to check in Search Console.

## The one-paragraph reading

DocuKit does not have a PDF-tools business. It has a **"send something once, privately" business**, and the PDF toolbox is the supporting cast. 92% of clicks come from people typing plain phrases ("self destruct image link", "one time photo link") and finding a page that does exactly that. Every new build should be judged by one question: is it a plain-worded need with no strong tool ranking for it, or does it feed View-Once? Tools that fail both tests are shelf stock.

## 1. Verdict on the current picks

| Pick | Verdict | Why and what to change |
|---|---|---|
| **N2 One-Time Note** | **Keep, and move it up the ship order.** | It is the closest relative of the only product that works, and it reuses the same backend. But the market is crowded (Privnote, BurnLink, NopeNotes, GoneAfterRead, open-source clones all appear). Do not compete on "burn after reading". Win on plain phrases ("one time link for a password", "send a password that opens once", "self destructing text link") and on "encrypted in your browser, key never sent". Make the title lead with the task, for example "Send a Password or Note That Opens Once". Add 2 task pages: `/one-time-password-link/` and `/self-destructing-note/`. Risk: it makes us look like a secrets service; keep the plain line that the recipient can copy the text. |
| **N5 Black out / blur a photo** | **Keep, adjust the pages.** | Medium competition, but it pairs with View-Once (people hide a number or face, then send). The tool name is fine; the searches are not "redact image". Add task pages: `/blur-face-in-photo/`, `/hide-text-in-screenshot/`, `/blur-number-plate/`, `/mask-aadhaar-number-in-photo/` (label "hide digits in your copy", never "official masked Aadhaar"). Title should say "Blur or Black Out Part of a Photo" because "blur" is the word people type. Solid fill stays the default. |
| **N6 ID-copy watermark** | **Adjust.** | The three pages are fine, but they only take PDFs. Most people holding an Aadhaar or passport copy have a phone **photo**, so the plain-worded searcher hits a wall at step one. UIDAI's own guidance is "mask the first 8 digits", so a watermark alone is half the answer. Fix: (a) accept a photo directly on these three pages (see decision 4), and (b) put "Hide the digits first" with a link to N5 in the page. Keep the "For verification only" wording and the honest line that it discourages misuse, not prevents it. |
| **N7 Remove PDF Metadata** | **Keep, low expectations.** | Cheap, honest, medium competition (pdf24, Adobe, Sejda). The "what was and was not removed" screen is the real edge. Title already good. It will bring a trickle, not a wave. Ship it, add one task page `/remove-author-from-pdf/`, and stop there. |

**Ship order:** N2 first, not last. It is the one with the best chance to repeat the View-Once pattern. The gate problem is already resolved by `TEXT_TOOLS`; N5 and N6 do not depend on it.

## 2. Doubling down on View-Once (ranked)

1. **Task pages for the next intents (S each).** The four live pages are a start. Add the phrases people type next to them: "send photo that can only be opened once", "private photo link that expires", "one time link for ID photo / document photo", "self destructing link for screenshot". One page per distinct phrase, each with its own title and a genuinely different first paragraph (not a copy), and each linked from the View-Once page and the footer. **S**
2. **Non-English task pages for Iran (9% of clicks) and India (14%) (M-L).** Persian is the biggest unknown but the traffic already exists. One Persian View-Once page (RTL, native-speaker checked) is the cheapest test of the whole language idea. Hindi second. Do this before any German work. **M**
3. **A "how to" guide that answers the competitor question (S).** WhatsApp's own View Once exists and has known gaps (screenshots on a second phone, a reported web bypass). People searching "view once link" are often those who want it *outside* WhatsApp or for a desktop file. One honest guide: "View Once on WhatsApp vs a view-once link: what each can and cannot stop". Informational pages also earn links. **S**
4. **Link preview for the link itself (S).** When the link is pasted into WhatsApp/Telegram/iMessage it shows a preview. Make sure the preview is a neutral card ("Open once. Encrypted in your browser.") that reveals nothing about the image. Recipients who see a clear, trustworthy card open it; one that looks like phishing gets ignored. Also doubles as brand exposure. **S**
5. **Sender reassurance after sending (S).** After creating the link, show "Copy link" plus a one-line "Tell them: it opens once, so don't open it yourself to test". Fewer wasted links, fewer bad impressions. **S**
6. **Sender sees "opened" (M, risky).** A frequently wanted feature, but it needs either an account or a stored status keyed to the link. Skip unless it can be done without identifying anyone. **M**
7. **Multiple images / small PDFs in one link (M).** Wider intent ("send a document once"). Honest size caps; the encrypted-copy wording must change. Do after the above. **M**

Distribution: the site cannot buy ads or run analytics. The only cheap off-site moves are a short post on a privacy subreddit or Hacker News ("Show HN: a view-once link where the key never reaches the server"), and getting listed on alternative-to lists. One post, not a campaign.

## 3. Next builds, ranked

| # | Build | Target queries | Why we can win | Effort | Honest risk |
|---|---|---|---|---|---|
| 1 | **View-Once phrase pages + Persian page** (section 2, items 1-2) | "send photo that opens once", Persian "عکس یک بار مصرف لینک" | The only proven demand we have | S then M | Persian copy needs a native reader. |
| 2 | **Password/secret link pages on N2** | "send password securely one time link" | Plain intent; crowded, but phrase-led pages beat tool-name pages | S | Looks like a security product; wording must stay modest. |
| 3 | **Photo accepted by the ID watermark pages** | "watermark aadhaar photo", "add watermark to ID card photo" | The searcher's real file is a photo | M | Needs the image path built and tested. |
| 4 | **Image size pages: 20 KB and 30 KB** | "compress image to 20kb", "reduce photo to 30kb" | Cheap reuse of Compress Image; Indian form audience already visits | S | The catalogue itself says to check whether the 50/100 KB pages get impressions first; if they have none, drop this. |
| 5 | **Mask Aadhaar number pages (on N5)** | "mask aadhaar online", "hide aadhaar number in photo" | Weak competition (APIs, UIDAI download) | S | Must never imply an official masked Aadhaar. |
| 6 | **Transparent signature PNG** | "signature transparent background" | Logic already exists in Sign PDF | M | Strong AI-tool competition; works only on clear photos. |
| 7 | **Photos to PDF on a phone pages** | "photos to pdf iphone" | Pure copy pages on an existing tool | S | Medium competition from built-in OS routes. |

Skip for now: passport/visa photo sizes, flatten PDF, German pages, split by size.

## 4. Pending product decisions

- **Image watermark for ID photos:** Yes, as an option on the three ID pages, not a new top-level tool (decision 3 in section 3). Photos are the real input.
- **Date "4 December 2026":** Fine. Indian English reads day-month-year. Keep the full month name; it avoids 04/12 vs 12/04 confusion.
- **"No Uploads" tagline vs View-Once:** Qualify it. A site that says "No Uploads" and also stores an encrypted copy invites a trust story we cannot win. Use "Your files stay in your browser" for the PDF/image tools and say plainly on View-Once pages that an encrypted copy is stored until opened. A shorter line in the share image: "Private tools. Nothing leaves your browser unless you send a link."
- **Page Numbers "of N":** N should be the last number printed (start 3 on 5 pages: "Page 7 of 7"). Anything else looks like a bug.
- **Image to PDF Cover crop:** Stop at the margins. Cropping content silently is worse than a blank edge; "Cover" can say so in its label.
- **Edit PDF drag-to-draw shapes:** Defer. No search evidence for it; Edit PDF is a generic-tool bet.

## 5. Stop doing and risks

- **Stop adding generic PDF features.** Merge, split and compress polish does not move clicks. Features like Edit PDF drag-to-draw and Compress internals are for quality, not traction.
- **Stop testing at industrial scale for small pages.** A 900+ test gate per task page is a lot of effort on a tiny landing page. The task page families (N4, N6) could ship under a "landing page only" gate.
- **Trust risk:** the "No Uploads" tagline (above), and the Cloudflare bot-detection script that still runs while the privacy page says "sets no cookies". Fix the dashboard setting soon; the wording promise matters more than any new feature.
- **Single-page dependency:** 92% of clicks on one URL. A Google ranking change or a takedown request hurts hard. Task pages and the guide spread that risk.
- **Abuse risk:** View-Once and One-Time Note can be used to send things we would not want to host. Keep size caps and expiry short, and have a plain contact line for reports.
- **Exam pages go stale** every year. Put a calendar reminder to re-check them each autumn, or remove the dates.

## 6. What to measure (Search Console only)

Use **28 days vs the previous 28**, and look at 6-8 weeks after each page ships (new pages take weeks to rank). Filter by Page, then sort by **impressions**, not clicks.

| Move | Watch | Success looks like |
|---|---|---|
| View-Once task pages | Pages: the four live pages plus new ones; queries with "link", "one time", "disappearing" | Total clicks across View-Once pages up, and new pages each showing their own queries |
| Persian page | Country = Iran, Page = new page | Impressions within 4 weeks; clicks within 8 |
| N2 | Queries with "note", "password", "secret"; its page | Any impressions by week 4; average position under 20 by week 8 |
| N5 / N6 | Queries with "blur", "mask", "watermark", "aadhaar" | Average position and impressions; position worse than 20 with impressions means improve the title |
| N7 | "metadata", "author" | Expect small numbers; judge by impressions only |
| Size pages | Impressions on 50 KB / 100 KB pages | Decides whether 20/30 KB are worth building (catalogue rule) |
| Trust | Cloudflare server-side visits vs Search Console clicks | Repeat visits cannot be seen; use Cloudflare totals trend only |

Check also the "Queries" list every 4 weeks for new plain phrases; each one with impressions and position worse than 20 is a task page waiting to be written.
