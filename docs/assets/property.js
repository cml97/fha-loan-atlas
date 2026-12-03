import { boot, fetchData, esc, int, pct, money, monthYear, longDate, fhaFmt, propertyUrl, tagClass, ASSET_TYPES, STATE_NAMES } from "./core.js";

const ARROW = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M7 17 17 7M8 7h9v9"/></svg>`;
const params = new URLSearchParams(location.search);
const fha = (params.get("fha") || "").replace(/[^0-9]/g, "").padStart(8, "0");
const st = (params.get("st") || "NA").replace(/[^A-Z0-9]/gi, "").toUpperCase();
const pageEl = document.getElementById("page");

const yn = (b) => (b ? "Yes" : "No");
const fact = (label, value) => (value == null || value === "" ? "" : `<dt>${label}</dt><dd>${value}</dd>`);
const MIX = ["Studio", "1BR", "2BR", "3BR", "4BR", "5BR+"];

function backLink() {
  const back = document.referrer && new URL(document.referrer).origin === location.origin && !document.referrer.includes("property.html")
    ? document.referrer : "index.html";
  return `<a href="${esc(back)}" class="eyebrow" style="text-decoration:none">← Back to loans</a>`;
}

function kpi(label, v) { return `<div class="stat"><span class="eyebrow">${label}</span><span class="v num">${v}</span></div>`; }

function historyRows(rec, all) {
  const byFha = new Map(all.map((r) => [r.fha, r]));
  let chain = [];
  if (rec.status === "Active") {
    chain = [rec, ...(rec.prior || []).map((f) => byFha.get(f)).filter(Boolean)];
  } else {
    const succ = rec.succ && byFha.get(rec.succ);
    const sibs = (rec.related || []).map((f) => byFha.get(f)).filter(Boolean);
    chain = [succ, rec, ...sibs].filter(Boolean);
  }
  chain.sort((a, b) => (b.endorsed || "").localeCompare(a.endorsed || ""));
  if (chain.length < 2) return "";
  return `
    <section class="card card-pad">
      <div style="display:flex;justify-content:space-between;gap:12px;align-items:baseline;flex-wrap:wrap">
        <h2 class="section">Loan history</h2><span class="small muted">FHA loans on this property, matched by name and ZIP</span>
      </div>
      <div>${chain.map((r) => {
        const yrs = `${(r.endorsed || "").slice(0, 4) || "?"} – ${r.status === "Active" ? "now" : (r.term_date || "").slice(0, 4) || "?"}`;
        const what = r.status === "Active"
          ? `<span style="color:var(--seafoam);font-weight:600">Active</span>`
          : `<span class="muted">Terminated${r.term_type ? ": " + esc(r.term_type) : ""}</span>`;
        const name = r.fha === rec.fha ? `<b style="color:var(--navy)">${esc(r.program)}</b>` : `<a href="${propertyUrl(r)}"><b>${esc(r.program)}</b></a>`;
        return `<div class="history-row ${r.fha === rec.fha ? "current" : ""}">
          <span class="when">${yrs}</span>
          <span>${name} · ${pct(r.rate)} · ${money(r.orig)} · ${what}</span>
          <span class="muted">FHA ${fhaFmt(r.fha)}</span>
          <span class="muted">${esc(r.servicer || "—")}</span></div>`;
      }).join("")}</div>
    </section>`;
}

function s8Card(r) {
  if (!r.hap) return "";
  const mix = (r.mix || []).map((n, i) => (n ? `${int(n)} × ${MIX[i]}` : "")).filter(Boolean).join(", ");
  return `
    <section class="s8-card">
      <h2 class="section">Section 8 contract${r.hap2 ? "s" : ""}</h2>
      <dl class="facts">
        ${fact("Contract", `<b>${esc(r.hap)}</b>`)}
        ${fact("Program", esc(r.hap_program))}
        ${fact("HAP units", r.hap_units != null ? `${int(r.hap_units)}${r.units ? ` of ${int(r.units)}` : ""}${mix ? ` · ${mix}` : ""}` : null)}
        ${fact("Expires", r.hap_exp ? `<b style="color:var(--navy)">${longDate(r.hap_exp)}</b>` : null)}
        ${r.hap2 ? fact("Second contract", `${esc(r.hap2)}${r.hap2_program ? " · " + esc(r.hap2_program) : ""}${r.hap2_units ? ` · ${int(r.hap2_units)} units` : ""}${r.hap2_exp ? ` · expires ${longDate(r.hap2_exp)}` : ""}`) : ""}
      </dl>
      ${r.pbs8 ? `<a class="btn btn-sorbet" href="${esc(r.pbs8)}" target="_blank" rel="noopener">Rents, renewals &amp; owner in PBS8 ${ARROW}</a>` : ""}
    </section>`;
}

function render(rec, all) {
  const active = rec.status === "Active";
  const where = [rec.addr, [rec.city, rec.st].filter(Boolean).join(", ") + (rec.zip ? " " + rec.zip : ""), rec.county ? `${rec.county} County` : null, rec.units ? `${int(rec.units)} ${rec.biz === "MF Residential" || !rec.biz ? "units" : "units / beds"}` : null].filter(Boolean).join(" · ");
  document.title = `${rec.name || "Property"} · FHA Loan Atlas`;

  pageEl.innerHTML = `
    ${backLink()}
    <div class="prop-head">
      <div style="display:flex;flex-direction:column;gap:8px">
        <span class="eyebrow accent">FHA ${fhaFmt(rec.fha)} · ${esc(rec.program)} · ${active ? "Active" : "Terminated"}</span>
        <h1 class="display" style="font-size:48px">${esc(rec.name || "(no name)")}</h1>
        <span class="sub">${esc(where)}</span>
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        ${rec.pbs8 ? `<a class="btn btn-dark" href="${esc(rec.pbs8)}" target="_blank" rel="noopener">Open in PBS8 ${ARROW}</a>` : ""}
        ${rec.lat ? `<a class="btn" href="map.html#focus=${rec.fha}">On the map</a>` : ""}
      </div>
    </div>

    <section class="kpis">
      ${kpi("RATE", pct(rec.rate))}
      ${active ? kpi("UNPAID BALANCE", money(rec.upb)) : kpi("TERMINATED", monthYear(rec.term_date))}
      ${kpi("ORIGINAL", money(rec.orig))}
      ${active ? kpi("MONTHLY P&amp;I", money(rec.pi, { exact: true })) : kpi("TYPE", esc(rec.term_type || "—"))}
      ${kpi("MATURES", monthYear(rec.maturity))}
    </section>

    <div class="split">
      <div class="main-col" style="display:flex;flex-direction:column;gap:24px">
        <section class="card card-pad">
          <h2 class="section">Loan terms</h2>
          <dl class="facts">
            ${fact("Section of the Act", rec.soa ? `${esc(rec.soa)}${rec.soa_code ? ` <span class="muted">(${esc(rec.soa_code)})</span>` : ""}` : null)}
            ${fact("Asset type", esc(ASSET_TYPES[rec.biz] || rec.biz))}
            ${fact("Endorsed", rec.endorsed ? `${longDate(rec.endorsed)}${rec.final_endorsed && rec.final_endorsed !== rec.endorsed ? ` · final ${longDate(rec.final_endorsed)}` : ""}` : null)}
            ${fact("First payment", rec.first_pmt ? longDate(rec.first_pmt) : null)}
            ${fact("Term", rec.term ? `${int(rec.term)} months${active && rec.months_left != null ? ` · ${int(rec.months_left)} left` : ""}` : null)}
            ${fact("Original amount", money(rec.orig, { exact: true }))}
            ${active ? fact("Unpaid balance", `${money(rec.upb, { exact: true })} <span class="muted small">(HUD's amortized figure)</span>`) : ""}
            ${fact("Holder", esc(rec.holder))}
            ${fact("Servicer", esc(rec.servicer))}
            ${!active ? fact("Terminated", `${longDate(rec.term_date)}${rec.term_type ? ` · ${esc(rec.term_type)}` : ""}${rec.claim ? ` · ${esc(rec.claim.toLowerCase())}` : ""}`) : ""}
            ${fact("Financing flags", [rec.te ? `<span class="tag tag-seafoam">TAX-EXEMPT</span>` : "", rec.tc ? `<span class="tag tag-seafoam">LIHTC</span>` : ""].join(" ") || null)}
          </dl>
        </section>
        ${historyRows(rec, all)}
      </div>
      <aside class="side-col">
        ${s8Card(rec)}
        ${active && (rec.reac || rec.mgmt || rec.hub || rec.category) ? `
        <section class="card card-pad">
          <h2 class="section">Property</h2>
          <dl class="facts" style="grid-template-columns:130px 1fr">
            ${fact("REAC", rec.reac ? `${esc(rec.reac)}${rec.reac_date ? ` · ${monthYear(rec.reac_date)}` : ""}` : null)}
            ${fact("Management", esc(rec.mgmt))}
            ${fact("Mgmt phone", esc(rec.mgmt_phone))}
            ${fact("Site phone", esc(rec.site_phone))}
            ${fact("HUD category", esc(rec.category))}
            ${fact("Assisted units", rec.assisted_units ? int(rec.assisted_units) : null)}
            ${fact("HUD servicing", esc(rec.hub))}
            ${fact("Watch list", rec.watch ? `<span class="tag tag-sorbet">On HUD watch list</span>` : null)}
            ${fact("Default", rec.default ? `<span class="tag tag-sorbet">In default / delinquent</span>` : null)}
          </dl>
        </section>` : ""}
        ${rec.lat ? `<div class="card"><div id="pmap" style="height:240px;border-radius:10px"></div></div>` : ""}
      </aside>
    </div>`;

  if (rec.lat && window.L) {
    const m = window.L.map("pmap", { zoomControl: false, scrollWheelZoom: false }).setView([rec.lat, rec.lon], 14);
    window.L.tileLayer("https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}", { maxZoom: 16, attribution: "Esri" }).addTo(m);
    window.L.circleMarker([rec.lat, rec.lon], { radius: 9, color: "#081937", weight: 2, fillColor: "#f29651", fillOpacity: 1 }).addTo(m);
  }
}

async function main() {
  if (!boot("property")) return;
  if (!/^\d{8}$/.test(fha)) { pageEl.innerHTML = `<p class="empty">No FHA number in the link.</p>`; return; }
  const shard = await fetchData(`by-state/${st}.json`);
  const all = shard.active.concat(shard.terminated);
  let rec = all.find((r) => r.fha === fha);
  if (!rec) {
    pageEl.innerHTML = `${backLink()}<p class="empty">FHA ${fhaFmt(fha)} is not in ${esc(STATE_NAMES[st] || st)}'s data this month. HUD may have moved or retired it.</p>`;
    return;
  }
  render(rec, all);
}

main().catch((e) => {
  if (String(e.message).includes("Sign-in")) return;
  pageEl.innerHTML = `<p class="empty">Could not load this property: ${esc(e.message)}</p>`;
});
