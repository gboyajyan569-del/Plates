// BOT_TOKEN=... WEBAPP_URL=https://твой-https-домен TURSO_URL=libsql://... TURSO_TOKEN=... node server.js   (Node 18+)
// База данных — Turso (SQLite в облаке), поэтому данные не пропадают при перезапуске/засыпании Render.
const express = require('express');
const crypto = require('crypto');
const { createClient } = require('@libsql/client');

const T = process.env.BOT_TOKEN;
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

  
