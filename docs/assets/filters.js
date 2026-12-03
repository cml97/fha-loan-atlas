/* The filter bar across the top: saved screens, status and one button per filter group.
   Each button opens a small panel; the active filters also show as removable pills
   under the page title (describeFilters / clearFilter). Shared by loans, map and lenders. */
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
 * mountFilters(el, { filters, data, onChange, onHash, showStatus, showScreens })
 * onChange(f) after a filter edit; onHash(hash) when a saved screen or the watchlist is opened.
 */
export function mountFilters(el, opts) {
  const f = opts.filters;
  const data = opts.data;
  let statusCounts = {};
  let showAllPrograms = false;
  let open = null;          // id of the panel that is open
  let refocus = null;

  const universe = () => rowsForStatus(data, f.status === "All" && !data.terminated ? "Active" : f.status);
  const act = () => f.status !== "Terminated";
  const term = () => f.status !== "Active";

  function fire() { writeFilters(f); render(); opts.onChange(f); }

  /* ----- small builders ----- */
  const check = (key, value, label, n, on) =>
    `<label class="check"><input type="checkbox" data-key="${key}" value="${esc(value)}" ${on ? "checked" : ""}><span>${esc(label)}</span>${n != null ? `<span class="n num">${int(n)}</span>` : ""}</label>`;
  const flag = (key, label, n) =>
    `<label class="check"><input type="checkbox" data-flag="${key}" ${f[key] ? "checked" : ""}><span>${esc(label)}</span>${n != null ? `<span class="n num">${int(n)}</span>` : ""}</label>`;
  const num = (field, ph) =>
    `<input class="inp short ${f[field] !== "" && f[field] != null ? "set" : ""} num" inputmode="decimal" data-field="${field}" id="fld-${field}" placeholder="${ph}" value="${esc(f[field] ?? "")}" aria-label="${field}">`;
  const numM = (field, ph) => {
    const v = f[field] === "" ? "" : String(+f[field] / 1e6);
    return `<input class="inp short ${v ? "set" : ""} num" inputmode="decimal" data-field-m="${field}" id="fld-${field}" placeholder="${ph}" value="${esc(v)}" aria-label="${field} in millions">`;
  };
  const label = (t, clearKey) => `<span class="f-label">${t}${clearKey ? ` <button type="button" class="text-btn" data-clear="${clearKey}">Clear</button>` : ""}</span>`;

  function tokenField(key, title, placeholder) {
    const sel = f[key];
    return `<div class="f-group">
      ${label(title, sel.length ? key : null)}
      ${sel.length ? `<div class="tokens">${sel.map((v) => `<span class="token">${esc(labelFor(key, v))}<button type="button" data-untoken="${key}" data-val="${esc(v)}" aria-label="Remove ${esc(labelFor(key, v))}">×</button></span>`).join("")}</div>` : ""}
      <input class="inp" id="tok-${key}" data-token="${key}" list="dl-${key}" placeholder="${placeholder}" autocomplete="off">
      <datalist id="dl-${key}">${optionsFor(key).map(([, l]) => `<option value="${esc(l)}"></option>`).join("")}</datalist>
    </div>`;
  }
  const labelFor = (key, v) => (key === "counties" ? v.split("|").reverse().join(", ") : v);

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

  /** Typed text to an option value: exact code, exact name, then prefix, then contains. */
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

  /* ----- the filter groups: [id, button text, is it set?, panel html] ----- */
  function groups() {
    const rows = universe();
    const g = [];
    g.push(["where", f.states.length ? `State: ${f.states.join(", ")}${f.counties.length ? ` +${f.counties.length} ${f.counties.length > 1 ? "counties" : "county"}` : ""}` : "State",
      f.states.length || f.counties.length,
      () => `${tokenField("states", "State", "Type VA or Virginia, then Enter")}${f.states.length && act() ? tokenField("counties", "County", "Type a county, then Enter") : ""}`]);

    const typeSet = f.biz.length + f.programs.length;
    g.push(["type", typeSet ? `Type: ${[...f.biz.map((b) => ASSET_TYPES[b]), ...f.programs].join(", ")}` : "Type and program", typeSet,
      () => {
        const progList = [...counts(rows, "program").entries()].sort((a, b) => b[1] - a[1]);
        const shown = showAllPrograms ? progList : progList.filter(([p]) => MAIN_PROGRAMS.includes(p) || f.programs.includes(p));
        const biz = counts(rows, "biz");
        return `<div class="f-group">${label("Asset type", f.biz.length ? "biz" : null)}${["MF Residential", "MF Healthcare", "MF Hospitals"].map((b) => check("biz", b, ASSET_TYPES[b], biz.get(b) || 0, f.biz.includes(b))).join("")}</div>
          <div class="f-group">${label("Program", f.programs.length ? "programs" : null)}${shown.map(([p, n]) => check("programs", p, p, n, f.programs.includes(p))).join("")}
          ${progList.length > shown.length || showAllPrograms ? `<button type="button" class="text-btn" style="align-self:flex-start" data-more-programs>${showAllPrograms ? "Fewer programs" : `All ${progList.length} programs`}</button>` : ""}</div>`;
      }]);

    g.push(["financing", f.te || f.tc ? [f.te && "Tax-exempt", f.tc && "LIHTC"].filter(Boolean).join(", ") : "Financing", f.te || f.tc,
      () => `<div class="f-group">${label("Financing")}${flag("te", "Tax-exempt bonds", rows.filter((r) => r.te).length)}${flag("tc", "LIHTC", rows.filter((r) => r.tc).length)}</div>`]);

    const rateSet = f.rateMin !== "" || f.rateMax !== "";
    g.push(["rate", rateSet ? `Rate ${f.rateMin || "…"}–${f.rateMax || "…"}%` : "Rate", rateSet,
      () => `<div class="f-group">${label("Interest rate, %", rateSet ? "rate" : null)}<div class="f-row">${num("rateMin", "min")}<span>to</span>${num("rateMax", "max")}</div></div>`]);

    const sizeSet = f.upbMin !== "" || f.upbMax !== "" || f.unitsMin !== "" || f.unitsMax !== "";
    g.push(["size", sizeSet ? "Size: set" : "Size", sizeSet,
      () => `<div class="f-group">${label(`${f.status === "Active" ? "Unpaid balance" : "Loan amount"}, $M`, f.upbMin !== "" || f.upbMax !== "" ? "upb" : null)}<div class="f-row">${numM("upbMin", "min")}<span>to</span>${numM("upbMax", "max")}</div></div>
        <div class="f-group">${label("Units or beds", f.unitsMin !== "" || f.unitsMax !== "" ? "units" : null)}<div class="f-row">${num("unitsMin", "min")}<span>to</span>${num("unitsMax", "max")}</div></div>`]);

    if (act()) {
      const matSet = f.matWithin || f.matFrom || f.matTo;
      g.push(["maturity", f.matWithin ? `Matures ≤ ${f.matWithin} mo` : matSet ? `Matures ${f.matFrom || "…"}–${f.matTo || "…"}` : "Maturity", matSet,
        () => `<div class="f-group">${label("Loan matures", matSet ? "mat" : null)}<div class="f-row"><span>within</span>${num("matWithin", "months")}<span>months</span></div>
          <div class="f-row"><span>or between</span>${num("matFrom", "year")}<span>and</span>${num("matTo", "year")}</div></div>`]);
      const s8Set = f.s8 || f.hapWithin || f.hapBy;
      g.push(["s8", f.hapWithin ? `HAP ends ≤ ${f.hapWithin} mo` : f.s8 ? "Has Section 8" : "Section 8", s8Set,
        () => `<div class="f-group">${label("Section 8")}${flag("s8", "Has a HAP contract", rows.filter((r) => r.pbs8).length)}
          <div class="f-row"><span>HAP ends within</span>${num("hapWithin", "months")}<span>months</span></div></div>`]);
    }
    if (term()) {
      const tSet = f.termFrom || f.termTo || f.termTypes.length;
      g.push(["paid", tSet ? "Paid off: set" : "Paid off", tSet,
        () => {
          const types = data.terminated ? [...counts(data.terminated, "term_type").entries()].sort((a, b) => b[1] - a[1]).slice(0, 6) : [];
          return `<div class="f-group">${label("Paid off between", f.termFrom || f.termTo ? "termed" : null)}<div class="f-row">${num("termFrom", "year")}<span>and</span>${num("termTo", "year")}</div></div>
            <div class="f-group">${label("How", f.termTypes.length ? "termTypes" : null)}${types.map(([t, n]) => check("termTypes", t, t, n, f.termTypes.includes(t))).join("")}</div>`;
        }]);
    }
    g.push(["servicer", f.servicers.length ? `Servicer: ${f.servicers.length > 1 ? f.servicers.length : f.servicers[0]}` : "Servicer", f.servicers.length,
      () => tokenField("servicers", "Servicer", "Type a servicer, then Enter")]);
    if (act()) {
      g.push(["tools", f.inDb.length ? `In ${f.inDb.map((k) => TOOLS[k].label.replace(/ \(.*/, "")).join(" or ")}` : "Other tools", f.inDb.length,
        () => `<div class="f-group">${label("In our other tools (any checked)", f.inDb.length ? "inDb" : null)}
          ${Object.entries(TOOLS).map(([k, t]) => check("inDb", k, t.label, data.active.filter(t.has).length, f.inDb.includes(k))).join("")}
          <span class="small faint">PBS8 and 515 Atlas are matched loan by loan. LoanID, Owner 360 and TOPA mean the property is in a market they cover.</span></div>`]);
      g.push(["more", f.reacMax ? `REAC ≤ ${f.reacMax}` : "More", f.reacMax,
        () => `<div class="f-group">${label("Physical condition", f.reacMax ? "reacMax" : null)}<div class="f-row"><span>REAC at most</span>${num("reacMax", "score")}</div></div>`]);
    }
    return g;
  }

  /* ----- saved screens menu ----- */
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
  function screensPanel() {
    const list = screens.list();
    const cur = location.hash.replace(/^#/, "");
    const wl = watch.fhas();
    const wHash = `status=All&watch=${wl.join("|")}&screen=${encodeURIComponent("My watchlist")}`;
    return `<div class="f-group" style="min-width:260px">
      ${label("Saved screens")}
      ${list.length ? list.map((s) => { const n = hashCount(s.hash); return `<a href="#${esc(s.hash)}" class="side-link ${cur === s.hash ? "on" : ""}" data-hash="${esc(s.hash)}"><span>${esc(s.name)}</span><span style="display:flex;gap:4px;align-items:center"><span class="n num">${n == null ? "" : int(n)}</span><button type="button" class="x" data-del-screen="${esc(s.name)}" aria-label="Delete ${esc(s.name)}" title="Delete">×</button></span></a>`; }).join("")
        : `<span class="side-empty">None yet. Set up filters, then click Save screen.</span>`}
    </div>
    <div class="f-group">
      <a href="#${esc(wHash)}" class="side-link ${f.screen === "My watchlist" ? "on" : ""}" data-hash="${esc(wHash)}" ${wl.length ? "" : 'aria-disabled="true"'}><span>★ My watchlist</span><span class="n num">${int(wl.length)}</span></a>
      ${wl.length ? "" : `<span class="side-empty">Click the ☆ on any loan to follow it.</span>`}
    </div>`;
  }

  /* ----- render ----- */
  function render() {
    const active = el.contains(document.activeElement) ? document.activeElement.id : null;
    const panelScroll = el.querySelector(".fpanel")?.scrollTop;
    const gs = groups();
    if (open && open !== "screens" && !gs.some(([id]) => id === open)) open = null;
    const sc = statusCounts;
    const btn = (id, text, set, html) => `<div class="fwrap">
      <button type="button" class="fbtn ${set ? "set" : ""} ${open === id ? "open" : ""}" data-open="${id}" aria-expanded="${open === id}">${esc(text)} <span class="caret" aria-hidden="true">▾</span></button>
      ${open === id ? `<div class="fpanel" role="dialog" aria-label="${esc(text)}">${html()}<div class="fpanel-foot"><button type="button" class="btn btn-small btn-dark" data-close>Done</button></div></div>` : ""}
    </div>`;
    el.innerHTML = `
      ${opts.showScreens ? btn("screens", f.screen ? `Screen: ${f.screen}` : "Screens", !!f.screen, screensPanel) : ""}
      ${opts.showStatus !== false ? `<div class="seg seg-inline" role="group" aria-label="Loan status">${[["Active", "Active"], ["Terminated", "Paid off"], ["All", "All"]].map(([v, l]) => `<button type="button" data-status="${v}" class="${f.status === v ? "on" : ""}" aria-pressed="${f.status === v}">${l}${sc[v] != null ? ` <span class="num">${int(sc[v])}</span>` : ""}</button>`).join("")}</div>` : ""}
      ${gs.map(([id, text, set, html]) => btn(id, text, set, html)).join("")}`;
    const panel = el.querySelector(".fpanel");
    if (panel && panelScroll) panel.scrollTop = panelScroll;
    const target = refocus || active;
    refocus = null;
    if (target) document.getElementById(target)?.focus();
    else if (panel) panel.querySelector("[data-token], [data-field], [data-field-m]")?.focus();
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
    if (scr) { e.preventDefault(); if (scr.getAttribute("aria-disabled") === "true") return; open = null; render(); opts.onHash(scr.dataset.hash); return; }
    const o = t.closest("[data-open]");
    if (o) { open = open === o.dataset.open ? null : o.dataset.open; render(); return; }
    if (t.closest("[data-close]")) { open = null; render(); return; }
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
    if (c) { clearFilter(f, c.dataset.clear); fire(); return; }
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
    } else if (t.dataset.token && t.value && optionsFor(t.dataset.token).some(([, l]) => l === t.value)) {
      addToken(t.dataset.token, t); // picked from the suggestion list
    }
  });

  el.addEventListener("keydown", (e) => {
    const t = e.target;
    if (e.key === "Enter" && t.dataset.token) { e.preventDefault(); addToken(t.dataset.token, t); }
    if (e.key === "Enter" && (t.dataset.field || t.dataset.fieldM)) { e.preventDefault(); t.blur(); }
    if (e.key === "Escape" && open) { open = null; render(); el.querySelector(`[data-open]`)?.focus(); }
  });

  // A click inside the bar re-renders it, which detaches e.target before this runs,
  // so only treat clicks on elements still in the page as "outside".
  document.addEventListener("click", (e) => { if (open && e.target.isConnected && !el.contains(e.target)) { open = null; render(); } });

  render();
  return {
    render,
    setCounts(c) { statusCounts = c; render(); },
  };
}
