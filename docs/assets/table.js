import {
  boot, loadLoans, readFilters, writeFilters, applyFilters, rowsForStatus, esc, int, pct, money, monthYear,
  propertyUrl, STATE_NAMES, ASSET_TYPES,
} from "./core.js";
import { mountFilters, describeFilters, clearFilter } from "./filters.js";
import { exportRows } from "./export.js";
import { parse, wireAsk } from "./ask.js";
import { screens, watch, refi, columns, refiSavings, refiScore, copyLink, mailLink, toast } from "./store.js";

const STEP = 150;
const f = readFilters();
let data = null, rows = [], shown = STEP, side = null, rate = refi.get();

/* ---------- columns ---------- */
const COLS = [
  { id: "star", label: "", fixed: true, cell: (r) => `<button type="button" class="star ${watch.has(r.fha) ? "on" : ""}" data-star="${r.fha}" aria-label="${watch.has(r.fha) ? "Remove from" : "Add to"} watchlist" title="Watchlist">${watch.has(r.fha) ? "★" : "☆"}</button>` },
  { id: "name", label: "Property", fixed: true, sort: "name", cell: (r) => `<a class="pname" href="${propertyUrl(r)}">${esc(r.name || "(no name)")}</a>${r.prior_n ? ` <span class="faint small" title="Earlier FHA loans on this property">· ${r.prior_n} earlier</span>` : ""}` },
  { id: "city", label: "City", sort: "city", nowrap: 1, cell: (r) => esc(r.city || "—") },
  { id: "st", label: "State", sort: "st", cell: (r) => esc(r.st || "—") },
  { id: "status", label: "Status", sort: "status", when: () => f.status === "All", cell: (r) => (r.status === "Active" ? "Active" : `<span class="muted">Paid off</span>`) },
  { id: "county", label: "County", sort: "county", cell: (r) => esc(r.county || "—") },
  { id: "units", label: "Units", r: 1, sort: "units", cell: (r) => int(r.units) },
  { id: "biz", label: "Type", sort: "biz", cell: (r) => esc(ASSET_TYPES[r.biz] || r.biz || "—") },
  { id: "program", label: "Program", sort: "program", nowrap: 1, cell: (r) => esc(r.program) },
  { id: "rate", label: "Rate", r: 1, sort: "rate", cell: (r) => pct(r.rate) },
  { id: "upb", label: "Balance", r: 1, sort: "upb", act: 1, cell: (r) => money(r.upb) },
  { id: "orig", label: "Original", r: 1, sort: "orig", cell: (r) => money(r.orig) },
  { id: "endorsed", label: "Endorsed", sort: "endorsed", nowrap: 1, cell: (r) => monthYear(r.endorsed) },
  { id: "maturity", label: "Matures", sort: "maturity", nowrap: 1, cell: (r) => monthYear(r.maturity) },
  { id: "hap_exp", label: "HAP ends", sort: "hap_exp", act: 1, nowrap: 1, cell: (r) => (r.hap_exp ? monthYear(r.hap_exp) : `<span class="faint">—</span>`) },
  { id: "savings", label: "Refi savings / yr", r: 1, sort: "savings", act: 1, cell: (r) => { const s = r.savings; return s == null || s <= 0 ? `<span class="faint" title="${s != null && s <= 0 ? "Already at or below today's rate" : ""}">—</span>` : `<span class="good">${money(s)}</span>`; } },
  { id: "score", label: "Refi score", r: 1, sort: "score", act: 1, cell: (r) => (r.score == null ? `<span class="faint">—</span>` : r.score) },
  { id: "term_date", label: "Paid off", sort: "term_date", term: 1, nowrap: 1, cell: (r) => monthYear(r.term_date) },
  { id: "term_type", label: "How", sort: "term_type", term: 1, cell: (r) => esc(r.term_type || "—") },
  { id: "dist", label: "Miles", r: 1, sort: "dist", when: () => !!f.near, cell: (r) => (r.dist == null ? "—" : r.dist.toFixed(1)) },
  { id: "servicer", label: "Servicer", sort: "servicer", nowrap: 1, cell: (r) => `<span class="muted">${esc(r.servicer || "—")}</span>` },
  { id: "reac", label: "REAC", sort: "reac", act: 1, cell: (r) => esc(r.reac || "—") },
  { id: "mgmt", label: "Management", sort: "mgmt", act: 1, cell: (r) => `<span class="muted">${esc(r.mgmt || "—")}</span>` },
  { id: "links", label: "Also in", act: 1, nowrap: 1, cell: (r) => [
    r.pbs8 ? `<a class="ext" href="${esc(r.pbs8)}" target="_blank" rel="noopener">PBS8 ↗</a>` : "",
    r.rd515 ? `<a class="ext" href="https://cml97.github.io/usda-515-atlas/detail.html?id=${encodeURIComponent(r.rd515)}" target="_blank" rel="noopener">515 Atlas ↗</a>` : "",
    r.mkt ? `<a class="ext" href="property.html?fha=${encodeURIComponent(r.fha)}&st=${encodeURIComponent(r.st)}#tools" title="LoanID, Owner 360${r.st === "DC" ? ", TOPA" : ""}">LoanID…</a>` : "",
  ].filter(Boolean).join(" · ") },
];
const DEFAULT_COLS = ["city", "st", "units", "program", "rate", "upb", "maturity", "hap_exp", "savings", "term_date", "term_type", "servicer", "links"];
let visible = new Set(columns.get(DEFAULT_COLS));
// People who saved a column choice before City and State existed still get them.
if (!localStorage.getItem("fha.cols.v2")) { visible.add("city"); visible.add("st"); try { localStorage.setItem("fha.cols.v2", "1"); } catch { /* fine */ } }

function cols() {
  return COLS.filter((c) => {
    if (c.when && !c.when()) return false;
    if (!c.fixed && !c.when && !visible.has(c.id)) return false;
    if (c.act && f.status === "Terminated") return false;
    if (c.term && f.status === "Active") return false;
    return true;
  });
}

/* ---------- data shaping ---------- */
function decorate(list) {
  for (const r of list) { r.savings = refiSavings(r, rate); r.score = refiScore(r, rate); }
}

function sortRows() {
  const k = f.sort, dir = f.dir === "asc" ? 1 : -1;
  rows.sort((a, b) => {
    let x = a[k], y = b[k];
    if (k === "reac") { x = parseInt(x, 10); y = parseInt(y, 10); if (isNaN(x)) x = null; if (isNaN(y)) y = null; }
    if (x == null && y == null) return 0;
    if (x == null) return 1;
    if (y == null) return -1;
    return (typeof x === "number" ? x - y : String(x).localeCompare(String(y))) * dir;
  });
}

function update() {
  rows = applyFilters(rowsForStatus(data, f.status), f);
  decorate(rows);
  sortRows();
  shown = STEP;
  paintTitle(); paintTable(); paintBanner();
  side?.setCounts(statusCounts());
}

function statusCounts() {
  const a = applyFilters(data.active, { ...f, status: "Active" }).length;
  const t = data.terminated ? applyFilters(data.terminated, { ...f, status: "Terminated" }).length : null;
  return { Active: a, Terminated: t, All: t == null ? null : a + t };
}

/* ---------- title and summary ---------- */
function derivedTitle() {
  const where = f.states.length === 1 ? STATE_NAMES[f.states[0]] || f.states[0] : f.states.length ? f.states.join(", ") : "";
  const what = f.status === "Terminated" ? "Paid-off loans" : f.status === "All" ? "All loans" : "Active loans";
  if (f.near) return `${what} near ${f.near.split(",").slice(3).join(",")}`;
  return where ? `${what} in ${where}` : f.status === "Active" ? "All active loans" : what;
}
const currentName = () => f.screen || screens.find(location.hash.replace(/^#/, ""))?.name || (f.q && !describeFilters(f).some((x) => x.key !== "q") ? `Search: "${f.q}"` : derivedTitle());

function paintActive() {
  const el = document.getElementById("active-filters");
  const list = describeFilters(f);
  el.hidden = !list.length;
  el.innerHTML = list.length ? `${list.map((x) => `<span class="pill">${esc(x.label)}<button type="button" data-clear-filter="${x.key}" aria-label="Remove ${esc(x.label)}">×</button></span>`).join("")}
    <button type="button" class="btn btn-small" data-clear-filter="all">Reset all</button>` : "";
}

function paintTitle() {
  paintActive();
  const name = currentName();
  document.getElementById("title").textContent = name;
  document.title = `${name} · FHA Loan Atlas`;
  const act = rows.filter((r) => r.status === "Active");
  const upb = act.reduce((s, r) => s + (r.upb || 0), 0);
  const wtd = upb ? act.reduce((s, r) => s + (r.rate || 0) * (r.upb || 0), 0) / upb : null;
  const units = rows.reduce((s, r) => s + (r.units || 0), 0);
  const parts = [`${int(rows.length)} loans`];
  if (act.length) parts.push(`${money(upb)} balance`, `${pct(wtd)} weighted rate`);
  else parts.push(`${money(rows.reduce((s, r) => s + (r.orig || 0), 0))} original amount`);
  parts.push(`${int(units)} units`);
  const s8 = act.filter((r) => r.pbs8).length;
  if (s8) parts.push(`${int(s8)} with Section 8`);
  document.getElementById("summary").textContent = parts.join(" · ");
}

/* ---------- table ---------- */
function paintTable() {
  const c = cols();
  const slice = rows.slice(0, shown);
  document.getElementById("table").innerHTML = `
    <thead><tr>${c.map((col) => `<th class="${col.sort ? "sortable" : ""} ${col.r ? "r" : ""} ${f.sort === col.sort ? "sorted" : ""}" ${col.sort ? `data-sort="${col.sort}"` : ""} ${f.sort === col.sort ? `aria-sort="${f.dir === "asc" ? "ascending" : "descending"}"` : ""}>${col.label}${f.sort === col.sort ? (f.dir === "asc" ? " ↑" : " ↓") : ""}</th>`).join("")}</tr></thead>
    <tbody>${slice.length ? slice.map((r) => `<tr class="row-link" data-href="${propertyUrl(r)}">${c.map((col) => `<td class="${col.r ? "r num" : ""} ${col.nowrap ? "nowrap" : ""}">${col.cell(r)}</td>`).join("")}</tr>`).join("")
      : `<tr><td colspan="${c.length}" class="empty">No loans match. Try removing a filter on the left.</td></tr>`}</tbody>`;
  document.getElementById("showing").textContent = rows.length ? `Showing ${int(Math.min(shown, rows.length))} of ${int(rows.length)}` : "";
  const more = document.getElementById("more");
  more.hidden = rows.length <= shown;
  more.textContent = `Show ${int(Math.min(STEP, rows.length - shown))} more`;
  document.getElementById("foot-note").textContent = (visible.has("savings") || visible.has("score")) && f.status !== "Terminated"
    ? `Refi savings compare HUD's current principal and interest with today's balance re-amortized at ${rate.toFixed(2)}% over the same remaining term, before MIP and closing costs. Refi score (0–100) weighs the rate gap most, then loan size, then time left. HUD's balance is its scheduled figure and can differ from the actual.`
    : "";
}

/* ---------- shared links ---------- */
function paintBanner() {
  const b = document.getElementById("banner");
  const hash = location.hash.replace(/^#/, "");
  const mine = watch.fhas();
  if (f.watch.length && f.screen !== "My watchlist") {
    const missing = f.watch.filter((x) => !mine.includes(x)).length;
    b.innerHTML = missing ? `<div class="banner">Someone shared a watchlist of ${int(f.watch.length)} loans with you. <button type="button" class="btn" data-banner="add-watch">Add ${int(missing)} to my watchlist</button></div>` : "";
    return;
  }
  if (f.screen && f.screen !== "My watchlist" && !screens.list().some((s) => s.name === f.screen && s.hash === hash)) {
    b.innerHTML = `<div class="banner">Shared screen: <b>${esc(f.screen)}</b>. <button type="button" class="btn" data-banner="save-shared">Save to my screens</button></div>`;
    return;
  }
  b.innerHTML = "";
}

function shareUrl(extra = {}) {
  const p = new URLSearchParams(location.hash.replace(/^#/, ""));
  for (const [k, v] of Object.entries(extra)) v === "" ? p.delete(k) : p.set(k, v);
  return `${location.origin}${location.pathname}#${p.toString()}`;
}

/* ---------- menus ---------- */
const menu = () => document.getElementById("menu");
function openMenu(kind, force = false) {
  const m = menu();
  if (!force && !m.hidden && m.dataset.kind === kind) { m.hidden = true; return; }
  m.dataset.kind = kind;
  if (kind === "save") {
    const suggestion = f.screen && f.screen !== "My watchlist" ? f.screen : derivedTitle();
    m.innerHTML = `<h3>Save this screen</h3><span class="small muted">Keeps these filters and the sort under a name in your sidebar.</span>
      <input class="inp" id="save-name" value="${esc(suggestion)}" aria-label="Screen name"><div class="row"><button type="button" class="btn btn-dark" data-menu="save">Save</button><button type="button" class="btn" data-menu="close">Cancel</button></div>`;
    m.hidden = false;
    const i = document.getElementById("save-name"); i.focus(); i.select();
  } else if (kind === "share") {
    const name = currentName();
    const wl = watch.fhas();
    m.innerHTML = `<h3>Share</h3>
      <button type="button" class="btn" data-menu="copy">Copy link to this screen</button>
      <a class="btn" href="${esc(mailLink(shareUrl({ screen: name }), `FHA Loan Atlas: ${name}`))}">Email a link</a>
      ${wl.length ? `<button type="button" class="btn" data-menu="copy-watch">Copy link to my watchlist (${int(wl.length)})</button>` : ""}
      <span class="small muted">Anyone at Greysteel with the link sees the same loans and can save the screen to their own sidebar.</span>`;
    m.hidden = false;
  } else if (kind === "columns") {
    const optional = COLS.filter((c) => !c.fixed && !c.when);
    m.innerHTML = `<h3>Columns</h3>${optional.map((c) => `<label class="check"><input type="checkbox" data-col="${c.id}" ${visible.has(c.id) ? "checked" : ""}><span>${c.label}</span>${c.act ? `<span class="n">active only</span>` : c.term ? `<span class="n">paid off only</span>` : ""}</label>`).join("")}
      <div class="row"><button type="button" class="btn" data-menu="cols-default">Reset</button><button type="button" class="btn btn-dark" data-menu="close">Done</button></div>`;
    m.hidden = false;
  }
}

document.getElementById("actions").addEventListener("click", async (e) => {
  const t = e.target;
  if (t.closest("#btn-save")) return openMenu("save");
  if (t.closest("#btn-share")) return openMenu("share");
  if (t.closest("#btn-columns")) return openMenu("columns");
  if (t.closest("#btn-export")) {
    const name = `FHA Loans - ${currentName().replace(/[^\w ,.-]/g, "")} - ${new Date().toISOString().slice(0, 10)}.xlsx`;
    return exportRows(rows, name, f.status, rate);
  }
  const a = t.closest("[data-menu]")?.dataset.menu;
  if (!a) return;
  if (a === "close") { menu().hidden = true; return; }
  if (a === "save") {
    const name = document.getElementById("save-name").value.trim();
    if (!name) return;
    f.screen = name;
    writeFilters(f);
    screens.save(name, location.hash.replace(/^#/, ""));
    menu().hidden = true;
    side.render(); paintTitle(); paintBanner();
    toast(`Saved "${name}" to your screens.`);
  }
  if (a === "copy") { await copyLink(shareUrl({ screen: currentName() }), "Link to this screen"); menu().hidden = true; }
  if (a === "copy-watch") {
    const url = `${location.origin}${location.pathname}#status=All&watch=${watch.fhas().join("|")}&screen=${encodeURIComponent("Shared watchlist")}`;
    await copyLink(url, "Watchlist link");
    menu().hidden = true;
  }
  if (a === "cols-default") { visible = new Set(DEFAULT_COLS); columns.set([...visible]); openMenu("columns", true); paintTable(); }
});
document.getElementById("actions").addEventListener("change", (e) => {
  const id = e.target.dataset.col;
  if (!id) return;
  e.target.checked ? visible.add(id) : visible.delete(id);
  columns.set([...visible]);
  paintTable();
});
document.getElementById("actions").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.id === "save-name") { e.preventDefault(); document.querySelector('[data-menu="save"]').click(); }
});
document.addEventListener("click", (e) => { const m = menu(); if (!m.hidden && e.target.isConnected && !e.target.closest("#actions")) m.hidden = true; });

document.getElementById("banner").addEventListener("click", (e) => {
  const a = e.target.closest("[data-banner]")?.dataset.banner;
  if (a === "add-watch") {
    watch.addMany(data.active.concat(data.terminated || []).filter((r) => f.watch.includes(r.fha)));
    toast("Added to your watchlist."); side.render(); paintBanner(); paintTable();
  }
  if (a === "save-shared") {
    screens.save(f.screen, location.hash.replace(/^#/, ""));
    toast(`Saved "${f.screen}" to your screens.`); side.render(); paintBanner();
  }
});

/* ---------- table events ---------- */
// Click anywhere on a row to open the property. Links, buttons and text selection keep working;
// Ctrl/Cmd-click or a middle click opens it in a new tab.
function rowTarget(e) {
  if (e.target.closest("a, button, input, label")) return null;
  if (String(window.getSelection())) return null;
  return e.target.closest("tr[data-href]");
}
document.getElementById("table").addEventListener("click", (e) => {
  const tr = rowTarget(e);
  if (tr) { e.metaKey || e.ctrlKey ? window.open(tr.dataset.href, "_blank") : (location.href = tr.dataset.href); }
});
document.getElementById("table").addEventListener("auxclick", (e) => {
  const tr = e.button === 1 && rowTarget(e);
  if (tr) window.open(tr.dataset.href, "_blank");
});
document.getElementById("table").addEventListener("click", (e) => {
  const star = e.target.closest("[data-star]");
  if (star) {
    const r = rows.find((x) => x.fha === star.dataset.star);
    const on = watch.toggle(r);
    star.classList.toggle("on", on); star.textContent = on ? "★" : "☆";
    star.setAttribute("aria-label", `${on ? "Remove from" : "Add to"} watchlist`);
    toast(on ? `Watching ${r.name}.` : `Stopped watching ${r.name}.`);
    side.render();
    return;
  }
  const th = e.target.closest("[data-sort]");
  if (!th) return;
  const k = th.dataset.sort;
  if (f.sort === k) f.dir = f.dir === "asc" ? "desc" : "asc";
  else { f.sort = k; f.dir = ["name", "city", "st", "servicer", "program", "term_type", "status", "maturity", "hap_exp", "county", "biz", "mgmt", "dist", "reac"].includes(k) ? "asc" : "desc"; }
  writeFilters(f); sortRows(); shown = STEP; paintTable();
});
document.getElementById("more").addEventListener("click", () => { shown += STEP; paintTable(); });

document.getElementById("active-filters").addEventListener("click", (e) => {
  const b = e.target.closest("[data-clear-filter]");
  if (!b) return;
  clearFilter(f, b.dataset.clearFilter);
  if (b.dataset.clearFilter === "q" || b.dataset.clearFilter === "all") { document.getElementById("q").value = ""; syncSearchClear(); }
  document.getElementById("ask-status").hidden = true;
  writeFilters(f); side.render(); update();
});

/* ---------- search, refi rate, keyboard ---------- */
const qInput = document.getElementById("q");
const qClear = document.getElementById("q-clear");
function syncSearchClear() { qClear.hidden = !qInput.value; }
qClear.addEventListener("click", () => {
  qInput.value = ""; syncSearchClear(); f.q = ""; writeFilters(f); if (data) update(); qInput.focus();
});
qInput.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && qInput.value) { e.stopPropagation(); qClear.click(); }
});
let qTimer = null;
document.getElementById("q").addEventListener("input", (e) => {
  syncSearchClear();
  clearTimeout(qTimer);
  qTimer = setTimeout(() => {
    if (data && e.target.value.trim() && parse(e.target.value, data).understood) return; // a question: wait for Enter
    f.q = e.target.value; writeFilters(f); if (data) update();
  }, 160);
});
const refiInput = document.getElementById("refi-rate");
refiInput.value = rate.toFixed(2);
refiInput.addEventListener("change", () => {
  const v = parseFloat(refiInput.value);
  if (!(v > 0 && v < 20)) { refiInput.value = rate.toFixed(2); return; }
  rate = v; refi.set(v); refiInput.value = v.toFixed(2);
  decorate(rows); if (["savings", "score"].includes(f.sort)) sortRows(); paintTable();
});
refiInput.addEventListener("keydown", (e) => { if (e.key === "Enter") refiInput.blur(); });
document.addEventListener("keydown", (e) => {
  if (e.key === "/" && !/input|textarea|select/i.test(document.activeElement.tagName)) { e.preventDefault(); document.getElementById("q").focus(); }
  if (e.key === "Escape") menu().hidden = true;
});

/* ---------- boot ---------- */
async function loadHash(hash) {
  history.replaceState(null, "", `${location.pathname}#${hash}`);
  const next = readFilters();
  for (const k of Object.keys(f)) delete f[k];
  Object.assign(f, next);
  if (f.status !== "Active" && !data.terminated) Object.assign(data, await loadLoans({ terminated: true }));
  document.getElementById("q").value = f.q || "";
  syncSearchClear();
  document.getElementById("ask-status").hidden = true;
  writeFilters(f);
  side.render(); update();
}

// A shared link opened in a tab already on this page only changes the hash: pick it up.
addEventListener("hashchange", () => {
  const h = location.hash.replace(/^#/, "");
  if (!data || /atlas_token=/.test(h) || h === window.__fhaHash) return;
  loadHash(h);
});

async function main() {
  if (!boot(f.status === "Terminated" && f.sort === "term_date" && !f.screen ? "payoffs" : "loans")) return;
  document.getElementById("q").value = f.q || "";
  syncSearchClear();
  data = await loadLoans({ terminated: f.status !== "Active" });
  side = mountFilters(document.getElementById("filterbar"), {
    filters: f, data, showScreens: true,
    onChange: async () => {
      if (f.status !== "Active" && !data.terminated) {
        document.getElementById("table").innerHTML = `<tbody><tr><td class="loading">Loading paid-off loans…</td></tr></tbody>`;
        Object.assign(data, await loadLoans({ terminated: true }));
        side.render();
      }
      update();
    },
    onHash: loadHash,
  });
  wireAsk({
    input: document.getElementById("q"), status: document.getElementById("ask-status"), hint: document.getElementById("ask-hint"),
    getData: () => data, filters: f,
    onApply: async () => {
      if (f.status !== "Active" && !data.terminated) Object.assign(data, await loadLoans({ terminated: true }));
      writeFilters(f); side.render(); update();
    },
  });
  if (!data.terminated) loadLoans({ terminated: true }).then((d) => { Object.assign(data, d); side.setCounts(statusCounts()); }).catch(() => {});
  writeFilters(f);
  update();
}

main().catch((err) => {
  if (String(err.message).includes("Sign-in")) return;
  document.getElementById("table").innerHTML = `<tbody><tr><td class="empty">Could not load the data: ${esc(err.message)}</td></tr></tbody>`;
});
