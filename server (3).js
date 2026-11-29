// BOT_TOKEN=... WEBAPP_URL=https://твой-https-домен TURSO_URL=libsql://... TURSO_TOKEN=... node server.js   (Node 18+)
const express = require('express');
const crypto = require('crypto');
const path = require('path');
const { createClient } = require('@libsql/client');

const T = (process.env.BOT_TOKEN || '').trim();
const URL_ = (process.env.WEBAPP_URL || process.env.PUBLIC_URL || '').trim();
const PORT = process.env.PORT || 3000;

if (!T) {
  console.error('❌ Не задан BOT_TOKEN');
  process.exit(1);
}
if (!URL_ || !URL_.startsWith('https://')) {
  console.warn('⚠️  WEBAPP_URL / PUBLIC_URL не задан или не начинается с https://');
}
if (!process.env.TURSO_URL) {
  console.warn('⚠️  TURSO_URL не задан: база пишется в локальный файл game.db');
}

const db = createClient({
  url: (process.env.TURSO_URL || 'file:game.db').trim(),
  authToken: process.env.TURSO_TOKEN ? process.env.TURSO_TOKEN.trim() : undefined
});

const q = (sql, args = []) => db.execute({ sql, args });
const rows = r => r.rows.map(x => ({ ...x }));

let chain = Promise.resolve();
const locked = fn => {
  const p = chain.then(() => fn());
  chain = p.catch(() => {});
  return p;
};

const initDb = () => db.batch([
  'create table if not exists users(id text primary key,s text not null)',
  'create table if not exists market(id integer primary key autoincrement,seller text,sname text,c text,p text,k text,v int,price int)',
  'create table if not exists chat(id integer primary key autoincrement,uid text,name text,text text,at int)',
  'create table if not exists pay(cid text primary key,uid text,stars int,at int)',
  'create table if not exists claims(id integer primary key autoincrement,uid text,money int,at int)'
], 'write');

const START = 150000, COST = 25000, SELL = 0.5;
const PK = [
  { id: 'p5', stars: 5, money: 150000 },
  { id: 'p10', stars: 10, money: 320000 },
  { id: 'p15', stars: 15, money: 550000 },
  { id: 'p20', stars: 20, money: 850000 }
];

const lvl = sp => {
  let L = 1;
  while (sp >= 25 * L * (L + 1)) L++;
  return L;
};

const L = {
  ru: 'АВЕКМНОРСТУХ',
  ua: 'ABCEHIKMOPTX',
  by: 'ABEIKMHOPCTX',
  kz: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
};

const RUR = ['77', '99', '177', '197', '777', '78', '98', '50', '90', '23', '93', '16', '52', '63', '02', '74', '66', '54', '61', '36', '24', '59', '26', '34'];
const UAR = ['AA', 'KA', 'AB', 'AC', 'AE', 'AH', 'AI', 'AK', 'AM', 'AO', 'AP', 'AT', 'AX', 'BA', 'BB', 'BC', 'BE', 'BH', 'BI', 'BK', 'BM', 'BO', 'BX', 'CA', 'CB', 'CE', 'CH', 'CI'];

const pick = a => a[Math.floor(Math.random() * a.length)];
const dg = n => Array.from({ length: n }, () => pick('0123456789')).join('');
const lt = (a, n) => Array.from({ length: n }, () => pick(a)).join('');

const C = {
  ru: () => {
    const d = dg(3);
    return [lt(L.ru, 1) + d + lt(L.ru, 2) + ' ' + pick(RUR), d];
  },
  ua: () => {
    const d = dg(4);
    return [pick(UAR) + ' ' + d + ' ' + lt(L.ua, 2), d];
  },
  by: () => {
    const d = dg(4);
    return [d + ' ' + lt(L.by, 2) + '-' + (1 + Math.floor(Math.random() * 7)), d];
  },
  kz: () => {
    const d = dg(3);
    return [d + ' ' + lt(L.kz, 3) + ' 0' + (1 + Math.floor(Math.random() * 9)), d];
  }
};

const TIER = {
  3: { legend: [1800000, 6500000], epic: [450000, 1500000], rare: [80000, 320000], unc: [12000, 45000], common: [2000, 7000] },
  4: { legend: [1500000, 5500000], epic: [350000, 1200000], rare: [60000, 240000], unc: [10000, 35000], common: [2500, 8000] }
};

function priceOf(c, p, d, k) {
  const [lo, hi] = TIER[d.length][k];
  let m = 0;
  const lts = p.replace(/[^A-ZА-Я]/g, '');
  if (lts.length >= 2 && new Set(lts).size == 1) m += 0.45;
  else if (lts.length >= 3 && new Set(lts).size == 2) m += 0.2;
  if (d[0] == d[d.length - 1]) m += 0.12;
  if (d.includes('7') || d.includes('0')) m += 0.1;
  if (/^(777|000|888|999|7777|0000|8888|9999)$/.test(d)) m += 0.4;
  const reg = p.split(' ').pop();
  if (/^(77|99|177|197|777|78|98|AA|KA|7)$/.test(reg)) m += 0.22;
  const cm = { ru: 1.15, kz: 0.85, by: 0.75, ua: 0.8 }[c] || 1;
  const raw = (lo + (hi - lo) * Math.min(1, Math.max(0, m + Math.random() * 0.45))) * cm;
  return Math.max(1000, Math.round(raw / 1000) * 1000);
}

function rate(d, c = 'ru', p = '') {
  const A = '0123456789';
  let k;
  const rare = d.length == 3
    ? (d.slice(1) == '00' || d[0] == d[2])
    : (d == [...d].reverse().join('') || d.slice(0, 2) == d.slice(2) || (d[0] == d[1] && d[2] == d[3]));
  if (new Set(d).size == 1) k = 'legend';
  else if (A.includes(d) || [...A].reverse().join('').includes(d)) k = 'epic';
  else if (rare) k = 'rare';
  else if ([...d].some((x, i) => i && x == d[i - 1])) k = 'unc';
  else k = 'common';
  return [k, priceOf(c, p, d, k)];
}

const rollK = () => {
  const r = Math.random() * 100;
  return r < 1 ? 'legend' : r < 5 ? 'epic' : r < 17 ? 'rare' : r < 50 ? 'unc' : 'common';
};

const genK = (c, k) => {
  for (let i = 0; i < 20000; i++) {
    const x = C[c]();
    if (rate(x[1])[0] == k) return x;
  }
  return C[c]();
};

const fmt = n => Math.round(n).toLocaleString('ru-RU') + ' ₽';
const wealth = s => (s.balance || 0) + (s.plates || []).reduce((a, p) => a + (p.v || 0), 0);

const ACH = [
  ['f', s => (s.spins || 0) >= 1, 10000, 'Первая крутка'],
  ['s25', s => (s.spins || 0) >= 25, 50000, 'Азартный'],
  ['s100', s => (s.spins || 0) >= 100, 250000, 'Заядлый'],
  ['lg', s => s.ever && s.ever.legend, 500000, 'Золотая жила'],
  ['ep', s => s.ever && s.ever.epic, 150000, 'Фиолетовый'],
  ['c4', s => new Set((s.plates || []).map(p => p.c)).size >= 4, 100000, 'Коллекционер'],
  ['tr', s => (s.sold || 0) >= 1, 50000, 'Торговец'],
  ['m', s => wealth(s) >= 5e6, 1000000, 'Миллионер']
];

const get = async id => {
  const r = await q('select s from users where id=?', [id]);
  if (!r.rows.length) {
    return { balance: START, plates: [], nid: 1, mkt: [], spins: 0, sold: 0, ach: {} };
  }
  const parsed = JSON.parse(r.rows[0].s);
  return {
    balance: START,
    plates: [],
    nid: 1,
    mkt: [],
    spins: 0,
    sold: 0,
    ach: {},
    ...parsed
  };
};

const UPS = 'insert into users(id,s) values(?,?) on conflict(id) do update set s=excluded.s';
const put = (id, s) => q(UPS, [id, JSON.stringify(s)]);

function auth(req, res, next) {
  try {
    const rawInit = req.get('x-init') || '';
    const params = new URLSearchParams(rawInit);
    const h = params.get('hash');
    const authDate = Number(params.get('auth_date'));
    const rawUser = params.get('user');
    if (!h || !rawUser || !Number.isFinite(authDate)) {
      return res.status(401).json({ e: 'Открой игру через Telegram' });
    }
    params.delete('hash');
    const str = [...params.entries()].map(([k, v]) => k + '=' + v).sort().join('\n');
    const key = crypto.createHmac('sha256', 'WebAppData').update(T).digest();
    const sig = crypto.createHmac('sha256', key).update(str).digest('hex');
    const fresh = (Date.now() / 1000 - authDate) < 86400;
    if (!fresh) {
      return res.status(401).json({ e: 'Сессия устарела — закрой игру и открой заново' });
    }
    if (sig !== h) {
      console.error('Auth hash mismatch. Token len:', T.length, 'Prefix:', T.slice(0, 10));
      return res.status(401).json({ e: 'Неверный BOT_TOKEN на сервере (не совпадает с ботом)' });
    }
    const u = JSON.parse(rawUser);
    if (!u || !u.id) {
      return res.status(401).json({ e: 'Открой игру через Telegram' });
    }
    req.uid = String(u.id);
    req.name = String(u.first_name || u.username || 'Игрок').slice(0, 24);
    next();
  } catch {
    return res.status(401).json({ e: 'Открой игру через Telegram' });
  }
}

function applyAchievements(s, m) {
  s.ach = s.ach || {};
  ACH.forEach(a => {
    if (!s.ach[a[0]] && a[1](s)) {
      s.ach[a[0]] = 1;
      s.balance += a[2];
      m.push('🎖 ' + a[3] + ': +' + fmt(a[2]));
    }
  });
}

const safe = h => async (req, res) => {
  try {
    await h(req, res);
  } catch (e) {
    console.error(e);
    res.status(500).json({ e: 'Ошибка сервера, попробуй ещё раз' });
  }
};

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Ищем index.html: public/, рядом с server.js, либо файл с версией в имени (index-v5.html и т.п.)
const fs = require('fs');
const findIndex = () => {
  const dirs = [path.join(__dirname, 'public'), __dirname];
  const names = ['index.html', 'index-v5.html', 'index-v5_html.txt', 'index.html.txt'];
  for (const d of dirs) {
    for (const n of names) {
      const f = path.join(d, n);
      if (fs.existsSync(f)) return f;
    }
  }
  for (const d of dirs) {
    try {
      const f = fs.readdirSync(d).find(x => /^index.*\.(html|txt)$/i.test(x));
      if (f) return path.join(d, f);
    } catch (e) {}
  }
  return null;
};
const sendIndex = (req, res) => {
  const f = findIndex();
  if (!f) return res.status(500).send('index.html не найден. Положи его рядом с server.js или в папку public/');
  res.type('html').sendFile(f);
};
app.get('/', sendIndex);
app.get('/index.html', sendIndex);

app.get('/api/ping', (req, res) => res.json({ ok: true }));
app.get('/health', (req, res) => res.send('ok'));

const tg = async (m, b) => {
  const res = await fetch(`https://api.telegram.org/bot${T}/${m}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(b)
  });
  return res.json();
};

app.post('/api/invoice', auth, safe(async (req, res) => {
  const rawPack = req.body && req.body.pack;
  const idxMap = ['p5', 'p10', 'p15', 'p20'];
  const pid = typeof rawPack === 'number' ? idxMap[rawPack] : rawPack;
  const p = PK.find(x => x.id === pid);
  if (!p) return res.status(400).json({ e: 'Нет такого пакета' });

  const r = await tg('createInvoiceLink', {
    title: fmt(p.money),
    description: 'Игровые рубли для «Рулетки номеров»',
    payload: req.uid + ':' + p.id,
    currency: 'XTR',
    prices: [{ label: fmt(p.money), amount: p.stars }]
  });
  if (!r.ok || !r.result) {
    console.error('createInvoiceLink error:', r);
    return res.status(502).json({ e: r.description || 'Ошибка создания счёта Telegram Stars' });
  }
  res.json({ link: r.result });
}));

app.post('/api/claim', auth, safe(async (req, res) => {
  const claimed = await locked(async () => {
    const r = await q('select id, money from claims where uid=? order by id asc', [req.uid]);
    if (!r.rows.length) return 0;
    const total = r.rows.reduce((a, row) => a + Number(row.money || 0), 0);
    await q('delete from claims where uid=?', [req.uid]);
    const s = await get(req.uid);
    s.balance += total;
    await put(req.uid, s);
    return total;
  });
  res.json({ amount: claimed });
}));

const okPay = (uid, payload, stars) => {
  const [u, pid] = String(payload).split(':');
  const p = PK.find(x => x.id === pid);
  return p && u === String(uid) && Number(stars) === p.stars ? p : null;
};

async function onUpdate(u) {
  if (u.pre_checkout_query) {
    const pq = u.pre_checkout_query;
    return tg('answerPreCheckoutQuery', {
      pre_checkout_query_id: pq.id,
      ok: !!okPay(pq.from.id, pq.invoice_payload, pq.total_amount),
      error_message: 'Не удалось провести платёж'
    });
  }
  const msg = u.message;
  if (!msg) return;

  if (msg.successful_payment) {
    const sp = msg.successful_payment;
    const p = okPay(msg.from.id, sp.invoice_payload, sp.total_amount);
    if (p && sp.currency === 'XTR') {
      const uid = String(msg.from.id);
      const cid = sp.telegram_payment_charge_id;
      const fresh = await locked(async () => {
        if ((await q('select 1 from pay where cid=?', [cid])).rows.length) return false;
        const s = await get(uid);
        s.balance += p.money;
        await db.batch([
          { sql: 'insert into pay values(?,?,?,?)', args: [cid, uid, p.stars, Date.now()] },
          { sql: UPS, args: [uid, JSON.stringify(s)] },
          { sql: 'insert into claims(uid,money,at) values(?,?,?)', args: [uid, p.money, Date.now()] }
        ], 'write');
        return true;
      });
      if (fresh) {
        await tg('sendMessage', { chat_id: msg.chat.id, text: '✅ Зачислено ' + fmt(p.money) });
      }
    }
    return;
  }

  if (msg.text && msg.text.startsWith('/paysupport')) {
    return tg('sendMessage', {
      chat_id: msg.chat.id,
      text: 'Проблема с оплатой? Напиши администратору бота и приложи скриншот платежа.'
    });
  }

  if (msg.text && msg.text.startsWith('/start')) {
    const replyMarkup = URL_ && URL_.startsWith('https://')
      ? { reply_markup: { inline_keyboard: [[{ text: '🎰 Играть', web_app: { url: URL_ } }]] } }
      : {};
    return tg('sendMessage', {
      chat_id: msg.chat.id,
      text: '🚗 Рулетка номеров — крути, собирай, продавай!',
      ...replyMarkup
    });
  }
}

const poll = async () => {
  let off = 0;
  const fails = new Map();
  for (;;) {
    try {
      const r = await tg('getUpdates', {
        offset: off,
        timeout: 30,
        allowed_updates: ['message', 'pre_checkout_query']
      });
      for (const u of r.result || []) {
        try {
          await onUpdate(u);
        } catch (e) {
          const n = (fails.get(u.update_id) || 0) + 1;
          fails.set(u.update_id, n);
          console.error('update', u.update_id, e.message);
          if (n < 5) throw e;
        }
        off = u.update_id + 1;
      }
    } catch {
      await new Promise(r => setTimeout(r, 3000));
    }
  }
};

app.post('/api/me', auth, safe(async (req, res) => {
  const s = await get(req.uid);
  s.name = req.name;
  if (typeof req.body?.spins === 'number') s.spins = Math.max(s.spins || 0, req.body.spins);
  if (typeof req.body?.balance === 'number' && Number.isFinite(req.body.balance)) {
    s.balance = Math.max(0, req.body.balance);
  }
  await put(req.uid, s);
  res.json({ ok: true });
}));

app.get('/api/top', safe(async (req, res) => {
  const all = rows(await q('select id, s from users'));
  const top = all.map(row => {
    try {
      const s = JSON.parse(row.s);
      return { id: row.id, name: s.name || 'Игрок', wealth: wealth(s) };
    } catch {
      return null;
    }
  }).filter(Boolean).sort((a, b) => b.wealth - a.wealth).slice(0, 20);
  res.json({ top });
}));

app.get('/api/chat', safe(async (req, res) => {
  const after = Number(req.query.after || 0);
  const list = rows(
    after
      ? await q('select id, uid as u, name as n, text as t, at from chat where id>? order by id asc limit 100', [after])
      : await q('select id, uid as u, name as n, text as t, at from (select * from chat order by id desc limit 50) order by id asc')
  );
  res.json({ msgs: list });
}));

const cs = new Map();
app.post('/api/chat', auth, safe(async (req, res) => {
  const t = String(req.body?.text || '').trim().slice(0, 200);
  const now = Date.now();
  if (!t) return res.status(400).json({ e: 'Пусто' });
  if (now - (cs.get(req.uid) || 0) < 1500) return res.status(429).json({ e: 'Не так быстро' });
  if (/https?:|www\.|t\.me|@\w{4,}/i.test(t)) return res.status(400).json({ e: 'Ссылки и упоминания запрещены' });
  cs.set(req.uid, now);
  await q('insert into chat(uid,name,text,at) values(?,?,?,?)', [req.uid, req.name, t, now]);
  await q('delete from chat where id<(select max(id)-1000 from chat)');
  res.json({ ok: true });
}));

initDb()
  .then(() => {
    app.listen(PORT, () => console.log('Сервер запущен на порту ' + PORT));
    poll();
  })
  .catch(e => {
    console.error('Не удалось подключиться к базе:', e.message);
    process.exit(1);
  });
