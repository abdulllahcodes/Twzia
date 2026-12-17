// يُشغَّل تلقائياً في Vercel أثناء النشر: ينسخ ملفات الواجهة إلى مجلد dist.
// (ملفات الخادم في مجلد api تنشرها Vercel تلقائياً كـ Functions)
const fs = require("fs");
const path = require("path");

const OUT = path.join(__dirname, "dist");
const FILES = ["index.html", "styles.css", "app.js", "config.js", "seed.js"];

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT);
for (const f of FILES) fs.copyFileSync(path.join(__dirname, f), path.join(OUT, f));
console.log("✓ تم تجهيز ملفات الموقع في dist");
console.log(Object.keys(process.env).some((k) => /(DATABASE|POSTGRES)_URL$/.test(k))
  ? "✓ قاعدة البيانات مربوطة"
  : "⚠ لا توجد قاعدة بيانات مربوطة — سيعمل الموقع في الوضع التجريبي");
