# Launch post draft: View-Once image links

For Lakshay to post himself. Nothing here is posted by us. Facts below were checked against `src/lib/view-once.ts`, `functions/api/view-once/[[path]].ts` and the `view-once-image` entry in `src/lib/tools-registry.ts`.

---

## Variant 1: Show HN

**Title:** Show HN: View-once image links, encrypted in the browser (key stays in the URL #)

**First comment:**

Hi HN. This is a small tool for sending one image by a link that opens once: https://docukit.uk/view-once-image/

How it works:

- The image is encrypted in your browser with AES-256-GCM (Web Crypto) under a random key. Only the ciphertext is uploaded.
- The key goes in the URL fragment (after the #), which browsers do not send to servers. The server (a Cloudflare Pages Function with KV storage) holds data it cannot decrypt.
- On the first open the function returns the ciphertext and deletes it. A second open says it is gone. If nobody opens it, it is deleted at expiry: 1 hour, 6 hours, 24 hours or 7 days.
- Optional password: the AES key is derived with HKDF-SHA-256 over the link key and PBKDF2-SHA-256 (600,000 rounds) of the password. A check value in the link lets the recipient's browser reject a wrong password without making any request, so a typo does not use up the view.
- Limit: 10 MB; JPEG, PNG, WebP, GIF, AVIF, BMP.

What it cannot do: stop a screenshot or a saved copy, or stop someone who gets the link first. The server also sees your IP address, as any site does. Delete-on-read is a KV read followed by a delete, so it is not an atomic operation. Two requests at nearly the same moment could in theory both get the data.

The site has no analytics. [repo link, if you want to share it] (MIT licensed). The rest of the site is browser-only PDF and image tools.

I would like feedback on the crypto design and the threat model.

---

## Variant 2: Privacy subreddit (r/privacy or r/privacytoolsIO)

**Title:** I made a tool to send an image by a link that opens once, with the key kept out of the server

**Body:**

I built a small web tool for sharing a sensitive image (an ID photo, a document) without leaving it on someone's server.

- Your browser encrypts the image (AES-256-GCM) before upload. The decryption key lives only in the link after the #, which browsers never send to a server.
- The server stores only encrypted data. It deletes it the first time the link is opened, or at expiry (1 hour to 7 days).
- You can add a password, sent by another route. A wrong password is caught in the recipient's browser, so it does not use up the view.
- Up to 10 MB. No analytics on the site.

Limits, honestly: the recipient can screenshot or save it, and anyone who gets the link before the intended person can open it. You are trusting the site's JavaScript each time you load it, since it does the encryption. The server sees your IP like any site does.

https://docukit.uk/view-once-image/ [repo link, if you want to share it] (MIT licensed)

Feedback on the design is welcome.

**Rules to check before posting (Reddit):**
- Read the current sidebar rules of the exact subreddit: many ban or limit self-promotion and require a flair or mod approval.
- Check the site-wide self-promotion guideline (the "10%" rule of thumb): your account should not be only your own links.
- Check whether the sub allows posts about your own project, or only a weekly/megathread.
- Say plainly that you made it (done above). Do not ask friends for upvotes.
- Some privacy subs dislike "trust me" crypto claims, so keep the limits paragraph.

---

## Before you post

- **When:** For HN, a weekday morning US Eastern (roughly 8-11am ET, Tue-Thu) is the usual advice. Reddit: similar, check the sub's quiet hours.
- **Be there:** Stay for the first 2-3 hours and answer every comment yourself, politely and briefly. Do not ask others to upvote (HN penalises this).
- **Test first:** Make a link, open it on a second device, check the link is gone after.
- **Expect these questions:**
  - "Why trust the server's JavaScript?" You have to, as with any web-based crypto: the page that does the encryption comes from the server each load. Say so. The code is open to read; there is no build-time pinning or signed bundle.
  - "What stops the server serving malicious JS?" Nothing technical on your side except reading the code and trusting the host. A compromised or malicious server could ship code that leaks the key. Say that this tool lowers exposure, it does not remove trust.
  - "Can the recipient not just screenshot it?" Yes. "Once" means the link opens once.
  - "Link preview bots use up the view?" Nothing is fetched until the recipient presses "Open image", so previews should not trigger it. Worth confirming by test before you claim it in comments.
  - "Is delete really atomic?" No (KV get then delete). Be upfront.
  - "Why not Signal or an existing tool?" Different use: it needs no account or app for the recipient.
- Do not use the word "free" in replies either.
