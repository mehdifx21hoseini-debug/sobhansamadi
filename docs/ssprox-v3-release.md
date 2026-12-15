# SSProX V3 bot section

The Expert entry opens the authentic V3 manual cover and short introduction.
The keyboard contains a default-style full-width installation guide and two
primary-style MT4/MT5 buttons on the next row. Existing phone and mandatory
channel membership gates apply to all three callbacks.

- Guide: `EXPERT_GUIDE`, one common 61-page V3 PDF.
- MT4: existing `EXPERT_MT5_VIDEO`, then `SSProX-v3.ex4`.
- MT5: the same `EXPERT_MT5_VIDEO`, then `SSProX-v3.ex5`.
- Old `EXPERT_VIDEOS` callback: only that shared video.

The shared video remains the existing V2.1 MT5 installation video by request.
Replacing the `EXPERT_MT5_VIDEO` channel content updates both platform paths.
There are no automatic broker notices, FAQ buttons, extra manuals or old-version
archives in platform delivery.

Assets were extracted byte-for-byte from the owner's V3 ZIPs; both supplied
manual PDFs have SHA-256
`9673862844dd78afb3b6c4ef4e3ba669015b5fce8646989d1c0df527c3b35dd2`.
`cover.png` is a rendering of page 1 of that PDF, without altering the artwork.

Version-specific library IDs prevent stale V2 files from overriding V3:
`EXPERT_V3_MT4_FILE`, `EXPERT_V3_MT5_FILE`, `EXPERT_V3_MANUAL_PDF`.
First delivery streams the released asset as a Telegram InputFile (required for
ex4/ex5); successful delivery caches only the returned Telegram file ID in the
existing content library. Channel uploads using those new IDs take precedence.
The editable V3 introduction uses `EXPERT_V3_INTRO_TEXT`; the V2 introduction
row is retained but no longer used for this section.

Validation: full bot suite 398/398 passes with the grammY web test shim;
Wrangler dry build passes. Tests cover keyboard shape/style, original V3 cover,
platform isolation, shared video, PDF-only guide, file-ID cache, channel upload
override, hidden content, and missing-video recovery. Membership tests include
all Expert callbacks. No test messages were sent to real Telegram users.

## Temporary video pause

MT4/MT5 now deliver only the selected V3 expert file, with no tutorial or
caption. The old cached EXPERT_VIDEOS button is silent while the official V3
video is pending. The guide button and existing access gates remain in place.
The shared video library entry is retained for later replacement.

## Official V3 tutorial

The owner supplied https://t.me/c/3927858965/626. Both platform paths now copy
that Telegram post with the exact requested caption, then send the respective
V3 binary. The temporary V2.1 library video is never used. Large files remain
inside Telegram and do not pass through the Worker. Keep this source post
available to the bot. The authenticated read-only `/admin/expert-video-status`
checks channel access without sending messages; it cannot verify an individual
post because Telegram has no getMessage API.

## Two platform buttons and complete delivery bundle

The Expert landing photo and message are unchanged. Its keyboard now has only
two primary-style buttons on one row: متاتریدر چهار and متاتریدر پنج.
Both paths copy https://t.me/c/3927858965/628 with the approved caption, then
send the common V3 guide PDF, then the selected platform binary, sequentially.
The removed guide button remains routable on older cached messages.
