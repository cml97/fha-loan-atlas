import {
  boot, loadLoans, readFilters, writeFilters, applyFilters, rowsForStatus, esc, int, pct, money, monthYear,
  propertyUrl, tagClass, programColor, PROGRAM_COLORS, STATE_NAMES, ASSET_TYPES,
} from "./core.js";
import { mountFilters } from "./filters.js";
import { exportRows } from "./export.js";
import { parse, wireAsk } from "./ask.js";

const PAGE = 50;
const f = readFilters();
let data = null, rows = [], page = 0, filterBar = null, miniMap = null, dots = null;

const ARROW = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M7 17 17 7M8 7h9v9"/></svg>`;

const ACTIVE_COLS = [
  { k: "name", label: "PROPERTY", cell: nameCell },
  { k: "units", label: "UNITS", r: 1, cell: (r) => int(r.units) },
  { k: "program", label: "PROGRAM", cell: (r) => `<span class="tag ${tagClass(r.program)}">${esc(r.program)}</span>` },
  { k: "rate", label: "RATE", r: 1, cell: (r) => `<b>${pct(r.rate)}</b>` },
  { k: "upb", label: "UPB", r: 1, cell: (r) => `<b style="color:var(--navy)">${money(r.upb)}</b>` },
  { k: "maturity", label: "MATURITY", cell: (r) => monthYear(r.maturity) },
  { k: "hap_exp", label: "SECTION 8", cell: s8Cell },
  { k: "dist", label: "MILES", r: 1, cell: (r) => (r.dist == null ? "—" : r.dist.toFixed(1)), when: () => !!f.near },
  { k: "servicer", label: "SERVICER", cell: (r) => `<span class="muted">${esc(r.servicer || "—")}</span>` },
];
const TERM_COLS = [
  { k: "name", label: "PROPERTY", cell: nameCell },
  { k: "units", label: "UNITS", r: 1, cell: (r) => int(r.units) },
  { k: "program", label: "PROGRAM", cell: (r) => `<span class="tag ${tagClass(r.program)}">${esc(r.program)}</span>` },
  { k: "rate", label: "RATE", r: 1, cell: (r) => pct(r.rate) },
  { k: "orig", label: "ORIGINAL", r: 1, cell: (r) => `<b style="color:var(--navy)">${money(r.orig)}</b>` },
  { k: "endorsed", label: "ENDORSED", cell: (r) => monthYear(r.endorsed) },
  { k: "term_date", label: "TERMINATED", cell: (r) => monthYear(r.term_date) },
  { k: "term_type", label: "TYPE", cell: (r) => esc(r.term_type || "—") },
  { k: "servicer", label: "SERVICER", cell: (r) => `<span class="muted">${esc(r.servicer || "—")}</span>` },
];
const ALL_COLS = [
  { k: "name", label: "PROPERTY", cell: nameCell },
  { k: "status", label: "STATUS", cell: (r) => r.status === "Active" ? `<span class="tag tag-seafoam">Active</span>` : `<span class="tag tag-grey">Terminated</span>` },
  { k: "units", label: "UNITS", r: 1, cell: (r) => int(r.units) },
  { k: "program", label: "PROGRAM", cell: (r) => `<span class="tag ${tagClass(r.program)}">${esc(r.program)}</span>` },
  { k: "rate", label: "RATE", r: 1, cell: (r) => pct(r.rate) },
  { k: "orig", label: "ORIGINAL", r: 1, cell: (r) => money(r.orig) },
  { k: "endorsed", label: "ENDORSED", cell: (r) => monthYear(r.endorsed) },
  { k: "maturity", label: "MATURITY", cell: (r) => monthYear(r.maturity) },
  { k: "servicer", label: "SERVICER", cell: (r) => `<span class="muted">${esc(r.servicer || "—")}</span>` },
];

function nameCell(r) {
  const where = [r.city, r.st].filter(Boolean).join(", ");
  return `<a class="pname" href="${propertyUrl(r)}">${esc(r.name || "(no name)")}</a><div class="psub">${esc(where)}${r.prior_n ? ` · <span title="Earlier FHA loans on this property">${r.prior_n} earlier loan${r.prior_n > 1 ? "s" : ""}</span>` : ""}</div>`;
}
function s8Cell(r) {
  if (!r.pbs8) return `<span class="muted">—</span>`;
  return `<a class="s8" href="${esc(r.pbs8)}" target="_blank" rel="noopener" title="Open this property in PBS8">${r.hap_exp ? "Exp " + monthYear(r.hap_exp) : "PBS8"} ${ARROW}</a>`;
}

const cols = () => (f.status === "Terminated" ? TERM_COLS : f.status === "All" ? ALL_COLS : ACTIVE_COLS).filter((c) => !c.when || c.when());

function sortRows() {
  const k = f.sort, dir = f.dir === "asc" ? 1 : -1;
  const valid = cols().some((c) => c.k === k);
  const key = valid ? k : f.status === "Terminated" ? "term_date" : "upb";
  rows.sort((a, b) => {
    const x = a[key], y = b[key];
    if (x == null && y == null) return 0;
    if (x == null) return 1;
    if (y == null) return -1;
    return (typeof x === "number" ? x - y : String(x).localeCompare(String(y))) * dir;
  });
}

function update() {
  rows = applyFilters(rowsForStatus(data, f.status), f);
  sortRows();
  page = 0;
  paintTitle(); paintStats(); paintTable(); paintSide();
}

function paintTitle() {
  const t = document.getElementById("title");
  if (f.states.length === 1) t.textContent = STATE_NAMES[f.states[0]] || f.states[0];
  else if (f.states.length > 1) t.textContent = f.states.join(" · ");
  else t.textContent = "United States";
  document.title = `${t.textContent} · FHA Loan Atlas`;
}

function paintStats() {
  const act = rows.filter((r) => r.status === "Active");
  const units = rows.reduce((s, r) => s + (r.units || 0), 0);
  const stat = (label, v, warm) => `<div class="stat"><span class="eyebrow">${label}</span><span class="v ${warm ? "warm" : ""}">${v}</span></div>`;
  let html = stat("LOANS", int(rows.length));
  if (f.status === "Terminated") {
    const yearAgo = new Date(); yearAgo.setFullYear(yearAgo.getFullYear() - 1);
    const iso = yearAgo.toISOString().slice(0, 10);
    html += stat("ORIGINAL AMOUNT", money(rows.reduce((s, r) => s + (r.orig || 0), 0)));
    html += stat("UNITS / BEDS", int(units));
    html += stat("TERMINATED, LAST 12 MO", int(rows.filter((r) => (r.term_date || "") >= iso).length), true);
  } else {
    const upb = act.reduce((s, r) => s + (r.upb || 0), 0);
    const wtd = upb ? act.reduce((s, r) => s + (r.rate || 0) * (r.upb || 0), 0) / upb : null;
    html += stat("UNPAID BALANCE", money(upb));
    html += stat("WTD AVG RATE", pct(wtd));
    html += stat("MATURING ≤ 24 MO", int(act.filter((r) => r.months_left != null && r.months_left <= 24).length), true);
  }
  document.getElementById("stats").innerHTML = html;
  filterBar?.setCounts(statusCounts());
}

function statusCounts() {
  const base = { ...f, status: "Active" };
  const a = applyFilters(data.active, base).length;
  const t = data.terminated ? applyFilters(data.terminated, { ...f, status: "Terminated" }).length : null;
  return { Active: a, Terminated: t, All: t == null ? null : a + t };
}

function paintTable() {
  const c = cols();
  const start = page * PAGE, slice = rows.slice(start, start + PAGE);
  document.getElementById("table").innerHTML = `
    <thead><tr>${c.map((col) => `<th class="sortable ${col.r ? "r" : ""} ${f.sort === col.k ? "sorted" : ""}" data-sort="${col.k}" aria-sort="${f.sort === col.k ? (f.dir === "asc" ? "ascending" : "descending") : "none"}">${col.label}${f.sort === col.k ? (f.dir === "asc" ? " ▴" : " ▾") : ""}</th>`).join("")}</tr></thead>
    <tbody>${slice.length ? slice.map((r) => `<tr>${c.map((col) => `<td class="${col.r ? "r num" : ""}">${col.cell(r)}</td>`).join("")}</tr>`).join("")
      : `<tr><td colspan="${c.length}" class="empty">No loans match these filters.</td></tr>`}</tbody>`;
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  document.getElementById("showing").textContent = rows.length
    ? `Showing ${int(start + 1)}–${int(Math.min(start + PAGE, rows.length))} of ${int(rows.length)}` : "";
  document.getElementById("pager").innerHTML = rows.length > PAGE
    ? `<button type="button" data-page="prev" ${page === 0 ? "disabled" : ""} aria-label="Previous page">‹</button><span class="num">${page + 1} / ${pages}</span><button type="button" data-page="next" ${page >= pages - 1 ? "disabled" : ""} aria-label="Next page">›</button>` : "";
}

function paintSide() {
  // Map of whatever active loans are in view (terminated loans have no coordinates).
  const pts = rows.filter((r) => r.lat && r.lon);
  if (miniMap) {
    dots.clearLayers();
    const r = window.L.canvas({ padding: 0.5 });
    for (const p of pts) {
      window.L.circleMarker([p.lat, p.lon], { renderer: r, radius: Math.max(2, Math.min(9, Math.sqrt((p.upb || 0) / 1e6) * 1.3)), color: programColor(p.program), weight: 0, fillOpacity: 0.65 })
        .bindTooltip(`${esc(p.name)} · ${money(p.upb)}`).on("click", () => { location.href = propertyUrl(p); }).addTo(dots);
    }
    if (pts.length) {
      const b = window.L.latLngBounds(pts.map((p) => [p.lat, p.lon]));
      if (f.states.length) miniMap.fitBounds(b.pad(0.05), { maxZoom: 11 }); else miniMap.setView([38.5, -96.5], 3);
    }
  }
  const legend = Object.entries(PROGRAM_COLORS).slice(0, 5).map(([k, c]) => `<span><i class="dot" style="background:${c}"></i>${k}</span>`).join("");
  document.getElementById("legend").innerHTML = pts.length || f.status === "Active" ? legend
    : `<span>Terminated loans have no map location in HUD's data.</span>`;

  // Top servicers in view.
  const by = new Map();
  const key = f.status === "Terminated" ? "orig" : "upb";
  for (const r of rows) if (r.servicer) by.set(r.servicer, (by.get(r.servicer) || 0) + ((f.status === "All" ? r.upb ?? r.orig : r[key]) || 0));
  const top = [...by.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  const max = top.length ? top[0][1] : 1;
  const where = f.states.length === 1 ? ` · ${f.states[0]}` : "";
  document.getElementById("top-servicers").innerHTML = `<span class="eyebrow muted">TOP SERVICERS${esc(where)} · BY ${f.status === "Terminated" ? "ORIGINAL AMOUNT" : "UPB"}</span>` +
    (top.length ? top.map(([n, v]) => `<div class="bar-row"><div class="top"><a href="#" data-servicer="${esc(n)}">${esc(n)}</a><span class="num">${money(v)}</span></div><div class="bar"><div style="width:${(v / max * 100).toFixed(1)}%"></div></div></div>`).join("")
      : `<span class="muted">None in view.</span>`);
}

function initMiniMap() {
  if (!window.L) return;
  miniMap = window.L.map("mini-map", { zoomControl: false, attributionControl: true, preferCanvas: true, scrollWheelZoom: false }).setView([38.5, -96.5], 3);
  window.L.tileLayer("https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}", { maxZoom: 16, attribution: "Esri" }).addTo(miniMap);
  dots = window.L.layerGroup().addTo(miniMap);
}

async function main() {
  if (!boot(f.status === "Terminated" && f.sort === "term_date" ? "payoffs" : "loans")) return;
  document.getElementById("q").value = f.q;
  document.getElementById("table").innerHTML = `<tbody><tr><td class="loading">Loading HUD loans…</td></tr></tbody>`;
  initMiniMap();
  data = await loadLoans({ terminated: f.status !== "Active" });
  filterBar = mountFilters(document.getElementById("filters"), {
    filters: f, data,
    onChange: async () => {
      if (f.status !== "Active" && !data.terminated) {
        document.getElementById("table").innerHTML = `<tbody><tr><td class="loading">Loading terminated loans…</td></tr></tbody>`;
        Object.assign(data, await loadLoans({ terminated: true }));
        filterBar.render();
      }
      update();
    },
  });
  wireAsk({
    input: document.getElementById("q"), status: document.getElementById("ask-status"), getData: () => data, filters: f,
    onApply: async () => {
      if (f.status !== "Active" && !data.terminated) Object.assign(data, await loadLoans({ terminated: true }));
      writeFilters(f); filterBar.render(); update();
    },
  });
  // Pull terminated loans in the background so the switch is instant.
  if (!data.terminated) loadLoans({ terminated: true }).then((d) => { Object.assign(data, d); filterBar.setCounts(statusCounts()); }).catch(() => {});
  writeFilters(f);
  update();
}

document.getElementById("table").addEventListener("click", (e) => {
  const th = e.target.closest("[data-sort]");
  if (!th) return;
  const k = th.dataset.sort;
  if (f.sort === k) f.dir = f.dir === "asc" ? "desc" : "asc";
  else { f.sort = k; f.dir = ["name", "servicer", "program", "term_type", "status", "maturity", "hap_exp"].includes(k) ? "asc" : "desc"; }
  writeFilters(f); sortRows(); page = 0; paintTable();
});
document.getElementById("pager").addEventListener("click", (e) => {
  const b = e.target.closest("[data-page]");
  if (!b) return;
  page += b.dataset.page === "next" ? 1 : -1;
  paintTable();
  document.querySelector(".table-box").scrollIntoView({ behavior: "smooth", block: "start" });
});
let qTimer = null;
document.getElementById("q").addEventListener("input", (e) => {
  clearTimeout(qTimer);
  qTimer = setTimeout(() => {
    if (data && parse(e.target.value, data).understood) return; // a question: wait for Enter
    f.q = e.target.value; writeFilters(f); if (data) update();
  }, 180);
});
document.getElementById("top-servicers").addEventListener("click", (e) => {
  const a = e.target.closest("[data-servicer]");
  if (!a) return;
  e.preventDefault();
  f.servicers = [a.dataset.servicer]; writeFilters(f); filterBar.render(); update();
});
document.getElementById("export").addEventListener("click", () => {
  const name = `FHA Loans - ${f.states.join(" ") || "US"} - ${f.status} - ${new Date().toISOString().slice(0, 10)}.xlsx`;
  exportRows(rows, name, f.status);
});

main().catch((err) => {
  if (String(err.message).includes("Sign-in")) return;
  document.getElementById("table").innerHTML = `<tbody><tr><td class="empty">Could not load the data: ${esc(err.message)}</td></tr></tbody>`;
});
