// /api/admin — التحقق من رمز المسؤول
const { send, isAdmin } = require("../lib/db");

module.exports = async (req, res) => {
  if (!process.env.ADMIN_PIN) return send(res, 503, { error: "no-pin", message: "لم يُضبط رمز المسؤول ADMIN_PIN في Vercel بعد" });
  if (!isAdmin(req)) return send(res, 401, { error: "bad-pin", message: "الرمز غير صحيح" });
  return send(res, 200, { ok: true });
};
