/* =========================================================
   دفتر توزيع تقويم 2027 — منطق التطبيق
   ========================================================= */
(() => {
  "use strict";

  const CFG = window.APP_CONFIG || {};
  const STATUSES = ["بانتظار التسليم", "تم التسليم جزئيًا", "تم التسليم", "مؤجل"];
  const STATUS_COLORS = {
    "بانتظار التسليم": "var(--s-wait)",
    "تم التسليم جزئيًا": "var(--s-part)",
    "تم التسليم": "var(--s-done)",
    "مؤجل": "var(--s-late)",
  };
  const CATEGORIES = ["حكومي", "خاص", "أفراد"];
  const FIELDS = ["category", "name", "type", "quantity", "delivered_qty", "status", "location", "receiver", "delivered_at", "notes"];

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const num = (v) => Math.max(0, parseInt(v, 10) || 0);
  const fmt = (n) => Number(n || 0).toLocaleString("ar-SA");
  const today = () => new Date().toISOString().slice(0, 10);
  const fmtDate = (d) => (d ? new Date(d).toLocaleDateString("ar-SA-u-ca-gregory", { day: "numeric", month: "short" }) : "");
  const fmtDateTime = (d) => new Date(d).toLocaleString("ar-SA-u-ca-gregory", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  /* ---------------- طبقة البيانات ---------------- */
  function makeLocalStore() {
    const K_R = "taq2027_recipients", K_A = "taq2027_activity";
    const read = (k) => JSON.parse(localStorage.getItem(k) || "null");
    const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));
    if (!read(K_R)) {
      const now = new Date().toISOString();
      write(K_R, (window.SEED_DATA || []).map((r, i) => ({
        id: i + 1, delivered_qty: 0, receiver: "", delivered_at: null, notes: "", created_at: now, updated_at: now, ...r,
      })));
      write(K_A, []);
    }
    return {
      mode: "local",
      async list() { return read(K_R); },
      async insert(row) {
        const all = read(K_R); const now = new Date().toISOString();
        const rec = { ...row, id: all.reduce((m, r) => Math.max(m, r.id), 0) + 1, created_at: now, updated_at: now };
        all.push(rec); write(K_R, all); return rec;
      },
      async update(id, patch) {
        const all = read(K_R); const i = all.findIndex((r) => r.id === id);
        all[i] = { ...all[i], ...patch, updated_at: new Date().toISOString() }; write(K_R, all); return all[i];
      },
      async remove(id) { write(K_R, read(K_R).filter((r) => r.id !== id)); },
      async listLog() { return read(K_A) || []; },
      async log(entry) {
        const all = read(K_A) || []; all.unshift({ ...entry, id: Date.now(), created_at: new Date().toISOString() });
        write(K_A, all.slice(0, 300));
      },
      subscribe() {},
    };
  }

  // التخزين في قاعدة بيانات Vercel عبر /api
  async function api(path, opts = {}) {
    const res = await fetch(path, {
      ...opts,
      headers: { "Content-Type": "application/json" },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error(data.message || "تعذّر الاتصال بالخادم"); e.status = res.status; e.code = data.error; throw e; }
    return data;
  }
  function makeApiStore() {
    return {
      mode: "online",
      list: () => api("/api/recipients"),
      insert: (row) => api("/api/recipients", { method: "POST", body: row }),
      update: (id, patch) => api(`/api/recipients?id=${id}`, { method: "PATCH", body: patch }),
      remove: (id) => api(`/api/recipients?id=${id}`, { method: "DELETE" }),
      listLog: () => api("/api/activity"),
      async log(entry) { try { await api("/api/activity", { method: "POST", body: entry }); } catch (e) { console.warn(e); } },
      // تحديث تلقائي كل 15 ثانية لتظهر تعديلات الأجهزة الأخرى
      subscribe(cb) {
        setInterval(() => {
          if (document.visibilityState === "visible" && !document.querySelector("dialog[open]") &&
              !document.activeElement?.matches?.("input,select,textarea")) cb();
        }, 15000);
        document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && cb());
      },
    };
  }

  // يحدد مكان الحفظ: قاعدة البيانات إن كانت متاحة، وإلا المتصفح (وضع تجريبي)
  async function pickStore() {
    try {
      const store = makeApiStore();
      const rows = await store.list();
      if (Array.isArray(rows)) return store;
    } catch (e) {
      if (e.status && e.status !== 404 && e.code !== "no-database") {
        toast("تعذّر الاتصال بقاعدة البيانات: " + e.message, true);
      }
    }
    return makeLocalStore();
  }

  let DB;

  /* ---------------- الحالة ---------------- */
  const state = { rows: [], log: [], tab: "all", editingId: null };

  /* ---------------- واجهة: أدوات عامة ---------------- */
  let toastT;
  function toast(msg, err = false) {
    const el = $("#toast");
    el.textContent = msg; el.className = "toast show" + (err ? " err" : "");
    clearTimeout(toastT); toastT = setTimeout(() => (el.className = "toast"), 2600);
  }
  function fail(e) { console.error(e); toast("تعذّر الحفظ: " + (e.message || e), true); }

  /* ---------------- الملخص والإحصائيات ---------------- */
  function renderSummary() {
    const rows = state.rows;
    const totalQty = rows.reduce((s, r) => s + num(r.quantity), 0);
    const delivQty = rows.reduce((s, r) => s + num(r.delivered_qty), 0);
    const done = rows.filter((r) => r.status === "تم التسليم").length;
    const pct = rows.length ? Math.round((done / rows.length) * 100) : 0;
    const waiting = rows.filter((r) => r.status === "بانتظار التسليم").length;

    $("#cards").innerHTML = `
      <div class="card accent">
        <div class="lbl">نسبة الإنجاز</div>
        <div class="val">${fmt(pct)}٪</div>
        <div class="sub">${fmt(done)} من ${fmt(rows.length)} جهة استلمت</div>
        <div class="meter"><i style="width:${pct}%"></i></div>
      </div>
      <div class="card"><div class="lbl">إجمالي الجهات</div><div class="val">${fmt(rows.length)}</div>
        <div class="sub">${CATEGORIES.map((c) => `${c}: ${fmt(rows.filter((r) => r.category === c).length)}`).join(" · ")}</div></div>
      <div class="card"><div class="lbl">الكمية المخططة</div><div class="val">${fmt(totalQty)}</div><div class="sub">نسخة تقويم</div></div>
      <div class="card"><div class="lbl">الكمية المسلَّمة</div><div class="val">${fmt(delivQty)}</div>
        <div class="sub">المتبقي: ${fmt(Math.max(0, totalQty - delivQty))} نسخة</div></div>
      <div class="card"><div class="lbl">بانتظار التسليم</div><div class="val">${fmt(waiting)}</div><div class="sub">جهة لم تُسلَّم بعد</div></div>`;

    // شريط الحالات
    $("#statusBar").innerHTML = STATUSES.map((s) => {
      const c = rows.filter((r) => r.status === s).length;
      return `<i title="${s}: ${c}" style="width:${rows.length ? (c / rows.length) * 100 : 0}%;background:${STATUS_COLORS[s]}"></i>`;
    }).join("");
    $("#statusLegend").innerHTML = STATUSES.map((s) =>
      `<span><span class="dot" style="background:${STATUS_COLORS[s]}"></span>${s}: <b>${fmt(rows.filter((r) => r.status === s).length)}</b></span>`).join("");

    // جدول الفئات (مثل ورقة الإحصائيات في ملف Excel)
    const line = (label, list, cls = "") => {
      const q = list.reduce((s, r) => s + num(r.quantity), 0);
      const d = list.reduce((s, r) => s + num(r.delivered_qty), 0);
      const dn = list.filter((r) => r.status === "تم التسليم").length;
      return `<tr class="${cls}"><td>${label}</td><td>${fmt(list.length)}</td><td>${fmt(q)}</td><td>${fmt(d)}</td>
        <td>${fmt(Math.max(0, q - d))}</td><td>${fmt(dn)}</td><td>${list.length ? fmt(Math.round((dn / list.length) * 100)) : 0}٪</td></tr>`;
    };
    $("#statsTable").innerHTML = `<thead><tr><th>الفئة</th><th>عدد الجهات</th><th>الكمية</th><th>المسلَّم</th><th>المتبقي</th><th>تم التسليم</th><th>الإنجاز</th></tr></thead>
      <tbody>${CATEGORIES.map((c) => line(c, rows.filter((r) => r.category === c))).join("")}
      ${line("الإجمالي العام", rows, "total")}</tbody>`;

    // عدادات التبويبات
    $$("#tabs button").forEach((b) => {
      const t = b.dataset.tab; const sp = $("span", b); if (!sp) return;
      sp.textContent = fmt(t === "all" ? rows.length : rows.filter((r) => r.category === t).length);
    });
  }

  /* ---------------- الفلاتر ---------------- */
  function fillFilters() {
    const keep = (sel, values, first) => {
      const cur = sel.value;
      sel.innerHTML = `<option value="">${first}</option>` + values.map((v) => `<option>${esc(v)}</option>`).join("");
      if (values.includes(cur)) sel.value = cur;
    };
    const uniq = (f) => [...new Set(state.rows.map(f).filter(Boolean))].sort((a, b) => a.localeCompare(b, "ar"));
    keep($("#fStatus"), STATUSES, "كل الحالات");
    keep($("#fLocation"), uniq((r) => (r.location || "").trim()), "كل المواقع");
    keep($("#fType"), uniq((r) => (r.type || "").trim()), "كل الأنواع");
    $("#locList").innerHTML = uniq((r) => r.location).map((v) => `<option value="${esc(v)}">`).join("");
    $("#typeList").innerHTML = uniq((r) => r.type).map((v) => `<option value="${esc(v)}">`).join("");
  }

  function filtered() {
    const q = $("#q").value.trim().toLowerCase();
    const st = $("#fStatus").value, loc = $("#fLocation").value, ty = $("#fType").value;
    return state.rows.filter((r) =>
      (state.tab === "all" || r.category === state.tab) &&
      (!st || r.status === st) &&
      (!loc || (r.location || "").trim() === loc) &&
      (!ty || (r.type || "").trim() === ty) &&
      (!q || [r.name, r.location, r.receiver, r.notes, r.type].join(" ").toLowerCase().includes(q)));
  }

  /* ---------------- الجدول ---------------- */
  function mapUrl(r) {
    const loc = (r.location || "").replace(/\(.*?\)|ابحث في الخريطة|–/g, " ").trim();
    return "https://www.google.com/maps/search/" + encodeURIComponent(`${r.name} ${loc || "عسير"}`);
  }

  function renderRows() {
    const list = filtered();
    $("#empty").hidden = list.length > 0;
    $("#rows").innerHTML = list.map((r, i) => {
      const uncertain = /للتأكيد|ابحث/.test(r.location || "");
      return `<tr data-id="${r.id}">
        <td class="idx">${fmt(i + 1)}</td>
        <td class="name">${esc(r.name)}${r.notes ? `<span class="note">📝 ${esc(r.notes)}</span>` : ""}</td>
        <td data-l="النوع"><span class="type-tag">${esc(r.type || r.category)}</span></td>
        <td data-l="الموقع"><a class="map-link" href="${mapUrl(r)}" target="_blank" rel="noopener" title="فتح في خرائط Google">📍 ${esc(r.location || "—")}</a>
          ${uncertain ? '<span class="uncertain" title="الموقع يحتاج تأكيد">⚠︎</span>' : ""}</td>
        <td data-l="الكمية"><input class="qty" type="number" min="0" data-f="quantity" value="${num(r.quantity)}" aria-label="الكمية" /></td>
        <td data-l="المسلَّم"><input class="qty" type="number" min="0" data-f="delivered_qty" value="${num(r.delivered_qty)}" aria-label="المسلَّم" /></td>
        <td data-l="الحالة"><select class="st" data-s="${esc(r.status)}" aria-label="حالة التسليم">
          ${STATUSES.map((s) => `<option ${s === r.status ? "selected" : ""}>${s}</option>`).join("")}</select></td>
        <td data-l="المستلم" class="meta">${esc(r.receiver || "")}${r.receiver && r.delivered_at ? "<br>" : ""}${fmtDate(r.delivered_at)}</td>
        <td class="no-print"><button class="icon-btn" data-act="edit" title="تعديل">✏️</button></td>
      </tr>`;
    }).join("");
  }

  function renderLog() {
    $("#logList").innerHTML = state.log.length
      ? state.log.map((l) => `<li><time>${fmtDateTime(l.created_at)}</time><span><span class="act">${esc(l.action)}</span> — ${esc(l.recipient)}
          ${l.details ? `<span class="meta"> (${esc(l.details)})</span>` : ""}</span></li>`).join("")
      : '<li class="empty">لا توجد عمليات بعد</li>';
  }

  function render() {
    renderSummary(); fillFilters();
    const isLog = state.tab === "log";
    $("#listPanel").hidden = isLog; $("#logPanel").hidden = !isLog;
    isLog ? renderLog() : renderRows();
  }

  async function reload() {
    try {
      [state.rows, state.log] = await Promise.all([DB.list(), DB.listLog()]);
      render();
    } catch (e) {
      console.error(e);
      toast("تعذّر تحميل البيانات: " + (e.message || e), true);
    }
  }

  /* ---------------- منطق التحديث ---------------- */
  // يضبط الحالة والكمية المسلمة بشكل متسق
  function normalize(patch, prev) {
    const r = { ...prev, ...patch };
    if ("status" in patch) {
      if (patch.status === "تم التسليم" && num(r.delivered_qty) < num(r.quantity)) r.delivered_qty = num(r.quantity);
      if (patch.status === "بانتظار التسليم") r.delivered_qty = 0;
    } else if ("delivered_qty" in patch) {
      const d = num(r.delivered_qty), q = num(r.quantity);
      if (d === 0 && r.status !== "مؤجل") r.status = "بانتظار التسليم";
      else if (q > 0 && d >= q) r.status = "تم التسليم";
      else if (d > 0) r.status = "تم التسليم جزئيًا";
    }
    if ((r.status === "تم التسليم" || r.status === "تم التسليم جزئيًا") && !r.delivered_at) r.delivered_at = today();
    if (r.status === "بانتظار التسليم") r.delivered_at = null;
    const out = {};
    for (const k of ["quantity", "delivered_qty", "status", "delivered_at"]) if (r[k] !== prev[k]) out[k] = r[k];
    return { ...patch, ...out };
  }

  async function updateRow(id, patch, logText) {
    const prev = state.rows.find((r) => r.id === id);
    const full = normalize(patch, prev);
    try {
      const saved = await DB.update(id, full);
      Object.assign(prev, saved);
      await DB.log({ recipient: prev.name, action: logText.action, details: logText.details || "" });
      state.log = await DB.listLog();
      render();
      toast("تم الحفظ ✓");
    } catch (e) { fail(e); render(); }
  }

  /* ---------------- النافذة ---------------- */
  const dlg = $("#dlg"), frm = $("#frm");
  $("#frmStatus").innerHTML = STATUSES.map((s) => `<option>${s}</option>`).join("");

  function openDialog(row) {
    state.editingId = row ? row.id : null;
    $("#dlgTitle").textContent = row ? "تعديل بيانات الجهة" : "إضافة جهة جديدة";
    $("#btnDelete").hidden = !row;
    const base = row || { category: state.tab !== "all" && state.tab !== "log" ? state.tab : "حكومي", status: STATUSES[0], quantity: 0, delivered_qty: 0 };
    for (const f of FIELDS) frm.elements[f].value = base[f] ?? "";
    dlg.showModal();
    frm.elements.name.focus();
  }

  frm.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const data = {};
    for (const f of FIELDS) data[f] = frm.elements[f].value.trim();
    data.quantity = num(data.quantity); data.delivered_qty = num(data.delivered_qty);
    data.delivered_at = data.delivered_at || null;
    if (!data.name) return;
    try {
      if (state.editingId) {
        const prev = state.rows.find((r) => r.id === state.editingId);
        const changes = Object.keys(data).filter((k) => String(data[k] ?? "") !== String(prev[k] ?? ""));
        if (!changes.length) { dlg.close(); return; }
        dlg.close();
        await updateRow(state.editingId, data, { action: "تعديل البيانات", details: `${data.status} · ${fmt(data.delivered_qty)}/${fmt(data.quantity)}` });
      } else {
        if (data.status === "تم التسليم" && !data.delivered_qty) data.delivered_qty = data.quantity;
        const rec = await DB.insert(data);
        state.rows.push(rec);
        await DB.log({ recipient: rec.name, action: "إضافة جهة", details: `${rec.category} · الكمية ${fmt(rec.quantity)}` });
        state.log = await DB.listLog();
        dlg.close(); render(); toast("تمت إضافة الجهة ✓");
      }
    } catch (e) { fail(e); }
  });

  $("#btnCancel").onclick = () => dlg.close();
  $("#btnDelete").onclick = async () => {
    const row = state.rows.find((r) => r.id === state.editingId);
    if (!row || !confirm(`هل تريد حذف «${row.name}» نهائياً؟`)) return;
    try {
      await DB.remove(row.id);
      state.rows = state.rows.filter((r) => r.id !== row.id);
      await DB.log({ recipient: row.name, action: "حذف جهة", details: row.category });
      state.log = await DB.listLog();
      dlg.close(); render(); toast("تم الحذف");
    } catch (e) { fail(e); }
  };

  /* ---------------- أحداث الجدول ---------------- */
  $("#rows").addEventListener("change", (ev) => {
    const tr = ev.target.closest("tr"); if (!tr) return;
    const id = Number(tr.dataset.id); const row = state.rows.find((r) => r.id === id);
    if (ev.target.classList.contains("st")) {
      updateRow(id, { status: ev.target.value }, { action: "تغيير الحالة", details: `${row.status} ← ${ev.target.value}` });
    } else if (ev.target.classList.contains("qty")) {
      const f = ev.target.dataset.f, v = num(ev.target.value);
      if (v === num(row[f])) return;
      updateRow(id, { [f]: v }, { action: f === "quantity" ? "تعديل الكمية" : "تسجيل تسليم", details: `${fmt(row[f])} ← ${fmt(v)}` });
    }
  });
  $("#rows").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-act=edit]"); if (!b) return;
    openDialog(state.rows.find((r) => r.id === Number(b.closest("tr").dataset.id)));
  });
  $("#rows").addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" && ev.target.classList.contains("qty")) ev.target.blur();
  });

  $("#tabs").addEventListener("click", (ev) => {
    const b = ev.target.closest("button"); if (!b) return;
    $$("#tabs button").forEach((x) => x.classList.toggle("active", x === b));
    state.tab = b.dataset.tab; render();
  });
  ["#q", "#fStatus", "#fLocation", "#fType"].forEach((s) => $(s).addEventListener("input", renderRows));

  $("#btnAdd").onclick = () => openDialog(null);
  $("#btnPrint").onclick = () => window.print();

  /* ---------------- تصدير Excel ---------------- */
  $("#btnExport").onclick = () => {
    if (!window.XLSX) return toast("مكتبة Excel لم تُحمَّل، تحقق من الاتصال", true);
    const wb = XLSX.utils.book_new();
    const head = ["#", "اسم الجهة أو المستفيد", "نوع الجهة أو المستفيد", "الكمية", "المسلَّم", "حالة التسليم", "موقع الجهة", "المستلم", "تاريخ التسليم", "ملاحظات"];
    const addSheet = (name, aoa, widths) => {
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      ws["!cols"] = widths.map((w) => ({ wch: w }));
      ws["!views"] = [{ RTL: true }];
      XLSX.utils.book_append_sheet(wb, ws, name);
    };
    const stats = [["الفئة", "عدد الجهات", "الكمية", "المسلَّم", "المتبقي", "تم التسليم"]];
    const statLine = (label, list) => {
      const q = list.reduce((s, r) => s + num(r.quantity), 0), d = list.reduce((s, r) => s + num(r.delivered_qty), 0);
      return [label, list.length, q, d, Math.max(0, q - d), list.filter((r) => r.status === "تم التسليم").length];
    };
    CATEGORIES.forEach((c) => stats.push(statLine(c, state.rows.filter((r) => r.category === c))));
    stats.push(statLine("الإجمالي العام", state.rows));
    addSheet("الإحصائيات", stats, [18, 12, 10, 10, 10, 12]);
    const sheetNames = { "حكومي": "حكومي", "خاص": "خاص", "أفراد": "الموظفون والأفراد" };
    CATEGORIES.forEach((c) => {
      const list = state.rows.filter((r) => r.category === c);
      addSheet(sheetNames[c], [head, ...list.map((r, i) => [i + 1, r.name, r.type, num(r.quantity), num(r.delivered_qty), r.status, r.location, r.receiver, r.delivered_at || "", r.notes])],
        [5, 40, 18, 8, 8, 16, 26, 18, 13, 30]);
    });
    addSheet("سجل العمليات", [["الوقت", "العملية", "الجهة", "التفاصيل"], ...state.log.map((l) => [fmtDateTime(l.created_at), l.action, l.recipient, l.details])], [20, 16, 40, 30]);
    XLSX.writeFile(wb, `taqweem-2027-${today()}.xlsx`);
  };

  /* ---------------- البدء ---------------- */
  $("#orgName").textContent = CFG.ORG_NAME || "";
  (async () => {
    DB = await pickStore();
    const badge = $("#connBadge");
    badge.textContent = DB.mode === "online" ? "متصل — يحفظ في قاعدة البيانات" : "وضع تجريبي — يحفظ في هذا الجهاز";
    badge.className = "badge-conn " + DB.mode;
    if (DB.mode === "local") badge.title = "اربط قاعدة بيانات Postgres من تبويب Storage في Vercel ليتم الحفظ أونلاين";
    DB.subscribe(reload);
    reload();
  })();
})();
