const express = require('express'), { Pool } = require('pg'), bcrypt = require('bcryptjs'),
  jwt = require('jsonwebtoken'), cookieParser = require('cookie-parser'), helmet = require('helmet'),
  rateLimit = require('express-rate-limit'), crypto = require('crypto'), path = require('path');

// Mode aman adalah default. Hanya NODE_ENV=development (jalan lokal) yang boleh memakai secret sementara
// dan cookie tanpa Secure. Jika NODE_ENV lupa diisi di server, tetap dianggap produksi.
const DEV = process.env.NODE_ENV === 'development';
const PROD = !DEV;
const SECRET_OK = s => typeof s === 'string' && s.length >= 32 && !/^ganti-dengan/i.test(s);
if (!DEV && !SECRET_OK(process.env.JWT_SECRET)) {
  console.error('JWT_SECRET wajib diisi dengan string acak minimal 32 karakter (bukan contoh dari .env.example).'); process.exit(1);
}
const KEY = SECRET_OK(process.env.JWT_SECRET) ? process.env.JWT_SECRET : 'dev-only-secret-dev-only-secret-0000';
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.PGSSL === 'true' ? { rejectUnauthorized: false } : false,
});
// Tanpa handler ini, koneksi idle yang putus (mis. Postgres restart) mematikan seluruh proses.
pool.on('error', e => console.error('Koneksi database idle error:', e.message));
const q = (s, p) => pool.query(s, p);
const CATS = ['ide', 'mkt', 'uang', 'legal', 'ops', 'kolab'];
// Moderator ditentukan dari variabel MOD_EMAILS (email dipisah koma), bukan dari kolom "role"
// yang bisa diisi bebas oleh anggota.
const MODS = new Set((process.env.MOD_EMAILS || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean));
const isMod = u => !!u && typeof u.email === 'string' && (MODS.has(u.email.toLowerCase()) || u.email === 'admin@bincang.invalid');
const RESERVED = /^\s*(moderator|admin|administrator|mod)\b/i;
const RESERVED_MSG = 'Kata "Moderator" dan "Admin" hanya untuk tim pengelola.';
const BLN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

const app = express();
app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: { useDefaults: false, directives: {
  defaultSrc: ["'self'"], scriptSrc: ["'self'"],
  styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
  fontSrc: ['https://fonts.gstatic.com'], imgSrc: ["'self'", 'data:'],
  baseUri: ["'self'"], formAction: ["'self'"], frameAncestors: ["'none'"] } } }));
app.use(express.json({ limit: '20kb' }));
app.use(cookieParser());

const h = f => (req, res, next) => f(req, res).catch(next);
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });
const str = (v, min, max) => typeof v === 'string' && v.trim().length >= min && v.trim().length <= max;
const rel = d => {
  const m = Math.floor((Date.now() - new Date(d)) / 6e4);
  if (m < 1) return 'Baru saja'; if (m < 60) return m + ' menit lalu';
  if (m < 1440) return Math.floor(m / 60) + ' jam lalu';
  if (m < 2880) return 'Kemarin'; if (m < 43200) return Math.floor(m / 1440) + ' hari lalu';
  const x = new Date(d); return x.getDate() + ' ' + BLN[x.getMonth()] + ' ' + x.getFullYear();
};
const userOut = u => ({ name: u.name, email: u.email, role: u.role, bio: u.bio, mod: isMod(u), banned: !!u.banned,
  joined: 'Bergabung ' + BLN[new Date(u.created_at).getMonth()] + ' ' + new Date(u.created_at).getFullYear() });
const setSession = (res, id) => res.cookie('bb', jwt.sign({ id }, KEY, { expiresIn: '7d' }),
  { httpOnly: true, sameSite: 'lax', secure: PROD, maxAge: 7 * 864e5 });
const auth = async (req, res, next) => {
  let id; try { id = jwt.verify(req.cookies.bb, KEY).id; } catch { return bad(res, 'Silakan masuk terlebih dahulu.', 401); }
  try {
    const u = (await q('select * from users where id=$1', [id])).rows[0];
    if (!u) return bad(res, 'Silakan masuk terlebih dahulu.', 401);
    req.uid = u.id; req.user = u; req.mod = isMod(u); next();
  } catch (e) { next(e); }
};
const live = (req, res, next) => req.user.banned
  ? bad(res, 'Akun Anda sedang ditangguhkan moderator, jadi belum bisa menulis atau memberi dukungan.', 403) : next();
const modOnly = (req, res, next) => req.mod ? next() : bad(res, 'Fitur ini hanya untuk moderator.', 403);
const log = (modId, action, detail) => q('insert into mod_log(mod_id,action,detail) values($1,$2,$3)', [modId, action, String(detail).slice(0, 300)]);
const authLimit = rateLimit({ windowMs: 15 * 60e3, limit: 20, skipSuccessfulRequests: true, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Terlalu banyak percobaan. Coba lagi dalam 15 menit.' } });
const writeLimit = rateLimit({ windowMs: 60e3, limit: 30, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Terlalu cepat. Tunggu sebentar lalu coba lagi.' } });

app.get('/healthz', h(async (req, res) => { await q('select 1'); res.send('ok'); }));

app.post('/api/register', authLimit, h(async (req, res) => {
  const { name, email, password, role } = req.body || {};
  if (!str(name, 2, 60)) return bad(res, 'Nama lengkap 2 sampai 60 karakter.');
  if (!str(email, 5, 120) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return bad(res, 'Masukkan email yang valid.');
  if (typeof password !== 'string' || password.length < 8 || password.length > 72) return bad(res, 'Kata sandi 8 sampai 72 karakter.');
  const r = typeof role === 'string' && role.trim() ? role.trim().slice(0, 80) : 'Anggota baru';
  if (RESERVED.test(r) && !MODS.has(email.trim().toLowerCase())) return bad(res, RESERVED_MSG);
  try {
    const hash = await bcrypt.hash(password, 11);
    const { rows } = await q('insert into users(name,email,pass,role) values($1,$2,$3,$4) returning *',
      [name.trim(), email.trim().toLowerCase(), hash, r]);
    setSession(res, rows[0].id); res.status(201).json({ user: userOut(rows[0]) });
  } catch (e) {
    if (e.code === '23505') return bad(res, e.constraint === 'users_email_key' ? 'Email ini sudah terdaftar. Silakan masuk.' : 'Nama ini sudah dipakai anggota lain.', 409);
    throw e;
  }
}));

app.post('/api/login', authLimit, h(async (req, res) => {
  const { email, password } = req.body || {};
  if (!str(email, 3, 120) || typeof password !== 'string') return bad(res, 'Email atau kata sandi salah.', 401);
  const { rows } = await q('select * from users where email=$1', [email.trim().toLowerCase()]);
  const ok = rows[0] && await bcrypt.compare(password, rows[0].pass);
  if (!ok) return bad(res, 'Email atau kata sandi salah.', 401);
  setSession(res, rows[0].id); res.json({ user: userOut(rows[0]) });
}));

app.post('/api/logout', (req, res) => { res.clearCookie('bb', { httpOnly: true, sameSite: 'lax', secure: PROD }); res.json({ ok: true }); });

app.get('/api/me', h(async (req, res) => {
  let id; try { id = jwt.verify(req.cookies.bb, KEY).id; } catch { return res.json({ user: null }); }
  const { rows } = await q('select * from users where id=$1', [id]);
  res.json({ user: rows[0] ? userOut(rows[0]) : null });
}));

app.patch('/api/me', auth, writeLimit, h(async (req, res) => {
  const { role, bio } = req.body || {};
  if (typeof role === 'string' && RESERVED.test(role) && !req.mod) return bad(res, RESERVED_MSG);
  const { rows } = await q('update users set role=$1, bio=$2 where id=$3 returning *',
    [(typeof role === 'string' && role.trim() ? role.trim() : 'Anggota').slice(0, 80), (typeof bio === 'string' ? bio.trim() : '').slice(0, 200), req.uid]);
  if (!rows[0]) return bad(res, 'Akun tidak ditemukan.', 401);
  res.json({ user: userOut(rows[0]) });
}));

app.get('/api/threads', auth, h(async (req, res) => {
  const th = (await q(`select t.*, u.name u, u.role, u.email, u.banned from threads t join users u on u.id=t.user_id
    order by t.id desc limit 200`)).rows;
  const vc = new Map((await q('select thread_id, count(*)::int c from votes group by thread_id')).rows.map(x => [x.thread_id, x.c]));
  th.forEach(t => { t.v = vc.get(t.id) || 0; });
  const ids = th.map(t => t.id);
  const rp = ids.length ? (await q(`select r.*, u.name u, u.role, u.email, u.banned from replies r join users u on u.id=r.user_id
    where r.thread_id = any($1::int[]) order by r.id`, [ids])).rows : [];
  const vt = (await q('select thread_id from votes where user_id=$1', [req.uid])).rows.map(x => x.thread_id);
  const map = new Map(th.map(t => [t.id, { id: t.id, pin: t.pinned ? 1 : 0, lock: t.locked ? 1 : 0, cat: t.cat, t: t.title, u: t.u, role: t.role,
    mod: isMod(t) ? 1 : 0, ban: req.mod && t.banned ? 1 : 0,
    v: t.v, time: rel(t.created_at), solved: t.solved ? 1 : 0, body: t.body, r: [] }]));
  rp.forEach(r => map.get(r.thread_id).r.push({ id: r.id, u: r.u, role: r.role, mod: isMod(r) ? 1 : 0, ban: req.mod && r.banned ? 1 : 0, v: 0, best: r.best ? 1 : 0, body: r.body }));
  res.json({ threads: [...map.values()], voted: vt });
}));

app.post('/api/threads', auth, live, writeLimit, h(async (req, res) => {
  const { cat, t, body } = req.body || {};
  if (!CATS.includes(cat)) return bad(res, 'Kategori tidak valid.');
  if (!str(t, 5, 150)) return bad(res, 'Judul 5 sampai 150 karakter.');
  if (!str(body, 10, 5000)) return bad(res, 'Isi thread 10 sampai 5000 karakter.');
  const u = (await q('select name,role from users where id=$1', [req.uid])).rows[0];
  if (!u) return bad(res, 'Silakan masuk kembali.', 401);
  const { rows } = await q('insert into threads(user_id,cat,title,body) values($1,$2,$3,$4) returning id',
    [req.uid, cat, t.trim(), body.trim()]);
  res.status(201).json({ thread: { id: rows[0].id, pin: 0, lock: 0, mod: req.mod ? 1 : 0, cat, t: t.trim(), u: u.name, role: u.role, v: 0, time: 'Baru saja', body: body.trim(), r: [] } });
}));

app.post('/api/threads/:id/replies', auth, live, writeLimit, h(async (req, res) => {
  const id = Number(req.params.id), body = (req.body || {}).body;
  if (!Number.isInteger(id)) return bad(res, 'Thread tidak ditemukan.', 404);
  if (!str(body, 2, 3000)) return bad(res, 'Balasan 2 sampai 3000 karakter.');
  const th = (await q('select locked from threads where id=$1', [id])).rows[0];
  if (!th) return bad(res, 'Thread tidak ditemukan.', 404);
  if (th.locked && !req.mod) return bad(res, 'Thread ini dikunci moderator, balasan baru tidak bisa dikirim.', 403);
  const u = (await q('select name,role from users where id=$1', [req.uid])).rows[0];
  if (!u) return bad(res, 'Silakan masuk kembali.', 401);
  try {
    const { rows } = await q('insert into replies(thread_id,user_id,body) values($1,$2,$3) returning id', [id, req.uid, body.trim()]);
    res.status(201).json({ reply: { id: rows[0].id, u: u.name, role: u.role, mod: req.mod ? 1 : 0, v: 0, body: body.trim() } });
  } catch (e) { if (e.code === '23503') return bad(res, 'Thread tidak ditemukan.', 404); throw e; }
}));

app.post('/api/threads/:id/vote', auth, live, writeLimit, h(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return bad(res, 'Thread tidak ditemukan.', 404);
  if (!(await q('select 1 from threads where id=$1', [id])).rows.length) return bad(res, 'Thread tidak ditemukan.', 404);
  const del = await q('delete from votes where thread_id=$1 and user_id=$2', [id, req.uid]);
  if (!del.rowCount) {
    try { await q('insert into votes(thread_id,user_id) values($1,$2)', [id, req.uid]); }
    catch (e) { if (e.code === '23503') return bad(res, 'Thread tidak ditemukan.', 404); throw e; }
  }
  const c = (await q('select count(*)::int c from votes where thread_id=$1', [id])).rows[0].c;
  res.json({ votes: c, voted: !del.rowCount });
}));

// Hapus konten: pemilik boleh menghapus miliknya, moderator boleh menghapus milik siapa pun (dicatat di log).
const delContent = (table, kind, label) => h(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return bad(res, label + ' tidak ditemukan.', 404);
  const row = (await q(`select x.user_id, u.name uname from ${table} x join users u on u.id=x.user_id where x.id=$1`, [id])).rows[0];
  if (!row) return bad(res, label + ' tidak ditemukan.', 404);
  const mine = row.user_id === req.uid;
  if (!mine && !req.mod) return bad(res, 'Anda hanya bisa menghapus ' + label.toLowerCase() + ' milik sendiri.', 403);
  if (kind === 't') await q(`update reports set status='done' where kind='r' and target_id in (select id from replies where thread_id=$1)`, [id]);
  await q(`delete from ${table} where id=$1`, [id]);
  await q(`update reports set status='done' where kind=$1 and target_id=$2`, [kind, id]);
  if (!mine) {
    const why = typeof (req.body || {}).reason === 'string' ? req.body.reason.trim().slice(0, 200) : '';
    await log(req.uid, 'hapus', `${label} #${id} milik ${row.uname} dihapus. Alasan: ${why || '-'}`);
  }
  res.json({ ok: true });
});
app.delete('/api/threads/:id', auth, writeLimit, delContent('threads', 't', 'Thread'));
app.delete('/api/replies/:id', auth, writeLimit, delContent('replies', 'r', 'Balasan'));

// Laporan dari anggota
app.post('/api/reports', auth, live, writeLimit, h(async (req, res) => {
  const { kind, id, reason } = req.body || {}, n = Number(id);
  if (!['t', 'r'].includes(kind) || !Number.isInteger(n)) return bad(res, 'Konten tidak ditemukan.', 404);
  if (!str(reason, 3, 300)) return bad(res, 'Alasan laporan 3 sampai 300 karakter.');
  const row = (await q(`select user_id from ${kind === 't' ? 'threads' : 'replies'} where id=$1`, [n])).rows[0];
  if (!row) return bad(res, 'Konten tidak ditemukan.', 404);
  if (row.user_id === req.uid) return bad(res, 'Anda tidak bisa melaporkan konten sendiri.');
  const r = await q(`insert into reports(kind,target_id,reporter_id,reason) values($1,$2,$3,$4)
    on conflict (kind,target_id,reporter_id) do nothing returning id`, [kind, n, req.uid, reason.trim()]);
  res.status(r.rowCount ? 201 : 200).json({ ok: true, dup: !r.rowCount });
}));

// Sematkan / kunci thread (moderator)
const toggle = (col, on, off) => h(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return bad(res, 'Thread tidak ditemukan.', 404);
  const r = (await q(`update threads set ${col}=not ${col} where id=$1 returning ${col} v, title`, [id])).rows[0];
  if (!r) return bad(res, 'Thread tidak ditemukan.', 404);
  await log(req.uid, col, `Thread #${id} "${r.title.slice(0, 60)}" ${r.v ? on : off}`);
  res.json({ on: r.v });
});
app.post('/api/threads/:id/pin', auth, modOnly, writeLimit, toggle('pinned', 'disematkan', 'dilepas dari sematan'));
app.post('/api/threads/:id/lock', auth, modOnly, writeLimit, toggle('locked', 'dikunci', 'dibuka kuncinya'));

// Panel moderasi
app.get('/api/mod', auth, modOnly, h(async (req, res) => {
  const reports = (await q(`select r.id, r.kind, r.target_id, r.reason, r.created_at, rb.name reporter,
      t.title ttitle, t.body tbody, tu.name tname, tu.email temail, tu.banned tban,
      x.body xbody, x.thread_id xthread, xt.title xtitle, xu.name xname, xu.email xemail, xu.banned xban
    from reports r join users rb on rb.id=r.reporter_id
    left join threads t on r.kind='t' and t.id=r.target_id left join users tu on tu.id=t.user_id
    left join replies x on r.kind='r' and x.id=r.target_id left join users xu on xu.id=x.user_id
    left join threads xt on xt.id=x.thread_id
    where r.status='open' and (t.id is not null or x.id is not null)
    order by r.id desc limit 100`)).rows.map(r => {
    const t = r.kind === 't';
    return { id: r.id, kind: r.kind, target: r.kind + r.target_id, tid: t ? r.target_id : r.xthread,
      title: t ? r.ttitle : r.xtitle, body: (t ? r.tbody : r.xbody).slice(0, 400),
      author: t ? r.tname : r.xname, authorMod: isMod({ email: t ? r.temail : r.xemail }),
      banned: !!(t ? r.tban : r.xban), reason: r.reason, reporter: r.reporter, time: rel(r.created_at) };
  });
  const banned = (await q('select name from users where banned order by lower(name)')).rows.map(x => x.name);
  const lg = (await q(`select l.detail, l.created_at, u.name mod from mod_log l left join users u on u.id=l.mod_id
    order by l.id desc limit 40`)).rows.map(l => ({ mod: l.mod || 'Moderator', detail: l.detail, time: rel(l.created_at) }));
  res.json({ reports, banned, log: lg });
}));

app.post('/api/mod/reports/:id/dismiss', auth, modOnly, writeLimit, h(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return bad(res, 'Laporan tidak ditemukan.', 404);
  const r = await q(`update reports set status='dismissed' where id=$1 and status='open' returning kind, target_id`, [id]);
  if (!r.rowCount) return bad(res, 'Laporan tidak ditemukan.', 404);
  await log(req.uid, 'abaikan', `Laporan #${id} (${r.rows[0].kind === 't' ? 'thread' : 'balasan'} #${r.rows[0].target_id}) diabaikan`);
  res.json({ ok: true });
}));

app.post('/api/mod/ban', auth, modOnly, writeLimit, h(async (req, res) => {
  const { name, banned, reason } = req.body || {};
  if (!str(name, 1, 60) || typeof banned !== 'boolean') return bad(res, 'Data tidak valid.');
  const u = (await q('select * from users where lower(name)=lower($1)', [name.trim()])).rows[0];
  if (!u) return bad(res, 'Anggota tidak ditemukan.', 404);
  if (u.id === req.uid || isMod(u)) return bad(res, 'Moderator tidak bisa diblokir.', 403);
  await q('update users set banned=$1 where id=$2', [banned, u.id]);
  const why = typeof reason === 'string' ? reason.trim().slice(0, 200) : '';
  await log(req.uid, banned ? 'blokir' : 'buka_blokir', `${u.name} ${banned ? 'diblokir' : 'dibuka blokirnya'}. Alasan: ${why || '-'}`);
  res.json({ ok: true, banned });
}));

app.use('/api', (req, res) => bad(res, 'Endpoint tidak ditemukan.', 404));
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1h' }));
app.use((req, res) => res.status(404).sendFile(path.join(__dirname, 'public', '404.html')));
app.use((err, req, res, next) => { console.error(err); if (!res.headersSent) bad(res, 'Terjadi kesalahan di server.', 500); });

async function migrate() {
  const sql = [
    `create table if not exists users(id serial primary key, name text not null, email text not null constraint users_email_key unique,
      pass text not null, role text not null default 'Anggota baru', bio text not null default '', created_at timestamptz not null default now())`,
    `create unique index if not exists users_name_uq on users (lower(name))`,
    `alter table users add column if not exists banned boolean not null default false`,
    `create table if not exists threads(id serial primary key, user_id int not null references users(id) on delete cascade, cat text not null,
      title text not null, body text not null, pinned boolean not null default false, solved boolean not null default false, created_at timestamptz not null default now())`,
    `alter table threads add column if not exists locked boolean not null default false`,
    `create table if not exists replies(id serial primary key, thread_id int not null references threads(id) on delete cascade,
      user_id int not null references users(id) on delete cascade, body text not null, best boolean not null default false, created_at timestamptz not null default now())`,
    `create table if not exists votes(thread_id int not null references threads(id) on delete cascade,
      user_id int not null references users(id) on delete cascade, primary key(thread_id,user_id))`,
    `create table if not exists reports(id serial primary key, kind text not null check (kind in ('t','r')), target_id int not null,
      reporter_id int not null references users(id) on delete cascade, reason text not null, status text not null default 'open',
      created_at timestamptz not null default now(), unique(kind,target_id,reporter_id))`,
    `create table if not exists mod_log(id serial primary key, mod_id int references users(id) on delete set null,
      action text not null, detail text not null, created_at timestamptz not null default now())`,
  ];
  for (const s of sql) await q(s);
  if (!(await q('select 1 from users limit 1')).rows.length) {
    const hash = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 11);
    const a = (await q(`insert into users(name,email,pass,role) values('Admin','admin@bincang.invalid',$1,'Moderator') returning id`, [hash])).rows[0];
    await q(`insert into threads(user_id,cat,title,body,pinned) values($1,'ide',$2,$3,true)`, [a.id,
      'Panduan: cara memperkenalkan diri dan usaha Anda di forum',
      'Sebutkan jenis usaha, kota, lama berjalan, dan satu tantangan terbesar saat ini. Semakin spesifik, semakin tepat jawaban dari anggota lain.']);
  }
}
const PORT = process.env.PORT || 3000;
migrate().then(() => app.listen(PORT, '0.0.0.0', () => console.log('Bincang Bisnis berjalan di port ' + PORT)))
  .catch(e => { console.error('Gagal menyiapkan database:', e.message); process.exit(1); });
