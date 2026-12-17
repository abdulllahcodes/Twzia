// /api/recipients — قائمة الجهات: عرض، إضافة، تعديل، حذف
const { handler, clean, send, httpError, isAdmin } = require("../lib/db");

const COLS = "id, category, name, type, quantity, quantity_small, delivered_qty, delivered_small, status, location, map_url, receiver, to_char(delivered_at, 'YYYY-MM-DD') as delivered_at, notes, created_at, updated_at";

module.exports = handler(async ({ req, res, db, query, body }) => {
  const id = query.id ? parseInt(query.id, 10) : null;

  if (req.method === "GET") {
    const { rows } = await db.query(`select ${COLS} from recipients order by id`);
    return send(res, 200, rows.map(fix));
  }

  if (req.method === "POST") {
    const r = clean(await body());
    if (!r.name || !r.category) throw httpError(400, "الاسم والفئة مطلوبان");
    const { rows } = await db.query(
      `insert into recipients (category, name, type, quantity, delivered_qty, status, location, map_url, receiver, delivered_at, notes, quantity_small, delivered_small)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) returning ${COLS}`,
      [r.category, r.name, r.type || "", r.quantity || 0, r.delivered_qty || 0, r.status || "بانتظار التسليم",
       r.location || "", r.map_url || "", r.receiver || "", r.delivered_at || null, r.notes || "", r.quantity_small || 0, r.delivered_small || 0]
    );
    return send(res, 201, fix(rows[0]));
  }

  if (req.method === "PATCH") {
    if (!id) throw httpError(400, "المعرّف مطلوب");
    const r = clean(await body());
    if (("quantity" in r || "quantity_small" in r) && !isAdmin(req)) {
      // الكميات يحددها المسؤول فقط — نتجاهلها إن لم تتغير
      const { rows: cur } = await db.query("select quantity, quantity_small from recipients where id = $1", [id]);
      for (const f of ["quantity", "quantity_small"]) {
        if (!(f in r)) continue;
        if (cur.length && Number(cur[0][f]) !== r[f]) throw httpError(403, "تعديل الكمية متاح للمسؤول فقط");
        delete r[f];
      }
    }
    const keys = Object.keys(r);
    if (!keys.length) throw httpError(400, "لا توجد تغييرات");
    const sets = keys.map((k, i) => `${k} = $${i + 2}`).join(", ");
    const { rows } = await db.query(
      `update recipients set ${sets}, updated_at = now() where id = $1 returning ${COLS}`,
      [id, ...keys.map((k) => r[k])]
    );
    if (!rows.length) throw httpError(404, "الجهة غير موجودة");
    return send(res, 200, fix(rows[0]));
  }

  if (req.method === "DELETE") {
    if (!id) throw httpError(400, "المعرّف مطلوب");
    if (!isAdmin(req)) throw httpError(403, "الحذف متاح للمسؤول فقط");
    await db.query("delete from recipients where id = $1", [id]);
    return send(res, 200, { ok: true });
  }

  throw httpError(405, "طريقة غير مدعومة");
});

// pg يُرجع bigint كنص — نحوله لرقم
function fix(r) { return { ...r, id: Number(r.id) }; }
