import { boot, loadLoans, readFilters, writeFilters, applyFilters, rowsForStatus, esc, int, pct, money, STATE_NAMES } from "./core.js";
import { mountFilters } from "./filters.js";

const f = readFilters();
let data, by = "servicer", sort = "amt", dir = -1;
const twoYearsAgo = (() => { const d = new Date(); d.setFullYear(d.getFullYear() - 2); return d.toISOString().slice(0, 10); })();

function update() {
  const rows = applyFilters(rowsForStatus(data, f.status), { ...f, servicers: by === "servicer" ? f.servicers : [] });
  const groups = new Map();
  for (const r of rows) {
    const k = r[by] || "(not reported)";
    let g = groups.get(k);
    if (!g) groups.set(k, (g = { name: k, n: 0, amt: 0, units: 0, rateW: 0, rateBase: 0, d4: 0, f: 0, a7: 0, hc: 0, recent: 0 }));
    const amt = (r.status === "Active" ? r.upb : r.orig) || 0;
    g.n++; g.amt += amt; g.units += r.units || 0;
    if (r.rate != null) { g.rateW += r.rate * (amt || 1); g.rateBase += amt || 1; }
    if (r.program === "221(d)(4)") g.d4++;
    else if (r.program === "223(f)") g.f++;
    else if (r.program === "223(a)(7)") g.a7++;
    else if (r.program === "232 Healthcare") g.hc++;
    if ((r.endorsed || "") >= twoYearsAgo) g.recent++;
  }
  const total = [...groups.values()].reduce((s, g) => s + g.amt, 0) || 1;
  const list = [...groups.values()].map((g) => ({ ...g, rate: g.rateBase ? g.rateW / g.rateBase : null, share: g.amt / total }));
  list.sort((a, b) => ((a[sort] ?? -1) > (b[sort] ?? -1) ? 1 : (a[sort] ?? -1) < (b[sort] ?? -1) ? -1 : 0) * dir);

  const maxShare = Math.max(...list.map((g) => g.share), 0.0001);
  const amtLabel = f.status === "Active" ? "UPB" : f.status === "Terminated" ? "ORIGINAL" : "UPB / ORIGINAL";
  const cols = [["name", "LENDER"], ["n", "LOANS", 1], ["amt", amtLabel, 1], ["share", "SHARE", 1], ["rate", "WTD RATE", 1], ["units", "UNITS", 1], ["d4", "221(D)(4)", 1], ["f", "223(F)", 1], ["a7", "223(A)(7)", 1], ["hc", "232", 1], ["recent", "ENDORSED ≤ 2 YRS", 1]];
  document.getElementById("table").innerHTML = `
    <thead><tr>${cols.map(([k, l, r]) => `<th class="sortable ${r ? "r" : ""} ${sort === k ? "sorted" : ""}" data-sort="${k}">${l}${sort === k ? (dir > 0 ? " ▴" : " ▾") : ""}</th>`).join("")}</tr></thead>
    <tbody>${list.slice(0, 300).map((g) => `<tr>
      <td>${by === "servicer" ? `<a class="pname" href="index.html#status=${f.status}&servicers=${encodeURIComponent(g.name)}${f.states.length ? "&states=" + f.states.join("|") : ""}">${esc(g.name)}</a>` : `<span class="pname">${esc(g.name)}</span>`}</td>
      <td class="r num">${int(g.n)}</td><td class="r num"><b style="color:var(--navy)">${money(g.amt)}</b></td>
      <td class="r num"><div style="display:flex;align-items:center;gap:8px;justify-content:flex-end"><div class="bar" style="width:70px"><div style="width:${(g.share / maxShare * 100).toFixed(1)}%"></div></div>${(g.share * 100).toFixed(1)}%</div></td>
      <td class="r num">${pct(g.rate)}</td><td class="r num">${int(g.units)}</td>
      <td class="r num">${int(g.d4)}</td><td class="r num">${int(g.f)}</td><td class="r num">${int(g.a7)}</td><td class="r num">${int(g.hc)}</td><td class="r num">${int(g.recent)}</td>
    </tr>`).join("") || `<tr><td colspan="11" class="empty">No loans match these filters.</td></tr>`}</tbody>`;
  document.getElementById("showing").textContent = `${int(list.length)} ${by === "servicer" ? "servicers" : "holders"} · ${int(rows.length)} loans · ${money(total)}`;
  document.getElementById("title").textContent = f.states.length === 1 ? `Lenders · ${STATE_NAMES[f.states[0]] || f.states[0]}` : "Lenders";
}

async function main() {
  if (!boot("lenders")) return;
  data = await loadLoans({ terminated: f.status !== "Active" });
  mountFilters(document.getElementById("filters"), {
    filters: f, data,
    onChange: async () => { if (f.status !== "Active" && !data.terminated) Object.assign(data, await loadLoans({ terminated: true })); update(); },
  });
  writeFilters(f);
  update();
}

document.querySelector("[aria-label='Group by']").addEventListener("click", (e) => {
  const b = e.target.closest("[data-by]");
  if (!b) return;
  by = b.dataset.by;
  document.querySelectorAll("[data-by]").forEach((x) => x.classList.toggle("on", x === b));
  update();
});
document.getElementById("table").addEventListener("click", (e) => {
  const th = e.target.closest("[data-sort]");
  if (!th) return;
  if (sort === th.dataset.sort) dir = -dir; else { sort = th.dataset.sort; dir = sort === "name" ? 1 : -1; }
  update();
});

main().catch((e) => { if (!String(e.message).includes("Sign-in")) document.getElementById("table").innerHTML = `<tbody><tr><td class="empty">Could not load: ${esc(e.message)}</td></tr></tbody>`; });
