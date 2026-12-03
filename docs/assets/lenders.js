import { boot, loadLoans, readFilters, writeFilters, applyFilters, rowsForStatus, esc, int, pct, money, STATE_NAMES } from "./core.js";
import { mountFilters } from "./filters.js";

const f = readFilters();
let data, by = "servicer", sort = "amt", dir = -1;
const thisYear = new Date().getFullYear();
const twoYearsAgo = (() => { const d = new Date(); d.setFullYear(d.getFullYear() - 2); return d.toISOString().slice(0, 10); })();

function groupRows(rows) {
  const groups = new Map();
  for (const r of rows) {
    const k = by === "year" ? (r.endorsed || "").slice(0, 4) || "(none)" : r[by] || "(not reported)";
    let g = groups.get(k);
    if (!g) groups.set(k, (g = { name: k, n: 0, amt: 0, units: 0, rateW: 0, rateBase: 0, d4: 0, f: 0, a7: 0, hc: 0, recent: 0, lenders: new Set() }));
    const orig = r.orig || 0;
    const amt = by === "year" ? orig : (r.status === "Active" ? r.upb : r.orig) || 0;
    g.n++; g.amt += amt; g.units += r.units || 0;
    if (r.rate != null) { g.rateW += r.rate * (orig || 1); g.rateBase += orig || 1; }
    if (r.program === "221(d)(4)") g.d4++;
    else if (r.program === "223(f)") g.f++;
    else if (r.program === "223(a)(7)") g.a7++;
    else if (r.program === "232 Healthcare") g.hc++;
    if ((r.endorsed || "") >= twoYearsAgo) g.recent++;
    if (r.servicer) g.lenders.add(r.servicer);
  }
  return [...groups.values()].map((g) => ({ ...g, rate: g.rateBase ? g.rateW / g.rateBase : null, lenders: g.lenders.size }));
}

function update() {
  // Endorsements by year read best across active and paid-off loans together.
  const status = by === "year" && data.terminated ? "All" : f.status;
  const rows = applyFilters(rowsForStatus(data, status), { ...f, status });
  const list = groupRows(rows);
  const total = list.reduce((s, g) => s + g.amt, 0) || 1;
  for (const g of list) g.share = g.amt / total;
  const key = by === "year" && sort === "amt" ? "name" : sort;
  const d = by === "year" && sort === "amt" ? -1 : dir;
  list.sort((a, b) => ((a[key] ?? -1) > (b[key] ?? -1) ? 1 : (a[key] ?? -1) < (b[key] ?? -1) ? -1 : 0) * d);
  const maxShare = Math.max(...list.map((g) => g.share), 0.0001);

  const amtLabel = by === "year" ? "Endorsed amount" : f.status === "Active" ? "Balance" : f.status === "Terminated" ? "Original amount" : "Balance or original";
  const cols = by === "year"
    ? [["name", "Year endorsed"], ["n", "Loans", 1], ["amt", amtLabel, 1], ["share", "Share", 1], ["rate", "Avg rate", 1], ["units", "Units", 1], ["d4", "221(d)(4)", 1], ["f", "223(f)", 1], ["a7", "223(a)(7)", 1], ["hc", "232", 1], ["lenders", "Servicers", 1]]
    : [["name", by === "servicer" ? "Servicer" : "Holder"], ["n", "Loans", 1], ["amt", amtLabel, 1], ["share", "Share", 1], ["rate", "Avg rate", 1], ["units", "Units", 1], ["d4", "221(d)(4)", 1], ["f", "223(f)", 1], ["a7", "223(a)(7)", 1], ["hc", "232", 1], ["recent", "Endorsed last 2 yrs", 1]];
  const link = (g) => {
    if (by === "servicer") return `<a class="pname" href="index.html#status=${f.status}&servicers=${encodeURIComponent(g.name)}${f.states.length ? "&states=" + f.states.join("|") : ""}">${esc(g.name)}</a>`;
    return `<span class="pname">${esc(g.name)}${by === "year" && +g.name === thisYear ? " <span class='faint small'>(year to date)</span>" : ""}</span>`;
  };
  document.getElementById("table").innerHTML = `
    <thead><tr>${cols.map(([k, l, r]) => `<th class="sortable ${r ? "r" : ""} ${key === k ? "sorted" : ""}" data-sort="${k}">${l}${key === k ? (d > 0 ? " ↑" : " ↓") : ""}</th>`).join("")}</tr></thead>
    <tbody>${list.slice(0, 400).map((g) => `<tr ${by === "servicer" ? `class="row-link" data-href="index.html#status=${f.status}&servicers=${encodeURIComponent(g.name)}${f.states.length ? "&states=" + f.states.join("|") : ""}"` : ""}>
      <td>${link(g)}</td>
      <td class="r num">${int(g.n)}</td><td class="r num">${money(g.amt)}</td>
      <td class="r num"><div style="display:flex;align-items:center;gap:8px;justify-content:flex-end"><div style="width:70px;height:6px;background:#dfdee1"><div style="height:6px;background:#3b7f83;width:${(g.share / maxShare * 100).toFixed(1)}%"></div></div>${(g.share * 100).toFixed(1)}%</div></td>
      <td class="r num">${pct(g.rate)}</td><td class="r num">${int(g.units)}</td>
      <td class="r num">${int(g.d4)}</td><td class="r num">${int(g.f)}</td><td class="r num">${int(g.a7)}</td><td class="r num">${int(g.hc)}</td>
      <td class="r num">${int(by === "year" ? g.lenders : g.recent)}</td>
    </tr>`).join("") || `<tr><td colspan="11" class="empty">No loans match these filters.</td></tr>`}</tbody>`;
  const where = f.states.length === 1 ? STATE_NAMES[f.states[0]] || f.states[0] : f.states.length ? f.states.join(", ") : "";
  document.getElementById("title").textContent = by === "year" ? `FHA endorsements by year${where ? " in " + where : ""}` : `${by === "servicer" ? "Servicers" : "Holders"}${where ? " in " + where : ""}`;
  document.getElementById("summary").textContent = by === "year"
    ? `${int(rows.length)} loans, active and paid off, grouped by the year HUD first endorsed them · ${money(total)} endorsed`
    : `${int(list.length)} ${by === "servicer" ? "servicers" : "holders"} · ${int(rows.length)} loans · ${money(total)}`;
  document.getElementById("foot-note").textContent = by === "year"
    ? "Paid-off loans are included so earlier years aren't undercounted. Amounts are original mortgage amounts; rates are weighted by them."
    : "Average rate is weighted by original amount. Lender names are HUD's, cleaned up where HUD cuts them off at 30 characters.";
}

async function main() {
  if (!boot("lenders")) return;
  data = await loadLoans({ terminated: f.status !== "Active" });
  mountFilters(document.getElementById("filterbar"), {
    filters: f, data, showScreens: false,
    onChange: async () => { if ((f.status !== "Active" || by === "year") && !data.terminated) Object.assign(data, await loadLoans({ terminated: true })); update(); },
    onHash: (hash) => { location.href = `index.html#${hash}`; },
  });
  loadLoans({ terminated: true }).then((d) => { Object.assign(data, d); if (by === "year") update(); }).catch(() => {});
  writeFilters(f);
  update();
}

document.querySelector("[aria-label='Group by']").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-by]");
  if (!b) return;
  by = b.dataset.by;
  document.querySelectorAll("[data-by]").forEach((x) => x.classList.toggle("on", x === b));
  if (by === "year" && !data.terminated) Object.assign(data, await loadLoans({ terminated: true }));
  sort = "amt"; dir = -1;
  update();
});
document.getElementById("table").addEventListener("click", (e) => {
  const tr = !e.target.closest("a, button") && !String(window.getSelection()) && e.target.closest("tr[data-href]");
  if (tr) { e.metaKey || e.ctrlKey ? window.open(tr.dataset.href, "_blank") : (location.href = tr.dataset.href); return; }
  const th = e.target.closest("[data-sort]");
  if (!th) return;
  if (sort === th.dataset.sort) dir = -dir; else { sort = th.dataset.sort; dir = sort === "name" ? 1 : -1; }
  update();
});

main().catch((e) => { if (!String(e.message).includes("Sign-in")) document.getElementById("table").innerHTML = `<tbody><tr><td class="empty">Could not load: ${esc(e.message)}</td></tr></tbody>`; });
