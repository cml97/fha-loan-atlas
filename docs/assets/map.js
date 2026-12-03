import { boot, loadLoans, readFilters, writeFilters, applyFilters, esc, int, pct, money, monthYear, propertyUrl, programColor, PROGRAM_COLORS, STATE_NAMES } from "./core.js";
import { mountFilters, describeFilters, clearFilter } from "./filters.js";
import { parse, wireAsk } from "./ask.js";
import { watch } from "./store.js";

const L = window.L;
const f = readFilters();
const focus = new URLSearchParams(location.hash.replace(/^#/, "")).get("focus");
f.status = "Active"; // HUD's property layer only places active loans.
let data, map, layer, renderer, side;

function popup(r) {
  return `<a class="pname" href="${propertyUrl(r)}">${esc(r.name)}</a>${watch.has(r.fha) ? ' <span style="color:#f29651">★</span>' : ""}
    <div class="psub">${esc([r.city, r.st].filter(Boolean).join(", "))} · ${int(r.units)} units · ${esc(r.program)}</div>
    <div class="num" style="margin-top:4px">${pct(r.rate)} · ${money(r.upb)} balance · matures ${monthYear(r.maturity)}</div>
    ${r.hap_exp ? `<div class="num">HAP ends ${monthYear(r.hap_exp)} · <a class="ext" href="${esc(r.pbs8)}" target="_blank" rel="noopener">PBS8 ↗</a></div>` : ""}
    <div class="psub">${esc(r.servicer || "")}</div>`;
}

function paintActive() {
  const el = document.getElementById("active-filters");
  const list = describeFilters(f);
  el.hidden = !list.length;
  el.innerHTML = list.length ? `${list.map((x) => `<span class="pill">${esc(x.label)}<button type="button" data-clear-filter="${x.key}" aria-label="Remove ${esc(x.label)}">×</button></span>`).join("")}
    <button type="button" class="btn btn-small" data-clear-filter="all">Reset all</button>` : "";
}

function update() {
  paintActive();
  const all = applyFilters(data.active, f);
  const rows = all.filter((r) => r.lat && r.lon);
  layer.clearLayers();
  let focused = null;
  for (const r of rows) {
    const w = watch.has(r.fha);
    const m = L.circleMarker([r.lat, r.lon], {
      renderer, radius: Math.max(3, Math.min(14, Math.sqrt((r.upb || 0) / 1e6) * 1.6)),
      color: w ? "#081937" : "#ffffff", weight: w ? 2 : 0.6, fillColor: programColor(r.program), fillOpacity: 0.78,
    }).bindPopup(() => popup(r), { maxWidth: 320 });
    m.addTo(layer);
    if (focus && r.fha === focus) focused = m;
  }
  const upb = rows.reduce((s, r) => s + (r.upb || 0), 0);
  const missing = all.length - rows.length;
  document.getElementById("summary").textContent = `${int(rows.length)} loans on the map · ${money(upb)} balance · ${int(rows.reduce((s, r) => s + (r.units || 0), 0))} units · ${int(rows.filter((r) => r.pbs8).length)} with Section 8${missing ? ` · ${int(missing)} without a location` : ""}`;
  const where = f.states.length === 1 ? STATE_NAMES[f.states[0]] || f.states[0] : f.states.length ? f.states.join(", ") : "";
  document.getElementById("title").textContent = f.near ? `Active loans near ${f.near.split(",").slice(3).join(",")}` : where ? `Active loans in ${where}` : "Active loans on the map";

  if (focused) { map.setView(focused.getLatLng(), 14); focused.openPopup(); }
  else if (rows.length && (f.states.length || f.q || f.near || f.watch.length || f.servicers.length || f.counties.length)) map.fitBounds(L.latLngBounds(rows.map((r) => [r.lat, r.lon])).pad(0.05), { maxZoom: 13 });
}

async function main() {
  if (!boot("map")) return;
  map = L.map("map", { preferCanvas: true }).setView([38.5, -96.5], 4);
  L.tileLayer("https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}", { maxZoom: 16, attribution: "Esri, HUD" }).addTo(map);
  L.tileLayer("https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}", { maxZoom: 16, pane: "shadowPane" }).addTo(map);
  renderer = L.canvas({ padding: 0.5 });
  layer = L.layerGroup().addTo(map);
  document.getElementById("legend").innerHTML = Object.entries(PROGRAM_COLORS).map(([k, c]) => `<span><i class="dot" style="background:${c}"></i>${k}</span>`).join("") +
    `<span><i class="dot" style="background:#b8b7bd"></i>Other</span><span>Circle size is the unpaid balance. Navy rings are on your watchlist.</span>`;
  document.getElementById("q").value = f.q || "";
  data = await loadLoans();
  side = mountFilters(document.getElementById("filterbar"), {
    filters: f, data, showStatus: false, showScreens: true,
    onChange: () => { f.status = "Active"; update(); setTimeout(() => map.invalidateSize(), 0); },
    onHash: (hash) => { location.href = `index.html#${hash}`; },
  });
  wireAsk({
    input: document.getElementById("q"), status: document.getElementById("ask-status"), hint: document.getElementById("ask-hint"),
    getData: () => data, filters: f,
    onApply: () => { f.status = "Active"; writeFilters(f); side.render(); update(); },
  });
  writeFilters(f);
  update();
}

document.getElementById("active-filters").addEventListener("click", (e) => {
  const b = e.target.closest("[data-clear-filter]");
  if (!b) return;
  clearFilter(f, b.dataset.clearFilter);
  if (b.dataset.clearFilter === "q" || b.dataset.clearFilter === "all") { document.getElementById("q").value = ""; document.getElementById("q-clear").hidden = true; }
  f.status = "Active"; writeFilters(f); side.render(); update();
  if (b.dataset.clearFilter === "all") map.setView([38.5, -96.5], 4);
});
document.getElementById("q-clear").addEventListener("click", () => {
  const q = document.getElementById("q"); q.value = ""; document.getElementById("q-clear").hidden = true;
  f.q = ""; writeFilters(f); if (data) update(); q.focus();
});
document.getElementById("q").addEventListener("keydown", (e) => { if (e.key === "Escape" && e.target.value) document.getElementById("q-clear").click(); });

let t = null;
document.getElementById("q").addEventListener("input", (e) => {
  document.getElementById("q-clear").hidden = !e.target.value;
  clearTimeout(t);
  t = setTimeout(() => {
    if (data && e.target.value.trim() && parse(e.target.value, data).understood) return;
    f.q = e.target.value; writeFilters(f); if (data) update();
  }, 200);
});
document.getElementById("btn-list").addEventListener("click", () => { location.href = `index.html${location.hash}`; });
document.addEventListener("keydown", (e) => {
  if (e.key === "/" && !/input|textarea|select/i.test(document.activeElement.tagName)) { e.preventDefault(); document.getElementById("q").focus(); }
});

main().catch((e) => { if (!String(e.message).includes("Sign-in")) document.getElementById("summary").textContent = `Could not load the map: ${e.message}`; });
