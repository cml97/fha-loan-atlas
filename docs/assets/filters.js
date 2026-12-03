/* The filter bar: status switch, search, and chip popovers. Shared by every list page. */
import { esc, int, ASSET_TYPES, STATE_NAMES, writeFilters, DEFAULT_FILTERS } from "./core.js";

const count = (rows, key) => {
  const m = new Map();
  for (const r of rows) { const v = r[key]; if (v) m.set(v, (m.get(v) || 0) + 1); }
  return m;
};

/**
 * mount(el, { filters, data, onChange, showStatus })
 * data = { active, terminated|null }. Calls onChange(filters) after each change.
 */
export function mountFilters(el, { filters, data, onChange, showStatus = true, statusCounts }) {
  const f = filters;
  let open = null;
  let narrow = "";

  function fire() { writeFilters(f); render(); onChange(f); }

  function universe() {
    const rows = f.status === "Terminated" ? data.terminated || [] : f.status === "All" ? data.active.concat(data.terminated || []) : data.active;
    return rows;
  }

  function chip(key, label, active, body) {
    return `<div class="chip-wrap">
      <button type="button" class="chip ${active ? "on" : ""}" data-pop="${key}" aria-expanded="${open === key}">${esc(label)}${active ? ` <span class="x" data-clear="${key}" aria-label="Clear ${esc(label)}">×</span>` : ""}</button>
      ${open === key ? `<div class="pop" role="dialog">${body}</div>` : ""}
    </div>`;
  }

  function checklist(key, options, labelFn = (v) => v, searchable = false) {
    const sel = new Set(f[key]);
    return `${searchable ? `<input type="search" class="pop-search" placeholder="Type to narrow…" data-narrow="${key}">` : ""}
      <div class="pop-list">${options.map(([v, n]) => `
        <label class="check" data-val="${esc(String(v).toLowerCase())}"><input type="checkbox" data-key="${key}" value="${esc(v)}" ${sel.has(v) ? "checked" : ""}>
        <span>${esc(labelFn(v))}</span><span class="muted num">${int(n)}</span></label>`).join("")}</div>
      <div class="pop-foot"><button type="button" class="link-btn" data-clear="${key}">Clear</button><button type="button" class="btn btn-small btn-dark" data-close>Done</button></div>`;
  }

  function render() {
    const rows = universe();
    const sorted = (m) => [...m.entries()].sort((a, b) => b[1] - a[1]);
    const states = [...count(rows, "st").entries()].sort((a, b) => a[0].localeCompare(b[0]));
    const countyRows = f.states.length ? data.active.filter((r) => f.states.includes(r.st) && r.county) : [];
    const counties = sorted(count(countyRows.map((r) => ({ k: `${r.st}|${r.county}` })), "k"));
    const term = f.status !== "Active";
    const act = f.status !== "Terminated";
    const range = (a, b, unit = "") => (a || b ? `${a || "…"}–${b || "…"}${unit}` : "");

    const sc = statusCounts || {};
    el.innerHTML = `
      ${showStatus ? `<div class="seg" role="group" aria-label="Loan status">
        ${["Active", "Terminated", "All"].map((s) => `<button type="button" data-status="${s}" class="${f.status === s ? "on" : ""}">${s.toUpperCase()}${sc[s] != null ? ` · ${int(sc[s])}` : ""}</button>`).join("")}
      </div>` : ""}
      <div class="filter-row">
        <span class="eyebrow muted">FILTERS</span>
        ${chip("states", f.states.length ? `State: ${f.states.join(", ")}` : "State", f.states.length,
          checklist("states", states, (s) => `${s}${STATE_NAMES[s] ? " · " + STATE_NAMES[s] : ""}`, true))}
        ${f.states.length && act ? chip("counties", f.counties.length ? `County: ${f.counties.length}` : "County", f.counties.length,
          checklist("counties", counties, (k) => k.split("|").reverse().join(", "), true)) : ""}
        ${chip("biz", f.biz.length ? f.biz.map((b) => ASSET_TYPES[b] || b).join(", ") : "Asset type", f.biz.length,
          checklist("biz", sorted(count(rows, "biz")), (b) => ASSET_TYPES[b] || b))}
        ${chip("programs", f.programs.length ? `Program: ${f.programs.length > 2 ? f.programs.length : f.programs.join(", ")}` : "Program", f.programs.length,
          checklist("programs", sorted(count(rows, "program"))))}
        ${chip("rate", range(f.rateMin, f.rateMax, "%") ? `Rate ${range(f.rateMin, f.rateMax, "%")}` : "Rate", f.rateMin || f.rateMax,
          `<div class="pop-range"><label>From <input type="number" step="0.25" min="0" data-field="rateMin" value="${esc(f.rateMin)}">%</label>
           <label>To <input type="number" step="0.25" min="0" data-field="rateMax" value="${esc(f.rateMax)}">%</label></div>
           <div class="pop-foot"><button type="button" class="link-btn" data-clear="rate">Clear</button><button type="button" class="btn btn-small btn-dark" data-close>Done</button></div>`)}
        ${chip("maturity", range(f.matFrom, f.matTo) ? `Matures ${range(f.matFrom, f.matTo)}` : "Maturity", f.matFrom || f.matTo,
          `<div class="pop-range"><label>From <input type="number" placeholder="year" data-field="matFrom" value="${esc(f.matFrom)}"></label>
           <label>To <input type="number" placeholder="year" data-field="matTo" value="${esc(f.matTo)}"></label></div>
           <div class="pop-foot"><button type="button" class="link-btn" data-clear="maturity">Clear</button><button type="button" class="btn btn-small btn-dark" data-close>Done</button></div>`)}
        ${chip("servicers", f.servicers.length ? `Servicer: ${f.servicers.length > 1 ? f.servicers.length : f.servicers[0]}` : "Servicer", f.servicers.length,
          checklist("servicers", sorted(count(rows, "servicer")), (s) => s, true))}
        ${act ? `<button type="button" class="chip ${f.s8 ? "on" : ""}" data-toggle="s8">Has Section 8${f.s8 ? ' <span class="x">×</span>' : ""}</button>` : ""}
        ${act ? chip("hapBy", f.hapBy ? `HAP expires by ${f.hapBy}` : "HAP expiring", f.hapBy,
          `<div class="pop-range"><label>Expires by <input type="number" placeholder="year" data-field="hapBy" value="${esc(f.hapBy)}"></label></div>
           <div class="pop-foot"><button type="button" class="link-btn" data-clear="hapBy">Clear</button><button type="button" class="btn btn-small btn-dark" data-close>Done</button></div>`) : ""}
        <button type="button" class="chip ${f.te ? "on" : ""}" data-toggle="te">Tax-exempt${f.te ? ' <span class="x">×</span>' : ""}</button>
        <button type="button" class="chip ${f.tc ? "on" : ""}" data-toggle="tc">LIHTC${f.tc ? ' <span class="x">×</span>' : ""}</button>
        ${term ? chip("termed", range(f.termFrom, f.termTo) ? `Terminated ${range(f.termFrom, f.termTo)}` : "Terminated", f.termFrom || f.termTo,
          `<div class="pop-range"><label>From <input type="number" placeholder="year" data-field="termFrom" value="${esc(f.termFrom)}"></label>
           <label>To <input type="number" placeholder="year" data-field="termTo" value="${esc(f.termTo)}"></label></div>
           <div class="pop-foot"><button type="button" class="link-btn" data-clear="termed">Clear</button><button type="button" class="btn btn-small btn-dark" data-close>Done</button></div>`) : ""}
        ${term ? chip("termTypes", f.termTypes.length ? `Type: ${f.termTypes.length > 1 ? f.termTypes.length : f.termTypes[0]}` : "Termination type", f.termTypes.length,
          checklist("termTypes", sorted(count(data.terminated || [], "term_type")))) : ""}
        ${f.matWithin ? `<button type="button" class="chip on" data-clear="matWithin">Matures ≤ ${esc(f.matWithin)} mo <span class="x">×</span></button>` : ""}
        ${f.hapWithin ? `<button type="button" class="chip on" data-clear="hapWithin">HAP expires ≤ ${esc(f.hapWithin)} mo <span class="x">×</span></button>` : ""}
        ${f.unitsMin || f.unitsMax ? `<button type="button" class="chip on" data-clear="units">Units ${esc(f.unitsMin || "…")}–${esc(f.unitsMax || "…")} <span class="x">×</span></button>` : ""}
        ${f.upbMin || f.upbMax ? `<button type="button" class="chip on" data-clear="upb">Balance ${f.upbMin ? "$" + (+f.upbMin / 1e6).toFixed(1) + "M" : "…"}–${f.upbMax ? "$" + (+f.upbMax / 1e6).toFixed(1) + "M" : "…"} <span class="x">×</span></button>` : ""}
        ${f.reacMax ? `<button type="button" class="chip on" data-clear="reacMax">REAC ≤ ${esc(f.reacMax)} <span class="x">×</span></button>` : ""}
        ${f.near ? `<button type="button" class="chip on" data-clear="near">Within ${esc(f.near.split(",")[2])} mi of ${esc(f.near.split(",").slice(3).join(","))} <span class="x">×</span></button>` : ""}
        ${anyActive() ? `<button type="button" class="link-btn" data-reset>Clear all</button>` : ""}
      </div>`;
    const n = el.querySelector(".pop-search");
    if (n) {
      n.value = narrow;
      applyNarrow(narrow);
      if (document.activeElement === document.body || !document.activeElement || el.contains(document.activeElement) === false) n.focus();
    }
  }

  function applyNarrow(q) {
    q = q.toLowerCase();
    el.querySelectorAll(".pop-list .check").forEach((c) => { c.style.display = !q || c.textContent.toLowerCase().includes(q) ? "" : "none"; });
  }

  function anyActive() {
    return Object.keys(DEFAULT_FILTERS).some((k) => !["status", "q", "sort", "dir"].includes(k) &&
      (Array.isArray(f[k]) ? f[k].length : f[k]));
  }

  function clear(key) {
    const groups = { rate: ["rateMin", "rateMax"], maturity: ["matFrom", "matTo"], termed: ["termFrom", "termTo"], units: ["unitsMin", "unitsMax"], upb: ["upbMin", "upbMax"] };
    if (key === "near" && f.sort === "dist") { f.sort = "upb"; f.dir = "desc"; }
    for (const k of groups[key] || [key]) f[k] = Array.isArray(DEFAULT_FILTERS[k]) ? [] : DEFAULT_FILTERS[k];
    if (key === "states") f.counties = [];
  }

  el.addEventListener("click", (e) => {
    const t = e.target;
    const clr = t.closest("[data-clear]");
    if (clr) { e.stopPropagation(); clear(clr.dataset.clear); if (!clr.closest(".pop")) open = null; fire(); return; }
    if (t.closest("[data-reset]")) { for (const k of Object.keys(DEFAULT_FILTERS)) if (!["status", "sort", "dir", "q"].includes(k)) clear(k); open = null; fire(); return; }
    if (t.closest("[data-close]")) { open = null; render(); return; }
    const st = t.closest("[data-status]");
    if (st) { f.status = st.dataset.status; if (f.status === "Terminated" && ["upb", "months_left", "hap_exp"].includes(f.sort)) f.sort = "term_date"; if (f.status === "Active" && f.sort === "term_date") f.sort = "upb"; open = null; fire(); return; }
    const tg = t.closest("[data-toggle]");
    if (tg) { f[tg.dataset.toggle] = !f[tg.dataset.toggle]; fire(); return; }
    const p = t.closest("[data-pop]");
    if (p) { open = open === p.dataset.pop ? null : p.dataset.pop; narrow = ""; render(); }
  });

  el.addEventListener("change", (e) => {
    const t = e.target;
    if (t.dataset.key) {
      const k = t.dataset.key;
      const s = new Set(f[k]);
      t.checked ? s.add(t.value) : s.delete(t.value);
      f[k] = [...s];
      if (k === "states") f.counties = f.counties.filter((c) => f.states.includes(c.split("|")[0]));
      writeFilters(f); onChange(f);
      // Re-render the chip label without closing the popover.
      const scroll = el.querySelector(".pop-list")?.scrollTop;
      render();
      const list = el.querySelector(".pop-list"); if (list && scroll) list.scrollTop = scroll;
    } else if (t.dataset.field) {
      f[t.dataset.field] = t.value; writeFilters(f); onChange(f);
    }
  });

  el.addEventListener("keydown", (e) => {
    const t = e.target;
    if (e.key !== "Enter" || !t.dataset.narrow) return;
    e.preventDefault();
    const q = t.value.trim().toLowerCase();
    if (!q) return;
    const rows = [...el.querySelectorAll(".pop-list .check")].filter((c) => c.style.display !== "none");
    const exact = rows.find((c) => {
      const v = c.querySelector("input").value.toLowerCase();
      const label = c.querySelector("span").textContent.toLowerCase();
      return v === q || label === q || label.endsWith("· " + q);
    });
    const pick = exact || rows[0];
    if (!pick) return;
    const box = pick.querySelector("input");
    const key = box.dataset.key;
    if (!f[key].includes(box.value)) f[key] = [...f[key], box.value];
    if (key === "states") f.counties = f.counties.filter((c) => f.states.includes(c.split("|")[0]));
    narrow = "";
    writeFilters(f); onChange(f); render();
  });

  el.addEventListener("input", (e) => {
    const t = e.target;
    if (t.dataset.narrow) { narrow = t.value; applyNarrow(narrow); }
  });

  // A click inside the bar re-renders it, which detaches e.target before this runs,
  // so only treat clicks on elements still in the page as "outside".
  document.addEventListener("click", (e) => { if (open && e.target.isConnected && !el.contains(e.target)) { open = null; render(); } });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && open) { open = null; render(); } });

  render();
  return { render, setCounts(c) { statusCounts = c; render(); } };
}
