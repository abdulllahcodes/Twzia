// الاتصال بقاعدة بيانات Postgres في Vercel (Neon)
// يُنشئ الجداول ويضيف البيانات الأولية تلقائياً عند أول تشغيل.
const { Pool } = require("pg");
const crypto = require("crypto");
const SEED = require("./seed.json");

const STATUSES = ["بانتظار التسليم", "تم التسليم جزئيًا", "تم التسليم", "مؤجل"];
const CATEGORIES = ["حكومي", "خاص", "أفراد"];
const FIELDS = ["category", "name", "type", "quantity", "delivered_qty", "status", "location", "receiver", "delivered_at", "notes"];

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
      await p.query(
        `insert into recipients (category, name, type, quantity, status, location)
         select category, name, type, quantity, status, location
         from json_to_recordset($1::json) as x(category text, name text, type text, quantity int, status text, location text)
         where not exists (select 1 from recipients)`,
        [JSON.stringify(SEED)]
      );
      // تنظيف المواقع: حذف «(للتأكيد)» و«ابحث في الخريطة» (يصبح الموقع فارغاً ليضيفه الموظف)
      await p.query(String.raw`
        update recipients set location = btrim(regexp_replace(regexp_replace(location,
          '\s*\(للتأكيد\)', '', 'g'), '\s*[–-]?\s*ابحث في الخريطة\s*', '', 'g'))
        where location ~ '(للتأكيد|ابحث في الخريطة)'`);
    })().catch((e) => { ready = null; throw e; });
  }
  await ready;
  return p;
}

// تنظيف البيانات القادمة من المتصفح
function clean(body) {
  const r = {};
  for (const f of FIELDS) if (f in body) r[f] = body[f];
  if ("quantity" in r) r.quantity = Math.max(0, parseInt(r.quantity, 10) || 0);
  if ("delivered_qty" in r) r.delivered_qty = Math.max(0, parseInt(r.delivered_qty, 10) || 0);
  if ("delivered_at" in r) r.delivered_at = /^\d{4}-\d{2}-\d{2}/.test(r.delivered_at || "") ? String(r.delivered_at).slice(0, 10) : null;
  for (const f of ["category", "name", "type", "status", "location", "receiver", "notes"])
    if (f in r) r[f] = String(r[f] ?? "").trim().slice(0, 500);
  if ("status" in r && !STATUSES.includes(r.status)) throw httpError(400, "حالة غير صحيحة");
  if ("category" in r && !CATEGORIES.includes(r.category)) throw httpError(400, "فئة غير صحيحة");
  if ("name" in r && !r.name) throw httpError(400, "الاسم مطلوب");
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
