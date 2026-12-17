// يُشغَّل تلقائياً في Vercel أثناء النشر:
// ينسخ ملفات الموقع إلى dist ويعبّئ config.js من متغيرات Supabase التي يضيفها Vercel.
const fs = require("fs");
const path = require("path");

const OUT = path.join(__dirname, "dist");
const FILES = ["index.html", "styles.css", "app.js", "config.js", "seed.js"];

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT);
for (const f of FILES) fs.copyFileSync(path.join(__dirname, f), path.join(OUT, f));

const env = process.env;
const url = env.NEXT_PUBLIC_SUPABASE_URL || env.SUPABASE_URL || "";
// المفتاح العام فقط (anon / publishable) — لا يُستخدم مفتاح service_role أبداً
const key =
  env.NEXT_PUBLIC_SUPABASE_ANON_KEY || env.SUPABASE_ANON_KEY ||
  env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_PUBLISHABLE_KEY || "";

if (url && key) {
  global.window = {};
  require("./config.js");
  const cfg = { ...global.window.APP_CONFIG, SUPABASE_URL: url, SUPABASE_ANON_KEY: key };
  fs.writeFileSync(path.join(OUT, "config.js"), "window.APP_CONFIG = " + JSON.stringify(cfg, null, 2) + ";\n");
  console.log("✓ تم ربط الموقع بقاعدة بيانات Supabase:", url);
} else {
  console.log("⚠ لم توجد متغيرات Supabase — سيُستخدم config.js كما هو");
}
