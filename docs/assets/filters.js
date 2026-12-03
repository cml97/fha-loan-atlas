/* The left sidebar: saved screens, watchlist and filters. Shared by loans, map and lenders. */
import { esc, int, ASSET_TYPES, STATE_NAMES, DEFAULT_FILTERS, TOOLS, writeFilters, applyFilters, rowsForStatus } from "./core.js";
import { screens, watch } from "./store.js";

const MAIN_PROGRAMS = ["223(f)", "221(d)(4)", "223(a)(7)", "232 Healthcare", "542(c) Risk Share"];

function counts(rows, key) {
  const m = new Map();
  for (const r of rows) { const v = r[key]; if (v) m.set(v, (m.get(v) || 0) + 1); }
  return m;
}

/** Every active filter as a short label, for the removable row under the title. */
export function describeFilters(f) {
  const out = [];
  const add = (key, label) => out.push({ key, label });
  const range = (a, b, pre = "", post = "") => (a !== "" && b !== "" ? `${pre}${a}–${b}${post}` : a !== "" ? `${pre}${a}${post}+` : `up to ${pre}${b}${post}`);
  if (f.q) add("q", `Search: "${f.q}"`);
  if (f.watch?.length) add("watch", f.screen === "My watchlist" ? "My watchlist" : `Watchlist (${f.watch.length})`);
  if (f.near) add("near", `Within ${f.near.split(",")[2]} mi of ${f.near.split(",").slice(3).join(",")}`);
  if (f.states.length) add("states", `State: ${f.states.join(", ")}`);
  if (f.counties.length) add("counties", `County: ${f.counties.map((c) => c.split("|")[1]).join(", ")}`);
  if (f.biz.length) add("biz", f.biz.map((b) => ASSET_TYPES[b] || b).join(", "));
  if (f.programs.length) add("programs", f.programs.join(", "));
  if (f.te) add("te", "Tax-exempt bonds");
  if (f.tc) add("tc", "LIHTC");
  if (f.inDb?.length) add("inDb", `In ${f.inDb.map((k) => TOOLS[k]?.label || k).join(" or ")}`);
  if (f.rateMin !== "" || f.rateMax !== "") add("rate", `Rate ${range(f.rateMin, f.rateMax, "", "%")}`);
  if (f.upbMin !== "" || f.upbMax !== "") add("upb", `Balance ${range(f.upbMin === "" ? "" : `$${+f.upbMin / 1e6}M`, f.upbMax === "" ? "" : `$${+f.upbMax / 1e6}M`)}`);
  if (f.unitsMin !== "" || f.unitsMax !== "") add("units", `Units ${range(f.unitsMin, f.unitsMax)}`);
  if (f.matWithin) add("matWithin", `Matures within ${f.matWithin} mo`);
  if (f.matFrom || f.matTo) add("mat", `Matures ${range(f.matFrom, f.matTo)}`);
  if (f.s8) add("s8", "Has a HAP contract");
  if (f.hapWithin) add("hapWithin", `HAP ends within ${f.hapWithin} mo`);
  if (f.hapBy) add("hapBy", `HAP ends by ${f.hapBy}`);
  if (f.termFrom || f.termTo) add("termed", `Paid off ${range(f.termFrom, f.termTo)}`);
  if (f.termTypes.length) add("termTypes", f.termTypes.join(", "));
  if (f.servicers.length) add("servicers", `Servicer: ${f.servicers.join(", ")}`);
  if (f.reacMax) add("reacMax", `REAC ≤ ${f.reacMax}`);
  return out;
}

const GROUPS = { rate: ["rateMin", "rateMax"], upb: ["upbMin", "upbMax"], units: ["unitsMin", "unitsMax"], mat: ["matFrom", "matTo"], termed: ["termFrom", "termTo"], states: ["states", "counties"], watch: ["watch", "screen"] };

/** Clear one filter (by describeFilters key) or, with "all", everything but the status. */
export function clearFilter(f, key) {
  const keys = key === "all" ? Object.keys(DEFAULT_FILTERS).filter((k) => !["status", "sort", "dir"].includes(k)) : GROUPS[key] || [key];
  for (const k of keys) f[k] = Array.isArray(DEFAULT_FILTERS[k]) ? [] : DEFAULT_FILTERS[k];
  if ((key === "near" || key === "all") && f.sort === "dist") { f.sort = f.status === "Terminated" ? "term_date" : "upb"; f.dir = "desc"; }
  if (key !== "all") f.screen = f.watch.length ? f.screen : "";
}

/**
 * mountSidebar(el, { filters, data, onChange, onHash, showStatus, showScreens, statusCounts })
 * onChange(f) after a filter edit; onHash(hash) when a saved screen or the watchlist is opened.
 */
export function mountSidebar(el, opts) {
  const f = opts.filters;
  const data = opts.data;
  let statusCounts = opts.statusCounts || {};
  let showAllPrograms = false;
  let refocus = null;

  const universe = () => rowsForStatus(data, f.status === "All" && !data.terminated ? "Active" : f.status);

  function fire(rerender = true) { writeFilters(f); if (rerender) render(); opts.onChange(f); }

  /* ----- small builders ----- */
  const check = (key, value, label, n, on) =>
    `<label class="check"><input type="checkbox" data-key="${key}" value="${esc(value)}" ${on ? "checked" : ""}><span>${esc(label)}</span>${n != null ? `<span class="n num">${int(n)}</span>` : ""}</label>`;
  const flag = (key, label, n) =>
    `<label class="check"><input type="checkbox" data-flag="${key}" ${f[key] ? "checked" : ""}><span>${esc(label)}</span>${n != null ? `<span class="n num">${int(n)}</span>` : ""}</label>`;
  const num = (field, ph, cls = "short") =>
    `<input class="inp ${cls} ${f[field] !== "" && f[field] != null ? "set" : ""} num" inputmode="decimal" data-field="${field}" id="fld-${field}" placeholder="${ph}" value="${esc(f[field] ?? "")}" aria-label="${field}">`;

  function tokenField(key, label, options, placeholder) {
    const sel = f[key];
    const listId = `dl-${key}`;
    return `<div class="f-group">
      <span class="f-label">${label}${sel.length ? ` <button type="button" class="text-btn" data-clear="${key}">Clear</button>` : ""}</span>
      ${sel.length ? `<div class="tokens">${sel.map((v) => `<span class="token">${esc(labelFor(key, v))}<button type="button" data-untoken="${key}" data-val="${esc(v)}" aria-label="Remove ${esc(labelFor(key, v))}">×</button></span>`).join("")}</div>` : ""}
      <input class="inp" id="tok-${key}" data-token="${key}" list="${listId}" placeholder="${placeholder}" autocomplete="off">
      <datalist id="${listId}">${options.map(([, l]) => `<option value="${esc(l)}"></option>`).join("")}</datalist>
    </div>`;
  }

  function labelFor(key, v) {
    if (key === "counties") return v.split("|").reverse().join(", ");
    return v;
  }

  function optionsFor(key) {
    const rows = universe();
    if (key === "states") return [...counts(rows, "st").keys()].sort().map((s) => [s, STATE_NAMES[s] ? `${s} · ${STATE_NAMES[s]}` : s]);
    if (key === "counties") {
      const rs = data.active.filter((r) => f.states.includes(r.st) && r.county);
      return [...counts(rs.map((r) => ({ k: `${r.st}|${r.county}` })), "k").keys()].sort().map((k) => [k, k.split("|").reverse().join(", ")]);
    }
    if (key === "servicers") return [...counts(rows, "servicer").entries()].sort((a, b) => b[1] - a[1]).map(([s]) => [s, s]);
    return [];
  }

  /** Resolve typed text to an option value: exact code, exact name, then prefix. */
  function resolve(key, text) {
    const q = text.trim().toLowerCase();
    if (!q) return null;
    const list = optionsFor(key);
    if (key === "states") {
      const code = q.toUpperCase();
      if (STATE_NAMES[code] && list.some(([v]) => v === code)) return code;
      const byName = Object.entries(STATE_NAMES).find(([, n]) => n.toLowerCase() === q);
      if (byName) return byName[0];
    }
    const exact = list.find(([v, l]) => v.toLowerCase() === q || l.toLowerCase() === q);
    if (exact) return exact[0];
    const pre = list.find(([v, l]) => l.toLowerCase().startsWith(q) || v.toLowerCase().startsWith(q) || l.toLowerCase().includes("· " + q));
    if (pre) return pre[0];
    const has = list.find(([, l]) => l.toLowerCase().includes(q));
    return has ? has[0] : null;
  }

  /* ----- sections ----- */
  function hashCount(hash) {
    try {
      const p = new URLSearchParams(hash);
      const g = { ...DEFAULT_FILTERS };
      for (const k of Object.keys(DEFAULT_FILTERS)) if (p.has(k)) {
        const v = p.get(k);
        g[k] = Array.isArray(DEFAULT_FILTERS[k]) ? (v ? v.split("|") : []) : typeof DEFAULT_FILTERS[k] === "boolean" ? v === "1" : v;
      }
      if (g.status !== "Active" && !data.terminated) return null;
      return applyFilters(rowsForStatus(data, g.status), g).length;
    } catch { return null; }
  }

  function screensSection() {
    if (!opts.showScreens) return "";
    const list = screens.list();
    const cur = location.hash.replace(/^#/, "");
    const wl = watch.fhas();
    const wHash = `status=All&watch=${wl.join("|")}&screen=${encodeURIComponent("My watchlist")}`;
    return `<section class="side-sec">
      <div class="side-head"><b>Saved screens</b></div>
      ${list.length ? list.map((s) => {
        const n = hashCount(s.hash);
        return `<a href="#${esc(s.hash)}" class="side-link ${cur === s.hash ? "on" : ""}" data-hash="${esc(s.hash)}"><span>${esc(s.name)}</span><span style="display:flex;gap:4px;align-items:center"><span class="n num">${n == null ? "" : int(n)}</span><button type="button" class="x" data-del-screen="${esc(s.name)}" aria-label="Delete ${esc(s.name)}" title="Delete">×</button></span></a>`;
      }).join("") : `<span class="side-empty">Set up filters, then click Save screen.</span>`}
    </section>
    <section class="side-sec">
      <a href="#${esc(wHash)}" class="side-link ${f.screen === "My watchlist" ? "on" : ""}" data-hash="${esc(wHash)}" ${wl.length ? "" : 'aria-disabled="true"'}><span>★ My watchlist</span><span class="n num">${int(wl.length)}</span></a>
      ${wl.length ? "" : `<span class="side-empty">Click the ☆ on any loan to follow it.</span>`}
    </section>`;
  }

  // Balance inputs are typed in $M but stored in dollars.
  function numM(field, ph) {
    const v = f[field] === "" ? "" : String(+f[field] / 1e6);
    return `<input class="inp short ${v ? "set" : ""} num" inputmode="decimal" data-field-m="${field}" id="fld-${field}" placeholder="${ph}" value="${esc(v)}" aria-label="${field} in millions">`;
  }

  function filtersSection() {
    const rows = universe();
    const act = f.status !== "Terminated";
    const term = f.status !== "Active";
    const progList = [...counts(rows, "program").entries()].sort((a, b) => b[1] - a[1]);
    const shown = showAllPrograms ? progList : progList.filter(([p]) => MAIN_PROGRAMS.includes(p) || f.programs.includes(p));
    const bizCounts = counts(rows, "biz");
    const termTypes = data.terminated ? [...counts(data.terminated, "term_type").entries()].sort((a, b) => b[1] - a[1]).slice(0, 6) : [];
    const sc = statusCounts;
    return `<section class="side-sec">
      <div class="side-head"><b>Filters</b>${anyActive() ? `<button type="button" class="text-btn" data-reset>Clear all</button>` : ""}</div>
      ${opts.showStatus !== false ? `<div class="f-group"><div class="seg" role="group" aria-label="Loan status">
        ${[["Active", "Active"], ["Terminated", "Paid off"], ["All", "All"]].map(([v, l]) => `<button type="button" data-status="${v}" class="${f.status === v ? "on" : ""}" aria-pressed="${f.status === v}"><span>${l}</span>${sc[v] != null ? `<span class="num">${int(sc[v])}</span>` : ""}</button>`).join("")}
      </div></div>` : ""}
      ${f.watch.length ? `<div class="f-group"><span class="f-label">Watchlist only <button type="button" class="text-btn" data-clear="watch">Show all loans</button></span></div>` : ""}
      ${f.near ? `<div class="f-group"><span class="f-label">Near <button type="button" class="text-btn" data-clear="near">Clear</button></span><span>Within ${esc(f.near.split(",")[2])} miles of ${esc(f.near.split(",").slice(3).join(","))}</span></div>` : ""}
      ${tokenField("states", "State", optionsFor("states"), "Type VA or Virginia, then Enter")}
      ${f.states.length && act ? tokenField("counties", "County", optionsFor("counties"), "Type a county") : ""}
      <div class="f-group"><span class="f-label">Asset type</span>
        ${["MF Residential", "MF Healthcare", "MF Hospitals"].map((b) => check("biz", b, ASSET_TYPES[b], bizCounts.get(b) || 0, f.biz.includes(b))).join("")}
      </div>
      <div class="f-group"><span class="f-label">Program</span>
        ${shown.map(([p, n]) => check("programs", p, p, n, f.programs.includes(p))).join("")}
        ${progList.length > shown.length || showAllPrograms ? `<button type="button" class="text-btn" style="align-self:flex-start" data-more-programs>${showAllPrograms ? "Fewer programs" : `All ${progList.length} programs`}</button>` : ""}
      </div>
      <div class="f-group"><span class="f-label">Financing</span>
        ${flag("te", "Tax-exempt bonds", rows.filter((r) => r.te).length)}
        ${flag("tc", "LIHTC", rows.filter((r) => r.tc).length)}
      </div>
      ${act ? `<div class="f-group"><span class="f-label" title="Show loans found in any of the checked tools">In our other tools</span>
        ${Object.entries(TOOLS).map(([k, t]) => check("inDb", k, t.label, data.active.filter(t.has).length, f.inDb.includes(k))).join("")}
        <span class="small faint">PBS8 and 515 Atlas are matched loan by loan. LoanID, Owner 360 and TOPA mean the property is in a market they cover.</span>
      </div>` : ""}
      <div class="f-group"><span class="f-label">Interest rate</span>
        <div class="f-row">${num("rateMin", "min")}<span>to</span>${num("rateMax", "max")}<span>%</span></div></div>
      <div class="f-group"><span class="f-label">${f.status === "Active" ? "Unpaid balance" : "Loan amount"}, $M</span>
        <div class="f-row">${numM("upbMin", "min")}<span>to</span>${numM("upbMax", "max")}</div></div>
      <div class="f-group"><span class="f-label">Units or beds</span>
        <div class="f-row">${num("unitsMin", "min")}<span>to</span>${num("unitsMax", "max")}</div></div>
      ${act ? `<div class="f-group"><span class="f-label">Loan matures</span>
        <div class="f-row"><span>within</span>${num("matWithin", "months")}<span>months</span></div>
        <div class="f-row"><span>or</span>${num("matFrom", "year")}<span>to</span>${num("matTo", "year")}</div></div>
      <div class="f-group"><span class="f-label">Section 8</span>
        ${flag("s8", "Has a HAP contract")}
        <div class="f-row"><span>HAP ends within</span>${num("hapWithin", "months")}<span>mo</span></div></div>` : ""}
      ${term ? `<div class="f-group"><span class="f-label">Paid off</span>
        <div class="f-row">${num("termFrom", "year")}<span>to</span>${num("termTo", "year")}</div>
        ${termTypes.map(([t, n]) => check("termTypes", t, t, n, f.termTypes.includes(t))).join("")}</div>` : ""}
      ${tokenField("servicers", "Servicer", optionsFor("servicers"), "Type a servicer")}
      ${act ? `<div class="f-group"><span class="f-label">Physical condition</span>
        <div class="f-row"><span>REAC at most</span>${num("reacMax", "score")}</div>
      </div>` : ""}
    </section>`;
  }

  function anyActive() {
    return describeFilters(f).length > 0;
  }

  function render() {
    const scroll = el.scrollTop;
    const active = el.contains(document.activeElement) ? document.activeElement.id : null;
    el.innerHTML = screensSection() + filtersSection();
    el.scrollTop = scroll;
    const target = refocus || active;
    refocus = null;
    if (target) { const n = document.getElementById(target); if (n) n.focus(); }
  }

  function clear(k) {
    f[k] = Array.isArray(DEFAULT_FILTERS[k]) ? [] : DEFAULT_FILTERS[k];
    if (k === "states") f.counties = [];
    if (k === "near" && f.sort === "dist") { f.sort = "upb"; f.dir = "desc"; }
    if (k === "watch") f.screen = "";
  }

  function addToken(key, input) {
    const v = resolve(key, input.value);
    if (!v) { input.setCustomValidity("No match"); input.reportValidity(); return; }
    input.setCustomValidity("");
    if (!f[key].includes(v)) f[key] = [...f[key], v];
    if (key === "states") f.counties = f.counties.filter((c) => f.states.includes(c.split("|")[0]));
    f.screen = "";
    refocus = `tok-${key}`;
    fire();
  }

  /* ----- events ----- */
  el.addEventListener("click", (e) => {
    const t = e.target;
    const del = t.closest("[data-del-screen]");
    if (del) { e.preventDefault(); e.stopPropagation(); screens.remove(del.dataset.delScreen); render(); return; }
    const scr = t.closest("[data-hash]");
    if (scr) { e.preventDefault(); if (scr.getAttribute("aria-disabled") === "true") return; opts.onHash(scr.dataset.hash); return; }
    const st = t.closest("[data-status]");
    if (st) {
      f.status = st.dataset.status; f.screen = "";
      if (f.status === "Terminated" && ["upb", "months_left", "hap_exp", "savings", "score"].includes(f.sort)) { f.sort = "term_date"; f.dir = "desc"; }
      if (f.status === "Active" && f.sort === "term_date") { f.sort = "upb"; f.dir = "desc"; }
      fire(); return;
    }
    const un = t.closest("[data-untoken]");
    if (un) { const k = un.dataset.untoken; f[k] = f[k].filter((v) => v !== un.dataset.val); if (k === "states") f.counties = f.counties.filter((c) => f.states.includes(c.split("|")[0])); f.screen = ""; fire(); return; }
    const c = t.closest("[data-clear]");
    if (c) { clear(c.dataset.clear); f.screen = ""; fire(); return; }
    if (t.closest("[data-reset]")) { clearFilter(f, "all"); const q = document.getElementById("q"); if (q) q.value = ""; fire(); return; }
    if (t.closest("[data-more-programs]")) { showAllPrograms = !showAllPrograms; render(); }
  });

  el.addEventListener("change", (e) => {
    const t = e.target;
    if (t.dataset.key) {
      const k = t.dataset.key, s = new Set(f[k]);
      t.checked ? s.add(t.value) : s.delete(t.value);
      f[k] = [...s]; f.screen = ""; fire();
    } else if (t.dataset.flag) {
      f[t.dataset.flag] = t.checked; f.screen = ""; fire();
    } else if (t.dataset.field) {
      f[t.dataset.field] = t.value.trim(); f.screen = ""; fire();
    } else if (t.dataset.fieldM) {
      const v = t.value.trim().replace(/[$,m]/gi, "");
      f[t.dataset.fieldM] = v === "" || isNaN(+v) ? "" : String(Math.round(+v * 1e6)); f.screen = ""; fire();
    } else if (t.dataset.token && t.value) {
      // Picking from the suggestion list fires change: add it right away.
      if (optionsFor(t.dataset.token).some(([, l]) => l === t.value)) addToken(t.dataset.token, t);
    }
  });

  el.addEventListener("keydown", (e) => {
    const t = e.target;
    if (e.key === "Enter" && t.dataset.token) { e.preventDefault(); addToken(t.dataset.token, t); }
    if (e.key === "Enter" && (t.dataset.field || t.dataset.fieldM)) { e.preventDefault(); t.blur(); }
  });

  render();
  return {
    render,
    setCounts(c) { statusCounts = c; render(); },
  };
}
