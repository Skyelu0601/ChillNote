# ChillScript Backend

## Setup

1) Copy env file

```bash
cp .env.example .env
```

2) Update `DATABASE_URL` to your PostgreSQL connection string.
3) Set Apple config for token exchange:
   - `APPLE_CLIENT_ID` (iOS bundle ID)
   - `APPLE_TEAM_ID`
   - `APPLE_KEY_ID`
   - `APPLE_PRIVATE_KEY` (p8 content, use `\n` for newlines)
   - `APPLE_REDIRECT_URI` (optional)
4) Set AI config:
   - `GEMINI_API_KEY`
   - `GEMINI_MODEL` (optional, defaults to `gemini-3.5-flash-lite`)
5) Set Creem billing config if web checkout is enabled:
   - `CREEM_API_KEY`
   - `CREEM_WEBHOOK_SECRET`
   - `CREEM_MONTHLY_PRODUCT_ID`
   - `CREEM_YEARLY_PRODUCT_ID`
   - `WEB_APP_BASE_URL` (for checkout success redirects)
   - `CREEM_TEST_MODE=true` for Creem test mode, or set `CREEM_API_BASE_URL` directly

6) Set RevenueCat config for iOS and Android subscription lifecycle sync:
   - `REVENUECAT_API_KEY` (a server-side RevenueCat v1 secret key; never use a public SDK key here)
   - `REVENUECAT_ENTITLEMENT_ID=pro`
   - `REVENUECAT_WEBHOOK_AUTHORIZATION` (the complete Authorization header value configured in RevenueCat)
   - `REVENUECAT_WEBHOOK_HMAC_SECRET` (the webhook signing secret shown when HMAC is enabled)
   - `REVENUECAT_ALLOWED_APP_IDS` (comma-separated RevenueCat app IDs for the iOS and Android apps)

7) To enable Amazon SES trial reminders, configure the variables and rollout
   checklist in [SES_EMAIL.md](./SES_EMAIL.md). Keep `EMAIL_ENABLED=false` until
   SES production access, the verified sender, and the database migration are
   ready.

8) Create schema

```bash
npx prisma migrate dev --name init
```

9) Run dev server

```bash
npm run dev
```

## Endpoints

- `GET /health`
- `POST /auth/apple`
- `POST /auth/refresh`
- `POST /sync`
  - Optional query: `?since=ISO8601` to return only changes since that time
- `POST /billing/creem/checkout` - Create a Creem checkout session for the signed-in web user
- `POST /webhooks/creem` - Receive Creem subscription lifecycle webhooks
- `POST /webhooks/revenuecat` - Receive authenticated, HMAC-signed RevenueCat lifecycle webhooks
- `POST /subscription/revenuecat/sync` - Refresh the signed-in user's canonical RevenueCat entitlement
- `POST /subscription/verify` - Compatibility alias for the same server-side verification; client Apple metadata never grants Pro
- `GET /email/preferences` - Read the signed-in user's marketing email preference
- `PUT /email/preferences` - Opt in or out of marketing email
- `GET|POST /email/unsubscribe` - Signed public marketing unsubscribe flow

Marketing win-back email is scheduled from meaningful note, import, and Chillo
activity. See [SES_EMAIL.md](./SES_EMAIL.md) for cadence, consent, daily limits,
holdout behavior, and unsubscribe requirements.
- `POST /ai/voice-note` - Voice transcription only (no polishing)
- `POST /ai/media-link-transcript` - TikTok / YouTube / Instagram link transcription with backend worker
- `POST /ai/tiktok-transcript` - Backward-compatible TikTok-only alias
- `POST /ai/gemini` - General AI text processing


## Configuration

### Upload Limits

For production deployments with voice recording features, you need to configure upload limits at multiple layers:

- **Nginx**: Set `client_max_body_size` (recommended: 150m or higher)
- **Application**: Set `MAX_VOICE_NOTE_AUDIO_MB` in `.env` (default: 100)
- **AI JSON parser**: Set `AI_JSON_LIMIT` in `.env` (default: 150mb)
- **Timeout**: Set `VOICE_NOTE_TIMEOUT_MS` in `.env` (default: 180000)

See [Upload Limits Configuration Guide](../docs/upload-limits-config.md) for detailed instructions.

### Quick Start for Production

```bash
# In your .env file
MAX_VOICE_NOTE_AUDIO_MB=100
AI_JSON_LIMIT=150mb
VOICE_NOTE_TIMEOUT_MS=180000
GEMINI_API_KEY=your_gemini_api_key
```

### Gemini API Notes

- The backend sends Gemini requests to `generativelanguage.googleapis.com`.
- Use a paid Gemini API key in `GEMINI_API_KEY` for production usage.

### Media Link Transcript Worker

The media-link worker keeps TikTok / YouTube / Instagram transcription handling on the backend.

Recommended environment variables:

- `MEDIA_LINK_TRANSCRIPT_RESOLVER_URL`: Optional external resolver endpoint that accepts `{ "url": "...", "videoID": "...", "platform": "..." }` and returns media for transcription.
- `MEDIA_LINK_TRANSCRIPT_RESOLVER_TOKEN`: Optional bearer token for the resolver.
- `MEDIA_LINK_TRANSCRIPT_USE_YTDLP`: Defaults to `true`. When enabled, the worker tries `yt-dlp` on the server if no resolver is configured.
- `MEDIA_LINK_YTDLP_BIN`: Optional path to the shared `yt-dlp` binary for YouTube, Instagram, and TikTok. Production currently uses version `2026.12.06`.
- `MEDIA_LINK_FFMPEG_BIN`: Optional path to `ffmpeg` for video-to-audio extraction.
- `MEDIA_LINK_TRANSCRIPT_EXTRACT_AUDIO`: Defaults to `true`. Extracts audio before transcription when possible.
- `MEDIA_LINK_TRANSCRIPT_MAX_MEDIA_MB`: Max media size accepted for transcription. Defaults to `100`.
- `MEDIA_LINK_TRANSCRIPT_DOWNLOAD_TIMEOUT_MS`: Media download timeout. Defaults to `90000`.
- `MEDIA_LINK_TRANSCRIPT_TIMEOUT_MS`: Gemini transcription timeout. Defaults to `180000`.
- `MEDIA_LINK_APIFY_TOKEN`: Optional Apify API token. When set, Instagram imports fall back to Apify on `yt-dlp` errors (including HTTP 429 and image/carousel posts), and TikTok imports support `/photo/` slideshows plus fallback on IP blocks or extraction errors.
- `MEDIA_LINK_APIFY_INSTAGRAM_FALLBACK`: Defaults to `true` when `MEDIA_LINK_APIFY_TOKEN` is configured. Set to `false` to disable the Instagram Apify fallback.
- `MEDIA_LINK_APIFY_INSTAGRAM_ACTOR_ID`: Optional Apify Actor ID for Instagram fallback. Defaults to `apify~instagram-scraper`.
- `MEDIA_LINK_APIFY_TIKTOK_FALLBACK`: Defaults to `true` when `MEDIA_LINK_APIFY_TOKEN` is configured. Set to `false` to disable TikTok `/photo/` slideshow extraction and video fallback.
- `MEDIA_LINK_APIFY_TIKTOK_ACTOR_ID`: Optional Apify Actor ID for TikTok slideshow/video fallback. Defaults to `clockworks~tiktok-video-scraper`.
- `MEDIA_LINK_APIFY_YOUTUBE_FALLBACK`: Defaults to `true` when `MEDIA_LINK_APIFY_TOKEN` is configured. Set to `false` to disable YouTube subtitle fallback when `yt-dlp` fails (for example on anti-bot checks).
- `MEDIA_LINK_APIFY_YOUTUBE_ACTOR_ID`: Optional Apify Actor ID for YouTube subtitle fallback. Defaults to `streamers~youtube-scraper`.
- `MEDIA_LINK_APIFY_TIMEOUT_MS`: Optional Apify fallback timeout in ms. Defaults to `90000`.
- `MEDIA_LINK_APIFY_MAX_TOTAL_CHARGE_USD`: Optional per-run Apify charge cap in USD. Defaults to `0.05`.
- `MEDIA_LINK_SILENT_VIDEO_OCR`: Defaults to `true`. When spoken audio transcription is empty, extracts keyframes with `ffmpeg` and reads on-screen text with Gemini before falling back to a caption-saved note.
- `MEDIA_LINK_SILENT_VIDEO_MAX_FRAMES`: Max keyframes sampled for silent video on-screen text extraction. Defaults to `6`.
- `PODCAST_CLOUD_RUN_PROJECT`: Optional Google Cloud project ID for Cloud Run GPU podcast ASR (`server/cloud-run-podcast-asr/`). When set together with bucket and service account credentials, podcasts without an official RSS `<podcast:transcript>` use the Cloud Run GPU job (`faster-whisper` + Silero VAD) instead of chunked Gemini transcription.
- `PODCAST_CLOUD_RUN_REGION`: Cloud Run GPU job region. Defaults to `us-central1`.
- `PODCAST_CLOUD_RUN_JOB`: Cloud Run job name. Defaults to `chillscript-podcast-asr`.
- `PODCAST_CLOUD_RUN_BUCKET`: Private Google Cloud Storage bucket for temporary input audio and output JSON (objects are deleted immediately after each run).
- `PODCAST_CLOUD_RUN_SERVICE_ACCOUNT_JSON` / `PODCAST_CLOUD_RUN_SERVICE_ACCOUNT_FILE`: GCP service account JSON (raw or base64) or local file path with Cloud Run Jobs Executor with Overrides (`roles/run.jobsExecutorWithOverrides`) and Storage Object User (`roles/storage.objectUser`) permissions on the temporary bucket.
- `PODCAST_CLOUD_RUN_TIMEOUT_MS`: Max wait time for a Cloud Run podcast ASR job in ms. Defaults to `540000` (9 min).
- `PODCAST_CLOUD_RUN_POLL_INTERVAL_MS`: Execution polling interval in ms. Defaults to `3000`.
- `PODCAST_CLOUD_RUN_MIN_DURATION_SEC`: Optional minimum podcast duration in seconds before routing to Cloud Run GPU. Defaults to `0` (all podcasts).
- `PODCAST_CLOUD_RUN_FALLBACK_TO_GEMINI`: Defaults to `true`. Falls back to chunked Gemini transcription if the Cloud Run job fails and `GEMINI_API_KEY` is configured.

- `TIKTOK_TRANSCRIPT_RESOLVER_URL`: Optional external resolver endpoint that accepts `{ "url": "...", "videoID": "..." }` and returns media for transcription.
- `TIKTOK_TRANSCRIPT_RESOLVER_TOKEN`: Optional bearer token for the resolver.
- `TIKTOK_TRANSCRIPT_USE_YTDLP`: Defaults to `true`. When enabled, the worker tries `yt-dlp` on the server if no resolver is configured.
- `TIKTOK_FFMPEG_BIN`: Optional path to `ffmpeg` for video-to-audio extraction.
- `TIKTOK_TRANSCRIPT_EXTRACT_AUDIO`: Defaults to `true`. Extracts audio before transcription when possible.
- `TIKTOK_TRANSCRIPT_MAX_MEDIA_MB`: Max media size accepted for transcription. Defaults to `100`.
- `TIKTOK_TRANSCRIPT_DOWNLOAD_TIMEOUT_MS`: Media download timeout. Defaults to `90000`.
- `TIKTOK_TRANSCRIPT_TIMEOUT_MS`: Gemini transcription timeout. Defaults to `180000`.

The listed `TIKTOK_*` variables remain supported as fallbacks for backward compatibility.

For YouTube, the worker first tries to read available captions or auto-captions through `yt-dlp`, then falls back to media download and transcription. For TikTok and Instagram, caption lookup reuses cached `yt-dlp` metadata when already fetched, avoiding an extra standalone `yt-dlp --dump-json` call before media download.

If neither `MEDIA_LINK_TRANSCRIPT_RESOLVER_URL` nor a working `yt-dlp` binary is available, the endpoint will return `available: false` and the iOS app will fall back to a metadata-only link note.

### Deployment Layout

- Production releases live under `/root/chillnote-api/current`.
- Shared runtime env now lives at `/root/chillnote-api/shared/.env`.
- The deploy script keeps `/root/chillnote-api/current/.env` in sync with `/root/chillnote-api/shared/.env`.

```nginx
# In your Nginx config
server {
  client_max_body_size 150m;
  proxy_read_timeout 300s;
  proxy_send_timeout 300s;
  # ... other config
}
```
# Google Play subscription verification

Android subscription verification uses the Google Play Developer API and requires these production environment variables:

```text
GOOGLE_PLAY_PACKAGE_NAME=com.sponteoai.chillscript
GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL=service-account@project.iam.gserviceaccount.com
GOOGLE_PLAY_SERVICE_ACCOUNT_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
```

The service account must be invited in Google Play Console and granted permission to view orders and manage subscriptions. Never commit the private key.

### RevenueCat rollout

The backend stores RevenueCat's `pro` entitlement separately from historical
subscription fields. Apple membership must be verified through RevenueCat;
historical Apple metadata is no longer an independent authorization source.
Google Play and Creem grants remain independently supported. Invitation reward
endpoints have been retired; their historical database records are retained.

Follow [the RevenueCat rollout runbook](../docs/REVENUECAT_ROLLOUT.md) before
deploying the client releases. Production deployment must apply Prisma
migrations before starting the new server process.

Durable token ownership, acknowledgement retries, deployment checks, and the
current RTDN limitation are documented in [GOOGLE_PLAY_BILLING.md](./GOOGLE_PLAY_BILLING.md).
