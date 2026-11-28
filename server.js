/* Сервер для игры «Рулетка автономеров»: чат, топ богачей, покупка валюты за Telegram Stars.
   Без зависимостей, нужен Node.js 18+.
   Переменные окружения:
     BOT_TOKEN   — токен бота от @BotFather (обязательно)
     PUBLIC_URL  — https-адрес этого сервера (чтобы /start в боте показывал кнопку «Играть»)
     PORT        — порт (по умолчанию 3000)
     DATA_FILE   — файл для данных (по умолчанию ./data.json)                                  */
const http = require("http"), fs = require("fs"), path = require("path"), crypto = require("crypto");

const BOT_TOKEN = process.env.BOT_TOKEN || "";
const PUBLIC_URL = process.env.PUBLIC_URL || "";
const PORT = +process.env.PORT || 3000;
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, "data.json");
const TG_API = "https://api.telegram.org/bot" + BOT_TOKEN;

/* [звёзд, рублей в игре] — как в index.html (PACKS) */
const PACKS = [[10, 50000], [25, 125000], [50, 250000], [100, 500000]];

/* ===== хранилище (в памяти + файл) ===== */
let state = { msgs: [], nid: 1, players: {}, pending: {}, paid: {} };
try { state = Object.assign(state, JSON.parse(fs.readFileSync(DATA_FILE, "utf8"))); } catch (e) {}
let saveT = null;
function save() {
  clearTimeout(saveT);
  saveT = setTimeout(() => {
    try { fs.writeFileSync(DATA_FILE + ".tmp", JSON.stringify(state)); fs.renameSync(DATA_FILE + ".tmp", DATA_FILE); } catch (e) { console.error("save:", e.message); }
  }, 500);
}

/* ===== проверка пользователя Telegram (initData) ===== */
function auth(req) {
  const raw = req.headers["x-init"];
  if (!raw || !BOT_TOKEN) return null;
  try {
    const p = new URLSearchParams(raw), hash = p.get("hash");
    if (!hash) return null;
    p.delete("hash");
    const dcs = [...p.entries()].map(([k, v]) => k + "=" + v).sort().join("\n");
    const secret = crypto.createHmac("sha256", "WebAppData").update(BOT_TOKEN).digest();
    const h = crypto.createHmac("sha256", secret).update(dcs).digest("hex");
    const a = Buffer.from(h), b = Buffer.from(hash);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    if (Date.now() / 1000 - (+p.get("auth_date") || 0) > 7 * 86400) return null;
    const u = JSON.parse(p.get("user") || "null");
    if (!u || !u.id) return null;
    const name = [u.first_name, u.last_name].filter(Boolean).join(" ").slice(0, 30) || u.username || "Игрок";
    return { id: String(u.id), name };
  } catch (e) { return null; }
}

/* ===== простые ограничения частоты ===== */
const last = {};
const tooFast = (key, ms) => { const n = Date.now(); if (last[key] && n - last[key] < ms) return true; last[key] = n; return false; };

/* ===== запросы к Bot API ===== */
async function tg(method, body) {
  const r = await fetch(TG_API + "/" + method, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
  const j = await r.json();
  if (!j.ok) throw new Error(method + ": " + j.description);
  return j.result;
}

/* ===== обработка событий бота (оплата Stars, /start) ===== */
async function handleUpdate(u) {
  if (u.pre_checkout_query) {
    const q = u.pre_checkout_query;
    let ok = false;
    try { const [uid, i] = q.invoice_payload.split(":"); const pk = PACKS[+i]; ok = !!pk && q.currency === "XTR" && q.total_amount === pk[0] && String(q.from.id) === uid; } catch (e) {}
    await tg("answerPreCheckoutQuery", ok ? { pre_checkout_query_id: q.id, ok: true } : { pre_checkout_query_id: q.id, ok: false, error_message: "Неверный платёж" });
  }
  const m = u.message;
  if (m && m.successful_payment) {
    const sp = m.successful_payment, id = sp.telegram_payment_charge_id;
    if (!state.paid[id]) {
      const [uid, i] = (sp.invoice_payload || "").split(":"), pk = PACKS[+i];
      if (pk && sp.currency === "XTR" && sp.total_amount === pk[0] && String(m.from.id) === uid) {
        state.paid[id] = 1;
        state.pending[uid] = (state.pending[uid] || 0) + pk[1];
        save();
      }
    }
  } else if (m && m.text && /^\/start/.test(m.text) && PUBLIC_URL) {
    await tg("sendMessage", { chat_id: m.chat.id, text: "Крути номера, собирай коллекцию 🎰", reply_markup: { inline_keyboard: [[{ text: "🎰 Играть", web_app: { url: PUBLIC_URL } }]] } });
  }
}
async function poll() {
  let offset = 0;
  try { await tg("deleteWebhook", {}); } catch (e) { console.error(e.message); }
  for (;;) {
    try {
      const ups = await tg("getUpdates", { offset, timeout: 30, allowed_updates: ["message", "pre_checkout_query"] });
      for (const u of ups) { offset = u.update_id + 1; try { await handleUpdate(u); } catch (e) { console.error("update:", e.message); } }
    } catch (e) { console.error("poll:", e.message); await new Promise(r => setTimeout(r, 3000)); }
  }
}

/* ===== HTTP ===== */
const readBody = req => new Promise(res => {
  let b = ""; req.on("data", c => { b += c; if (b.length > 10000) req.destroy(); });
  req.on("end", () => { try { res(JSON.parse(b || "{}")); } catch (e) { res({}); } });
});
const send = (res, code, obj) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(obj)); };

async function route(req, res, url) {
  const me = auth(req);
  if (!me) return send(res, 401, { error: "auth" });
  const p = url.pathname;

  if (p === "/api/ping") return send(res, 200, { ok: true });

  if (p === "/api/chat" && req.method === "GET") {
    const after = +url.searchParams.get("after") || 0;
    const list = state.msgs.filter(m => m.id > after);
    return send(res, 200, { msgs: after ? list : list.slice(-50) });
  }
  if (p === "/api/chat" && req.method === "POST") {
    const b = await readBody(req), t = String(b.text || "").replace(/\s+/g, " ").trim().slice(0, 200);
    if (!t) return send(res, 400, { error: "empty" });
    if (tooFast("c" + me.id, 1500)) return send(res, 429, { error: "slow" });
    state.msgs.push({ id: state.nid++, u: me.id, n: me.name, t });
    if (state.msgs.length > 200) state.msgs = state.msgs.slice(-200);
    save();
    return send(res, 200, { ok: true });
  }

  if (p === "/api/me" && req.method === "POST") {
    const b = await readBody(req), w = Math.max(0, Math.min(1e15, +b.wealth || 0)), s = Math.max(0, Math.min(1e9, Math.floor(+b.spins || 0)));
    state.players[me.id] = { name: me.name, wealth: Math.round(w), spins: s };
    save();
    return send(res, 200, { ok: true });
  }
  if (p === "/api/top") {
    const top = Object.entries(state.players).map(([id, v]) => ({ id, name: v.name, wealth: v.wealth }))
      .sort((a, b) => b.wealth - a.wealth).slice(0, 20);
    return send(res, 200, { top });
  }

  if (p === "/api/invoice" && req.method === "POST") {
    const b = await readBody(req), pk = PACKS[+b.pack];
    if (!pk) return send(res, 400, { error: "pack" });
    if (tooFast("i" + me.id, 2000)) return send(res, 429, { error: "slow" });
    try {
      const link = await tg("createInvoiceLink", {
        title: "Игровая валюта", description: pk[0] + " ⭐ → " + pk[1].toLocaleString("ru-RU") + " ₽ в игре",
        payload: me.id + ":" + b.pack + ":" + Date.now(), provider_token: "", currency: "XTR", prices: [{ label: "Валюта", amount: pk[0] }]
      });
      return send(res, 200, { link });
    } catch (e) { console.error("invoice:", e.message); return send(res, 500, { error: "invoice" }); }
  }
  if (p === "/api/claim" && req.method === "POST") {
    const amount = state.pending[me.id] || 0;
    if (amount) { delete state.pending[me.id]; save(); }
    return send(res, 200, { amount });
  }
  send(res, 404, { error: "nf" });
}

const server = http.createServer((req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Init");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
  const url = new URL(req.url, "http://x");
  if (url.pathname.startsWith("/api/")) return route(req, res, url).catch(e => { console.error(e); send(res, 500, { error: "server" }); });
  if (url.pathname === "/" || url.pathname === "/index.html") {
    try { res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" }); return res.end(fs.readFileSync(path.join(__dirname, "index.html"))); }
    catch (e) { res.writeHead(404); return res.end("index.html не найден рядом с server.js"); }
  }
  res.writeHead(404); res.end("Not found");
});

if (require.main === module) {
  if (!BOT_TOKEN) { console.error("Нет BOT_TOKEN"); process.exit(1); }
  server.listen(PORT, () => console.log("Сервер запущен на порту " + PORT));
  poll();
} else {
  module.exports = { server, handleUpdate, state, PACKS };
}
