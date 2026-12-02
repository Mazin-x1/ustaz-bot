# Ustaz, a Telegram tutor bot

Send it a book (PDF/TXT). It explains it, studies it with you section by section, quizzes you, asks you to teach it back (Feynman), and tracks your understanding. You talk to it in plain text, Arabic or English. Buttons and commands are extras.

## Setup (Termux or any machine with Node 18+)
1. Telegram: open @BotFather, send /newbot, copy the token.
2. Gemini key: https://aistudio.google.com/apikey (free).
3. `pkg install nodejs poppler` (Termux) or install Node + poppler-utils.
4. `cp .env.example .env` and put the token and key in `.env`.
5. `node bot.js`  (keep it running; `tmux`/`termux-wake-lock` helps)

## How it works
- Book text is extracted per page (pdftotext), cut into chunks, and indexed with BM25. Only the relevant pages go to the model with each message, so the answer is grounded in the book with page citations.
- A teaching-expertise knowledge base (kb.js: scaffolding, retrieval practice, Feynman technique, Bloom's levels, misconception handling, feedback rules) is part of the tutor's system prompt.
- Understanding scores (0-100 per topic) are saved from the tutor's evaluations; weak topics come back in quizzes. See /progress.
- `node test.js` runs offline tests.
