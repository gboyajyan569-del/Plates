// BOT_TOKEN=... WEBAPP_URL=https://твой-https-домен TURSO_URL=libsql://... TURSO_TOKEN=... node server.js   (Node 18+)
// База данных — Turso (SQLite в облаке), поэтому данные не пропадают при перезапуске/засыпании Render.
const express = require('express');
const crypto = require('crypto');
const path = require('path');
const { createClient } = require('@libsql/client');

const T = (process.env.BOT_TOKEN || '').trim();
const URL_ = process.env.WEBAPP_URL || process.env.PUBLIC_URL;
const PORT = process.env.PORT || 3000;

if (!T) {
  console.error('❌ Не задан BOT_TOKEN');
  process.exit(1);
}
if (!URL_ || !URL_.startsWith('https://')) {
  console.warn('⚠️  WEBAPP_URL не задан или не начинается с https:// — кнопка WebApp в /start может не работать в Telegram');
}
if (!process.env.TURSO_URL) {
  console.warn('⚠️  TURSO_URL не задан: база пишется в локальный файл game.db и на бесплатном Render СТИРАЕТСЯ при каждом перезапуске!');
}

const db = createClient({
  url: process.env.TURSO_URL || 'file:game.db',
  authToken: process.env.TURSO_TOKEN
});

const q = (sql, args = []) => db.execute({ sql, args });
const rows = r => r.rows.map(x => ({ ...x }));

// Все изменения идут по одной очереди: так два запроса не перетрут друг другу баланс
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
  'create table if not exists pay(cid text primary key,uid text,stars int,at int)'
], 'write');

const START = 15000, COST = 3000, SELL = 0.5; // SELL: доля оценки, которую платит бот
const PK = [
  { id: 'p5', stars: 5, money: 17000 },
  { id: 'p10', stars: 10, money: 32000 },
  { id: 'p15', stars: 15, money: 68000 },
  { id: 'p20', stars: 20, money: 98000 }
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
  3: { legend: 60000, epic: 20000, rare: 8000, unc: 2000, common: 1000 },
  4: { legend: 150000, epic: 40000, rare: 15000, unc: 3000, common: 1000 }
};

function rate(d) {
  const A = '0123456789';
  let k;
  const rare = d.length == 3
    ? d.slice(1) == '00'
    : (d == [...d].reverse().join('') || d.slice(0, 2) == d.slice(2) || (d[0] == d[1] && d[2] == d[3]));
  if (new Set(d).size == 1) k = 'legend';
  else if (A.includes(d) || [...A].reverse().join('').includes(d)) k = 'epic';
  else if (rare) k = 'rare';
  else if ([...d].some((x, i) => i && x == d[i - 1])) k = 'unc';
  else k = 'common';
  return [k, TIER[d.length][k]];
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
const wealth = s => s.balance + s.plates.reduce((a, p) => a + p.v, 0);

const ACH = [
  ['f', s => s.spins >= 1, 1000, 'Первая крутка'],
  ['s25', s => s.spins >= 25, 5000, 'Азартный'],
  ['s100', s => s.spins >= 100, 25000, 'Заядлый'],
  ['lg', s => s.ever && s.ever.legend, 20000, 'Золотая жила'],
  ['ep', s => s.ever && s.ever.epic, 8000, 'Фиолетовый'],
  ['c4', s => new Set(s.plates.map(p => p.c)).size >= 4, 10000, 'Коллекционер'],
  ['tr', s => s.sold >= 1, 5000, 'Торговец'],
  ['m', s => wealth(s) >= 1e6, 50000, 'Миллионер']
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
    const params = new URLSearchParams(req.get('x-init') || '');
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

const last = new Map();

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

function act(path, fn) {
  app.post('/api/' + path, auth, async (req, res) => {
    try {
      const now = Date.now();
      if (now - (last.get(req.uid) || 0) < 400) {
        return res.json({ e: 'Слишком быстро' });
      }
      last.set(req.uid, now);

      const payload = await locked(async () => {
        const s = await get(req.uid);
        const m = [];
        s.name = req.name;
        const r = await fn(s, m, req.body || {}, req.uid);
        if (typeof r === 'string') return { e: r, s, packs: PK };
        applyAchievements(s, m);
        await put(req.uid, s);
        return { s, packs: PK, msg: m, ...r };
      });

      res.json(payload);
    } catch (e) {
      console.error(e);
      res.status(500).json({ e: 'Ошибка сервера, попробуй ещё раз' });
    }
  });
}

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/ping', (req, res) => res.send('ok'));
app.get('/health', (req, res) => res.send('ok'));

act('state', () => ({}));

act('spin', (s, m, b) => {
  if (!C[b.c]) return 'Ошибка';
  if (s.balance < COST) return '💸 Не хватает денег. Продай номера или загляни в магазин';
  s.balance -= COST;
  s.spins = (s.spins || 0) + 1;
  if (lvl(s.spins) > lvl(s.spins - 1)) {
    s.balance += 5000;
    m.push('🆙 Новый уровень: ' + lvl(s.spins) + ' (+5 000 ₽)');
  }
  const [p, d] = genK(b.c, rollK());
  const [k, v] = rate(d);
  s.plates.push({ id: s.nid++, c: b.c, p, k, v, listed: null });
  (s.ever = s.ever || {})[k] = 1;
  return { last: { c: b.c, p, k, v } };
});

act('bot', (s, m, b) => {
  const i = s.plates.findIndex(p => p.id == b.id);
  if (i < 0) return 'Нет такого номера';
  const p = s.plates.splice(i, 1)[0];
  const g = Math.floor(p.v * SELL);
  s.balance += g;
  m.push('💵 Продано боту: +' + fmt(g));
  return {};
});

act('botall', (s, m, b) => {
  const ks = (b.ks || []).filter(k => ['common', 'unc'].includes(k));
  const sold = s.plates.filter(p => ks.includes(p.k));
  if (!sold.length) return 'Нечего продавать';
  s.plates = s.plates.filter(p => !ks.includes(p.k));
  const g = sold.reduce((a, p) => a + Math.floor(p.v * SELL), 0);
  s.balance += g;
  m.push('💵 Продано ' + sold.length + ' шт.: +' + fmt(g));
  return {};
});

act('bonus', s => {
  const w = 6048e5 - (Date.now() - (s.bonusAt || 0));
  if (w > 0) {
    const dd = Math.floor(w / 864e5);
    return 'Бонус через ' + (dd ? dd + ' дн. ' : '') + Math.ceil(w % 864e5 / 36e5) + ' ч.';
  }
  s.balance += START;
  s.bonusAt = Date.now();
  return { msg: ['🎁 +' + fmt(START)] };
});

act('streak', (s, m) => {
  const t0 = new Date().toISOString().slice(0, 10);
  const y0 = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  const s0 = s.streak || { n: 0 };
  if (s0.d == t0) return 'Уже получено';
  const n = s0.d == y0 ? s0.n + 1 : 1;
  const r = 1000 * Math.min(n, 7);
  s.streak = { d: t0, n };
  s.balance += r;
  m.push('🔥 День ' + n + ': +' + fmt(r));
  return {};
});

const tg = async (m, b) => {
  const res = await fetch(`https://api.telegram.org/bot${T}/${m}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(b)
  });
  return res.json();
};

app.post('/api/invoice', auth, async (req, res) => {
  try {
    const p = PK.find(x => x.id == req.body.pack);
    if (!p) return res.json({ e: 'Нет такого пакета' });
    const r = await tg('createInvoiceLink', {
      title: fmt(p.money),
      description: 'Игровые рубли для «Рулетки номеров»',
      payload: req.uid + ':' + p.id,
      currency: 'XTR',
      prices: [{ label: fmt(p.money), amount: p.stars }]
    });
    if (!r.ok) console.error('createInvoiceLink error:', r);
    res.json({ link: r.result, e: r.ok ? undefined : (r.description || 'Ошибка счёта') });
  } catch (e) {
    console.error('invoice catch:', e);
    res.status(500).json({ e: e.message || 'Ошибка счёта' });
  }
});

const okPay = (uid, payload, stars) => {
  const [u, pid] = String(payload).split(':');
  const p = PK.find(x => x.id == pid);
  return p && u == String(uid) && stars == p.stars ? p : null;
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
    if (p && sp.currency == 'XTR') {
      const uid = String(msg.from.id);
      const cid = sp.telegram_payment_charge_id;
      const fresh = await locked(async () => {
        if ((await q('select 1 from pay where cid=?', [cid])).rows.length) return false;
        const s = await get(uid);
        s.balance += p.money;
        await db.batch([
          { sql: 'insert into pay values(?,?,?,?)', args: [cid, uid, p.stars, Date.now()] },
          { sql: UPS, args: [uid, JSON.stringify(s)] }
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

act('list', async (s, m, b, uid) => {
  const i = s.plates.findIndex(p => p.id == b.id);
  const pr = Math.floor(+b.price);
  if (i < 0) return 'Нет такого номера';
  if (!(pr >= 100 && pr <= 1e7)) return 'Цена от 100 до 10 000 000 ₽';
  if ((await q('select count(*) n from market where seller=?', [uid])).rows[0].n >= 10) {
    return 'Не больше 10 лотов';
  }
  const p = s.plates[i];
  await q(
    'insert into market(seller,sname,c,p,k,v,price) values(?,?,?,?,?,?,?)',
    [uid, s.name, p.c, p.p, p.k, p.v, pr]
  );
  s.plates.splice(i, 1);
  m.push('🏪 Выставлено за ' + fmt(pr));
  return {};
});

act('unlist', async (s, m, b, uid) => {
  const r = (await q('select * from market where id=? and seller=?', [+b.mid || 0, uid])).rows[0];
  if (!r) return 'Лот не найден';
  s.plates.push({ id: s.nid++, c: r.c, p: r.p, k: r.k, v: r.v, listed: null });
  await q('delete from market where id=?', [r.id]);
  return {};
});

act('buy', async (s, m, b, uid) => {
  const r = (await q('select * from market where id=?', [+b.mid || 0])).rows[0];
  if (!r) return 'Уже продан';
  if (r.seller == uid) return 'Это твой лот';
  if (s.balance < r.price) return '💸 Не хватает денег';

  const del = await q('delete from market where id=?', [r.id]);
  if (!del.rowsAffected) return 'Уже продан';

  const sellerState = await get(r.seller);
  sellerState.balance += Math.floor(r.price * 0.95);
  sellerState.sold = (sellerState.sold || 0) + 1;
  applyAchievements(sellerState, []);
  await put(r.seller, sellerState);

  s.balance -= r.price;
  s.plates.push({ id: s.nid++, c: r.c, p: r.p, k: r.k, v: r.v, listed: null });

  tg('sendMessage', {
    chat_id: r.seller,
    text: '💸 Продан номер ' + r.p + ' за ' + fmt(r.price) + ' (комиссия 5%)'
  }).catch(err => console.error('notify seller failed:', err.message));

  m.push('🛒 Куплено: ' + r.p);
  return {};
});

const safe = h => async (req, res) => {
  try {
    await h(req, res);
  } catch (e) {
    console.error(e);
    res.status(500).json({ e: 'Ошибка сервера, попробуй ещё раз' });
  }
};

app.post('/api/market', auth, safe(async (req, res) => {
  res.json({ rows: rows(await q('select * from market order by id desc limit 100')), me: req.uid });
}));

app.post('/api/chat', auth, safe(async (req, res) => {
  const a = +req.body.after || 0;
  res.json({
    me: req.uid,
    rows: rows(
      a
        ? await q('select * from chat where id>? order by id limit 100', [a])
        : await q('select * from (select * from chat order by id desc limit 50) order by id')
    )
  });
}));

const cs = new Map();
app.post('/api/chatsend', auth, safe(async (req, res) => {
  const t = String(req.body.text || '').trim().slice(0, 200);
  const n = Date.now();
  if (!t) return res.json({ e: 'Пусто' });
  if (n - (cs.get(req.uid) || 0) < 1500) return res.json({ e: 'Не так быстро' });
  if (/https?:|www\.|t\.me|@\w{4,}/i.test(t)) return res.json({ e: 'Ссылки и упоминания запрещены' });
  cs.set(req.uid, n);
  await q('insert into chat(uid,name,text,at) values(?,?,?,?)', [req.uid, req.name, t, n]);
  await q('delete from chat where id<(select max(id)-1000 from chat)');
  res.json({});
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
    
