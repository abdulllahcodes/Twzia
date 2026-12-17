/* =========================================================
   دفتر توزيع التقويم 2027 — منطق التطبيق
   ========================================================= */
(() => {
  "use strict";

  const CFG = window.APP_CONFIG || {};
  const STATUSES = ["بانتظار التسليم", "تم التسليم جزئيًا", "تم التسليم", "مؤجل"];
  const ST_SHORT = { "بانتظار التسليم": "بانتظار", "تم التسليم جزئيًا": "جزئي", "تم التسليم": "مُسلَّم", "مؤجل": "مؤجل" };
  const ST_CLASS = { "تم التسليم": "done", "تم التسليم جزئيًا": "part", "مؤجل": "late" };
  const ST_COLOR = { "بانتظار التسليم": "var(--grid)", "تم التسليم جزئيًا": "var(--warn)", "تم التسليم": "var(--in)", "مؤجل": "var(--out)" };
  const CATS = ["الجهات الحكومية", "الشركات الكبرى", "المستشفيات"];
  const TABS = [
    { id: "all", label: "الكل" },
    { id: "الجهات الحكومية", label: "الجهات الحكومية" },
    { id: "الشركات الكبرى", label: "الشركات الكبرى" },
    { id: "المستشفيات", label: "المستشفيات" },
    { sep: true },
    { id: "stats", label: "الإحصائيات" },
    { id: "log", label: "السجل" },
  ];
  const SCALES = ["xxs", "xs", "s", "m", "l", "xl"];
  const FIELDS = ["category", "name", "type", "quantity", "quantity_small", "delivered_qty", "delivered_small", "status", "location", "map_url", "receiver", "delivered_at", "notes"];
  const SPECIAL = { noloc: "بدون موقع", noqty: "بدون كمية" };
  const NUMF = new Set(["quantity", "quantity_small", "delivered_qty", "delivered_small"]);
  // نوعا التقويم: الكبير (quantity/delivered_qty) والصغير (quantity_small/delivered_small)
  const KINDS = [{ q: "quantity", d: "delivered_qty", label: "كبير" }, { q: "quantity_small", d: "delivered_small", label: "صغير" }];

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const num = (v) => Math.max(0, parseInt(v, 10) || 0);
  const fmt = (n) => Number(n || 0).toLocaleString("ar-SA");
  const today = () => new Date().toISOString().slice(0, 10);
  const fmtDT = (d) => new Date(d).toLocaleString("ar-SA-u-ca-gregory", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const sum = (list, f) => list.reduce((s, r) => s + num(r[f]), 0);
  const isDone = (r) => r.status === "تم التسليم";
  const totQ = (r) => num(r.quantity) + num(r.quantity_small);
  const totD = (r) => num(r.delivered_qty) + num(r.delivered_small);
  const cleanLoc = (l) => (l || "").replace(/\s*\(للتأكيد\)/g, "").replace(/\s*[–-]?\s*ابحث في الخريطة\s*/g, "").trim();
  // رابط الجهة في خرائط Google (من الدليل) يُستخدم أولاً؛ وإلا رابط ملصوق في الموقع؛ وإلا الاتجاهات إلى «اسم الجهة، المدينة»
  const isLink = (l) => /^https?:\/\//i.test((l || "").trim());
  const noLoc = (r) => !cleanLoc(r.location) && !isLink(r.map_url);
  const locKey = (r) => (isLink(r.location) ? "موقع محدد بالرابط" : cleanLoc(r.location));
  const mapUrl = (r) => isLink(r.map_url) ? r.map_url.trim() : isLink(r.location) ? r.location.trim()
    : "https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=" + encodeURIComponent(`${r.name}، ${cleanLoc(r.location) || "منطقة عسير"}`);
  const pick = (r, keys) => Object.fromEntries(keys.map((k) => [k, r[k] ?? null]));
  const isMobile = () => matchMedia("(max-width:900px)").matches;
  const pref = {
    get: (k, d) => { try { return JSON.parse(localStorage.getItem("taq27_" + k)) ?? d; } catch { return d; } },
    set: (k, v) => localStorage.setItem("taq27_" + k, JSON.stringify(v)),
  };

  /* ---------------- طبقة البيانات ---------------- */
  // وضع تجريبي: الحفظ في المتصفح
  function makeLocalStore() {
    const K_R = "taq2027v3_recipients", K_A = "taq2027v3_activity";
    ["taq2027_recipients", "taq2027_activity", "taq2027v2_recipients", "taq2027v2_activity"].forEach((k) => localStorage.removeItem(k));
    const read = (k) => JSON.parse(localStorage.getItem(k) || "null");
    const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));
    if (!read(K_R)) {
      const now = new Date().toISOString();
      write(K_R, (window.SEED_DATA || []).map((r, i) => ({
        id: i + 1, delivered_qty: 0, delivered_small: 0, receiver: "", delivered_at: null, notes: "", created_at: now, updated_at: now, ...r,
      })));
      write(K_A, []);
    }
    return {
      mode: "local",
      async list() {
        const all = read(K_R);
        // تنظيف المواقع القديمة مرة واحدة
        if (all.some((r) => /للتأكيد|ابحث في الخريطة/.test(r.location || ""))) {
          all.forEach((r) => (r.location = cleanLoc(r.location))); write(K_R, all);
        }
        return all;
      },
      async insert(row) {
        const all = read(K_R); const now = new Date().toISOString();
        const rec = { delivered_qty: 0, delivered_small: 0, quantity_small: 0, receiver: "", delivered_at: null, notes: "", ...row, id: all.reduce((m, r) => Math.max(m, r.id), 0) + 1, created_at: now, updated_at: now };
        all.push(rec); write(K_R, all); return rec;
      },
      async update(id, patch) {
        const all = read(K_R); const i = all.findIndex((r) => r.id === id);
        all[i] = { ...all[i], ...patch, updated_at: new Date().toISOString() }; write(K_R, all); return all[i];
      },
      async remove(id) { write(K_R, read(K_R).filter((r) => r.id !== id)); },
      async listLog() { return read(K_A) || []; },
      async log(entry) {
        const all = read(K_A) || []; all.unshift({ ...entry, id: Date.now() + Math.random(), created_at: new Date().toISOString() });
        write(K_A, all.slice(0, 300));
      },
      subscribe() {},
    };
  }

  // الحفظ في قاعدة بيانات Vercel عبر /api
  async function api(path, opts = {}) {
    const headers = { "Content-Type": "application/json" };
    if (adminPin) headers["x-admin-pin"] = adminPin;
    const res = await fetch(path, { ...opts, headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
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
        const idle = () => document.visibilityState === "visible" && !$(".mback:not([hidden])") && !document.activeElement?.matches?.("input,select,textarea");
        setInterval(() => idle() && cb(), 15000);
        document.addEventListener("visibilitychange", () => idle() && cb());
      },
    };
  }
  async function pickStore() {
    try {
      const s = makeApiStore();
      if (Array.isArray(await s.list())) return s;
    } catch (e) {
      if (e.status && e.status !== 404 && e.code !== "no-database") toast("تعذّر الاتصال بقاعدة البيانات: " + e.message, { err: true });
    }
    return makeLocalStore();
  }
  let DB;

  /* ---------------- وضع المسؤول ---------------- */
  // المسؤول فقط يعدّل الكميات ويحذف الجهات ويستورد من Excel
  let adminPin = sessionStorage.getItem("taq27_admin") || "";
  const isAdmin = () => !!adminPin;
  async function adminLogin() {
    const pin = prompt("أدخل رمز المسؤول:");
    if (!pin) return;
    if (DB.mode === "online") {
      try {
        const res = await fetch("/api/admin", { headers: { "x-admin-pin": pin } });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) return toast(data.message || "الرمز غير صحيح", { err: true });
      } catch (e) { return toast("تعذّر التحقق من الرمز", { err: true }); }
    }
    adminPin = pin; sessionStorage.setItem("taq27_admin", pin);
    syncAdmin(); renderAll(); toast("تم الدخول كمسؤول ✓ — يمكنك الآن تعديل الكميات");
  }
  function adminLogout() {
    adminPin = ""; sessionStorage.removeItem("taq27_admin");
    syncAdmin(); renderAll(); toast("تم الخروج من وضع المسؤول");
  }
  function syncAdmin() {
    document.documentElement.classList.toggle("admin", isAdmin());
    $("#admin-toggle").innerHTML = `<svg class="i"><use href="#i-key"/></svg>${isAdmin() ? "الخروج من وضع المسؤول" : "دخول المسؤول (لتعديل الكميات)"}`;
    $("#admin-badge").hidden = !isAdmin();
    $("#import-open").hidden = !isAdmin();
  }

  /* ---------------- الحالة ---------------- */
  const state = {
    rows: [], log: [],
    tab: pref.get("tab", "all"),
    mode: pref.get("mode", "flat"),
    q: "", fStatus: "", fLoc: "",
    sort: { key: "", dir: 1 },
    closed: new Set(),
    editingId: null, edStatus: STATUSES[0],
  };
  if (!TABS.some((t) => t.id === state.tab)) state.tab = "all";
  const isSheetTab = () => ["all", ...CATS].includes(state.tab);

  /* ---------------- أدوات الواجهة ---------------- */
  let toastT;
  function toast(msg, { err = false, undo = null } = {}) {
    const el = $("#toast");
    el.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button type="button">تراجع</button>' : ""}`;
    el.className = "toast show" + (err ? " err" : "") + (undo ? " act" : "");
    if (undo) $("button", el).onclick = () => { el.className = "toast"; undo(); };
    clearTimeout(toastT); toastT = setTimeout(() => (el.className = "toast"), undo ? 6000 : 2600);
  }
  const fail = (e) => { console.error(e); toast("تعذّر الحفظ: " + (e.message || e), { err: true }); };

  function confetti() {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const box = document.createElement("div"); box.className = "confetti";
    const colors = ["#1f6f4a", "#f2b84b", "#8fd3b0", "#f0806b", "#2f47b8"];
    for (let i = 0; i < 70; i++) {
      const c = document.createElement("i");
      c.style.cssText = `left:${Math.random() * 100}%;background:${colors[i % 5]};--dx:${(Math.random() - .5) * 200}px;--rot:${Math.random() * 720}deg;animation-delay:${Math.random() * .3}s`;
      box.appendChild(c);
    }
    document.body.appendChild(box); setTimeout(() => box.remove(), 2200);
  }

  const scopeRows = () => (CATS.includes(state.tab) ? state.rows.filter((r) => r.category === state.tab) : state.rows);

  /* ---------------- التنبيهات ---------------- */
  function renderAlerts() {
    const rows = state.rows, chips = [];
    const late = rows.filter((r) => r.status === "مؤجل").length;
    const noq = rows.filter((r) => !totQ(r)).length;
    const chk = rows.filter((r) => noLoc(r) && !isDone(r)).length;
    if (rows.length && rows.every(isDone)) chips.push(`<span class="chip good">🎉 <b>اكتمل التوزيع</b> على كل الجهات</span>`);
    if (late) chips.push(`<button class="chip over" type="button" data-f="مؤجل"><b>${fmt(late)}</b> جهة مؤجلة</button>`);
    if (chk) chips.push(`<button class="chip near" type="button" data-f="noloc"><b>${fmt(chk)}</b> جهة بدون موقع — أضِفه</button>`);
    if (noq) chips.push(`<button class="chip near" type="button" data-f="noqty"><b>${fmt(noq)}</b> جهة لم تُحدَّد كميتها</button>`);
    $("#alerts").innerHTML = chips.join("");
  }
  $("#alerts").addEventListener("click", (e) => {
    const c = e.target.closest("[data-f]"); if (!c) return;
    if (!isSheetTab()) { state.tab = "all"; pref.set("tab", "all"); }
    state.fStatus = c.dataset.f; state.q = ""; state.fLoc = "";
    renderAll(true);
  });

  /* ---------------- بطاقات الملخص ---------------- */
  const prevCards = {};
  function renderSum() {
    const rows = scopeRows();
    const done = rows.filter(isDone).length;
    const part = rows.filter((r) => r.status === "تم التسليم جزئيًا").length;
    const late = rows.filter((r) => r.status === "مؤجل").length;
    const qb = sum(rows, "quantity"), qs = sum(rows, "quantity_small"), db = sum(rows, "delivered_qty"), ds = sum(rows, "delivered_small");
    const q = qb + qs, d = db + ds;
    const p = pct(done, rows.length), pq = pct(d, q);
    const scopeName = CATS.includes(state.tab) ? TABS.find((t) => t.id === state.tab).label : "كل الجهات";
    const cards = [
      ["p", "نسبة الإنجاز", `${fmt(p)}٪`, `<div class="prog"><i style="width:${p}%"></i></div>`, scopeName],
      ["d", "الجهات المستلمة", `${fmt(done)} <small>/ ${fmt(rows.length)}</small>`, "", `جزئي ${fmt(part)} · مؤجل ${fmt(late)}`],
      ["q", "النسخ المسلَّمة", `${fmt(d)} <small>/ ${fmt(q)}</small>`, `<div class="prog"><i style="width:${pq}%;background:var(--accent)"></i></div>`, `كبير ${fmt(db)}/${fmt(qb)} · صغير ${fmt(ds)}/${fmt(qs)}`],
      ["r", "المتبقي", `${fmt(rows.length - done)} <small>جهة</small>`, "", `لم يُسلَّم: ${fmt(Math.max(0, qb - db))} كبير · ${fmt(Math.max(0, qs - ds))} صغير`],
    ];
    $("#sum").innerHTML = cards.map(([k, l, v, extra, s]) => {
      const bump = prevCards[k] !== undefined && prevCards[k] !== v ? " bump" : "";
      prevCards[k] = v;
      return `<div class="card"><div class="l">${l}</div><div class="v${bump}">${v}</div>${extra}<div class="s">${esc(s)}</div></div>`;
    }).join("");
  }

  /* ---------------- التبويبات ---------------- */
  function renderTabs() {
    $("#tabs").innerHTML = TABS.map((t) => {
      if (t.sep) return '<span class="sep"></span>';
      const list = t.id === "all" ? state.rows : CATS.includes(t.id) ? state.rows.filter((r) => r.category === t.id) : null;
      const cnt = list ? `<span class="cnt num">${fmt(list.filter(isDone).length)}/${fmt(list.length)}</span>` : "";
      const dot = list && list.some((r) => r.status === "مؤجل") ? '<span class="dotl"></span>' : "";
      return `<button type="button" data-tab="${t.id}" ${t.id === state.tab ? 'aria-current="page"' : ""}>${dot}${t.label}${cnt}</button>`;
    }).join("");
  }
  function setTab(id) {
    state.tab = id; pref.set("tab", id);
    state.q = ""; state.fStatus = ""; state.fLoc = "";
    renderAll(true);
  }
  $("#tabs").addEventListener("click", (e) => { const b = e.target.closest("[data-tab]"); if (b) setTab(b.dataset.tab); });

  /* ---------------- الورقة ---------------- */
  function renderSheet(anim = false) {
    const sh = $("#sheet");
    $("#fab").hidden = !isSheetTab();
    if (state.tab === "stats") sh.innerHTML = statsHTML();
    else if (state.tab === "log") sh.innerHTML = logHTML();
    else {
      const locs = [...new Set(scopeRows().map(locKey).filter(Boolean))].sort((a, b) => a.localeCompare(b, "ar"));
      sh.innerHTML = `
        <div class="stick"><div class="fbar">
          <label class="search"><svg class="i"><use href="#i-search"/></svg><input id="q" type="search" placeholder="بحث بالاسم أو الموقع أو المستلم…" value="${esc(state.q)}"></label>
          <select id="fStatus" aria-label="الحالة"><option value="">كل الحالات</option>
            ${STATUSES.map((s) => `<option ${s === state.fStatus ? "selected" : ""}>${s}</option>`).join("")}
            ${Object.entries(SPECIAL).map(([k, v]) => `<option value="${k}" ${k === state.fStatus ? "selected" : ""}>${v}</option>`).join("")}
          </select>
          <select id="fLoc" aria-label="الموقع"><option value="">كل المواقع</option>${locs.map((l) => `<option ${l === state.fLoc ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>
          <span class="fcount" id="fcount"></span>
        </div></div>
        <div id="list"></div>
        <div class="legend">
          <span><i style="background:var(--done)"></i>تم التسليم</span>
          <span><i style="background:var(--part)"></i>تسليم جزئي</span>
          <span><i style="background:var(--late)"></i>مؤجل</span>
          <span><i style="background:var(--paper)"></i>بانتظار التسليم</span>
          <span>📍 اضغط خانة الموقع لإضافته أو تعديله</span>
        </div>`;
      renderList();
    }
    if (anim) { sh.classList.remove("tabin"); void sh.offsetWidth; sh.classList.add("tabin"); sh.scrollTop = 0; }
  }

  function filtered() {
    const q = state.q.trim().toLowerCase();
    let list = scopeRows().filter((r) =>
      (!state.fStatus ||
        (state.fStatus === "noqty" ? !totQ(r) : state.fStatus === "noloc" ? noLoc(r) : r.status === state.fStatus)) &&
      (!state.fLoc || locKey(r) === state.fLoc) &&
      (!q || [r.name, r.location, r.receiver, r.notes, r.type].join(" ").toLowerCase().includes(q)));
    const { key, dir } = state.sort;
    if (key) {
      list = [...list].sort((a, b) => {
        if (NUMF.has(key)) return (num(a[key]) - num(b[key])) * dir;
        if (key === "status") return (STATUSES.indexOf(a.status) - STATUSES.indexOf(b.status)) * dir;
        return String(a[key] || "").localeCompare(String(b[key] || ""), "ar") * dir;
      });
    }
    return list;
  }

  function renderList() {
    const box = $("#list"); if (!box) return;
    // حفظ مكان المؤشر لإعادته بعد التحديث
    const ae = document.activeElement;
    const keep = ae?.dataset?.f && ae.closest("tr[data-id]") ? { id: ae.closest("tr").dataset.id, f: ae.dataset.f } : null;

    const list = filtered();
    $("#fcount").textContent = `${fmt(list.length)} جهة`;
    if (!list.length) {
      box.innerHTML = `<div class="empty">لا توجد جهات مطابقة${state.q || state.fStatus || state.fLoc ? ' <button class="btn sm" type="button" id="clearf">مسح البحث</button>' : ""}</div>`;
      return;
    }
    if (state.mode === "grouped") {
      const groups = new Map();
      for (const r of list) {
        const k = locKey(r) || "بدون موقع";
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(r);
      }
      box.innerHTML = [...groups.entries()].sort((a, b) => b[1].length - a[1].length).map(([k, rs]) => {
        const done = rs.filter(isDone).length, left = rs.length - done;
        return `<section class="blk ${state.closed.has(k) ? "closed" : ""}" data-g="${esc(k)}">
          <h2><button class="fold" type="button" aria-label="طي"><svg class="i"><use href="#i-chev"/></svg></button>
            <span class="dot" style="background:${done === rs.length ? "var(--in)" : "var(--accent)"}"></span>${esc(k)}
            <span class="gsum"><b class="num">${fmt(done)}/${fmt(rs.length)}</b> مُسلَّمة · ${fmt(sum(rs, "quantity"))} كبير · ${fmt(sum(rs, "quantity_small"))} صغير</span>
            <span class="tot">${left ? `<button class="payall" type="button" data-all="${esc(k)}">✓ تسليم الكل (${fmt(left)})</button>` : ""}</span></h2>
          ${tableHTML(rs, k)}
        </section>`;
      }).join("");
    } else {
      box.innerHTML = `<section class="blk">${tableHTML(list)}</section>`;
    }
    if (keep) {
      const el = box.querySelector(`tr[data-id="${keep.id}"] [data-f="${keep.f}"]`);
      if (el && el.offsetParent) el.focus({ preventScroll: true });
    }
  }

  function thS(key, label, cls) {
    const ar = state.sort.key === key ? `<span class="ar">${state.sort.dir > 0 ? "▲" : "▼"}</span>` : "";
    return `<th class="${cls}" data-sort="${key}">${label} ${ar}</th>`;
  }

  function tableHTML(rows, group = "") {
    const showCat = state.tab === "all";
    return `<table>
      <thead><tr>
        <th class="c-h desk">#</th>
        ${thS("name", "اسم الجهة أو المستفيد", "c-name")}
        ${showCat ? thS("category", "الفئة", "c-cat desk") : ""}
        ${thS("location", "الموقع", "c-loc")}
        ${thS("delivered_qty", "كبير", "c-q")}
        ${thS("delivered_small", "صغير", "c-q")}
        ${thS("status", '<span class="only-d">حالة التسليم</span><span class="only-m">✓</span>', "c-st")}
        <th class="c-note desk">ملاحظات</th>
        <th class="c-act desk"></th>
      </tr></thead>
      <tbody>${rows.map((r, i) => rowHTML(r, i, showCat)).join("")}</tbody></table>
      <button class="addbtn addline" type="button" data-add="${esc(group)}"><svg class="i"><use href="#i-plus"/></svg>إضافة جهة${group && group !== "بدون موقع" ? " في " + esc(group) : ""}</button>`;
  }

  function rowHTML(r, i, showCat) {
    const cls = ST_CLASS[r.status] || "";
    const tick = isDone(r) ? "on" : r.status === "تم التسليم جزئيًا" ? "half" : "";
    const loc = cleanLoc(r.location);
    // خانة لكل نوع: المسلَّم (قابل للتعديل) / الكمية المخصصة
    const qty = (k) => `<div class="qpair" title="المسلَّم / المخصص (${k.label})">
      <input class="cell amt dq num" data-f="${k.d}" type="number" min="0" inputmode="numeric" value="${num(r[k.d]) || ""}" placeholder="٠" aria-label="المسلَّم ${k.label}">
      <span class="of num">/${num(r[k.q]) ? fmt(r[k.q]) : "—"}</span></div>`;
    return `<tr class="row ${cls}" data-id="${r.id}">
      <td class="h desk">${fmt(i + 1)}</td>
      <td>
        <input class="cell nm only-d" data-f="name" value="${esc(r.name)}" aria-label="اسم الجهة">
        <button class="nmb only-m" type="button" data-open><b>${esc(r.name)}</b>${r.notes ? `<small>${esc(r.notes)}</small>` : ""}</button>
      </td>
      ${showCat ? `<td class="desk"><span class="typ">${esc(r.category)}</span></td>` : ""}
      <td class="lc">${locCell(r, loc)}</td>
      <td class="qcell">${qty(KINDS[0])}</td>
      <td class="qcell">${qty(KINDS[1])}</td>
      <td class="st"><div class="stw">
        <button class="tick ${tick}" type="button" data-tick title="${isDone(r) ? "إلغاء التسليم" : "تم التسليم"}" aria-label="تم التسليم" aria-pressed="${isDone(r)}"><svg><use href="#i-check"/></svg></button>
        <select class="cell only-d" data-f="status" aria-label="حالة التسليم">${STATUSES.map((s) => `<option value="${s}" ${s === r.status ? "selected" : ""}>${ST_SHORT[s]}</option>`).join("")}</select>
      </div></td>
      <td class="desk"><input class="cell note" data-f="notes" value="${esc(r.notes)}" placeholder="—" aria-label="ملاحظات"></td>
      <td class="desk del-c"><div class="acts">
        <button class="del" type="button" data-open title="التفاصيل (المستلم، التاريخ…)" aria-label="التفاصيل"><svg class="i"><use href="#i-edit"/></svg></button>
        ${isAdmin() ? '<button class="del" type="button" data-del title="حذف" aria-label="حذف"><svg class="i"><use href="#i-del"/></svg></button>' : ""}
      </div></td>
    </tr>`;
  }

  // خانة الموقع: إن وُجد فالنقر يفتح الاتجاهات في خرائط Google، وإلا خانة لإضافته
  function locCell(r, loc, editing = false) {
    if ((!loc && !isLink(r.map_url)) || editing) {
      return `<div class="loccell ${loc ? "" : "empty-loc"}">
        <input class="cell" data-f="location" value="${esc(loc)}" list="dl-loc" placeholder="＋ أضف الموقع" aria-label="الموقع"></div>`;
    }
    return `<div class="loccell">
      <a class="locgo" href="${esc(mapUrl(r))}" target="_blank" rel="noopener" title="اذهب إلى الموقع في خرائط Google">
        <svg class="i"><use href="#i-pin"/></svg><span>${esc(!loc ? "على الخريطة" : isLink(loc) ? "موقع محدد" : loc)}</span></a>
      <button class="locedit" type="button" data-editloc title="تعديل الموقع" aria-label="تعديل الموقع"><svg class="i"><use href="#i-edit"/></svg></button>
    </div>`;
  }

  /* ---------------- الإحصائيات والسجل ---------------- */
  function statLine(label, list, attrs = "", cls = "row") {
    const done = list.filter(isDone).length, p = pct(done, list.length);
    return `<tr class="${cls}" ${attrs}><td>${esc(label)}</td><td class="num">${fmt(list.length)}</td><td class="num">${fmt(done)}</td>
      <td class="num">${fmt(sum(list, "delivered_qty"))}<small>/${fmt(sum(list, "quantity"))}</small></td><td class="num">${fmt(sum(list, "delivered_small"))}<small>/${fmt(sum(list, "quantity_small"))}</small></td>
      <td class="num">${fmt(p)}٪<span class="ybar"><i style="width:${p}%"></i></span></td></tr>`;
  }
  const statHead = (first) => `<thead><tr><th style="width:28%">${first}</th><th>الجهات</th><th>المستلمة</th><th title="المسلَّم / المخصص">كبير</th><th title="المسلَّم / المخصص">صغير</th><th style="width:27%">الإنجاز</th></tr></thead>`;

  function statsHTML() {
    const rows = state.rows;
    const byLoc = new Map();
    for (const r of rows) { const k = locKey(r) || "بدون موقع"; if (!byLoc.has(k)) byLoc.set(k, []); byLoc.get(k).push(r); }
    return `<div class="stats">
      <section class="blk" style="grid-column:1/-1"><h2>حسب الفئة</h2><table>${statHead("الفئة")}<tbody>
        ${CATS.map((c) => statLine(TABS.find((t) => t.id === c).label, rows.filter((r) => r.category === c), `data-go="${c}"`)).join("")}
        ${statLine("الإجمالي العام", rows, "", "tot")}</tbody></table></section>
      <section class="blk"><h2>حالة التسليم</h2>
        <div class="sbar">${STATUSES.map((s) => `<i style="width:${pct(rows.filter((r) => r.status === s).length, rows.length)}%;background:${ST_COLOR[s]}"></i>`).join("")}</div>
        <div class="slegend">${STATUSES.map((s) => `<span><span class="sq" style="background:${ST_COLOR[s]}"></span>${s}: <b class="num">${fmt(rows.filter((r) => r.status === s).length)}</b></span>`).join("")}</div>
      </section>
      <section class="blk" style="grid-column:1/-1"><h2>حسب الموقع <span class="gsum">اضغط على الموقع لعرض جهاته</span></h2><table>${statHead("الموقع")}<tbody>
        ${[...byLoc.entries()].sort((a, b) => b[1].length - a[1].length).map(([k, l]) => statLine(k, l, `data-loc="${esc(k)}"`)).join("")}
      </tbody></table></section>
    </div>`;
  }

  function logHTML() {
    return `<section class="blk"><h2>سجل العمليات <span class="gsum">آخر ${fmt(state.log.length)} عملية</span></h2>
      <ul class="log" style="padding:0 12px">${state.log.length ? state.log.map((l) => `<li><time>${fmtDT(l.created_at)}</time>
        <span><span class="act">${esc(l.action)}</span> — ${esc(l.recipient)} ${l.details ? `<span class="det">(${esc(l.details)})</span>` : ""}</span></li>`).join("")
        : '<li class="empty">لا توجد عمليات بعد</li>'}</ul></section>`;
  }

  /* ---------------- منطق الحفظ ---------------- */
  // يضبط الحالة والكمية المسلَّمة بشكل متسق عند التعديل
  function normalize(patch, prev) {
    const r = { ...prev, ...patch };
    if ("status" in patch) {
      for (const k of KINDS) {
        if (patch.status === "تم التسليم" && num(r[k.d]) < num(r[k.q])) r[k.d] = num(r[k.q]);
        if (patch.status === "بانتظار التسليم") r[k.d] = 0;
      }
    } else if (KINDS.some((k) => k.d in patch || k.q in patch)) {
      const d = totD(r), q = totQ(r);
      if (d === 0) { if (r.status !== "مؤجل") r.status = "بانتظار التسليم"; }
      else if (q > 0 && KINDS.every((k) => num(r[k.d]) >= num(r[k.q]))) r.status = "تم التسليم";
      else r.status = "تم التسليم جزئيًا";
    }
    if ((r.status === "تم التسليم" || r.status === "تم التسليم جزئيًا") && !r.delivered_at) r.delivered_at = today();
    if (r.status === "بانتظار التسليم") r.delivered_at = null;
    const out = {};
    for (const k of ["quantity", "quantity_small", "delivered_qty", "delivered_small", "status", "delivered_at"]) if (r[k] !== prev[k]) out[k] = r[k];
    return { ...patch, ...out };
  }
  // تجهيز جهة جديدة قبل إضافتها
  function prepNew(d) {
    const r = { ...d };
    for (const k of KINDS) { r[k.q] = num(d[k.q]); r[k.d] = num(d[k.d]); }
    if (!STATUSES.includes(r.status)) r.status = STATUSES[0];
    for (const k of KINDS) {
      if (r.status === "تم التسليم" && r[k.d] < r[k.q]) r[k.d] = r[k.q];
      if (r.status === "بانتظار التسليم") r[k.d] = 0;
    }
    if (r.status === "بانتظار التسليم") r.delivered_at = null;
    if ((r.status === "تم التسليم" || r.status === "تم التسليم جزئيًا") && !r.delivered_at) r.delivered_at = today();
    return r;
  }

  async function updateRow(id, patch, info, { quiet = false, undoable = true } = {}) {
    const prev = state.rows.find((r) => r.id === id); if (!prev) return;
    const full = normalize(patch, prev);
    const before = pick(prev, Object.keys(full));
    const scopeWasDone = scopeRows().length > 0 && scopeRows().every(isDone);
    try {
      const saved = await DB.update(id, full);
      Object.assign(prev, saved);
      DB.log({ recipient: prev.name, action: info.action, details: info.details || "" }).then(refreshLog);
      renderAll();
      flash(id);
      if (!quiet) toast(info.msg || "تم الحفظ ✓", undoable ? {
        undo: () => updateRow(id, before, { action: "تراجع", details: info.action }, { quiet: true, undoable: false }).then(() => toast("تم التراجع")),
      } : {});
      const s = scopeRows();
      if (!scopeWasDone && s.length && s.every(isDone)) { confetti(); toast("🎉 اكتمل التسليم لكل جهات هذه الورقة!"); }
    } catch (e) { fail(e); renderList(); }
  }

  async function refreshLog() {
    try { state.log = await DB.listLog(); if (state.tab === "log") renderSheet(); } catch {}
  }
  function flash(id, cls = "flash") {
    const tr = $(`#list tr[data-id="${id}"]`); if (!tr) return;
    tr.classList.remove(cls); void tr.offsetWidth; tr.classList.add(cls);
  }

  async function removeRow(id) {
    const row = state.rows.find((r) => r.id === id); if (!row) return;
    try {
      await DB.remove(id);
      state.rows = state.rows.filter((r) => r.id !== id);
      DB.log({ recipient: row.name, action: "حذف جهة", details: row.category }).then(refreshLog);
      renderAll();
      toast(`حُذفت «${row.name}»`, { undo: async () => {
        try {
          const rec = await DB.insert(pick(row, FIELDS));
          state.rows.push(rec); state.rows.sort((a, b) => a.id - b.id);
          DB.log({ recipient: rec.name, action: "استعادة جهة", details: rec.category }).then(refreshLog);
          renderAll(); flash(rec.id, "newr"); toast("تمت الاستعادة");
        } catch (e) { fail(e); }
      } });
    } catch (e) { fail(e); }
  }

  async function deliverGroup(g) {
    const list = filtered().filter((r) => (locKey(r) || "بدون موقع") === g && !isDone(r));
    if (!list.length || !confirm(`تسجيل تسليم ${list.length} جهة في «${g}» بالكامل؟`)) return;
    const before = list.map((r) => ({ id: r.id, ...pick(r, ["status", "delivered_qty", "delivered_small", "delivered_at"]) }));
    try {
      for (const r of list) Object.assign(r, await DB.update(r.id, normalize({ status: "تم التسليم" }, r)));
      DB.log({ recipient: g, action: "تسليم جماعي", details: `${list.length} جهة` }).then(refreshLog);
      renderAll(); confetti();
      toast(`✓ تم تسليم ${fmt(list.length)} جهة في ${g}`, { undo: async () => {
        try {
          for (const b of before) { const { id, ...p } = b; const r = state.rows.find((x) => x.id === id); if (r) Object.assign(r, await DB.update(id, p)); }
          DB.log({ recipient: g, action: "تراجع", details: "تسليم جماعي" }).then(refreshLog);
          renderAll(); toast("تم التراجع");
        } catch (e) { fail(e); }
      } });
    } catch (e) { fail(e); reload(); }
  }

  /* ---------------- أحداث الورقة ---------------- */
  const sheet = $("#sheet");
  const LABELS = { name: "تعديل الاسم", type: "تعديل النوع", location: "تعديل الموقع", quantity: "تعديل كمية الكبير", quantity_small: "تعديل كمية الصغير", delivered_qty: "تسليم تقويم كبير", delivered_small: "تسليم تقويم صغير", status: "تغيير الحالة", receiver: "تسجيل المستلم", notes: "تعديل الملاحظات" };

  sheet.addEventListener("input", (e) => { if (e.target.id === "q") { state.q = e.target.value; renderList(); } });
  sheet.addEventListener("change", (e) => {
    const t = e.target;
    if (t.id === "fStatus") { state.fStatus = t.value; return renderList(); }
    if (t.id === "fLoc") { state.fLoc = t.value; return renderList(); }
    const tr = t.closest("tr[data-id]"); if (!tr || !t.dataset.f) return;
    const id = Number(tr.dataset.id), f = t.dataset.f, row = state.rows.find((r) => r.id === id);
    if (!row) return;
    const v = NUMF.has(f) ? num(t.value) : t.value.trim();
    const old = NUMF.has(f) ? num(row[f]) : row[f] ?? "";
    if (String(v) === String(old)) return;
    if (f === "name" && !v) { t.value = row.name; return toast("الاسم لا يمكن أن يكون فارغاً", { err: true }); }
    const show = (x) => (NUMF.has(f) ? fmt(x) : x || "—");
    updateRow(id, { [f]: v }, { action: LABELS[f], details: `${show(old)} ← ${show(v)}` });
  });
  sheet.addEventListener("keydown", (e) => {
    if (!e.target.matches("input.cell")) return;
    if (e.key === "Enter") { e.preventDefault(); e.target.blur(); }
    if (e.key === "Escape") renderList();
  });

  let delAsk = null;
  const resetDel = (b) => { b.classList.remove("ask"); b.innerHTML = '<svg class="i"><use href="#i-del"/></svg>'; };
  sheet.addEventListener("click", (e) => {
    const t = e.target;
    const tr = t.closest("tr[data-id]");
    const id = tr ? Number(tr.dataset.id) : null;
    const row = id ? state.rows.find((r) => r.id === id) : null;

    if (t.closest("#clearf")) { state.q = state.fStatus = state.fLoc = ""; return renderSheet(); }
    const th = t.closest("th[data-sort]");
    if (th) {
      const k = th.dataset.sort;
      state.sort = state.sort.key !== k ? { key: k, dir: 1 } : state.sort.dir > 0 ? { key: k, dir: -1 } : { key: "", dir: 1 };
      return renderList();
    }
    if (t.closest("[data-tick]") && row) {
      t.closest("[data-tick]").classList.add("tickpop");
      const to = isDone(row) ? "بانتظار التسليم" : "تم التسليم";
      return updateRow(id, { status: to }, { action: "تغيير الحالة", details: `${row.status} ← ${to}`, msg: isDone(row) ? `أُلغي تسليم «${row.name}»` : `✓ تم تسليم «${row.name}»` });
    }
    const del = t.closest("[data-del]");
    if (del && row) {
      if (delAsk === del) { delAsk = null; return removeRow(id); }
      $$(".del.ask").forEach(resetDel);
      delAsk = del; del.classList.add("ask"); del.textContent = "حذف؟";
      setTimeout(() => { if (delAsk === del) { delAsk = null; resetDel(del); } }, 3000);
      return;
    }
    if (t.closest("[data-open]") && row) return openEdit(row);
    if (t.closest("[data-editloc]") && row) {
      const td = t.closest("td.lc");
      td.innerHTML = locCell(row, cleanLoc(row.location), true);
      const inp = $("input", td); inp.focus(); inp.select();
      inp.addEventListener("blur", () => setTimeout(() => { if (inp.isConnected && inp.value.trim() === cleanLoc(row.location)) td.innerHTML = locCell(row, cleanLoc(row.location)); }, 150), { once: true });
      return;
    }
    const add = t.closest("[data-add]");
    if (add) return openEdit(null, { location: add.dataset.add && add.dataset.add !== "بدون موقع" ? add.dataset.add : "" });
    const all = t.closest("[data-all]");
    if (all) return deliverGroup(all.dataset.all);
    const h2 = t.closest(".blk[data-g] > h2");
    if (h2 && (t.closest(".fold") || isMobile())) {
      const blk = h2.parentElement, g = blk.dataset.g;
      blk.classList.toggle("closed");
      blk.classList.contains("closed") ? state.closed.add(g) : state.closed.delete(g);
      return;
    }
    const go = t.closest("[data-go]"); if (go) return setTab(go.dataset.go);
    const loc = t.closest("[data-loc]");
    if (loc) {
      state.tab = "all"; pref.set("tab", "all");
      state.q = ""; state.fStatus = ""; state.fLoc = loc.dataset.loc === "بدون موقع" ? "" : loc.dataset.loc;
      return renderAll(true);
    }
  });

  /* ---------------- نافذة التفاصيل / الإضافة ---------------- */
  const mEdit = $("#m-edit"), form = $("#ed-form");
  function setEdStatus(s) {
    state.edStatus = s;
    $("#ed-status").innerHTML = STATUSES.map((x) => `<button type="button" data-s="${x}" aria-pressed="${x === s}">${ST_SHORT[x]}</button>`).join("");
  }
  $("#ed-status").addEventListener("click", (e) => {
    const b = e.target.closest("[data-s]"); if (!b) return;
    const s = b.dataset.s; setEdStatus(s);
    for (const k of KINDS) {
      const q = num(form.elements[k.q].value);
      if (s === "تم التسليم" && num(form.elements[k.d].value) < q) form.elements[k.d].value = q;
      if (s === "بانتظار التسليم") form.elements[k.d].value = 0;
    }
    if (s === "بانتظار التسليم") form.elements.delivered_at.value = "";
    if ((s === "تم التسليم" || s === "تم التسليم جزئيًا") && !form.elements.delivered_at.value) form.elements.delivered_at.value = today();
  });
  function openEdit(row, preset = {}) {
    state.editingId = row ? row.id : null;
    $("#ed-title").textContent = row ? "تفاصيل الجهة" : "إضافة جهة جديدة";
    $("#ed-del").hidden = !row || !isAdmin(); $("#ed-map").hidden = !row || noLoc(row);
    for (const k of KINDS) form.elements[k.q].readOnly = !!row && !isAdmin();
    $("#ed-qhint").hidden = !row || isAdmin();
    $("#ed-err").textContent = "";
    const cat = CATS.includes(state.tab) ? state.tab : CATS[0];
    const base = row || { category: cat, type: cat, quantity: "", quantity_small: "", delivered_qty: "", delivered_small: "", status: STATUSES[0], ...preset };
    for (const f of FIELDS) if (form.elements[f]) form.elements[f].value = (f === "location" ? cleanLoc(base[f]) : base[f]) ?? "";
    setEdStatus(base.status || STATUSES[0]);
    if (row) $("#ed-map").href = mapUrl(row);
    mEdit.hidden = false;
    if (!row) setTimeout(() => form.elements.name.focus(), 30);
  }
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const d = {};
    for (const f of FIELDS) if (form.elements[f]) d[f] = form.elements[f].value.trim();
    d.status = state.edStatus;
    if (!state.editingId) d.type = d.category;
    for (const f of NUMF) d[f] = num(d[f]);
    d.delivered_at = d.delivered_at || null;
    if (!d.name) { $("#ed-err").textContent = "اكتب اسم الجهة"; return form.elements.name.focus(); }

    if (state.editingId) {
      const prev = state.rows.find((r) => r.id === state.editingId);
      if (!isAdmin()) for (const k of KINDS) d[k.q] = num(prev[k.q]);
      const changed = Object.fromEntries(Object.entries(d).filter(([k, v]) => String(v ?? "") !== String((NUMF.has(k) ? num(prev[k]) : prev[k]) ?? "")));
      mEdit.hidden = true;
      if (!Object.keys(changed).length) return;
      await updateRow(prev.id, changed, { action: "تعديل البيانات", details: `${d.status} · كبير ${fmt(d.delivered_qty)}/${fmt(d.quantity)} · صغير ${fmt(d.delivered_small)}/${fmt(d.quantity_small)}` });
      return;
    }
    if (state.rows.some((r) => r.name === d.name && r.category === d.category)) { $("#ed-err").textContent = "توجد جهة بنفس الاسم في هذه الفئة"; return; }
    try {
      const rec = await DB.insert(prepNew(d));
      state.rows.push(rec);
      DB.log({ recipient: rec.name, action: "إضافة جهة", details: `${rec.category} · كبير ${fmt(rec.quantity)} · صغير ${fmt(rec.quantity_small)}` }).then(refreshLog);
      mEdit.hidden = true;
      if (CATS.includes(state.tab) && state.tab !== rec.category) setTab(rec.category); else renderAll();
      flash(rec.id, "newr");
      $(`#list tr[data-id="${rec.id}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
      toast("تمت إضافة الجهة ✓");
    } catch (err) { $("#ed-err").textContent = err.message || "تعذّر الحفظ"; }
  });
  $("#ed-del").addEventListener("click", () => {
    const row = state.rows.find((r) => r.id === state.editingId); if (!row) return;
    if (!confirm(`حذف «${row.name}»؟`)) return;
    mEdit.hidden = true; removeRow(row.id);
  });

  // إغلاق النوافذ
  $$(".mback").forEach((m) => m.addEventListener("click", (e) => { if (e.target === m || e.target.closest("[data-close]")) m.hidden = true; }));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") { $$(".mback").forEach((m) => (m.hidden = true)); closeMenu(); } });
  $("#fab").addEventListener("click", () => openEdit(null));

  /* ---------------- الشريط العلوي ---------------- */
  function syncMode() { $$("#mode button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.m === state.mode))); }
  $("#mode").addEventListener("click", (e) => {
    const b = e.target.closest("[data-m]"); if (!b) return;
    state.mode = b.dataset.m; pref.set("mode", state.mode); syncMode();
    if (!isSheetTab()) setTab("all"); else renderList();
  });
  let scale = pref.get("scale", "m");
  const applyScale = () => (document.documentElement.dataset.scale = scale);
  $$(".fsz").forEach((el) => el.addEventListener("click", (e) => {
    const b = e.target.closest("[data-fs]"); if (!b) return; e.stopPropagation();
    scale = SCALES[Math.min(SCALES.length - 1, Math.max(0, SCALES.indexOf(scale) + Number(b.dataset.fs)))];
    pref.set("scale", scale); applyScale();
  }));
  const menu = $("#menu"), more = $("#more");
  function closeMenu() { menu.hidden = true; more.setAttribute("aria-expanded", "false"); }
  more.addEventListener("click", (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; more.setAttribute("aria-expanded", String(!menu.hidden)); });
  document.addEventListener("click", (e) => { if (!e.target.closest(".menu-w")) closeMenu(); });
  $("#print").addEventListener("click", () => { closeMenu(); window.print(); });

  /* ---------------- Excel: تصدير واستيراد ---------------- */
  $("#export").addEventListener("click", () => {
    closeMenu();
    if (!window.XLSX) return toast("مكتبة Excel لم تُحمَّل بعد، حاول مجدداً", { err: true });
    const wb = XLSX.utils.book_new();
    const add = (name, aoa, widths) => {
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      ws["!cols"] = widths.map((w) => ({ wch: w })); ws["!views"] = [{ RTL: true }];
      XLSX.utils.book_append_sheet(wb, ws, name);
      return ws;
    };
    const line = (l, list) => [l, list.length, list.filter(isDone).length,
      sum(list, "quantity"), sum(list, "delivered_qty"), sum(list, "quantity_small"), sum(list, "delivered_small"),
      Math.max(0, sum(list, "quantity") - sum(list, "delivered_qty")) + Math.max(0, sum(list, "quantity_small") - sum(list, "delivered_small"))];
    add("الإحصائيات", [["الفئة", "عدد الجهات", "المستلمة", "كبير", "كبير مسلَّم", "صغير", "صغير مسلَّم", "المتبقي"],
      ...CATS.map((c) => line(c, state.rows.filter((r) => r.category === c))), line("الإجمالي العام", state.rows)], [18, 12, 10, 8, 10, 8, 10, 10]);
    const head = ["م", "اسم الجهة", "التصنيف", "المدينة", "رابط الموقع", "كبير", "كبير مسلَّم", "صغير", "صغير مسلَّم", "حالة التسليم", "المستلم", "تاريخ التسليم", "ملاحظات"];
    for (const c of CATS) {
      const list = state.rows.filter((r) => r.category === c);
      const ws = add(TABS.find((t) => t.id === c).label, [head, ...list.map((r, i) => [i + 1, r.name, r.type, cleanLoc(r.location), mapUrl(r) ? "افتح الموقع" : "", num(r.quantity), num(r.delivered_qty), num(r.quantity_small), num(r.delivered_small), r.status, r.receiver, r.delivered_at || "", r.notes])],
        [5, 40, 20, 12, 14, 7, 9, 7, 9, 16, 18, 13, 30]);
      list.forEach((r, i) => { const cell = ws[XLSX.utils.encode_cell({ r: i + 1, c: 4 })]; if (cell) cell.l = { Target: mapUrl(r) }; });
    }
    add("سجل العمليات", [["الوقت", "العملية", "الجهة", "التفاصيل"], ...state.log.map((l) => [fmtDT(l.created_at), l.action, l.recipient, l.details])], [20, 16, 40, 30]);
    XLSX.writeFile(wb, `taqweem-2027-${today()}.xlsx`);
  });

  $("#admin-toggle").addEventListener("click", () => { closeMenu(); isAdmin() ? adminLogout() : adminLogin(); });
  $("#import-open").addEventListener("click", () => { closeMenu(); $("#imp-msg").textContent = ""; $("#m-import").hidden = false; });
  $("#imp-file").addEventListener("change", async (e) => {
    const file = e.target.files[0]; e.target.value = ""; if (!file) return;
    const msg = $("#imp-msg");
    if (!window.XLSX) return (msg.textContent = "مكتبة Excel لم تُحمَّل بعد");
    msg.textContent = "جارٍ القراءة…";
    try {
      const wb = XLSX.read(await file.arrayBuffer());
      const found = [];
      for (const sn of wb.SheetNames) {
        const cat = CATS.find((c) => sn.trim() === c) || { "حكومي": CATS[0], "خاص": CATS[1], "الشركات": CATS[1], "مستشفيات": CATS[2] }[sn.trim()];
        if (!cat) continue;
        const ws = wb.Sheets[sn];
        const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "", raw: false, blankrows: true });
        const hi = aoa.findIndex((r) => r.some((c) => /^اسم (الجهة|المستشفى)/.test(String(c).trim())));
        if (hi < 0) continue;
        const h = aoa[hi].map((c) => String(c).trim()), col = (re) => h.findIndex((c) => re.test(c));
        const ci = { name: col(/^اسم (الجهة|المستشفى)/), type: col(/التصنيف|نوع/), sector: col(/القطاع/), spec: col(/التخصص/),
          city: col(/المدينة|موقع الجهة/), link: col(/رابط/), q: col(/^كبير$|^الكمية/), qs: col(/^صغير$/), st: col(/حالة/), notes: col(/ملاحظات/) };
        const range = XLSX.utils.decode_range(ws["!ref"]);
        aoa.slice(hi + 1).forEach((r, k) => {
          const name = String(r[ci.name] || "").trim(); if (!name) return;
          const at = (i) => (i >= 0 ? String(r[i] ?? "").trim() : "");
          const lc = ci.link >= 0 ? ws[XLSX.utils.encode_cell({ r: range.s.r + hi + 1 + k, c: range.s.c + ci.link })] : null;
          const nc = ws[XLSX.utils.encode_cell({ r: range.s.r + hi + 1 + k, c: range.s.c + ci.name })];
          const link = String(lc?.l?.Target || nc?.l?.Target || (isLink(at(ci.link)) ? at(ci.link) : "")).replace(/&amp;/g, "&");
          const st = at(ci.st);
          found.push({ category: cat, name, type: at(ci.type) || [at(ci.sector), at(ci.spec)].filter(Boolean).join(" · "),
            quantity: ci.q >= 0 ? num(r[ci.q]) : 0, quantity_small: ci.qs >= 0 ? num(r[ci.qs]) : 0, status: STATUSES.includes(st) ? st : STATUSES[0],
            location: at(ci.city), map_url: isLink(link) ? link : "", notes: at(ci.notes) });
        });
      }
      if (!found.length) { msg.textContent = "لم أجد أوراق «الجهات الحكومية» أو «الشركات الكبرى» أو «المستشفيات» في الملف."; return; }
      const fresh = [], qUpd = [];
      for (const f of found) {
        const ex = state.rows.find((r) => r.name === f.name && r.category === f.category);
        if (!ex) fresh.push(f);
        else {
          const p = {};
          for (const k of ["quantity", "quantity_small"]) if (f[k] && f[k] !== num(ex[k])) p[k] = f[k];
          if (f.map_url && f.map_url !== (ex.map_url || "")) p.map_url = f.map_url;
          if (Object.keys(p).length) qUpd.push([ex, p]);
        }
      }
      if (!fresh.length && !qUpd.length) { msg.textContent = `وجدت ${fmt(found.length)} جهة، ولا يوجد جديد أو تغيير.`; return; }
      msg.textContent = `جارٍ الحفظ…`;
      for (const f of fresh) state.rows.push(await DB.insert(prepNew(f)));
      for (const [ex, p] of qUpd) Object.assign(ex, await DB.update(ex.id, ("quantity" in p || "quantity_small" in p) ? normalize(p, ex) : p));
      DB.log({ recipient: file.name, action: "استيراد من Excel", details: `${fresh.length} جهة جديدة · ${qUpd.length} جهة محدَّثة` }).then(refreshLog);
      renderAll();
      msg.textContent = `✓ أُضيفت ${fmt(fresh.length)} جهة جديدة، وحُدِّثت بيانات ${fmt(qUpd.length)} جهة.`;
    } catch (err) { console.error(err); msg.textContent = "تعذّر قراءة الملف: " + (err.message || err); }
  });

  /* ---------------- العرض العام ---------------- */
  function fillDatalists() {
    const uniq = (f) => [...new Set(state.rows.map(f).filter(Boolean))].sort((a, b) => a.localeCompare(b, "ar"));
    $("#dl-loc").innerHTML = uniq((r) => r.location).map((v) => `<option value="${esc(v)}">`).join("");
    $("#dl-type").innerHTML = uniq((r) => r.type).map((v) => `<option value="${esc(v)}">`).join("");
  }
  function renderAll(anim = false) {
    renderAlerts(); renderSum(); renderTabs(); fillDatalists();
    if (anim || !isSheetTab() || !$("#list")) renderSheet(anim);
    else renderList();
  }
  async function reload() {
    try {
      [state.rows, state.log] = await Promise.all([DB.list(), DB.listLog()]);
      renderAll();
    } catch (e) { console.error(e); toast("تعذّر تحميل البيانات: " + (e.message || e), { err: true }); }
  }

  /* ---------------- البدء ---------------- */
  applyScale(); syncMode(); syncAdmin();
  $("#orgName").textContent = CFG.ORG_NAME || "";
  $("#sheet").innerHTML = '<div class="empty">جارٍ التحميل…</div>';
  (async () => {
    DB = await pickStore();
    const c = $("#conn");
    c.className = "conn " + DB.mode;
    c.innerHTML = `<span>${DB.mode === "online" ? "متصل" : "وضع تجريبي"}</span>`;
    c.title = DB.mode === "online" ? "البيانات محفوظة في قاعدة البيانات" : "البيانات محفوظة في هذا المتصفح فقط — اربط قاعدة بيانات من Vercel";
    try { [state.rows, state.log] = await Promise.all([DB.list(), DB.listLog()]); }
    catch (e) { toast(e.message, { err: true }); }
    renderAll(true);
    DB.subscribe(reload);
  })();
})();
