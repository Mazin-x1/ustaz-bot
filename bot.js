// Ustaz: a Telegram tutor bot. Give it a book (PDF/TXT), it explains, studies and quizzes you.
// Zero npm dependencies. Needs Node 18+ and `pdftotext` (Termux: pkg install poppler).
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const KB = require('./kb.js');

// ---------- env ----------
try {
  for (const l of fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split('\n')) {
    const m = l.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (m && !l.trim().startsWith('#') && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
} catch {}
const TG = process.env.TELEGRAM_BOT_TOKEN;
const GKEY = process.env.GEMINI_API_KEY;
const ALLOWED = (process.env.ALLOWED_USER_IDS || '').split(',').map(s => s.trim()).filter(Boolean);
const MODELS = [process.env.GEMINI_MODEL, 'gemini-3.8-flash', 'gemini-3.5-flash', 'gemini-flash-latest', 'gemini-3.1-flash-lite'].filter(Boolean);
const DATA = path.join(__dirname, 'data');
fs.mkdirSync(DATA, { recursive: true });

// ---------- storage ----------
const store = require('./store.js')(DATA);
let db = { users: {}, books: {} };
const save = () => store.saveUsers(db);
const user = id => (db.users[id] ||= { lang: 'ar', mode: 'free', book: null, pos: {}, mastery: {}, profile: {}, history: [], lastTopic: '' });

// ---------- i18n ----------
const T = {
  ar: {
    welcome: 'أهلاً! أنا *أستاذ* 👨‍🏫 مدرس شخصي بيذاكرلك أي كتاب.\n\n1️⃣ ابعتلي الكتاب كملف PDF أو TXT (لحد 20 ميجا، ولو أكبر ابعتلي لينك Google Drive لحد 300 ميجا)\n2️⃣ اختار: شرح، مذاكرة قسم قسم، اختبار، أو "اشرحها بكلامك"\n3️⃣ اسأل عن أي حاجة فيه\n\nالأوامر: /study /quiz /explain /feynman /summary /progress /books /profile /lang',
    needBook: 'ابعتلي كتاب الأول (PDF أو TXT) 📚',
    got: 'استلمت الملف، بقرأه... ⏳', done: (t, p, c) => `✅ جاهز: *${t}*\n${p} صفحة، ${c} جزء.\nدوس على "ابدأ المذاكرة" أو اسألني أي حاجة.`,
    scanned: 'الملف ده شكله صور مسكنة (مفيهوش نص). محتاج نسخة فيها نص يتحدد.', tooBig: 'الملف أكبر من 20 ميجا (حد تيليجرام للبوتات). قسّمه لأجزاء وابعتهم.',
    thinking: 'بفكر...', err: 'حصلت مشكلة في الاتصال بالذكاء الاصطناعي. جرب تاني بعد شوية.', noKey: 'مفتاح Gemini مش متظبط.',
    books: 'كتبك:', noBooks: 'مفيش كتب لسه.', using: t => `بذاكر دلوقتي: *${t}*`,
    btnStudy: '📖 القسم الجاي', btnQuiz: '❓ اختبرني', btnFey: '🧠 اشرحها بكلامك', btnSum: '📝 ملخص', btnHint: '💡 تلميح', btnSkip: '⏭ سؤال تاني',
    explainAsk: 'اكتب الموضوع: /explain اسم الموضوع', progress: 'مستوى فهمك:', noProg: 'لسه مفيش تقييم. جرب /quiz.',
    profileHelp: 'عرفني بنفسك عشان أشرح على مستواك:\n/profile level مبتدئ\n/profile goal امتحان A+ الشهر الجاي\n/profile notes بفهم بالأمثلة أكتر',
    profileSet: 'اتحفظ ✅', end: 'خلصت الكتاب 🎉 جرب /quiz أو /summary.', reset: 'مسحت المحادثة.', lang: 'تمام، العربي.',
  },
  en: {
    welcome: 'Hi! I am *Ustaz* 👨‍🏫 your personal tutor for any book.\n\n1️⃣ Send me a book as PDF or TXT \n2️⃣ Pick: explain, study section by section, quiz, or "teach it back"\n3️⃣ Ask me anything about it\n\nCommands: /study /quiz /explain /feynman /summary /progress /books /profile /lang',
    needBook: 'Send me a book first (PDF or TXT) 📚',
    got: 'Got the file, reading it... ⏳', done: (t, p, c) => `✅ Ready: *${t}*\n${p} pages, ${c} chunks.\nTap "Start studying" or ask me anything.`,
    scanned: 'This PDF looks scanned (no text layer). I need a version with selectable text.', tooBig: 'File is over 20 MB (Telegram bot limit). Split it and send the parts.',
    thinking: 'Thinking...', err: 'AI connection problem. Try again in a moment.', noKey: 'Gemini key is not configured.',
    books: 'Your books:', noBooks: 'No books yet.', using: t => `Now studying: *${t}*`,
    btnStudy: '📖 Next section', btnQuiz: '❓ Quiz me', btnFey: '🧠 Teach it back', btnSum: '📝 Summary', btnHint: '💡 Hint', btnSkip: '⏭ Another question',
    explainAsk: 'Write the topic: /explain topic name', progress: 'Your understanding:', noProg: 'No scores yet. Try /quiz.',
    profileHelp: 'Tell me about you so I teach at your level:\n/profile level beginner\n/profile goal pass the exam next month\n/profile notes I learn best with examples',
    profileSet: 'Saved ✅', end: 'Book finished 🎉 Try /quiz or /summary.', reset: 'Conversation cleared.', lang: 'OK, English.',
  }
};
const MB = () => Math.round(MAX_UPLOAD / 1048576);
const tr = u => { const t = T[u.lang] || T.ar; return { ...t,
  welcome: t.welcome.replace(/\(لحد 20 ميجا[^)]*\)/, `(لحد ${MB()} ميجا)`).replace(/\(up to 20 MB[^)]*\)/, `(up to ${MB()} MB)`),
  tooBig: LOCAL_API ? (u.lang === 'ar' ? `الملف أكبر من ${MB()} ميجا.` : `File is over ${MB()} MB.`) : (u.lang === 'ar' ? 'الملف أكبر من 20 ميجا (حد تيليجرام). ارفعه على Google Drive (أي شخص معاه الرابط) وابعتلي اللينك، لحد 300 ميجا.' : 'File is over 20 MB (Telegram limit). Upload it to Google Drive (anyone with the link) and send me the link, up to 300 MB.') }; };

// ---------- telegram ----------
const BASE = (process.env.TELEGRAM_API_BASE || 'https://api.telegram.org').replace(/\/+$/, '');
const LOCAL_API = !!process.env.TELEGRAM_API_BASE;
const MAX_UPLOAD = (+process.env.MAX_UPLOAD_MB || (LOCAL_API ? 300 : 20)) * 1024 * 1024;
const api = async (method, body) => {
  const r = await fetch(`${BASE}/bot${TG}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  const j = await r.json();
  if (!j.ok) throw new Error(`${method}: ${j.description}`);
  return j.result;
};
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const md2html = s => esc(s)
  .replace(/```([\s\S]*?)```/g, (_, c) => `<pre>${c.replace(/^\w*\n/, '')}</pre>`)
  .replace(/`([^`\n]+)`/g, '<code>$1</code>')
  .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')
  .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,:!?]|$)/gm, '$1<b>$2</b>')
  .replace(/^#{1,6}\s*(.+)$/gm, '<b>$1</b>')
  .replace(/^\s*[*-]\s+/gm, '• ');
const splitMsg = (s, n = 3800) => { const out = []; while (s.length > n) { let i = s.lastIndexOf('\n', n); if (i < n / 2) i = n; out.push(s.slice(0, i)); s = s.slice(i); } out.push(s); return out; };
async function send(chat, text, kb) {
  const parts = splitMsg(text);
  for (let i = 0; i < parts.length; i++) {
    const body = { chat_id: chat, text: md2html(parts[i]), parse_mode: 'HTML', ...(i === parts.length - 1 && kb ? { reply_markup: kb } : {}) };
    try { await api('sendMessage', body); } catch { delete body.parse_mode; body.text = parts[i]; await api('sendMessage', body).catch(() => {}); }
  }
}
const keyboard = (u, extra) => {
  const t = tr(u);
  const rows = u.mode === 'quiz' ? [[{ text: t.btnHint, callback_data: 'hint' }, { text: t.btnSkip, callback_data: 'quiz' }], [{ text: t.btnStudy, callback_data: 'study' }]]
    : [[{ text: t.btnStudy, callback_data: 'study' }, { text: t.btnQuiz, callback_data: 'quiz' }], [{ text: t.btnFey, callback_data: 'feynman' }, { text: t.btnSum, callback_data: 'summary' }]];
  return { inline_keyboard: rows };
};

// ---------- book ingestion ----------
const run = (cmd, args) => new Promise((res, rej) => execFile(cmd, args, { maxBuffer: 1024 * 1024 * 1024, timeout: 20 * 60 * 1000 }, (e, o) => e ? rej(e) : res(o)));
function chunkPages(pages) {
  const chunks = [];
  pages.forEach((txt, i) => {
    const clean = txt.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    if (clean.length < 20) return;
    const paras = clean.split(/\n\s*\n/);
    let cur = '';
    for (const p of paras) {
      if ((cur + p).length > 1100 && cur) { chunks.push({ page: i + 1, text: cur.trim() }); cur = ''; }
      cur += p + '\n\n';
    }
    if (cur.trim()) chunks.push({ page: i + 1, text: cur.trim() });
  });
  return chunks;
}
const tok = s => (s.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || []);
function buildIndex(book) {
  const df = {}; let total = 0;
  for (const c of book.chunks) { c.tf = {}; const w = tok(c.text); c.len = w.length; total += w.length; for (const t of w) c.tf[t] = (c.tf[t] || 0) + 1; for (const t in c.tf) df[t] = (df[t] || 0) + 1; }
  book.df = df; book.avg = total / Math.max(1, book.chunks.length);
}
function search(book, query, k = 6) {
  if (!book.df) buildIndex(book);
  const q = [...new Set(tok(query))]; const N = book.chunks.length;
  const scored = book.chunks.map(c => {
    let s = 0;
    for (const t of q) { const f = c.tf[t]; if (!f) continue; const idf = Math.log(1 + (N - book.df[t] + 0.5) / (book.df[t] + 0.5)); s += idf * (f * 2.2) / (f + 1.2 * (0.25 + 0.75 * c.len / book.avg)); }
    return { c, s };
  }).filter(x => x.s > 0).sort((a, b) => b.s - a.s).slice(0, k);
  return scored.map(x => ({ page: x.c.page, text: x.c.text }));
}
function section(book, startPage, maxChars = 6500) {
  const out = []; let n = 0, last = startPage;
  for (const c of book.chunks) { if (c.page < startPage) continue; if (n + c.text.length > maxChars && out.length) break; out.push({ page: c.page, text: c.text }); n += c.text.length; last = c.page; }
  return { chunks: out, next: last + 1, done: !out.length };
}
async function ingest(src, name) {
  // src: Buffer or path to a file on disk
  let pages;
  if (/\.pdf$/i.test(name)) {
    let f = src, tmp = false;
    if (Buffer.isBuffer(src)) { f = path.join(DATA, 'tmp-' + Date.now() + '.pdf'); fs.writeFileSync(f, src); tmp = true; }
    try { pages = (await run('pdftotext', ['-layout', f, '-'])).split('\f'); } finally { if (tmp) fs.unlinkSync(f); }
    if (pages.length && !pages[pages.length - 1].trim()) pages.pop();
  } else {
    const t = (Buffer.isBuffer(src) ? src : fs.readFileSync(src)).toString('utf8'); pages = []; for (let i = 0; i < t.length; i += 3000) pages.push(t.slice(i, i + 3000));
  }
  const chunks = chunkPages(pages);
  const chars = chunks.reduce((a, c) => a + c.text.length, 0);
  if (chars < 200) throw new Error('scanned');
  const book = { title: name.replace(/\.[^.]+$/, ''), pages: pages.length, chunks };
  buildIndex(book);
  return book;
}

// ---------- LLM ----------
const MODE_HINT = {
  explain: 'MODE: EXPLAIN. Teach the topic the student asked about, step by step, then ask one check question.',
  study: 'MODE: STUDY. Teach the provided section as a lesson: big picture, key points, one example, one-line takeaway, then one check question.',
  quiz: 'MODE: QUIZ. Ask ONE question at a time based on the excerpts. If the student just answered, evaluate it first (with the score tag), then ask the next question.',
  feynman: 'MODE: FEYNMAN. Ask the student to explain a concept back in their own words (pick one from the excerpts if none named). If they already explained, analyze the gaps (with the score tag) and fix them.',
  summary: 'MODE: SUMMARY. Give a concise structured summary, key terms, and 3 recall questions.',
  free: 'MODE: FREE. Answer the question using the book first, teaching well. If the student is answering your last question, evaluate it (with the score tag).'
};
async function gemini(system, history) {
  if (!GKEY) throw new Error('nokey');
  const contents = history.slice(-14).map(m => ({ role: m.role === 'user' ? 'user' : 'model', parts: [{ text: String(m.content).slice(0, 4000) }] }));
  while (contents.length && contents[0].role !== 'user') contents.shift();
  let last = '';
  for (let attempt = 0; attempt < 2; attempt++) for (const model of MODELS) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': GKEY },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents, generationConfig: { temperature: 0.6, maxOutputTokens: 4000 } })
      });
      const j = await r.json();
      if (!r.ok) { last = `${model}: ${j.error && j.error.message}`; continue; }
      const text = ((j.candidates || [])[0]?.content?.parts || []).map(p => p.text || '').join('');
      if (text) return text; last = model + ': empty';
      if (r.status === 503) await new Promise(r => setTimeout(r, 800));
    } catch (e) { last = e.message; }
  }
  throw new Error(last);
}
function systemPrompt(u, book, mode, ctx) {
  const p = u.profile || {};
  const prof = [p.level && `Student level: ${p.level}`, p.goal && `Student goal: ${p.goal}`, p.notes && `Extra info about the student: ${p.notes}`].filter(Boolean).join('\n');
  const weak = Object.entries(u.mastery).filter(([, v]) => v.score < 60).map(([k, v]) => `${k} (${v.score})`).slice(0, 8).join(', ');
  const ex = ctx.map(c => `[p. ${c.page}]\n${c.text}`).join('\n\n---\n\n');
  return [KB, `\n# CURRENT SESSION\nBook: "${book.title}" (${book.pages} pages)\nReply language: ${u.lang === 'ar' ? 'Arabic' : 'English'}`, prof, weak && `Weak topics so far: ${weak}`, MODE_HINT[mode], `\n# BOOK EXCERPTS (only source of book facts)\n${ex || '(none matched; say so and ask which part of the book)'}`].filter(Boolean).join('\n');
}
async function teach(chat, u, mode, userText, ctxOverride) {
  const t = tr(u);
  const book = db.books[u.book];
  if (!book) return send(chat, t.needBook);
  u.mode = mode;
  const q = userText + ' ' + (u.lastTopic || '');
  const ctx = ctxOverride || search(book, q, 6);
  u.history.push({ role: 'user', content: userText });
  api('sendChatAction', { chat_id: chat, action: 'typing' }).catch(() => {});
  let out;
  try { out = await gemini(systemPrompt(u, book, mode, ctx), u.history); }
  catch (e) { u.history.pop(); return send(chat, e.message === 'nokey' ? t.noKey : t.err + '\n(' + String(e.message).slice(0, 120) + ')'); }
  const tags = [...out.matchAll(/\[\[score:(\d{1,3})\|([^\]]+)\]\]/g)];
  for (const m of tags) { const k = m[2].trim().slice(0, 60); const s = Math.min(100, +m[1]); const old = u.mastery[k]; u.mastery[k] = { score: old ? Math.round(old.score * 0.4 + s * 0.6) : s, n: (old ? old.n : 0) + 1 }; u.lastTopic = k; }
  out = out.replace(/\[\[score:[^\]]*\]\]/g, '').trim();
  u.history.push({ role: 'assistant', content: out }); if (u.history.length > 30) u.history = u.history.slice(-30);
  save();
  await send(chat, out, keyboard(u));
}

// ---------- actions ----------
async function study(chat, u) {
  const t = tr(u); const book = db.books[u.book]; if (!book) return send(chat, t.needBook);
  const pos = u.pos[u.book] || 1;
  const s = section(book, pos);
  if (s.done) { u.pos[u.book] = 1; save(); return send(chat, t.end, keyboard(u)); }
  u.pos[u.book] = s.next; save();
  const pr = `${s.chunks[0].page}-${s.chunks[s.chunks.length - 1].page}`;
  u.history = [];
  return teach(chat, u, 'study', `Teach me the next section of the book (pages ${pr}).`, s.chunks);
}
async function quiz(chat, u) {
  const book = db.books[u.book]; if (!book) return send(chat, tr(u).needBook);
  const weakTopic = Object.entries(u.mastery).sort((a, b) => a[1].score - b[1].score)[0];
  const seen = u.pos[u.book] || 1;
  let ctx;
  if (weakTopic && weakTopic[1].score < 70) ctx = search(book, weakTopic[0], 4);
  if (!ctx || !ctx.length) { const p = Math.max(1, Math.floor(Math.random() * Math.max(1, Math.min(seen, book.pages)))); ctx = section(book, p, 3500).chunks; }
  u.history = [];
  return teach(chat, u, 'quiz', 'Quiz me. Ask the first question.', ctx);
}
async function progress(chat, u) {
  const t = tr(u); const e = Object.entries(u.mastery);
  if (!e.length) return send(chat, t.noProg);
  const bar = s => '█'.repeat(Math.round(s / 10)) + '░'.repeat(10 - Math.round(s / 10));
  return send(chat, `${t.progress}\n\n` + e.sort((a, b) => a[1].score - b[1].score).map(([k, v]) => `${bar(v.score)} ${v.score}%  ${k}`).join('\n'));
}

// ---------- download from a link (no Telegram size limit) ----------
const MAX_BYTES = 300 * 1024 * 1024;
function directUrl(u) {
  let m = u.match(/drive\.google\.com\/file\/d\/([\w-]+)/) || u.match(/drive\.google\.com\/(?:open|uc)\?(?:[^#]*&)?id=([\w-]+)/) || u.match(/docs\.google\.com\/uc\?(?:[^#]*&)?id=([\w-]+)/);
  if (m) return `https://drive.usercontent.google.com/download?id=${m[1]}&export=download&confirm=t`;
  if (/dropbox\.com\//.test(u)) return u.replace(/[?&]dl=0/, '').replace(/(\?|$)/, (x) => (x === '?' ? '?dl=1&' : '?dl=1'));
  return u;
}
async function downloadTo(url, file) {
  const r = await fetch(directUrl(url), { redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!r.ok) throw new Error('download failed: HTTP ' + r.status);
  const ct = r.headers.get('content-type') || '';
  const len = +r.headers.get('content-length') || 0;
  if (len > MAX_BYTES) throw new Error('toobig');
  if (/text\/html/.test(ct)) throw new Error('html');
  let n = 0;
  const { Readable, Transform } = require('stream'); const { pipeline } = require('stream/promises');
  const cap = new Transform({ transform(chunk, _e, cb) { n += chunk.length; cb(n > MAX_BYTES ? new Error('toobig') : null, chunk); } });
  await pipeline(Readable.fromWeb(r.body), cap, fs.createWriteStream(file));
  const cd = r.headers.get('content-disposition') || '';
  const nm = (cd.match(/filename\*?=(?:UTF-8'')?"?([^";]+)/i) || [])[1];
  let name = nm ? decodeURIComponent(nm) : decodeURIComponent(path.basename(new URL(r.url).pathname)) || 'book';
  const head = fs.readFileSync(file).subarray(0, 5).toString();
  if (!/\.(pdf|txt|md)$/i.test(name)) name += head === '%PDF-' ? '.pdf' : '.txt';
  return { name, size: n, pdf: head === '%PDF-' };
}
async function downloadStream(url, file) {
  const r = await fetch(url); if (!r.ok) throw new Error('download failed: HTTP ' + r.status);
  const { Readable } = require('stream'); const { pipeline } = require('stream/promises');
  await pipeline(Readable.fromWeb(r.body), fs.createWriteStream(file));
}
async function onLink(chat, u, url) {
  const t = tr(u);
  await send(chat, u.lang === 'ar' ? 'بنزل الكتاب من اللينك، الكتب الكبيرة ممكن تاخد كام دقيقة... ⏳' : 'Downloading the book from the link, big books can take a few minutes... ⏳');
  const f = path.join(DATA, 'dl-' + Date.now());
  try {
    const info = await downloadTo(url, f);
    await send(chat, (u.lang === 'ar' ? `نزل ${(info.size / 1048576).toFixed(1)} ميجا، بقرأه دلوقتي...` : `Got ${(info.size / 1048576).toFixed(1)} MB, reading it now...`));
    const book = await ingest(f, info.name.replace(/\.txt$/i, info.pdf ? '.pdf' : '.txt'));
    await finishBook(chat, u, book);
  } catch (e) {
    const m = e.message;
    await send(chat, m === 'toobig' ? (u.lang === 'ar' ? 'الملف أكبر من 300 ميجا.' : 'File is over 300 MB.')
      : m === 'html' ? (u.lang === 'ar' ? 'اللينك ده مش بيدي الملف مباشرة. اتأكد إن المشاركة "أي شخص معاه الرابط" وابعته تاني.' : 'That link did not give me the file. Make sure sharing is "anyone with the link" and send it again.')
      : m === 'scanned' ? t.scanned : 'Error: ' + m.slice(0, 150));
  } finally { fs.rmSync(f, { force: true }); }
}
async function finishBook(chat, u, book) {
  const t = tr(u); const id = 'b' + Date.now().toString(36);
  db.books[id] = book; u.book = id; u.pos[id] = 1; u.history = [];
  try { await store.saveBook(db, id, book); } catch (e) { console.error('saveBook', e.message); await send(chat, 'Warning: could not save to the cloud database: ' + e.message.slice(0, 120)); }
  await send(chat, t.done(book.title, book.pages, book.chunks.length), { inline_keyboard: [[{ text: u.lang === 'ar' ? '📖 ابدأ المذاكرة' : '📖 Start studying', callback_data: 'study' }, { text: t.btnSum, callback_data: 'summary' }]] });
}
async function onDocument(chat, u, doc) {
  const t = tr(u);
  if (doc.file_size > MAX_UPLOAD) return send(chat, t.tooBig);
  await send(chat, t.got);
  try {
    const f = await api('getFile', { file_id: doc.file_id });
    const name = doc.file_name || 'book.pdf';
    let book;
    if (path.isAbsolute(f.file_path) && fs.existsSync(f.file_path)) {
      // self-hosted Bot API server: the file is already on the shared volume (no size cap, no download)
      book = await ingest(f.file_path, name);
      fs.rm(f.file_path, { force: true }, () => {});
    } else {
      const tmp = path.join(DATA, 'up-' + Date.now());
      try { await downloadStream(`${BASE}/file/bot${TG}/${f.file_path}`, tmp); book = await ingest(tmp, name); } finally { fs.rmSync(tmp, { force: true }); }
    }
    await finishBook(chat, u, book);
  } catch (e) { await send(chat, e.message === 'scanned' ? t.scanned : 'Error: ' + String(e.message).slice(0, 150)); }
}

async function onText(chat, u, text) {
  const t = tr(u);
  const [cmdRaw, ...rest] = text.trim().split(/\s+/); const arg = rest.join(' ');
  const cmd = cmdRaw.startsWith('/') ? cmdRaw.split('@')[0].toLowerCase() : null;
  switch (cmd) {
    case '/start': case '/help': return send(chat, t.welcome);
    case '/study': return study(chat, u);
    case '/quiz': return quiz(chat, u);
    case '/feynman': { const b = db.books[u.book]; if (!b) return send(chat, t.needBook); u.history = []; return teach(chat, u, 'feynman', arg ? `Ask me to explain this back: ${arg}` : 'Pick a key concept and ask me to explain it back.', search(b, arg || 'main idea concept', 4)); }
    case '/summary': { const b = db.books[u.book]; if (!b) return send(chat, t.needBook); const s = section(b, Math.max(1, (u.pos[u.book] || 2) - 3), 6500); u.history = []; return teach(chat, u, 'summary', 'Summarize what I studied so far.', s.chunks); }
    case '/explain': if (!arg) return send(chat, t.explainAsk); u.history = []; return teach(chat, u, 'explain', `Explain: ${arg}`);
    case '/progress': return progress(chat, u);
    case '/books': { const e = Object.entries(db.books); if (!e.length) return send(chat, t.noBooks); return send(chat, t.books, { inline_keyboard: e.map(([id, b]) => [{ text: (id === u.book ? '✅ ' : '') + b.title.slice(0, 50), callback_data: 'use:' + id }]) }); }
    case '/lang': u.lang = u.lang === 'ar' ? 'en' : 'ar'; save(); return send(chat, tr(u).lang);
    case '/reset': u.history = []; save(); return send(chat, t.reset);
    case '/profile': {
      const m = arg.match(/^(level|goal|notes)\s+([\s\S]+)/i);
      if (!m) return send(chat, t.profileHelp);
      u.profile[m[1].toLowerCase()] = m[2].slice(0, 300); save(); return send(chat, t.profileSet);
    }
  }
  if (cmd) return send(chat, t.welcome);
  const link = text.match(/https?:\/\/\S+/);
  if (link) return onLink(chat, u, link[0].replace(/[)\].,،]+$/, ''));
  const intent = detectIntent(text);
  if (intent && db.books[u.book]) {
    if (intent === 'study') return study(chat, u);
    if (intent === 'quiz') return quiz(chat, u);
    if (intent === 'summary') return onText(chat, u, '/summary');
    if (intent === 'feynman') return onText(chat, u, '/feynman');
  }
  const mode = ['quiz', 'feynman'].includes(u.mode) ? u.mode : (u.mode === 'study' || u.mode === 'explain' ? 'free' : u.mode);
  return teach(chat, u, mode, text);
}
// Natural-language shortcuts: short free-text requests that mean "do this action".
function detectIntent(text) {
  const x = text.trim().toLowerCase();
  if (x.length > 45) return null;
  if (/(اختبرني|اختبار|امتحني|quiz|test me|اسألني|ask me (a )?question)/.test(x)) return 'quiz';
  if (/(لخص|ملخص|summar)/.test(x)) return 'summary';
  if (/(اشرحها بكلامك|هشرحها|teach it back|let me explain|feynman)/.test(x)) return 'feynman';
  if (/^(كمل|يلا|نكمل|التالي|الجاي|القسم الجاي|ذاكرلي|ذاكر|ابدأ|ابدا|next|continue|go on|start|study|let'?s (start|go|study))(\s|$)/.test(x)) return 'study';
  return null;
}
async function onCallback(chat, u, data, qid) {
  api('answerCallbackQuery', { callback_query_id: qid }).catch(() => {});
  if (data === 'study') return study(chat, u);
  if (data === 'quiz') return quiz(chat, u);
  if (data === 'feynman') return onText(chat, u, '/feynman');
  if (data === 'summary') return onText(chat, u, '/summary');
  if (data === 'hint') return teach(chat, u, 'quiz', 'Give me a hint for your last question, without the answer.');
  if (data.startsWith('use:')) { const id = data.slice(4); if (db.books[id]) { u.book = id; u.history = []; save(); return send(chat, tr(u).using(db.books[id].title)); } }
}

// ---------- loop ----------
const queues = {};
const enqueue = (id, fn) => { queues[id] = (queues[id] || Promise.resolve()).then(fn).catch(e => console.error('handler', e.message)); };
async function handle(upd) {
  const m = upd.message, cb = upd.callback_query;
  const from = (m || cb || {}).from; const chat = m ? m.chat.id : cb && cb.message.chat.id;
  if (!from || !chat) return;
  if (ALLOWED.length && !ALLOWED.includes(String(from.id))) return;
  const u = user(chat);
  enqueue(chat, async () => {
    if (cb) return onCallback(chat, u, cb.data || '', cb.id);
    if (m.document) return onDocument(chat, u, m.document);
    if (m.text) return onText(chat, u, m.text);
  });
}
async function main() {
  if (!TG) { console.error('Missing TELEGRAM_BOT_TOKEN'); process.exit(1); }
  db = await retry(() => store.load(), 'store.load'); console.log('Storage:', store.kind, '| books:', Object.keys(db.books).length, '| Bot API:', BASE);
  const me = await retry(() => api('getMe'), 'getMe'); console.log('Ustaz is running as @' + me.username);
  await api('setMyCommands', { commands: [['study', 'Next section of the book'], ['quiz', 'Quiz me'], ['explain', 'Explain a topic'], ['feynman', 'Teach it back to me'], ['summary', 'Summary'], ['progress', 'My understanding levels'], ['books', 'My books'], ['profile', 'Tell Ustaz about you'], ['lang', 'Arabic / English']].map(([command, description]) => ({ command, description })) }).catch(() => {});
  const publicUrl = process.env.WEBHOOK_URL || process.env.RENDER_EXTERNAL_URL;
  if (publicUrl) return runWebhook(publicUrl);
  await api('deleteWebhook').catch(() => {});
  let offset = 0;
  for (;;) {
    try { const ups = await api('getUpdates', { offset, timeout: 30, allowed_updates: ['message', 'callback_query'] }); for (const up of ups) { offset = up.update_id + 1; handle(up); } }
    catch (e) { console.error('poll', e.message); await new Promise(r => setTimeout(r, 3000)); }
  }
}
// Webhook mode: for free hosts that sleep when idle (Render). Telegram wakes the service with each message.
async function runWebhook(publicUrl) {
  const crypto = require('crypto');
  const secret = crypto.createHash('sha256').update('ustaz:' + TG).digest('hex').slice(0, 48);
  const route = '/tg/' + secret;
  const http = require('http');
  http.createServer((req, res) => {
    if (req.method === 'POST' && req.url === route) {
      if (req.headers['x-telegram-bot-api-secret-token'] !== secret) { res.statusCode = 403; return res.end(); }
      let d = ''; req.on('data', c => { d += c; if (d.length > 2e6) req.destroy(); });
      req.on('end', () => { res.statusCode = 200; res.end('ok'); try { handle(JSON.parse(d)); } catch (e) { console.error('webhook', e.message); } });
      return;
    }
    res.statusCode = 200; res.end('Ustaz is alive');   // health check / keep-awake ping
  }).listen(+process.env.PORT || 10000, () => console.log('Webhook server on', process.env.PORT || 10000));
  await retry(() => api('setWebhook', { url: publicUrl.replace(/\/+$/, '') + route, secret_token: secret, allowed_updates: ['message', 'callback_query'], drop_pending_updates: false }), 'setWebhook');
  console.log('Webhook set:', publicUrl);
}
module.exports = { downloadTo, directUrl, gemini, systemPrompt, detectIntent, ingest, search, section, md2html, chunkPages, tok };
process.on('unhandledRejection', e => console.error('unhandled', e && e.message));
process.on('uncaughtException', e => console.error('uncaught', e && e.message));
const retry = async (fn, label) => { for (let i = 0; ; i++) { try { return await fn(); } catch (e) { console.error(label, 'failed, retrying:', e.message); await new Promise(r => setTimeout(r, Math.min(30000, 2000 * (i + 1)))); } } };
if (require.main === module) main();
