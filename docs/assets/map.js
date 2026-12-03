import { boot, loadLoans, readFilters, writeFilters, applyFilters, esc, int, pct, money, monthYear, propertyUrl, programColor, PROGRAM_COLORS, STATE_NAMES } from "./core.js";
import { mountFilters } from "./filters.js";
import { parse, wireAsk } from "./ask.js";

const L = window.L;
const f = readFilters();
const focus = new URLSearchParams(location.hash.replace(/^#/, "")).get("focus");
f.status = "Active"; // HUD's property layer only places active loans.
let data, map, layer, renderer, first = true;

function popup(r) {
  return `<a class="pname" href="${propertyUrl(r)}">${esc(r.name)}</a>
    <div class="psub">${esc([r.city, r.st].filter(Boolean).join(", "))} · ${int(r.units)} units</div>
    <div style="margin-top:6px" class="num">${esc(r.program)} · <b>${pct(r.rate)}</b> · ${money(r.upb)} UPB · matures ${monthYear(r.maturity)}</div>
    <div class="psub">${esc(r.servicer || "")}</div>
    ${r.pbs8 ? `<div style="margin-top:6px"><a href="${esc(r.pbs8)}" target="_blank" rel="noopener">Section 8 · open in PBS8 ↗</a></div>` : ""}`;
}

function update() {
  const rows = applyFilters(data.active, f).filter((r) => r.lat && r.lon);
  layer.clearLayers();
  let focused = null;
  for (const r of rows) {
    const m = L.circleMarker([r.lat, r.lon], {
      renderer, radius: Math.max(3, Math.min(14, Math.sqrt((r.upb || 0) / 1e6) * 1.6)),
      color: "#ffffff", weight: 0.6, fillColor: programColor(r.program), fillOpacity: 0.75,
    }).bindPopup(() => popup(r), { maxWidth: 320 });
    m.addTo(layer);
    if (focus && r.fha === focus) focused = m;
  }
  const upb = rows.reduce((s, r) => s + (r.upb || 0), 0);
  const stat = (l, v) => `<div class="stat"><span class="eyebrow">${l}</span><span class="v">${v}</span></div>`;
  document.getElementById("stats").innerHTML = stat("LOANS ON MAP", int(rows.length)) + stat("UNPAID BALANCE", money(upb)) +
    stat("UNITS / BEDS", int(rows.reduce((s, r) => s + (r.units || 0), 0))) + stat("WITH SECTION 8", int(rows.filter((r) => r.pbs8).length));
  document.getElementById("title").textContent = f.states.length === 1 ? (STATE_NAMES[f.states[0]] || f.states[0]) : f.states.length ? f.states.join(" · ") : "United States";

  if (focused) { map.setView(focused.getLatLng(), 14); focused.openPopup(); }
  else if (rows.length && (f.states.length || f.q || !first)) map.fitBounds(L.latLngBounds(rows.map((r) => [r.lat, r.lon])).pad(0.05), { maxZoom: 13 });
  first = false;
}

async function main() {
  if (!boot("map")) return;
  map = L.map("map", { preferCanvas: true }).setView([38.5, -96.5], 4);
  L.tileLayer("https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}", { maxZoom: 16, attribution: "Esri, HUD" }).addTo(map);
  L.tileLayer("https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}", { maxZoom: 16, pane: "shadowPane" }).addTo(map);
  renderer = L.canvas({ padding: 0.5 });
  layer = L.layerGroup().addTo(map);
  document.getElementById("legend").innerHTML = Object.entries(PROGRAM_COLORS).map(([k, c]) => `<span><i class="dot" style="background:${c}"></i>${k}</span>`).join("") +
    `<span><i class="dot" style="background:#b8b7bd"></i>Other</span><span class="muted">Circle size = unpaid balance</span>`;
  document.getElementById("q").value = f.q;
  data = await loadLoans();
  const bar = mountFilters(document.getElementById("filters"), { filters: f, data, onChange: update, showStatus: false });
  wireAsk({
    input: document.getElementById("q"), status: document.getElementById("ask-status"), getData: () => data, filters: f,
    onApply: () => { f.status = "Active"; writeFilters(f); bar.render(); first = false; update(); },
  });
  writeFilters(f);
  update();
}

let t = null;
document.getElementById("q").addEventListener("input", (e) => {
  clearTimeout(t);
  t = setTimeout(() => {
    if (data && parse(e.target.value, data).understood) return;
    f.q = e.target.value; writeFilters(f); if (data) update();
  }, 200);
});

main().catch((e) => { if (!String(e.message).includes("Sign-in")) document.getElementById("map").innerHTML = `<p class="empty">Could not load the map: ${esc(e.message)}</p>`; });
