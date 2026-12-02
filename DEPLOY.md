# Deploying Ustaz

Two parts: **database** (Supabase, any host) and **host** (where the bot runs).

## 1. Cloud database (Supabase, free)
1. Supabase project -> SQL Editor -> paste `schema.sql` -> Run.
2. Project Settings -> API: copy the Project URL and the `service_role` key into `.env` as SUPABASE_URL and SUPABASE_SERVICE_KEY.
3. On first start with Supabase set, an existing local `data/db.json` (books, scores, profile) is migrated automatically. Books and scores then survive restarts and moving hosts.

## 2A. Host: Oracle Cloud Always Free VM (24/7, real 300 MB uploads)
1. Create an Always Free Ubuntu VM (Ampere A1 works). Oracle asks for a card for identity check, no charge on Always Free.
2. Install Docker: `curl -fsSL https://get.docker.com | sh`
3. Get `TELEGRAM_API_ID` and `TELEGRAM_API_HASH` at https://my.telegram.org (log in with the phone number, "API development tools", create an app).
4. Copy this folder to the VM, `cp .env.example .env`, fill it.
5. Switch the bot off Telegram's cloud server once: open `https://api.telegram.org/bot<TOKEN>/logOut` in a browser. Wait about 10 minutes (Telegram requirement), then:
6. `docker compose up -d --build` . Logs: `docker compose logs -f bot`.
Result: runs 24/7, restarts on crash/reboot, accepts book uploads up to 300 MB directly (MAX_UPLOAD_MB), links still work too.

## 2B. Host: phone in Termux (no card, not 24/7)
`pkg install nodejs poppler`, fill `.env` (token, Gemini key, Supabase), `node bot.js`. Uses Telegram's normal server, so direct uploads are capped at 20 MB; for bigger books send a Google Drive link (up to 300 MB). Keep Termux awake with `termux-wake-lock`. The database still lives in Supabase.

## Tests
`node test.js` (unit) and `node e2e-test.js` (fake Telegram + fake Supabase, offline).
