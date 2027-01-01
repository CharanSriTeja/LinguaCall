# LinguaCall

LinguaCall is a full-stack multilingual voice communication app built with **React + TypeScript + Vite**, **FastAPI**, **WebRTC**, **WebSockets**, **PostgreSQL (Neon)**, and **Sarvam AI**.

It supports:
- **Account authentication** (mobile-number signup/login, optional email, Argon2 password hashing, JWT in HttpOnly cookies, searchable profile language preference).
- **One-to-one WebRTC voice calls** (online presence, user search, incoming/outgoing/active call screens, mute/unmute, STUN + TURN support, 30 s ringing timeout).
- **Live two-way voice translation** during active calls (captions + streaming synthesized speech across Sarvam's supported languages, with explicit captions-only fallback for languages without TTS).
- **Push-to-talk translator** (`/app`) for single-user speech-to-text, translation, and MP3 playback.

---

## Architecture Overview

```text
Browser (React + TypeScript + Vite)
 ├── /api/...                   ──► FastAPI HTTP REST API (auth, profile, search, languages, ICE servers)
 ├── /ws/calls                  ──► Authenticated WebRTC signaling & presence WebSocket
 ├── /ws/calls/{call_id}/media  ──► Dedicated live translation media WebSocket (16 kHz PCM in, captions + MP3 chunks out)
 ├── /ws/voice/translate        ──► Push-to-talk single-user voice translator WebSocket
 └── Peer-to-peer WebRTC audio  ◄─► Other participant (direct via STUN, or relayed via TURN)

FastAPI Backend (server/)
 ├── SQLAlchemy 2.0 (async) + Alembic ──► Neon PostgreSQL (users table only; no audio/transcripts persisted)
 ├── In-memory ConnectionManager / ActiveCallManager (extensible to Redis for multi-worker scaling)
 └── Sarvam AI Services
      ├── Saaras v4 Realtime STT      (wss://api.sarvam.ai/speech-to-text-realtime/ws)
      ├── Sarvam-Translate v1         (https://api.sarvam.ai/translate, formal mode)
      └── Bulbul v4 Flash Streaming   (wss://api.sarvam.ai/text-to-speech/ws, persistent WS per call direction)
```

### Live Two-Way Translated Call Flow

In **Normal audio** mode, audio travels peer-to-peer via WebRTC and never touches FastAPI or Sarvam.

In **Live translation** mode:
1. Each participant's browser captures raw **16 kHz, 16-bit mono PCM** chunks (~100 ms) via `client/public/pcm-processor.js` (`AudioWorkletProcessor`) and sends them over `/ws/calls/{call_id}/media`.
2. Raw remote WebRTC `<audio>` is **muted** locally so the original voice does not overlap the translated speech.
3. The backend runs two independent pipelines (`A → B` and `B → A`):
   - **STT (`saaras:v4`):** `stream_type=fast`, `endpointing=vad`, tuned silence window (`STT_SILENCE_DURATION_MS=500`). Partial transcripts are sent as live captions only.
   - **Deduplication:** Identical back-to-back final segments within `1.5 s` are suppressed.
   - **Translation (`sarvam-translate:v1`, `formal` mode):** Finalized phrases are translated into the listener's language (skipped when source and target are the same).
   - **TTS (`bulbul:v4-flash`):** If the listener's language supports TTS, a persistent WebSocket (`min_buffer_size=30`) streams MP3 chunks immediately as they arrive **only to the listener**.
4. The receiving browser plays incoming MP3 chunks in order using **MediaSource Extensions (MSE)** (with automatic fallback to ordered `Blob` playback) via `StreamingAudioPlayer`.

---

## Supported Languages (Sarvam AI)

Exposed dynamically by `GET /api/languages` from `server/core/languages.py`:

- **Speech + Translation + Voice Output (11 languages — Bulbul TTS supported):**
  `en-IN` (English), `hi-IN` (Hindi), `bn-IN` (Bengali), `gu-IN` (Gujarati), `kn-IN` (Kannada), `ml-IN` (Malayalam), `mr-IN` (Marathi), `od-IN` (Odia*), `pa-IN` (Punjabi), `ta-IN` (Tamil), `te-IN` (Telugu)
- **Speech + Translation Only (12 languages — captions only, no TTS):**
  `as-IN` (Assamese), `ur-IN` (Urdu), `ne-IN` (Nepali), `kok-IN` (Konkani), `ks-IN` (Kashmiri), `sd-IN` (Sindhi), `sa-IN` (Sanskrit), `sat-IN` (Santali), `mni-IN` (Manipuri), `brx-IN` (Bodo), `mai-IN` (Maithili), `doi-IN` (Dogri)

*\*Odia uses one internal code (`od-IN`) and automatically maps to `or-IN` for Sarvam Realtime STT and `od-IN` for Text Translation and TTS.*

---

## Project Structure

```text
LinguaCall/
├── README.md
├── client/                              # React + TypeScript + Vite + Tailwind CSS v4
│   ├── public/
│   │   └── pcm-processor.js             # AudioWorklet: resamples mic input to 16 kHz Int16 PCM
│   ├── src/
│   │   ├── audio/microphone.ts          # Browser getUserMedia + AudioWorklet wrapper
│   │   ├── components/
│   │   │   ├── calls/                   # UserSearch, UserList, CallButton, Incoming/Outgoing/Active screens
│   │   │   ├── LanguageSearchSelect.tsx # Searchable 23-language picker with capability badges
│   │   │   ├── PasswordInput.tsx        # Password field with eye visibility toggle
│   │   │   └── ProtectedRoute.tsx       # Auth guard redirecting to /login
│   │   ├── config/languages.ts          # Catalog client + typed fallback
│   │   ├── context/AuthContext.tsx      # Session state (restores via /api/auth/me)
│   │   ├── pages/
│   │   │   ├── LandingPage.tsx          # /
│   │   │   ├── LoginPage.tsx            # /login
│   │   │   ├── SignupPage.tsx           # /signup
│   │   │   ├── TranslatorPage.tsx       # /app (push-to-talk translator)
│   │   │   ├── CallsPage.tsx            # /calls (WebRTC + live two-way translation)
│   │   │   └── ProfilePage.tsx          # /profile (saved name & preferred language)
│   │   ├── services/
│   │   │   ├── authService.ts           # Auth & profile REST client
│   │   │   ├── callApi.ts               # User search & ICE servers REST client
│   │   │   ├── callSocket.ts            # /ws/calls signaling client
│   │   │   ├── callMediaSocket.ts       # /ws/calls/{id}/media client
│   │   │   ├── webrtc.ts                # Native RTCPeerConnection wrapper + ICE queue
│   │   │   ├── audioStreamPlayer.ts     # Ordered low-latency MSE / Blob MP3 player
│   │   │   └── voiceSocket.ts           # /ws/voice/translate client
│   │   ├── types/call.ts
│   │   └── App.tsx
│   ├── vite.config.ts                   # Dev proxy (/api & /ws -> 127.0.0.1:8000) + .trycloudflare.com allowedHosts
│   ├── .env                             # Optional VITE_API_BASE_URL
│   └── package.json
└── server/                              # Python + FastAPI backend
    ├── core/
    │   ├── languages.py                 # 23-language catalog & endpoint code mapping
    │   └── security.py                  # Argon2 hashing & PyJWT cookie/token helpers
    ├── models/user.py                   # SQLAlchemy User model (UUID PK, mobile_number, optional email)
    ├── schemas/                         # Pydantic request/response & signaling schemas
    ├── services/
    │   ├── auth_service.py              # Async DB operations for signup/login/lookup
    │   ├── call_manager.py              # ConnectionManager & ActiveCallManager
    │   ├── call_translation.py          # Two-way STT -> Translate -> streaming TTS pipeline + latency logs
    │   ├── sarvam_stt.py                # Saaras v4 Realtime STT WebSocket service
    │   ├── sarvam_translate.py          # Sarvam Translate v1 async HTTP service
    │   └── sarvam_tts.py                # Bulbul v4 Flash PersistentTTSClient + single-shot helper
    ├── controllers/                     # HTTP & WebSocket controllers
    ├── routes/                          # auth_routes, user_routes, language_routes, call_routes, voice_routes
    ├── migrations/                      # Alembic migrations
    ├── database.py                      # Async SQLAlchemy engine, session factory, Base, get_db
    ├── main.py                          # FastAPI app, CORS, router registration
    ├── requirements.txt
    └── .env
```

---

## Key API & WebSocket Endpoints

| Method / Protocol | Path | Auth | Purpose |
|---|---|---|---|
| `GET` | `/health` | No | Health check |
| `GET` | `/api/languages` | No | 23-language catalog and model metadata |
| `POST` | `/api/auth/signup` | No | Register user (`name`, `mobile_number`, optional `email`, `password`, `preferred_language`) |
| `POST` | `/api/auth/login` | No | Login with mobile number + password (sets HttpOnly cookie, returns JWT) |
| `POST` | `/api/auth/logout` | No | Clear auth cookie |
| `GET` | `/api/auth/me` | Yes | Current authenticated user |
| `GET` | `/api/users/profile` | Yes | Fetch own profile |
| `PATCH` | `/api/users/profile` | Yes | Update `name` / `preferred_language` |
| `GET` | `/api/users/search?q=` | Yes | Search users by name or mobile number (public fields + online status) |
| `GET` | `/api/calls/ice-servers` | Yes | STUN defaults + optional TURN server credentials from `.env` |
| `WS` | `/ws/calls` | Cookie | Presence, call invite/accept/reject/cancel/end, translation config, SDP/ICE signaling |
| `WS` | `/ws/calls/{call_id}/media` | Cookie | Active-call binary PCM input, live captions, streamed MP3 output |
| `WS` | `/ws/voice/translate` | — | Push-to-talk single-user translator |

---

## Prerequisites

- **Python** 3.10+ (3.12+ recommended)
- **Node.js** 18+ (20+ / 22+ recommended) and `npm`
- **PostgreSQL** database (e.g., [Neon](https://neon.tech)) with `asyncpg` connection URL (`postgresql+asyncpg://...`)
- **Sarvam AI API key** ([Sarvam AI Dashboard](https://dashboard.sarvam.ai))
- *(Optional, for cross-network laptop ↔ mobile calls)* **TURN server credentials** (e.g., [Metered Open Relay](https://www.metered.ca/tools/openrelay/) free tier)
- *(Optional, for HTTPS testing on a phone)* **`cloudflared`** (`winget install --id Cloudflare.cloudflared`)

---

## How to Run Locally (Laptop Setup)

### 1. Clone the repository

```bash
git clone <your-repo-url>
cd LinguaCall
```

### 2. Backend Setup (`server/`)

**Windows (PowerShell):**
```powershell
cd server
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

**macOS / Linux:**
```bash
cd server
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

Create `server/.env`:
```env
DATABASE_URL=postgresql+asyncpg://<user>:<password>@<neon-host>/<db>?ssl=require
SARVAM_API_KEY=<your-sarvam-api-key>
JWT_SECRET_KEY=<generate-a-long-random-secret>
JWT_ALGORITHM=HS256
ACCESS_TOKEN_EXPIRE_MINUTES=60

# Local HTTP defaults
COOKIE_SECURE=false
COOKIE_SAMESITE=lax
CORS_ORIGINS=http://localhost:5173,http://127.0.0.1:5173

# Optional: STUN & TURN for calls across different networks / mobile data
STUN_URLS=stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302
TURN_URLS=turn:<your-turn-host>:80,turn:<your-turn-host>:443,turns:<your-turn-host>:443?transport=tcp
TURN_USERNAME=<turn-username>
TURN_CREDENTIAL=<turn-credential>

# Optional: Live translation latency tuning
STT_SILENCE_DURATION_MS=500
STT_MIN_SPEECH_DURATION_MS=200
STT_PREFIX_PADDING_MS=250
TTS_MIN_BUFFER_SIZE=30
```

Generate a strong `JWT_SECRET_KEY`:
```bash
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

Apply database migrations:
```bash
alembic upgrade head
```

Start the FastAPI backend:
```bash
fastapi dev main.py
```
Verify at `http://127.0.0.1:8000/health` (returns `{"status":"ok"}`) and `http://127.0.0.1:8000/docs`.

---

### 3. Frontend Setup (`client/`)

Open a second terminal:
```bash
cd client
npm install
```

Create `client/.env` (leave empty during local dev so Vite proxies `/api` and `/ws` to `127.0.0.1:8000`):
```env
VITE_API_BASE_URL=
```

Start the Vite dev server:
```bash
npm run dev
```
Open **`http://127.0.0.1:5173`**.

*(To test locally with two accounts on the same laptop, open one normal browser window and one Incognito window, sign up as two different users, and navigate both to `/calls`.)*

---

## Testing Between Laptop and Mobile (HTTPS via Cloudflare Tunnel)

Browsers require **HTTPS** (and **WSS**) for microphone access on any non-`localhost` device. Because `client/vite.config.ts` already proxies `/api` and `/ws` to `127.0.0.1:8000`, you only need **one** tunnel (port `5173`) — cookies stay same-origin automatically:

```powershell
# Keep FastAPI (server/) and Vite (client/) running, then in a 3rd terminal:
cloudflared tunnel --url http://127.0.0.1:5173
```
*(If PowerShell does not recognize `cloudflared` after installing with `winget`, run `& "C:\Program Files (x86)\cloudflared\cloudflared.exe" tunnel --url http://127.0.0.1:5173`.)*

Open the generated `https://*.trycloudflare.com` URL on both your **laptop** (User A) and **mobile** (User B), sign in, save preferred languages on `/profile`, and test calls on `/calls`.

---

## Latency Logs & Debugging

During a translated call:
- **Backend terminal (`linguacall.latency`):** emits JSON per finalized utterance with `stt_first_partial_ms`, `stt_final_ms`, `translate_ms`, `tts_first_chunk_ms`, `tts_total_ms`, `pipeline_to_first_audio_ms`, `tts_reused_connection`, `chunk_count`, and `size_bytes`. (No secrets or raw transcripts are logged.)
- **Browser DevTools Console (enable *Verbose*):** logs `[LinguaCall latency][server]` and `[LinguaCall latency][playback]` (`mode`: `mse-streaming` or `blob-fallback`, `firstChunkToPlayMs`).

---

## Troubleshooting

- **`/calls` stays Offline or `401` errors:** Sign out and sign in again after restarting Vite/FastAPI. When using the Vite proxy, keep `VITE_API_BASE_URL=` empty in `client/.env`.
- **`502 Bad Gateway` on Cloudflare Tunnel:** Ensure Vite is running on `127.0.0.1:5173` and FastAPI is running on `127.0.0.1:8000`.
- **Call connects signaling but audio fails between Wi-Fi and mobile data:** Make sure `TURN_URLS` contains only `turn:`/`turns:` URLs (and `STUN_URLS` contains only `stun:` URLs) with valid `TURN_USERNAME` and `TURN_CREDENTIAL`, then restart FastAPI.
- **No `users` table in Neon:** Run `alembic upgrade head` inside `server/`.
- **Production deployment note:** When hosting frontend and backend on separate domains (e.g., Vercel + Render), set `VITE_API_BASE_URL=https://<backend-domain>` on the frontend, and set `COOKIE_SECURE=true`, `COOKIE_SAMESITE=none`, and `CORS_ORIGINS=https://<frontend-domain>` on the backend.
