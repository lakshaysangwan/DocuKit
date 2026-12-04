# Persian (fa) View-Once Image page: copy for native-speaker review

Page: `/fa/view-once-image/`. Source of the strings: `src/lib/view-once-fa.ts` (and the page `src/pages/fa/view-once-image.astro`). **Held, not shipped, until a native speaker approves.** Please correct anything unnatural, and answer the questions at the end.

Format: Persian | English back-translation.

## Head

| Persian | English back-translation |
|---|---|
| Title: لینک عکس یک‌بار مصرف؛ ارسال عکسی که بعد از یک بار دیدن حذف می‌شود \| Docukit | One-time-use photo link; send a photo that is deleted after being seen once \| Docukit |
| Meta description: عکس را با لینکی بفرستید که فقط یک بار باز می‌شود. عکس پیش از آپلود در مرورگر شما رمزگذاری می‌شود، کلید فقط در لینک است و به سرور ما نمی‌رسد. | Send a photo with a link that opens only once. The photo is encrypted in your browser before upload, the key is only in the link and does not reach our server. |
| H1: ارسال عکس با لینک یک‌بار مصرف که بعد از یک بار دیدن حذف می‌شود | Send a photo with a one-time-use link that is deleted after being seen once |

## Intro and note about the tool language

| Persian | English |
|---|---|
| عکس را انتخاب کنید، لینک بسازید و برای یک نفر بفرستید. نسخهٔ رمزگذاری‌شدهٔ عکس همان لحظه‌ای که لینک اولین بار باز شود از سرور پاک می‌شود. اگر کسی آن را باز نکند، با پایان مهلت لینک پاک می‌شود. اختیاری هم می‌توانید برای لینک رمز عبور بگذارید. | Choose the photo, make a link and send it to one person. The encrypted copy of the photo is deleted from the server the moment the link is first opened. If nobody opens it, it is deleted when the link's time limit ends. You can optionally also put a password on the link. |
| دربارهٔ زبان ابزار. | About the tool's language. |
| ابزار زیر فعلاً فقط انگلیسی است. دکمه‌ها و برچسب‌هایی که می‌بینید این‌ها هستند: | The tool below is English only for now. The buttons and labels you will see are these: |
| ساخت لینک یک‌بار مصرف = Create view-once link | Make one-time link |
| کپی لینک = Copy link | Copy link |
| مهلت لینک = Link expires after | Link's time limit |
| رمز عبور (اختیاری) = Password (optional) | Password (optional) |
| باز کردن عکس (دکمهٔ گیرنده) = Open image | Open photo (the recipient's button) |

## Steps (heading: چطور عکس یک‌بار مصرف بفرستیم = How to send a one-time photo)

| Persian | English |
|---|---|
| ۱ عکس را اضافه کنید: یک عکس JPEG، PNG، WebP، GIF، AVIF یا BMP تا ۱۰ مگابایت را بکشید و رها کنید یا انتخاب کنید. | 1 Add the photo: drag and drop, or choose, a JPEG, PNG, WebP, GIF, AVIF or BMP photo up to 10 MB. |
| ۲ مهلت را انتخاب و لینک را بسازید: یک ساعت، شش ساعت، ۲۴ ساعت یا هفت روز را انتخاب کنید، اگر خواستید رمز عبور بگذارید و دکمهٔ «Create view-once link» را بزنید. | 2 Choose the time limit and make the link: pick one hour, six hours, 24 hours or seven days, set a password if you like, and press "Create view-once link". |
| ۳ لینک را کپی و برای یک نفر بفرستید: دکمهٔ «Copy link» را بزنید و لینک را برای یک نفر بفرستید. این لینک فقط یک بار باز می‌شود. | 3 Copy the link and send it to one person: press "Copy link" and send the link to one person. This link opens only once. |

## "Know before you use" (heading: پیش از استفاده بدانید)

| Persian | English |
|---|---|
| لینک فقط یک بار باز می‌شود. بار دوم فقط پیام می‌دهد که عکس دیگر وجود ندارد. | The link opens only once. The second time it only says the photo no longer exists. |
| جلوگیری از اسکرین‌شات یا عکس گرفتن از صفحهٔ نمایش ممکن نیست. «یک‌بار مصرف» یعنی لینک یک بار باز می‌شود، نه اینکه گیرنده نتواند عکس را نگه دارد. | Preventing a screenshot, or a photo taken of the screen, is not possible. "One-time-use" means the link opens once, not that the recipient cannot keep the photo. |
| تا وقتی لینک باز نشده، یک نسخهٔ رمزگذاری‌شدهٔ عکس روی سرور می‌ماند. سرور کلید رمزگشایی را ندارد. | Until the link is opened, an encrypted copy of the photo stays on the server. The server does not have the decryption key. |
| کلید در بخش بعد از # در لینک است. مرورگرها این بخش را هرگز به سرور نمی‌فرستند. | The key is in the part of the link after the #. Browsers never send this part to the server. |
| رمز عبور اختیاری است. اگر بگذارید، فقط با لینک نمی‌شود عکس را باز کرد. رمز را از راه دیگری بفرستید. | The password is optional. If you set one, the photo cannot be opened with the link alone. Send the password by another route. |

## FAQ (heading: پرسش‌های متداول = Frequently asked questions)

| Persian | English |
|---|---|
| آیا سرور می‌تواند عکس من را ببیند؟ | Can the server see my photo? |
| خیر. فقط عکس رمزگذاری‌شده و مهلتی که انتخاب کرده‌اید آپلود می‌شود. کلید در لینک و بعد از # است و مرورگرها آن را به سرور نمی‌فرستند، پس سرور چیزی دارد که نمی‌تواند بخواند. البته مثل هر وب‌سایت دیگری، نشانی IP شما را می‌بیند. | No. Only the encrypted photo and the time limit you chose are uploaded. The key is in the link, after the #, and browsers do not send it to the server, so the server holds something it cannot read. Of course, like any other website, it does see your IP address. |
| وقتی گیرنده لینک را باز می‌کند چه می‌شود؟ | What happens when the recipient opens the link? |
| گیرنده دکمهٔ «Open image» را می‌زند. سرور عکس رمزگذاری‌شده را تحویل می‌دهد و همان لحظه پاکش می‌کند و عکس در مرورگر خود گیرنده رمزگشایی می‌شود. اگر لینک دوباره باز شود، فقط نوشته می‌شود که عکس دیگر وجود ندارد. | The recipient presses "Open image". The server hands over the encrypted photo and deletes it at once, and the photo is decrypted in the recipient's own browser. If the link is opened again, it only says the photo no longer exists. |
| آیا گیرنده می‌تواند عکس را نگه دارد؟ | Can the recipient keep the photo? |
| بله. می‌تواند آن را ذخیره کند، اسکرین‌شات بگیرد یا با دوربین از صفحه عکس بگیرد و ما نمی‌توانیم جلوی این کار را بگیریم. «یک بار» یعنی لینک یک بار باز می‌شود. به کسی بفرستید که به او اعتماد دارید. | Yes. They can save it, take a screenshot, or photograph the screen with a camera, and we cannot stop this. "Once" means the link opens once. Send it to someone you trust. |
| رمز عبور اختیاری چطور کار می‌کند؟ | How does the optional password work? |
| اگر رمز بگذارید، کلید از ترکیب لینک و رمز ساخته می‌شود و فقط با لینک نمی‌شود عکس را باز کرد. رمز نه به سرور فرستاده می‌شود و نه در لینک است، پس آن را از راه دیگری بفرستید. اگر رمز گم شود، عکس دیگر باز نمی‌شود. | If you set a password, the key is made from the link and the password together, and the photo cannot be opened with the link alone. The password is neither sent to the server nor in the link, so send it by another route. If the password is lost, the photo can no longer be opened. |
| اگر کسی لینک را باز نکند چه می‌شود؟ | What if nobody opens the link? |
| با پایان مهلتی که انتخاب کرده‌اید (یک ساعت، شش ساعت، ۲۴ ساعت یا هفت روز) نسخهٔ رمزگذاری‌شده از سرور پاک می‌شود. | When the time limit you chose ends (one hour, six hours, 24 hours or seven days), the encrypted copy is deleted from the server. |
| حداکثر حجم و فرمت عکس چقدر است؟ | What are the maximum size and the formats? |
| عکس تا ۱۰ مگابایت، در فرمت JPEG، PNG، WebP، GIF، AVIF یا BMP. لینک را فقط همان لحظهٔ ساخت می‌توانید ببینید و کلید جایی ذخیره نمی‌شود، پس پیش از خروج از صفحه آن را کپی کنید. | Photos up to 10 MB, in JPEG, PNG, WebP, GIF, AVIF or BMP. You can only see the link at the moment it is made and the key is not stored anywhere, so copy it before leaving the page. |

Other: link "English version" (to the English page).

## Choices and notes

- **Register:** polite plural imperative (کنید، بفرستید), standard written Persian, not colloquial. Please say if the tone feels stiff.
- **Terms:** "یک‌بار مصرف" (one-time-use, with a half-space) is the main term, matching searches such as «لینک عکس یک بار مصرف»; "عکس" rather than "تصویر" as the everyday word; "رمزگذاری" for encryption, "رمزگشایی" for decryption; "مهلت" for expiry; "رمز عبور" for password; "گیرنده" for recipient; "اسکرین‌شات" in Latin-derived form. Other searches we considered but did not put in the copy: «ارسال عکس یکبار دیدنی», «لینک عکس خود تخریب». Which is most natural? Should one of them be in the title or H1 instead?
- **Digits:** body copy uses Persian digits in the step badges (۱ ۲ ۳) and in "۱۰ مگابایت", "۲۴ ساعت". Is that preferred, or Western digits?
- **English in the text:** format names (JPEG, PNG...), the English button names in quotes, and "IP" are kept in Latin script on purpose, so the user can match them with the English tool.
- **"مهلت لینک"** for "Link expires after": is "مهلت" or "زمان انقضا" better?
- **Word "free"** is deliberately not used anywhere.
- The tool buttons and messages are still English (no i18n built yet); the page says so near the top.
- Header, footer and the tool itself stay English and left-to-right inside the right-to-left page.

## Second check (2026-12-04)

An independent reviewer read the Persian cold (back-translated before seeing the English or this sheet), then compared. The tables above show the first draft; the current text is in `src/lib/view-once-fa.ts`. No overclaims or meaning errors were found against the English page (once-only link, no screenshot protection, encrypted copy on the server until opened, key after `#` never sent, optional password). No Arabic ي/ك and no Latin digits in the Persian text. Register is consistently «شما» + polite imperative. 19 changes:

**Naturalness / register (13)**
- Intro «اختیاری هم می‌توانید ... بگذارید» → «در صورت تمایل می‌توانید ... هم بگذارید» (the old adverb use of «اختیاری» sounded machine-made).
- Intro «با پایان مهلت لینک پاک می‌شود» → «با پایان مهلت آن، نسخهٔ ذخیره‌شده از سرور پاک می‌شود» (old text said the link, not the stored copy, is deleted).
- Intro «همان لحظه‌ای که ... باز شود» → «به‌محض اینکه ... باز شود» (smoother).
- Tool note «دکمه‌ها و برچسب‌هایی که می‌بینید این‌ها هستند» → «معنی دکمه‌ها و برچسب‌های آن این است» (stiff/unclear), «فقط انگلیسی» → «فقط به انگلیسی».
- Steps heading «چطور ... بفرستیم» (first-person "we", clashes with «شما») → «ارسال عکس یک بار مصرف در سه مرحله».
- Step 1: «را بکشید و رها کنید یا انتخاب کنید» (two «کنید» clauses, "select" without object) → «را در کادر رها کنید یا از دستگاه خود انتخاب کنید».
- Step 2 «اگر خواستید» (colloquial) → «در صورت تمایل».
- Step 3 repeated «برای یک نفر» → «برای گیرنده».
- Honest 1 «بار دوم فقط پیام می‌دهد» (unclear subject) → «اگر دوباره باز شود، فقط پیامی نشان داده می‌شود ...».
- Honest 5 «اگر بگذارید» → «اگر رمز بگذارید», plus «برای گیرنده».
- FAQ 1 «پس سرور چیزی دارد که نمی‌تواند بخواند» (awkward) → «پس آنچه روی سرور است برای خود سرور قابل خواندن نیست»; «مهلتی ... آپلود می‌شود» gets «همراه با».
- FAQ 2 «پاکش می‌کند» (colloquial) → «آن را پاک می‌کند»; two chained «و» split with «؛».
- FAQ 3 «به کسی بفرستید ...» (object missing) → «عکس را فقط برای کسی بفرستید ...»; «از صفحه» → «از صفحهٔ نمایش».

**Meaning / precision (3)**
- «مهلت لینک» (label for "Link expires after") → «مهلت اعتبار لینک».
- «(دکمهٔ گیرنده)» → «(دکمهٔ مخصوص گیرنده)».
- «کلید در بخش بعد از # در لینک است» → «کلید در لینک و بعد از علامت # قرار دارد» (also avoids a bidi-confusing bare «#»); FAQ 6 «کلید جایی ذخیره نمی‌شود» («somewhere», ambiguous) → «در هیچ‌جا ذخیره نمی‌شود».

**Digits (2)**: durations written as words in the steps/FAQ («یک ساعت، شش ساعت ... هفت روز») → «۱ ساعت، ۶ ساعت، ۲۴ ساعت یا ۷ روز», so digits are Persian everywhere and match the English «1 hour, 6 hours...».

**Search phrase / ZWNJ (1 change applied in 7 places)**: «یک‌بار مصرف» (ZWNJ) → «یک بار مصرف» (space) in title, H1, labels, honest line, so the exact phrase Iranians type («لینک عکس یک بار مصرف») appears. «یک بار» (once) is unchanged.

ZWNJ checked and correct: می‌شود, رمزگذاری‌شده, اسکرین‌شات, می‌تواند, نمی‌شود, پرسش‌های, دکمهٔ, نسخهٔ. Punctuation (، ؛ «» ؟) correct.

**Unsure**
- «یک بار مصرف» vs Academy «یک‌بارمصرف»: both are seen; the spaced form was chosen to match search typing.
- «ارسال عکس یکبار دیدنی» was NOT used: «دیدنی» reads as "worth seeing" and sounds odd; «یک‌بار مشاهده» (WhatsApp's wording) would be an alternative if the owner wants it.
- «آپلود» was kept over «بارگذاری» (more common in everyday Iranian web use).
- «رمز عبور» kept over «گذرواژه» (Academy), matching Iranian web tools.
