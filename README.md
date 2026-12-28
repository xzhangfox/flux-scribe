# Flux Scribe

Record a meeting (or upload a recording) and get a speaker-separated transcript, minutes with decisions and action items, and an AI assistant you can ask about the meeting. Every answer cites timestamps you can jump to.

## How it keeps cost down

- The browser encodes recordings as 16 kHz mono 32 kbps MP3, which is about 14 MB per hour.
- Gemini hears the audio once, in a pass that does transcription and speaker diarization together.
- Minutes and Q&A only read the text transcript, which is much cheaper than re-sending audio. Q&A sends the transcript first and unchanged, so Gemini's implicit caching bills follow-up questions at the cached rate.
- Audio rides inline in the request: a recording up to ~13 minutes in one piece, a longer one in parts sized to fit (see below). Only audio too dense for that (a high-bitrate upload kept as is) goes straight from the browser to the Gemini Files API through a resumable upload URL, opened for the page's origin. The server never relays those bytes, and each file is deleted right after its transcription.
- Each meeting keeps a running total of the tokens it used (shown in the meeting's menu).

Rough token use (audio is 32 tokens a second):

| | 1 hour | 3 hours |
|---|---|---|
| Transcription, audio in | ~115k | ~350k (+~3% voice samples) |
| Transcription, text out | ~15–22k | ~45–65k |
| Minutes, in / out | ~15–20k / ≤16k | ~40–60k / ≤16k |
| Each question, in | ~the transcript | ~the transcript (cached after the first) |

## Long recordings (2–3 hours and more)

- **Parts.** A recording that fits in one request (~13 minutes of the recorder's MP3) goes in one pass. Longer recordings are cut into parts of ~10 minutes, as long as still fits in one request with the voice samples, each cut at the quietest moment within a minute of its planned time, so no word is split. Each part is a short call with a small answer, well inside the output limit and the 300 s function limit that a single three-hour pass would hit, and none needs the separate upload.
- **Cut-off answers.** If an answer still stops early (the output limit, or the model stuck repeating a line), its whole segments are kept and the rest of that part is sent again as a part of its own. A meeting planned by an earlier version with larger parts is re-planned from the first part not yet done.
- **Same speaker, same label.** Every part after the first starts with a few seconds of each voice heard so far (up to 8), labelled, plus the last lines of the previous part. The model keeps those labels and only numbers truly new voices.
- **Resumable.** Each finished part is saved at once. A reload, a dropped connection or a phone that suspended the page costs at most the part in flight. Processing resumes automatically when the page is open again, and "Try again" continues from the failed part.
- **Background.** On a computer, recording and processing carry on in a background tab (the tab title shows progress, and a notification says when the minutes are ready). On a phone or iPad the screen is kept on while Scribe records or processes (src/lib/awake.ts): the Screen Wake Lock, asked for from the tap that starts recording (Safari grants it only then), asked for again whenever it's let go and on any tap while it isn't held; and where it's missing or doesn't work (iOS before 16.4, a Home Screen app before iOS 18.4, a refusal) a tiny silent video playing out of sight. The recorder says when the screen is kept on, and what to do when the browser won't. Phones pause web pages in the background, so the microphone pauses, everything recorded is kept, and processing waits and then continues.
- **Crash-safe recording.** The recorder saves to IndexedDB every 5 seconds. A closed tab or a crash shows up as a recovered recording in the library.
- **Uploads of any length** never decode the whole file:
  - MP3 and AAC (raw, or inside M4A/MP4/MOV: Voice Memos, Zoom, videos) are read frame by frame. At speech bitrates (≤72 kbps) they are kept as is, with M4A remuxed to ADTS.
  - Higher-bitrate audio and WAV are decoded in pieces and re-encoded to speech MP3 on every core.
  - Other formats (WebM, Ogg, FLAC, Apple Lossless) are decoded whole if they fit in memory.

## Language

Scribe follows the Flux family's language setting (Settings → Language, shared with the other Flux apps): English or 简体中文. Server messages are shown in the chosen language too. The model always reads unnamed speakers as "Speaker 2", so changing the language never changes what it's sent.

## Storage

- Meetings live only in this browser, in IndexedDB. Text and audio are stored separately, so the list never loads a recording.
- **Free up space.** Delete meetings from the list (Select) or from a meeting's menu. "Remove recording" frees the audio and keeps the transcript, minutes and chat.
- **Keep it safe.** Scribe asks the browser to keep its data persistent (Settings → Storage), so the browser doesn't clear it when space runs low.

## Access

Only signed-in users can reach the AI endpoints, so nobody else can spend the Gemini quota:

- **Sign in with a Flux account** (same email and password as Flux). The server checks the credentials and sets a signed, HttpOnly session cookie; every `/api/*` AI call is rejected without it.
- **`SCRIBE_ALLOWED_EMAILS`** decides which Flux accounts get in (comma-separated, or `*` for all). Unset means nobody — it fails closed. Removing an email takes effect immediately.
- **Limits.** Each account gets a burst and a daily allowance of AI calls (`SCRIBE_AI_PER_MINUTE`, `SCRIBE_AI_PER_DAY`); reading the AI wallet or accepting the usage policy doesn't use it up. Sign-in is limited per IP and per email.
- **Checking the setup.** `/api/auth/status` says, without showing any secret, whether this server can see Flux accounts, whether `SUPABASE_JWT_SECRET` / `SUPABASE_SERVICE_ROLE_KEY` are right, who may sign in, and whether the Gemini key and AI billing are configured.
- **Guests** explore a read-only demo: a fully processed sample meeting with working Q&A, all on the device — no API calls. Their demo library is separate from the real one.

## Run

```bash
npm install
cp .env.example .env    # add GEMINI_API_KEY
npm run dev             # SCRIBE_MOCK=1 npm run dev to try it without a key
```

## Deploy

Import the repo into Vercel and set `GEMINI_API_KEY` and `SCRIBE_ALLOWED_EMAILS`. The functions in `api/` run on Vercel; `vercel.json` sets their time limits.
