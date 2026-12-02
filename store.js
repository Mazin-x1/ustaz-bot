// Storage: local JSON file by default, Supabase (PostgREST over fetch) when SUPABASE_URL + SUPABASE_SERVICE_KEY are set.
const fs = require('fs');
const path = require('path');

const clean = (k, v) => (k === 'tf' || k === 'df' || k === 'len' || k === 'avg') ? undefined : v;

function localStore(DATA) {
  const DBF = path.join(DATA, 'db.json');
  let t = null;
  return {
    kind: 'local',
    async load() { try { return JSON.parse(fs.readFileSync(DBF, 'utf8')); } catch { return { users: {}, books: {} }; } },
    saveUsers(db) { clearTimeout(t); t = setTimeout(() => { fs.writeFileSync(DBF + '.tmp', JSON.stringify(db, clean)); fs.renameSync(DBF + '.tmp', DBF); }, 300); },
    async saveBook(db) { this.saveUsers(db); },
  };
}

function supabaseStore(url, key, DATA) {
  const base = url.replace(/\/+$/, '') + '/rest/v1';
  const H = { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' };
  async function sb(method, p, body, extra) {
    const r = await fetch(base + p, { method, headers: { ...H, ...(extra || {}) }, body: body === undefined ? undefined : JSON.stringify(body, clean) });
    const txt = await r.text();
    if (!r.ok) throw new Error(`supabase ${method} ${p.split('?')[0]}: ${r.status} ${txt.slice(0, 200)}`);
    return txt ? JSON.parse(txt) : null;
  }
  const upsert = (table, rows) => sb('POST', `/${table}`, rows, { Prefer: 'resolution=merge-duplicates,return=minimal' });
  let t = null, lastErr = 0;
  const flush = async db => {
    const rows = Object.entries(db.users).map(([chat_id, data]) => ({ chat_id: String(chat_id), data, updated_at: new Date().toISOString() }));
    if (rows.length) await upsert('ustaz_users', rows);
  };
  return {
    kind: 'supabase',
    async load() {
      const db = { users: {}, books: {} };
      for (const u of await sb('GET', '/ustaz_users?select=chat_id,data')) db.users[u.chat_id] = u.data;
      for (const b of await sb('GET', '/ustaz_books?select=id,title,pages')) {
        const chunks = [];
        for (let off = 0; ; off += 1000) {
          const rows = await sb('GET', `/ustaz_chunks?book_id=eq.${encodeURIComponent(b.id)}&select=page,text&order=idx&limit=1000&offset=${off}`);
          chunks.push(...rows); if (rows.length < 1000) break;
        }
        db.books[b.id] = { title: b.title, pages: b.pages, chunks };
      }
      // one-time migration of an old local db.json into an empty Supabase
      if (!Object.keys(db.books).length && !Object.keys(db.users).length) {
        try {
          const old = JSON.parse(fs.readFileSync(path.join(DATA, 'db.json'), 'utf8'));
          if (Object.keys(old.books || {}).length || Object.keys(old.users || {}).length) {
            for (const [id, b] of Object.entries(old.books || {})) await this.saveBook(old, id, b);
            db.users = old.users || {}; db.books = old.books || {}; await flush(db);
            console.log('Migrated local db.json to Supabase');
          }
        } catch {}
      }
      return db;
    },
    saveUsers(db) { clearTimeout(t); t = setTimeout(() => flush(db).catch(e => { if (Date.now() - lastErr > 60000) { lastErr = Date.now(); console.error('save', e.message); } }), 500); },
    async saveBook(db, id, book) {
      await upsert('ustaz_books', [{ id, title: book.title, pages: book.pages, chunk_count: book.chunks.length }]);
      await sb('DELETE', `/ustaz_chunks?book_id=eq.${encodeURIComponent(id)}`);
      for (let i = 0; i < book.chunks.length; i += 400) {
        await sb('POST', '/ustaz_chunks', book.chunks.slice(i, i + 400).map((c, j) => ({ book_id: id, idx: i + j, page: c.page, text: c.text })), { Prefer: 'return=minimal' });
      }
      this.saveUsers(db);
    },
  };
}

module.exports = function createStore(DATA) {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_KEY;
  return url && key ? supabaseStore(url, key, DATA) : localStore(DATA);
};
module.exports.localStore = localStore; module.exports.supabaseStore = supabaseStore;
