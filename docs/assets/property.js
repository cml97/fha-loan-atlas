import { boot, fetchData, esc, int, pct, money, monthYear, longDate, fhaFmt, propertyUrl, ASSET_TYPES, STATE_NAMES } from "./core.js";
import { watch, refi, payment, refiSavings, refiScore, copyLink, mailLink } from "./store.js";

const params = new URLSearchParams(location.search);
const fha = (params.get("fha") || "").replace(/[^0-9]/g, "").padStart(8, "0");
const st = (params.get("st") || "NA").replace(/[^A-Z0-9]/gi, "").toUpperCase();
const pageEl = document.getElementById("page");
const MIX = ["Studio", "1BR", "2BR", "3BR", "4BR", "5BR+"];
let rec = null, all = [];

const fact = (label, value) => (value == null || value === "" ? "" : `<dt>${label}</dt><dd>${value}</dd>`);

/* ---------- links to Greysteel's other tools ---------- */
const HAMPTON = ["Virginia Beach", "Norfolk", "Chesapeake", "Portsmouth", "Suffolk", "Hampton", "Newport News", "Poquoson", "Williamsburg", "James City", "York", "Gloucester", "Isle Of Wight"];
function loanidMarket(r) {
  if (r.st === "DC") return "dc";
  if (r.st === "MD" && r.county === "Montgomery") return "montgomery";
  if (r.st === "MD" && r.county === "Prince George's") return "princegeorges";
  if (r.st === "MD" && r.county === "Baltimore City") return "baltimore";
  if (r.st === "VA" && HAMPTON.some((c) => (r.county || "").toLowerCase().startsWith(c.toLowerCase()))) return "hampton";
  return null;
}
function toolLinks(r) {
  const out = [];
  if (r.pbs8) out.push(["PBS8", "Section 8 rents, renewals and owner", r.pbs8]);
  if (r.rd515) out.push(["515 Atlas", "Also has a USDA Section 515 loan", `https://cml97.github.io/usda-515-atlas/detail.html?id=${encodeURIComponent(r.rd515)}`]);
  const m = loanidMarket(r);
  if (m && r.addr) out.push(["LoanID", "Loan, deed owner and priority score", `https://mrare-cmd.github.io/greysteel-hampton-roads/?m=${m}&a=${encodeURIComponent(r.addr)}`]);
  if (m && m !== "baltimore") out.push(["Owner 360", "Search the owner's portfolio", "https://mrare-cmd.github.io/greysteel-owner360/"]);
  if (r.st === "DC") out.push(["TOPA Tracker", "Offers of sale; search by address", "https://mrare-cmd.github.io/greysteel-topa/#table/ofs5"]);
  const where = [r.addr, r.city, r.st, r.zip].filter(Boolean).join(", ");
  if (where) out.push(["Google Maps", "Street view and surroundings", `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(where)}`]);
  return out;
}

/* ---------- loan history ---------- */
function history(r) {
  const byFha = new Map(all.map((x) => [x.fha, x]));
  let chain;
  if (r.status === "Active") chain = [r, ...(r.prior || []).map((f) => byFha.get(f)).filter(Boolean)];
  else chain = [r.succ && byFha.get(r.succ), r, ...(r.related || []).map((f) => byFha.get(f)).filter(Boolean)].filter(Boolean);
  chain.sort((a, b) => (b.endorsed || "").localeCompare(a.endorsed || ""));
  if (chain.length < 2) return `<p class="muted" style="margin:0">No earlier FHA loans found for this property in HUD's records.</p>`;
  return `<table class="history num"><tbody>${chain.map((x) => `<tr class="${x.fha === r.fha ? "current" : "row-link"}" ${x.fha === r.fha ? "" : `data-href="${propertyUrl(x)}"`}>
    <td>${(x.endorsed || "").slice(0, 4) || "?"}–${x.status === "Active" ? "now" : (x.term_date || "").slice(0, 4) || "?"}</td>
    <td>${x.fha === r.fha ? esc(x.program) : `<a href="${propertyUrl(x)}">${esc(x.program)}</a>`}</td>
    <td>${pct(x.rate)}</td><td>${money(x.orig)}</td>
    <td>${x.status === "Active" ? "Active" : esc(x.term_type || "Paid off")}</td>
    <td class="muted">${esc(x.servicer || "")}</td></tr>`).join("")}</tbody></table>
    <p class="small muted" style="margin:0">Matched on property name and ZIP. A renamed property won't link.</p>`;
}

/* ---------- refi panel ---------- */
function refiPanel(r) {
  if (r.status !== "Active") return "";
  const rate = refi.get();
  const now = r.pi;
  const next = payment(rate, r.months_left, r.upb);
  const sav = refiSavings(r, rate);
  const score = refiScore(r, rate);
  return `<section class="panel" id="refi">
    <h2>Refinance check <small><label>at <input class="inp short num" id="refi-rate" value="${rate.toFixed(2)}" inputmode="decimal" aria-label="Refinance rate" style="width:64px;height:26px"> %</label></small></h2>
    <div class="refi-grid">
      <div><span>P&amp;I now, monthly</span><b>${money(now, { exact: true })}</b></div>
      <div><span>At ${rate.toFixed(2)}%, monthly</span><b>${next == null ? "—" : money(next, { exact: true })}</b></div>
      <div><span>Savings a year</span><b class="${sav > 0 ? "good" : ""}">${sav == null ? "—" : sav > 0 ? money(sav) : "None"}</b>${sav != null && sav <= 0 ? `<span>Already below ${rate.toFixed(2)}%</span>` : ""}</div>
    </div>
    ${score == null ? "" : `<div class="score"><span class="small muted" style="width:90px">Refi score</span><div class="bar"><div style="width:${score}%"></div></div><b class="num">${score}</b></div>`}
    <p class="small muted" style="margin:0">Today's balance of ${money(r.upb)} re-amortized at ${rate.toFixed(2)}% over the same ${int(r.months_left)} months left, before MIP and closing costs. The score (0–100) weighs the rate gap most, then loan size, then time left. Change the rate here or on the Loans page; it's remembered.</p>
  </section>`;
}

function render() {
  const r = rec;
  const active = r.status === "Active";
  const watching = watch.has(r.fha);
  const where = [r.addr, [r.city, r.st].filter(Boolean).join(", ") + (r.zip ? " " + r.zip : ""), r.county && r.county !== "District Of Columbia" ? `${r.county}${/county|city/i.test(r.county) ? "" : " County"}` : null].filter(Boolean).join(" · ");
  const mix = (r.mix || []).map((n, i) => (n ? `${int(n)} × ${MIX[i]}` : "")).filter(Boolean).join(", ");
  document.title = `${r.name || "Property"} · FHA Loan Atlas`;

  pageEl.innerHTML = `
    <div class="crumbs"><a href="${document.referrer && new URL(document.referrer).origin === location.origin && !document.referrer.includes("property.html") ? esc(document.referrer) : "index.html"}">← Back to loans</a></div>
    <div class="prop-head">
      <div>
        <div class="meta">FHA ${fhaFmt(r.fha)} · ${esc(r.program)} · ${active ? "Active" : "Paid off"}${r.units ? ` · ${int(r.units)} ${r.biz === "MF Residential" ? "units" : "units or beds"}` : ""}</div>
        <h1>${esc(r.name || "(no name)")}</h1>
        <div class="sub">${esc(where)}</div>
      </div>
      <div class="actions">
        <button type="button" class="btn" id="btn-watch">${watching ? "★ Watching" : "☆ Watch"}</button>
        <button type="button" class="btn" id="btn-copy">Copy link</button>
        <a class="btn" href="${esc(mailLink(location.href, `FHA Loan Atlas: ${r.name}`))}">Email</a>
        ${r.pbs8 ? `<a class="btn btn-dark" href="${esc(r.pbs8)}" target="_blank" rel="noopener">Open in PBS8 ↗</a>` : ""}
      </div>
    </div>

    <div class="kv-strip">
      <div><span>Rate</span><b>${pct(r.rate)}</b></div>
      ${active ? `<div><span>Unpaid balance</span><b>${money(r.upb)}</b></div>` : `<div><span>Paid off</span><b>${monthYear(r.term_date)}</b></div>`}
      <div><span>Original amount</span><b>${money(r.orig)}</b></div>
      ${active ? `<div><span>Matures</span><b>${monthYear(r.maturity)}</b></div>` : `<div><span>How</span><b>${esc(r.term_type || "—")}</b></div>`}
      ${active ? `<div><span>HAP ends</span><b>${r.hap_exp ? monthYear(r.hap_exp) : "—"}</b></div>` : `<div><span>Was due to mature</span><b>${monthYear(r.maturity)}</b></div>`}
    </div>

    <div class="cols">
      <div class="wide">
        ${refiPanel(r)}
        <section class="panel">
          <h2>Loan terms</h2>
          <dl class="facts">
            ${fact("Section of the Act", r.soa ? `${esc(r.soa)}${r.soa_code ? ` <span class="muted">(${esc(r.soa_code)})</span>` : ""}` : null)}
            ${fact("Asset type", esc(ASSET_TYPES[r.biz] || r.biz))}
            ${fact("Endorsed", r.endorsed ? `${longDate(r.endorsed)}${r.final_endorsed && r.final_endorsed !== r.endorsed ? ` · final ${longDate(r.final_endorsed)}` : ""}` : null)}
            ${fact("First payment", r.first_pmt ? longDate(r.first_pmt) : null)}
            ${fact("Term", r.term ? `${int(r.term)} months${active && r.months_left != null ? `, ${int(r.months_left)} left` : ""}` : null)}
            ${fact("Original amount", money(r.orig, { exact: true }))}
            ${active ? fact("Unpaid balance", `${money(r.upb, { exact: true })} <span class="muted small">HUD's scheduled figure</span>`) : ""}
            ${active ? fact("Monthly P&amp;I", money(r.pi, { exact: true })) : ""}
            ${fact("Holder", esc(r.holder))}
            ${fact("Servicer", esc(r.servicer))}
            ${!active ? fact("Paid off", `${longDate(r.term_date)}${r.term_type ? ` · ${esc(r.term_type)}` : ""}${r.claim ? ` · ${esc(r.claim.toLowerCase())}` : ""}`) : ""}
            ${fact("Financing", [r.te ? `<span class="flag">Tax-exempt bonds</span>` : "", r.tc ? `<span class="flag">LIHTC</span>` : ""].join("") || null)}
          </dl>
        </section>
        <section class="panel"><h2>Loan history</h2>${history(r)}</section>
      </div>

      <aside class="narrow">
        ${r.hap ? `<section class="panel s8">
          <h2>Section 8 contract${r.hap2 ? "s" : ""}</h2>
          <dl class="facts" style="grid-template-columns:110px 1fr">
            ${fact("Contract", `<b>${esc(r.hap)}</b>`)}
            ${fact("Program", esc(r.hap_program))}
            ${fact("HAP units", r.hap_units != null ? `${int(r.hap_units)}${r.units ? ` of ${int(r.units)}` : ""}${mix ? ` · ${mix}` : ""}` : null)}
            ${fact("Ends", r.hap_exp ? `<b>${longDate(r.hap_exp)}</b>` : null)}
            ${r.hap2 ? fact("Second contract", `${esc(r.hap2)}${r.hap2_program ? " · " + esc(r.hap2_program) : ""}${r.hap2_units ? ` · ${int(r.hap2_units)} units` : ""}${r.hap2_exp ? ` · ends ${longDate(r.hap2_exp)}` : ""}`) : ""}
          </dl>
        </section>` : ""}
        <section class="panel" id="tools">
          <h2>Open in</h2>
          <div class="links">${toolLinks(r).map(([n, d, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener"><b>${n} ↗</b><span>${d}</span></a>`).join("")}</div>
        </section>
        ${active && (r.reac || r.mgmt || r.hub || r.category) ? `<section class="panel">
          <h2>Property</h2>
          <dl class="facts" style="grid-template-columns:120px 1fr">
            ${fact("REAC", r.reac ? `${esc(r.reac)}${r.reac_date ? ` · ${monthYear(r.reac_date)}` : ""}` : null)}
            ${fact("Management", esc(r.mgmt))}
            ${fact("Mgmt phone", esc(r.mgmt_phone))}
            ${fact("Site phone", esc(r.site_phone))}
            ${fact("HUD category", esc(r.category))}
            ${fact("Assisted units", r.assisted_units ? int(r.assisted_units) : null)}
            ${fact("HUD office", esc(r.hub))}
            ${fact("Flags", [r.watch ? `<span class="flag warm">HUD watch list</span>` : "", r.default ? `<span class="flag warm">Default or delinquent</span>` : ""].join("") || null)}
          </dl>
        </section>` : ""}
        ${r.lat ? `<div id="pmap" role="img" aria-label="Map of the property location"></div>` : ""}
      </aside>
    </div>`;

  if (r.lat && window.L) {
    const m = window.L.map("pmap", { zoomControl: false, scrollWheelZoom: false }).setView([r.lat, r.lon], 14);
    window.L.tileLayer("https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}", { maxZoom: 16, attribution: "Esri" }).addTo(m);
    window.L.circleMarker([r.lat, r.lon], { radius: 8, color: "#081937", weight: 2, fillColor: "#f29651", fillOpacity: 1 }).addTo(m);
  }
}

pageEl.addEventListener("click", (e) => {
  const tr = !e.target.closest("a, button, input") && e.target.closest("tr[data-href]");
  if (tr) { location.href = tr.dataset.href; return; }
  if (e.target.closest("#btn-watch")) { watch.toggle(rec); render(); }
  if (e.target.closest("#btn-copy")) copyLink(location.href, "Link to this property");
});
pageEl.addEventListener("change", (e) => {
  if (e.target.id !== "refi-rate") return;
  const v = parseFloat(e.target.value);
  if (v > 0 && v < 20) refi.set(v);
  render();
  document.getElementById("refi-rate")?.focus();
});
pageEl.addEventListener("keydown", (e) => { if (e.target.id === "refi-rate" && e.key === "Enter") e.target.blur(); });

async function main() {
  if (!boot("loans")) return;
  if (!/^\d{8}$/.test(fha)) { pageEl.innerHTML = `<p class="empty">No FHA number in the link.</p>`; return; }
  const shard = await fetchData(`by-state/${st}.json`);
  all = shard.active.map((r) => ({ ...r, status: "Active" })).concat(shard.terminated.map((r) => ({ ...r, status: "Terminated" })));
  rec = all.find((r) => r.fha === fha);
  if (!rec) {
    pageEl.innerHTML = `<div class="crumbs"><a href="index.html">← Back to loans</a></div><p class="empty">FHA ${fhaFmt(fha)} isn't in ${esc(STATE_NAMES[st] || st)}'s data this month. HUD may have moved or retired it.</p>`;
    return;
  }
  render();
}

main().catch((e) => {
  if (String(e.message).includes("Sign-in")) return;
  pageEl.innerHTML = `<p class="empty">Could not load this property: ${esc(e.message)}</p>`;
});
