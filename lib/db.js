// الاتصال بقاعدة بيانات Postgres في Vercel (Neon)
// يُنشئ الجداول ويضيف البيانات الأولية تلقائياً عند أول تشغيل.
const { Pool } = require("pg");
const crypto = require("crypto");
const SEED = require("./seed.json");

const STATUSES = ["بانتظار التسليم", "تم التسليم جزئيًا", "تم التسليم", "مؤجل"];
const CATEGORIES = ["الجهات الحكومية", "الشركات الكبرى", "المستشفيات"];
const FIELDS = ["category", "name", "type", "quantity", "quantity_small", "delivered_qty", "delivered_small", "status", "location", "map_url", "receiver", "delivered_at", "notes"];

// يقبل الأسماء الافتراضية، أو أسماء بادئة مخصصة من Vercel (مثل STORAGE_DATABASE_URL)
function findConnection(env) {
  const isPg = (v) => /^postgres(ql)?:\/\//.test(v || "");
  for (const k of ["DATABASE_URL", "POSTGRES_URL"]) if (isPg(env[k])) return env[k];
  const keys = Object.keys(env).sort();
  for (const suffix of ["_DATABASE_URL", "_POSTGRES_URL"]) {
    const k = keys.find((k) => k.endsWith(suffix) && !/UNPOOLED|NON_POOLING/.test(k) && isPg(env[k]));
    if (k) return env[k];
  }
  return "";
}
const CONN = findConnection(process.env);
let pool, ready;

function getPool() {
  if (!CONN) return null;
  if (!pool) {
    const local = /localhost|127\.0\.0\.1|host=\//.test(CONN);
    pool = new Pool({ connectionString: CONN, ssl: local ? false : { rejectUnauthorized: false }, max: 3 });
  }
  return pool;
}

async function init() {
  const p = getPool();
  if (!p) return null;
  if (!ready) {
    ready = (async () => {
      await p.query(`
        create table if not exists recipients (
          id            bigint generated always as identity primary key,
          category      text not null,
          name          text not null,
          type          text default '',
          quantity      integer not null default 0,
          delivered_qty integer not null default 0,
          status        text not null default 'بانتظار التسليم',
          location      text default '',
          receiver      text default '',
          delivered_at  date,
          notes         text default '',
          created_at    timestamptz not null default now(),
          updated_at    timestamptz not null default now()
        );
        create table if not exists activity (
          id         bigint generated always as identity primary key,
          recipient  text not null,
          action     text not null,
          details    text default '',
          created_at timestamptz not null default now()
        );`);
      await p.query(`
        alter table recipients add column if not exists map_url text default '';
        alter table recipients add column if not exists quantity_small integer not null default 0;
        alter table recipients add column if not exists delivered_small integer not null default 0;
        create table if not exists meta (key text primary key, value text);`);
      await seedIfNeeded(p);
    })().catch((e) => { ready = null; throw e; });
  }
  await ready;
  return p;
}

// اعتماد قائمة الجهات: عند تغيّر SEED_VERSION تُستبدل الجهات بالقائمة الجديدة مرة واحدة فقط
const SEED_VERSION = "dalil-asir-2026-12-17";
const QTY_VERSION = "equal-200-800";
async function seedIfNeeded(p) {
  const c = await p.connect();
  try {
    await c.query("begin");
    await c.query("select pg_advisory_xact_lock(2027)");
    const { rows } = await c.query("select value from meta where key = 'seed_version'");
    if (rows[0]?.value !== SEED_VERSION) {
      await c.query("delete from recipients");
      await c.query(
        `insert into recipients (category, name, type, quantity, quantity_small, status, location, map_url, notes)
         select category, name, type, quantity, quantity_small, status, location, map_url, notes
         from json_to_recordset($1::json) as x(category text, name text, type text, quantity int, quantity_small int, status text, location text, map_url text, notes text)`,
        [JSON.stringify(SEED)]
      );
      await c.query("insert into activity (recipient, action, details) values ($1, $2, $3)",
        ["دليل جهات منطقة عسير", "اعتماد قائمة جديدة", `${SEED.length} جهة`]);
      await c.query("insert into meta (key, value) values ('seed_version', $1) on conflict (key) do update set value = excluded.value", [SEED_VERSION]);
      await c.query("insert into meta (key, value) values ('qty_version', $1) on conflict (key) do update set value = excluded.value", [QTY_VERSION]);
    }
    // توزيع الكميات (كبير/صغير) على الجهات الموجودة مرة واحدة، دون المساس بما سُلِّم
    const { rows: qv } = await c.query("select value from meta where key = 'qty_version'");
    if (qv[0]?.value !== QTY_VERSION) {
      await c.query(
        `update recipients r set quantity = x.quantity, quantity_small = x.quantity_small, updated_at = now()
         from json_to_recordset($1::json) as x(name text, quantity int, quantity_small int) where r.name = x.name`,
        [JSON.stringify(SEED.map(({ name, quantity, quantity_small }) => ({ name, quantity, quantity_small })))]
      );
      await c.query("insert into activity (recipient, action, details) values ($1, $2, $3)",
        ["كل الجهات", "توزيع الكميات", "200 تقويم كبير و800 صغير بالتساوي"]);
      await c.query("insert into meta (key, value) values ('qty_version', $1) on conflict (key) do update set value = excluded.value", [QTY_VERSION]);
    }
    await c.query("commit");
  } catch (e) { await c.query("rollback"); throw e; } finally { c.release(); }
}

// تنظيف البيانات القادمة من المتصفح
function clean(body) {
  const r = {};
  for (const f of FIELDS) if (f in body) r[f] = body[f];
  if ("quantity" in r) r.quantity = Math.max(0, parseInt(r.quantity, 10) || 0);
  for (const f of ["delivered_qty", "quantity_small", "delivered_small"])
    if (f in r) r[f] = Math.max(0, parseInt(r[f], 10) || 0);
  if ("delivered_at" in r) r.delivered_at = /^\d{4}-\d{2}-\d{2}/.test(r.delivered_at || "") ? String(r.delivered_at).slice(0, 10) : null;
  for (const f of ["category", "name", "type", "status", "location", "receiver", "notes"])
    if (f in r) r[f] = String(r[f] ?? "").trim().slice(0, 500);
  if ("status" in r && !STATUSES.includes(r.status)) throw httpError(400, "حالة غير صحيحة");
  if ("category" in r && !CATEGORIES.includes(r.category)) throw httpError(400, "فئة غير صحيحة");
  if ("name" in r && !r.name) throw httpError(400, "الاسم مطلوب");
  if ("map_url" in r) {
    r.map_url = String(r.map_url ?? "").trim().slice(0, 1000);
    if (r.map_url && !/^https:\/\//i.test(r.map_url)) throw httpError(400, "رابط الخريطة يجب أن يبدأ بـ https://");
  }
  return r;
}

// صلاحية المسؤول: رمز سري في متغير البيئة ADMIN_PIN على Vercel
function isAdmin(req) {
  const pin = process.env.ADMIN_PIN || "";
  const got = String(req.headers["x-admin-pin"] || "");
  if (!pin || !got) return false;
  const a = crypto.createHash("sha256").update(pin).digest();
  const b = crypto.createHash("sha256").update(got).digest();
  return crypto.timingSafeEqual(a, b);
}

function httpError(status, message) { const e = new Error(message); e.status = status; return e; }

// أدوات HTTP مشتركة
async function readBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") return JSON.parse(req.body || "{}");
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const s = Buffer.concat(chunks).toString("utf8");
  return s ? JSON.parse(s) : {};
}

function send(res, status, data) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(data));
}

function handler(fn) {
  return async (req, res) => {
    try {
      const p = await init();
      if (!p) return send(res, 503, { error: "no-database", message: "لم يتم ربط قاعدة البيانات بعد" });
      const url = new URL(req.url, "http://x");
      await fn({ req, res, db: p, query: Object.fromEntries(url.searchParams), body: () => readBody(req) });
    } catch (e) {
      if (!e.status) console.error(e);
      send(res, e.status || 500, { error: "server", message: e.status ? e.message : "خطأ في الخادم" });
    }
  };
}

module.exports = { init, clean, send, handler, httpError, isAdmin, FIELDS };
