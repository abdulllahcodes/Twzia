// /api/activity — سجل العمليات
const { handler, send, httpError } = require("../lib/db");

module.exports = handler(async ({ req, res, db, body }) => {
  if (req.method === "GET") {
    const { rows } = await db.query("select id, recipient, action, details, created_at from activity order by id desc limit 300");
    return send(res, 200, rows.map((r) => ({ ...r, id: Number(r.id) })));
  }
  if (req.method === "POST") {
    const b = await body();
    const t = (v) => String(v ?? "").trim().slice(0, 500);
    if (!t(b.recipient) || !t(b.action)) throw httpError(400, "بيانات ناقصة");
    await db.query("insert into activity (recipient, action, details) values ($1,$2,$3)", [t(b.recipient), t(b.action), t(b.details)]);
    return send(res, 201, { ok: true });
  }
  throw httpError(405, "طريقة غير مدعومة");
});
