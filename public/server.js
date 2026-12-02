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

const UNAME = new Map();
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

const ADMINS = (process.env.ADMIN_ID || '').split(',').map(x => x.trim()).filter(Boolean);
const START = 150000, COST = 5000, SELL = 0.5;

// ================= АВТОСАЛОН (все цены выше 1 000 000) =================
const CARS = [
  { id: 'lx', n: 'Lexus LX 570', p: 1450000 },
  { id: 'cls', n: 'Mercedes CLS «Банан»', p: 1900000 },
  { id: 'm5', n: 'BMW M5', p: 2600000 },
  { id: 'rs7', n: 'Audi RS7', p: 3200000 },
  { id: 'g63', n: 'Mercedes G63 AMG', p: 4500000 },
  { id: '911', n: 'Porsche 911 Turbo S', p: 5900000 },
  { id: 'bgt', n: 'Bentley Continental GT', p: 8500000 },
  { id: 'cull', n: 'Rolls-Royce Cullinan', p: 12000000 }
];
const CAR_BY = Object.fromEntries(CARS.map(c => [c.id, c]));
const CAR_SELL = 0.7, CAR_MAX = 50;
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

// ================= РЕАЛЬНЫЕ НОМЕРА: регионы, буквы, цены =================
const RU_CODES = '01 02 102 03 103 04 05 06 07 08 09 10 11 111 12 13 113 14 15 16 116 716 17 18 19 21 121 22 122 23 93 123 193 24 84 88 124 25 125 26 126 27 28 29 30 31 32 33 34 134 35 36 136 37 38 85 138 39 91 40 41 82 42 142 43 44 45 46 47 147 48 49 50 90 150 190 750 550 51 52 152 53 54 154 55 155 56 57 58 59 81 159 60 61 161 761 62 63 163 763 64 164 65 66 96 196 67 68 69 70 71 72 73 173 74 174 774 75 80 76 77 97 99 177 197 199 777 797 799 977 78 98 178 79 83 86 186 87 89 92 95'.split(' ');
// как часто регион встречается на дорогах (по населению); остальные = 0.7
const RU_W = { '77': 10, '97': 3, '99': 3, '177': 3, '197': 2, '199': 2, '777': 2.5, '797': 1, '799': 1, '977': 0.3, '50': 6, '90': 3, '150': 2, '190': 2, '750': 1, '550': 0.3, '78': 4, '98': 1.5, '178': 1, '23': 3.5, '93': 1.5, '123': 1.5, '193': 0.5, '16': 2, '116': 0.5, '716': 0.3, '02': 1.5, '102': 0.5, '52': 1.5, '152': 0.4, '66': 1.5, '96': 0.7, '196': 0.3, '74': 1.5, '174': 0.7, '774': 0.2, '63': 1.5, '163': 0.7, '763': 0.2, '61': 1.5, '161': 0.7, '761': 0.2, '54': 1.5, '154': 0.5, '24': 1.2, '124': 0.4, '59': 1.2, '159': 0.4, '55': 1, '155': 0.3, '38': 1, '138': 0.3, '34': 1, '134': 0.3, '36': 1, '136': 0.3, '64': 1, '164': 0.3, '72': 1, '42': 1, '142': 0.3, '86': 0.8, '186': 0.3 };
// насколько регион поднимает цену (Москва и область — самые дорогие)
const RU_RM = { '77': 1.8, '97': 1.6, '99': 2.0, '177': 2.1, '197': 2.1, '199': 2.1, '777': 2.6, '797': 2.2, '799': 2.2, '977': 2.4, '78': 1.35, '98': 1.3, '178': 1.3, '50': 1.25, '90': 1.2, '150': 1.2, '190': 1.2, '750': 1.3, '550': 1.2, '23': 1.1, '93': 1.05, '123': 1.05, '193': 1.05, '16': 1.05, '116': 1.05, '716': 1.1 };
const RU_BIG = new Set(['02', '52', '54', '59', '61', '63', '66', '74', '24', '55', '38', '72', '34', '36', '64', '42']);

const UA_CODES = ['AA', 'KA', 'TT', 'AB', 'KB', 'AC', 'KC', 'AE', 'KE', 'AH', 'KH', 'AI', 'KI', 'AK', 'KK', 'AM', 'KM', 'AO', 'KO', 'AP', 'KP', 'AT', 'KT', 'AX', 'KX', 'BA', 'HA', 'BB', 'HB', 'BC', 'HC', 'BE', 'HE', 'BH', 'HH', 'BI', 'HI', 'BK', 'HK', 'BM', 'HM', 'BO', 'HO', 'BT', 'HT', 'BX', 'HX', 'CA', 'IA', 'CB', 'IB', 'CE', 'IE', 'CH', 'IH'];
const UA_W = { AA: 6, KA: 4, TT: 2, AI: 2, KI: 1.5, AX: 2, KX: 1.5, AE: 2, KE: 1.5, BH: 2, HH: 1.5, BC: 2, HC: 1.5, AP: 1.2, KP: 1 };
const UA_BIG = new Set(['AX', 'KX', 'AE', 'KE', 'BH', 'HH', 'BC', 'HC']);

const BY_W = { 7: 3, 5: 2, 3: 1.5, 1: 1, 2: 1, 4: 1, 6: 1 };
const KZ_CODES = Array.from({ length: 20 }, (_, i) => String(i + 1).padStart(2, '0'));
const KZ_W = { '01': 3, '02': 3, '17': 2 };

const pick = a => a[Math.floor(Math.random() * a.length)];
const wpick = (items, w) => {
  let t = 0;
  for (const x of items) t += w(x);
  let r = Math.random() * t;
  for (const x of items) { r -= w(x); if (r <= 0) return x; }
  return items[items.length - 1];
};
const dg = n => { let d; do d = Array.from({ length: n }, () => pick('0123456789')).join(''); while (/^0+$/.test(d)); return d; };
// «красивые» цифры — для целевого поиска дорогих номеров
const hotDig = n => {
  const A = '0123456789', a = Math.floor(Math.random() * 10), b = Math.floor(Math.random() * 10), r = Math.random();
  let d;
  if (r < 0.3) d = String(a).repeat(n);
  else if (r < 0.45) {
    const st = Math.floor(Math.random() * (10 - n + 1));
    d = A.slice(st, st + n);
    if (Math.random() < 0.5) d = [...d].reverse().join('');
  }
  else if (r < 0.65 && n === 3) d = Math.random() < 0.5 ? a + '00' : '00' + a;
  else if (r < 0.85) d = n === 3 ? '' + a + b + a : '' + a + b + b + a;
  else d = n === 3 ? '' + a + a + b : (Math.random() < 0.5 ? '' + a + a + b + b : '' + a + b + a + b);
  return /^0+$/.test(d) ? hotDig(n) : d;
};
const lt = (a, n, hot) => {
  if (hot && Math.random() < 0.3) return pick(a).repeat(n);
  return Array.from({ length: n }, () => pick(a)).join('');
};

const C = {
  ru: hot => {
    const d = hot ? hotDig(3) : dg(3);
    const l = lt(L.ru, 3, hot);
    return [l[0] + d + l.slice(1) + ' ' + wpick(RU_CODES, x => RU_W[x] || 0.7), d];
  },
  ua: hot => {
    const d = hot ? hotDig(4) : dg(4);
    return [wpick(UA_CODES, x => UA_W[x] || 1) + ' ' + d + ' ' + lt(L.ua, 2, hot), d];
  },
  by: hot => {
    const d = hot ? hotDig(4) : dg(4);
    return [d + ' ' + lt(L.by, 2, hot) + '-' + wpick([1, 2, 3, 4, 5, 6, 7], x => BY_W[x]), d];
  },
  kz: hot => {
    const d = hot ? hotDig(3) : dg(3);
    return [d + ' ' + lt(L.kz, 3, hot) + ' ' + wpick(KZ_CODES, x => KZ_W[x] || 1), d];
  }
};

// «слова» из букв номера (ценятся выше)
const WORDS_RU = { 'ХАМ': 2, 'ВОР': 1.8, 'МАМ': 1.6, 'КОТ': 1.6, 'ТУТ': 1.5, 'ТОР': 1.5, 'МАХ': 1.5, 'МОТ': 1.3, 'МЕХ': 1.3, 'КАК': 1.3, 'ТАК': 1.3, 'МАК': 1.3, 'КУМ': 1.3, 'РАК': 1.3, 'РОК': 1.3, 'СОР': 1.3, 'ВАС': 1.3, 'НАМ': 1.3, 'ВАМ': 1.3, 'ХОХ': 1.3, 'МЕР': 1.3, 'ОКО': 1.3, 'ТЕХ': 1.3, 'СЕТ': 1.3, 'КОМ': 1.3, 'ТОК': 1.3, 'НОС': 1.3, 'РОТ': 1.3, 'АРМ': 1.3, 'ТАМ': 1.3, 'КУТ': 1.3 };
const WORDS_KZ = { VIP: 3, BIG: 1.8, GOD: 1.8, CAR: 1.6, TOP: 1.6, WIN: 1.5, ACE: 1.5, BOY: 1.4, MAN: 1.4, KID: 1.4 };
function wordOf(c, p) {
  if (c === 'ru') { const m = String(p).split(' ')[0]; const w = m[0] + m.slice(4); return WORDS_RU[w] ? w : null; }
  if (c === 'kz') { const w = String(p).split(' ')[1]; return WORDS_KZ[w] ? w : null; }
  return null;
}

function priceOf(c, p, d) {
  const n = d.length, A = '0123456789';
  // 1) базовая цена цифр (для 3 цифр; для 4 цифр ниже — комбинаций больше)
  let base;
  const sameDig = new Set(d).size == 1;
  if (sameDig) base = { '7': 700000, '0': 300000, '8': 380000, '9': 380000, '1': 300000, '5': 260000, '3': 240000, '6': 260000, '2': 240000, '4': 220000 }[d[0]] || 240000;
  else if (A.includes(d) || [...A].reverse().join('').includes(d)) base = 110000;
  else if (n == 3 && d.slice(1) == '00') base = d[0] == '7' ? 320000 : d[0] == '1' ? 300000 : 170000;
  else if (n == 3 && d.slice(0, 2) == '00') base = 450000;
  else if (n == 3 && d[0] == d[2]) base = 38000;
  else if (n == 4 && d == [...d].reverse().join('')) base = 60000;
  else if (n == 4 && d.slice(0, 2) == d.slice(2)) base = 45000;
  else if (n == 4 && d[0] == d[1] && d[2] == d[3]) base = 40000;
  else if ([...d].some((x, i) => i && x == d[i - 1])) base = 11000;
  else base = 3500;
  if (!sameDig && base < 100000) {
    if (d.includes('7')) base *= 1.25;
    if (/^(77|88|99|00)/.test(d) || /(77|88|99)$/.test(d)) base *= 1.2;
  }
  if (n == 4) base *= 0.55;

  // 2) буквы (одинаковые — как ААА / ХХХ) и слова
  const lts = p.replace(/[^A-ZА-Я]/g, '');
  let lm = 1;
  const ls = new Set(lts).size;
  if (lts.length >= 3 && ls == 1) lm = 2.2;
  else if (lts.length == 2 && ls == 1) lm = 1.3;
  else if (lts.length >= 3 && ls == 2) lm = 1.15;
  const w = wordOf(c, p);
  if (w) lm *= c === 'ru' ? WORDS_RU[w] : WORDS_KZ[w];

  // 3) регион
  let rm = 1;
  if (c == 'ru') {
    const r = p.split(' ').pop();
    rm = RU_RM[r] ?? (RU_BIG.has(r) ? 1.0 : 0.8);
    if (['77', '99', '777', '97', '177', '197', '199', '797', '799', '977'].includes(r) && (sameDig || d.slice(1) == '00')) rm *= 1.2;
  } else if (c == 'ua') {
    const r = p.split(' ')[0];
    rm = (r === 'AA' || r === 'KA' || r === 'TT') ? 1.8 : (r === 'AI' || r === 'KI') ? 1.2 : UA_BIG.has(r) ? 1.1 : 0.9;
  } else if (c == 'by') {
    const r = p.slice(-1);
    rm = r == '7' ? 1.6 : r == '5' ? 1.1 : 0.9;
  } else if (c == 'kz') {
    const r = p.split(' ').pop();
    rm = (r == '01' || r == '02') ? 1.6 : r == '17' ? 1.3 : 0.9;
  }

  // 4) страна (в рублях)
  const cm = { ru: 1, kz: 0.7, by: 0.5, ua: 0.4 }[c] || 1;

  // 5) разброс ±20% (как разные объявления)
  const jit = 0.8 + Math.random() * 0.4;
  const raw = base * lm * rm * cm * jit;
  const step = raw > 200000 ? 10000 : raw > 50000 ? 5000 : raw > 10000 ? 1000 : 500;
  return Math.max(500, Math.round(raw / step) * step);
}

// редкость определяется ЦЕНОЙ номера — всегда совпадает с оценкой
const tierOf = v => v >= 1000000 ? 'legend' : v >= 250000 ? 'epic' : v >= 50000 ? 'rare' : v >= 10000 ? 'unc' : 'common';

function rate(d, c = 'ru', p = '') {
  const v = priceOf(c, p, d);
  return [tierOf(v), v];
}

// шансы выпадения при крутке (накопительно, в %)
const ROLL = { legend: 0.15, epic: 1.8, rare: 8.3, unc: 36.5 };
const rollK = () => {
  const r = Math.random() * 100;
  return r < ROLL.legend ? 'legend' : r < ROLL.epic ? 'epic' : r < ROLL.rare ? 'rare' : r < ROLL.unc ? 'unc' : 'common';
};

const ORDER = ['legend', 'epic', 'rare', 'unc', 'common'];
// подбираем номер нужной редкости; если в этой стране такой не бывает — на ступень ниже
const genK = (c, k) => {
  const st = ORDER.indexOf(k);
  for (let t = st; t < ORDER.length; t++) {
    const tier = ORDER[t], hotTier = t <= 2, tries = t === st ? 12000 : 2500;
    for (let i = 0; i < tries; i++) {
      const x = C[c](hotTier && Math.random() < 0.85);
      const [kk, v] = rate(x[1], c, x[0]);
      if (kk === tier) return { p: x[0], d: x[1], k: kk, v };
    }
  }
  const x = C[c](false), [kk, v] = rate(x[1], c, x[0]);
  return { p: x[0], d: x[1], k: kk, v };
};

const fmt = n => Math.round(n).toLocaleString('ru-RU') + ' ₽';
const wealth = s => (s.balance || 0) + (s.plates || []).reduce((a, p) => a + (p.v || 0), 0) + (s.cars || []).reduce((a, c) => a + ((CAR_BY[c.m] && CAR_BY[c.m].p) || 0), 0);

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
    return { balance: START, plates: [], nid: 1, mkt: [], spins: 0, sold: 0, ach: {}, cars: [], cid: 1 };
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
    cars: [],
    cid: 1,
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
    UNAME.set(req.uid, String(u.username || '').replace(/[^A-Za-z0-9_]/g, '').slice(0, 32));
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

// видео для легендарного выпадения: public/legend.mp4 или рядом с server.js
const findFile = n => {
  for (const d of [path.join(__dirname, 'public'), __dirname]) {
    const f = path.join(d, n);
    if (fs.existsSync(f)) return f;
  }
  return null;
};
app.get('/legend.mp4', (req, res) => {
  const f = findFile('legend.mp4');
  if (!f) return res.status(404).end();
  res.sendFile(f, { maxAge: '7d' });
});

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

app.post('/api/claim', auth, safe(async (req, res) => res.json({ amount: 0 })));

const okPay = (uid, payload, stars) => {
  const [u, pid] = String(payload).split(':');
  const p = PK.find(x => x.id === pid);
  return p && u === String(uid) && Number(stars) === p.stars ? p : null;
};

// ================= КОМАНДА /number (в личке с ботом и в чатах через Telegram Business) =================
const TIER_RU = { legend: '🟡 Легендарный', epic: '🟣 Эпический', rare: '🔵 Редкий', unc: '🟢 Необычный', common: '⚪ Обычный' };
const isNumberCmd = t => /^\/number(@\w+)?(\s|$)/i.test(t || '');

// та же крутка, что в игре: случайная редкость -> номер с реальной оценкой
const numberText = () => {
  const x = genK('ru', rollK());
  return '🚗 ' + x.p + '\n' + TIER_RU[x.k] + ' · оценка ' + fmt(x.v);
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
  const bm = u.business_message;
  if (bm) {
    if (isNumberCmd(bm.text)) {
      return tg('sendMessage', { business_connection_id: bm.business_connection_id, chat_id: bm.chat.id, text: numberText() });
    }
    return;
  }
  const msg = u.message;
  if (!msg) return;

  if (isNumberCmd(msg.text)) {
    return tg('sendMessage', { chat_id: msg.chat.id, text: numberText() });
  }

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

  // команда только для тебя: /give 5000000 — начислить себе деньги (нужен ADMIN_ID в переменных окружения)
  if (msg.text && /^\/give(@\w+)?(\s|$)/.test(msg.text) && ADMINS.includes(String(msg.from.id))) {
    const a = msg.text.trim().split(/\s+/);
    const uid = String(msg.from.id);
    const amt = Math.round(Number(a[1]));
    if (!Number.isFinite(amt) || !amt) {
      return tg('sendMessage', { chat_id: msg.chat.id, text: 'Формат: /give 5000000' });
    }
    const nb = await locked(async () => {
      const st = await get(uid);
      st.balance = Math.max(0, (st.balance || 0) + amt);
      await put(uid, st);
      return st.balance;
    });
    return tg('sendMessage', { chat_id: msg.chat.id, text: '✅ Твой баланс: ' + fmt(nb) });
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
        allowed_updates: ['message', 'pre_checkout_query', 'business_message']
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


// ================= СЕРВЕРНАЯ ИГРОВАЯ ЛОГИКА (клиенту не доверяем) =================
const BONUS = 50000, BOT = 0.6, LVL_BONUS = 25000;
const lvAt = sp => { let n = 1; while (5 * (n + 1) * n <= sp) n++; return n; };
const COUNTRIES = Object.keys(C);

// полное состояние для клиента
const viewPlate = p => ({ ...p, k: tierOf(p.v), w: wordOf(p.c, p.p) || undefined });
const pub = (s, extra = {}) => ({
  balance: s.balance, plates: s.plates.map(viewPlate), spins: s.spins || 0, sold: s.sold || 0,
  cars: (s.cars || []).map(c => ({ id: c.id, m: c.m, pl: (c.pl != null && s.plates.some(p => p.id === c.pl)) ? c.pl : null })),
  ach: s.ach || {}, ever: s.ever || {}, streak: s.streak || null, bonusAt: s.bonusAt || 0,
  ...extra
});

// достижения + уровень, возвращает сообщения
const settleAch = s => { const m = []; applyAchievements(s, m); return m; };

// единая точка: загрузили -> изменили -> сохранили, всё под замком
const mutate = (uid, name, fn) => locked(async () => {
  const s = await get(uid);
  if (name) s.name = name;
  if (UNAME.has(uid)) s.un = UNAME.get(uid);
  s.plates = Array.isArray(s.plates) ? s.plates : [];
  s.plates.forEach(x => { x.k = tierOf(x.v); });
  const out = await fn(s);
  await put(uid, s);
  return out;
});

const listedIds = async uid => {
  const r = await q('select id,k from market where seller=?', [uid]);
  return new Set(r.rows.map(x => String(x.k)));
};

// обычный клиент шлёт состояние при первом заходе: переносим прогресс один раз
const sanePlate = (x, nid) => {
  if (!x || !COUNTRIES.includes(x.c) || typeof x.p !== 'string' || x.p.length > 20) return null;
  const digits = x.p.replace(/\D/g, '');
  let d;
  if (x.c === 'ru') d = digits.slice(0, 3);
  else if (x.c === 'ua') d = digits.slice(-4);
  else if (x.c === 'by') d = digits.slice(0, 4);
  else d = digits.slice(0, 3);
  if (!d || d.length !== (x.c === 'ua' || x.c === 'by' ? 4 : 3)) return null;
  const [k, v] = rate(d, x.c, x.p);
  return { id: nid, c: x.c, p: x.p, k, v };
};

app.post('/api/state', auth, safe(async (req, res) => {
  const legacy = req.body && req.body.legacy;
  const out = await mutate(req.uid, req.name, async s => {
    const msgs = [];
    if (!s.imported) {
      s.imported = 1;
      if (legacy && typeof legacy === 'object' && process.env.NO_IMPORT !== '1') {
        const old = Array.isArray(legacy.plates) ? legacy.plates.slice(0, 300) : [];
        let tv = 0;
        old.forEach(x => {
          const pl = sanePlate(x, s.nid);
          if (!pl || tv + pl.v > 3000000 || s.plates.length >= 100) return;
          s.nid++; tv += pl.v; s.plates.push(pl);
        });
        const b = Number(legacy.balance);
        if (Number.isFinite(b) && b > 0) s.balance = Math.min(Math.max(s.balance, Math.round(b)), 1500000);
        s.spins = Math.max(0, Math.min(Number(legacy.spins) || 0, 500));
        s.sold = Math.min(Number(legacy.sold) || 0, 1000);
        if (legacy.ever && typeof legacy.ever === 'object') {
          s.ever = {};
          ['legend', 'epic', 'rare', 'unc', 'common'].forEach(k => { if (legacy.ever[k]) s.ever[k] = 1; });
        }
        if (legacy.ach && typeof legacy.ach === 'object') {
          s.ach = {};
          ACH.forEach(a => { if (legacy.ach[a[0]]) s.ach[a[0]] = 1; });
        }
        if (legacy.streak && /^\d{4}-\d\d-\d\d$/.test(legacy.streak.d || '')) s.streak = { d: legacy.streak.d, n: Math.min(Number(legacy.streak.n) || 1, 365) };
        s.bonusAt = Math.min(Number(legacy.bonusAt) || 0, Date.now());
        msgs.push('Прогресс перенесён на сервер');
      }
    }
    return { state: pub(s), msgs };
  });
  const lk = await q('select k, price from market where seller=?', [req.uid]);
  out.state.listed = lk.rows.map(r => ({ id: Number(r.k), price: Number(r.price) }));
  res.json(out);
}));

app.post('/api/spin', auth, safe(async (req, res) => {
  const c = req.body && req.body.c;
  if (!COUNTRIES.includes(c)) return res.status(400).json({ e: 'Неверная страна' });
  const out = await mutate(req.uid, req.name, async s => {
    if (s.balance < COST) return { err: 'Не хватает денег 💸 Продай номера' };
    s.balance -= COST;
    const before = s.spins || 0;
    s.spins = before + 1;
    const msgs = [];
    if (lvAt(s.spins) > lvAt(before)) { s.balance += LVL_BONUS; msgs.push('⭐ Новый уровень! +' + fmt(LVL_BONUS)); }
    s.pity = (s.pity || 0) + 1;
    let k = rollK();
    if (s.pity >= 25 && (k === 'common' || k === 'unc')) k = 'rare';
    if (k === 'rare' || k === 'epic' || k === 'legend') s.pity = 0;
    const g = genK(c, k);
    const kk = g.k;
    const plate = { id: s.nid++, c, p: g.p, k: g.k, v: g.v };
    s.plates.push(plate);
    s.ever = s.ever || {};
    s.ever[kk] = 1;
    settleAch(s).forEach(x => msgs.push(x));
    return { plate: viewPlate(plate), msgs, state: pub(s) };
  });
  if (out.err) return res.status(400).json({ e: out.err });
  res.json(out);
}));

app.post('/api/sell-bot', auth, safe(async (req, res) => {
  const { id, common, all } = req.body || {};
  const out = await mutate(req.uid, req.name, async s => {
    const lk = await listedIds(req.uid);
    let list;
    if (all) list = s.plates.filter(p => !lk.has(String(p.id)));
    else if (common) list = s.plates.filter(p => p.k === 'common' && !lk.has(String(p.id)));
    else list = s.plates.filter(p => p.id === Number(id) && !lk.has(String(p.id)));
    if (!list.length) return { err: all ? 'Нечего продавать' : common ? 'Обычных номеров нет' : 'Номер не найден или выставлен на рынок' };
    const ids = new Set(list.map(p => p.id));
    const sum = list.reduce((a, p) => a + Math.round(p.v * BOT), 0);
    s.plates = s.plates.filter(p => !ids.has(p.id));
    s.balance += sum;
    const msgs = settleAch(s);
    return { sold: list.length, sum, msgs, state: pub(s) };
  });
  if (out.err) return res.status(400).json({ e: out.err });
  res.json(out);
}));

app.post('/api/bonus', auth, safe(async (req, res) => {
  const out = await mutate(req.uid, req.name, async s => {
    const wait = 86400000 - (Date.now() - (s.bonusAt || 0));
    if (wait > 0) return { err: 'wait', wait };
    s.balance += BONUS;
    s.bonusAt = Date.now();
    return { amount: BONUS, state: pub(s) };
  });
  if (out.err) return res.status(400).json({ e: out.err, wait: out.wait });
  res.json(out);
}));

app.post('/api/streak', auth, safe(async (req, res) => {
  const out = await mutate(req.uid, req.name, async s => {
    const day = new Date().toISOString().slice(0, 10);
    const yest = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
    const cur = s.streak || { n: 0 };
    if (cur.d === day) return { err: 'Уже получено сегодня' };
    const n = cur.d === yest ? cur.n + 1 : 1;
    const r = 1000 * Math.min(n, 7);
    s.streak = { d: day, n };
    s.balance += r;
    const msgs = settleAch(s);
    return { n, amount: r, msgs, state: pub(s) };
  });
  if (out.err) return res.status(400).json({ e: out.err });
  res.json(out);
}));

// ----- автосалон и гараж -----
app.post('/api/car-buy', auth, safe(async (req, res) => {
  const m = CAR_BY[String(req.body && req.body.m)];
  if (!m) return res.status(400).json({ e: 'Нет такой машины' });
  const out = await mutate(req.uid, req.name, async s => {
    s.cars = Array.isArray(s.cars) ? s.cars : [];
    if (s.cars.length >= CAR_MAX) return { err: 'Гараж полон (' + CAR_MAX + ' машин)' };
    if (s.balance < m.p) return { err: 'Не хватает денег 💸' };
    s.balance -= m.p;
    s.cid = s.cid || 1;
    s.cars.push({ id: s.cid++, m: m.id, pl: null });
    return { name: m.n, state: pub(s) };
  });
  if (out.err) return res.status(400).json({ e: out.err });
  res.json(out);
}));

app.post('/api/car-sell', auth, safe(async (req, res) => {
  const id = Number(req.body && req.body.id);
  const out = await mutate(req.uid, req.name, async s => {
    s.cars = Array.isArray(s.cars) ? s.cars : [];
    const i = s.cars.findIndex(c => c.id === id);
    if (i < 0) return { err: 'Машина не найдена' };
    const m = CAR_BY[s.cars[i].m];
    const sum = Math.round((m ? m.p : 0) * CAR_SELL);
    s.cars.splice(i, 1);
    s.balance += sum;
    return { sum, state: pub(s) };
  });
  if (out.err) return res.status(400).json({ e: out.err });
  res.json(out);
}));

// поставить номер на машину (plate = id номера со склада) или снять (plate = null)
app.post('/api/car-plate', auth, safe(async (req, res) => {
  const id = Number(req.body && req.body.id);
  const pid = req.body && req.body.plate != null ? Number(req.body.plate) : null;
  const out = await mutate(req.uid, req.name, async s => {
    s.cars = Array.isArray(s.cars) ? s.cars : [];
    const car = s.cars.find(c => c.id === id);
    if (!car) return { err: 'Машина не найдена' };
    if (pid === null) { car.pl = null; return { state: pub(s) }; }
    if (!s.plates.some(p => p.id === pid)) return { err: 'Номер не найден' };
    s.cars.forEach(c => { if (c.pl === pid) c.pl = null; });
    car.pl = pid;
    return { state: pub(s) };
  });
  if (out.err) return res.status(400).json({ e: out.err });
  res.json(out);
}));

// ----- рынок игроков (в базе, атомарно) -----
app.get('/api/market', safe(async (req, res) => {
  const r = await q('select id, seller, sname, c, p, k as pid, v, price from market order by price asc limit 100');
  const list = rows(r).map(m => ({ id: m.id, seller: m.seller, sname: m.sname, c: m.c, p: m.p, pid: m.pid, v: m.v, price: m.price }));
  // редкость считаем заново по номеру, не храним
  res.json({ list: list.map(m => ({ ...m, k: tierOf(m.v), w: wordOf(m.c, m.p) || undefined })) });
}));

app.post('/api/list', auth, safe(async (req, res) => {
  const id = Number(req.body && req.body.id);
  const price = Math.round(Number(req.body && req.body.price));
  if (!(price > 0 && price <= 10000000)) return res.status(400).json({ e: 'Цена от 1 до 10 000 000' });
  const out = await mutate(req.uid, req.name, async s => {
    const pl = s.plates.find(p => p.id === id);
    if (!pl) return { err: 'Номер не найден' };
    const ex = await q('select 1 from market where seller=? and k=?', [req.uid, String(id)]);
    if (ex.rows.length) return { err: 'Уже на рынке' };
    await q('insert into market(seller,sname,c,p,k,v,price) values(?,?,?,?,?,?,?)', [req.uid, s.name || 'Игрок', pl.c, pl.p, String(id), pl.v, price]);
    return { ok: 1, state: pub(s) };
  });
  if (out.err) return res.status(400).json({ e: out.err });
  res.json(out);
}));

app.post('/api/unlist', auth, safe(async (req, res) => {
  const id = String(Number(req.body && req.body.id));
  await locked(async () => { await q('delete from market where seller=? and k=?', [req.uid, id]); });
  res.json({ ok: 1 });
}));

app.post('/api/buy', auth, safe(async (req, res) => {
  const mid = Number(req.body && req.body.id);
  const out = await locked(async () => {
    const r = await q('select * from market where id=?', [mid]);
    if (!r.rows.length) return { err: 'Уже продан' };
    const m = { ...r.rows[0] };
    if (m.seller === req.uid) return { err: 'Это твой номер' };
    const buyer = await get(req.uid);
    if (buyer.balance < m.price) return { err: 'Не хватает денег 💸' };
    const seller = await get(m.seller);
    const idx = (seller.plates || []).findIndex(p => String(p.id) === String(m.k));
    if (idx < 0) { await q('delete from market where id=?', [mid]); return { err: 'Номер больше недоступен' }; }
    const pl = seller.plates.splice(idx, 1)[0];
    seller.balance += m.price;
    seller.sold = (seller.sold || 0) + 1;
    settleAch(seller);
    buyer.name = req.name;
    buyer.balance -= m.price;
    buyer.plates = buyer.plates || [];
    buyer.plates.push({ id: buyer.nid++, c: pl.c, p: pl.p, k: pl.k, v: pl.v });
    const msgs = settleAch(buyer);
    await db.batch([
      { sql: UPS, args: [m.seller, JSON.stringify(seller)] },
      { sql: UPS, args: [req.uid, JSON.stringify(buyer)] },
      { sql: 'delete from market where id=?', args: [mid] }
    ], 'write');
    return { p: pl.p, msgs, state: pub(buyer) };
  });
  if (out.err) return res.status(400).json({ e: out.err });
  res.json(out);
}));

// старый клиентский /api/me больше не принимает баланс
app.post('/api/me', auth, safe(async (req, res) => res.json({ ok: true })));

app.get('/api/top', safe(async (req, res) => {
  const all = rows(await q('select id, s from users'));
  const top = all.map(row => {
    try {
      const s = JSON.parse(row.s);
      return { id: row.id, name: s.name || 'Игрок', un: s.un || '', wealth: wealth(s) };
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
