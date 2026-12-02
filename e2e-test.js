// Offline end-to-end: fake Telegram Bot API (local mode, absolute file_path) + fake Supabase PostgREST.
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert'), { spawn, execSync } = require('child_process');
const sent = []; const tables = { ustaz_users: [], ustaz_books: [], ustaz_chunks: [] };
const body = req => new Promise(r => { let d = ''; req.on('data', c => d += c); req.on('end', () => r(d)); });
let delivered = false;
const pdf = '/tmp/e2e-book.pdf';
fs.writeFileSync('/tmp/e2e-book.ps', '%!PS\n/Helvetica findfont 14 scalefont setfont\n1 1 30 { /p exch def 50 700 moveto (Chapter ) show p 20 string cvs show 50 670 moveto (Symmetric encryption uses one shared key.) show showpage } for\n');
execSync('ps2pdf /tmp/e2e-book.ps ' + pdf);
const tg = http.createServer(async (req, res) => {
  const m = req.url.match(/bot[^/]+\/(\w+)/)[1]; const b = JSON.parse((await body(req)) || '{}');
  const ok = result => res.end(JSON.stringify({ ok: true, result }));
  if (m === 'getMe') return ok({ username: 'MockBot' });
  if (m === 'getUpdates') { if (!delivered) { delivered = true; return ok([{ update_id: 1, message: { chat: { id: 42 }, from: { id: 42 }, document: { file_id: 'f1', file_name: 'big book.pdf', file_size: 150 * 1048576 } } }]); } return setTimeout(() => ok([]), 400); }
  if (m === 'getFile') return ok({ file_path: pdf });
  if (m === 'sendMessage') { sent.push(b.text); return ok({}); }
  ok({});
}).listen(18081);
const sbs = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'); const t = u.pathname.split('/').pop(); const d = await body(req);
  if (req.method === 'POST') { const rows = JSON.parse(d); const T = tables[t]; for (const r of rows) { const k = r.chat_id || r.id; const i = T.findIndex(x => (x.chat_id || x.id) === k && x.idx === r.idx); if (i >= 0 && t !== 'ustaz_chunks') T[i] = r; else T.push(r); } return res.end(''); }
  if (req.method === 'DELETE') { tables[t] = []; return res.end(''); }
  const off = +u.searchParams.get('offset') || 0; res.end(JSON.stringify(tables[t].slice(off, off + 1000)));
}).listen(18082);
const p = spawn('node', ['bot.js'], { env: { ...process.env, TELEGRAM_BOT_TOKEN: 'x', TELEGRAM_API_BASE: 'http://127.0.0.1:18081', SUPABASE_URL: 'http://127.0.0.1:18082', SUPABASE_SERVICE_KEY: 'k' }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; p.stdout.on('data', d => log += d); p.stderr.on('data', d => log += d);
setTimeout(() => {
  p.kill(); tg.close(); sbs.close();
  console.log(log.trim()); console.log('bot said:', sent.join(' | ').slice(0, 300));
  assert(sent.some(s => /Ready|جاهز/.test(s)), 'book was not ingested');
  assert.equal(tables.ustaz_books.length, 1); assert(tables.ustaz_chunks.length > 5); assert(tables.ustaz_users.length >= 1);
  console.log('e2e ok: books', tables.ustaz_books.length, 'chunks', tables.ustaz_chunks.length, 'users', tables.ustaz_users.length);
  process.exit(0);
}, 3500);
