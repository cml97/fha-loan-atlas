/* Shared by every page: session, data loading, formatting and the filter model. */

const BASE = (window.ATLAS_DATA_BASE || "data").replace(/\/$/, "");
export const REMOTE = /^https?:\/\//i.test(BASE);
const TOKEN_KEY = "fha.session";
const HASH_KEY = "fha.hash";
const FILTER_KEY = "fha.filters";

/* ------------------------------------------------------------------ session
   The Worker hands the session back in the URL fragment, which browsers never
   send to a server. We move it into storage, clean the address bar, and send it
   as an Authorization header. A header, not a cookie, because a cookie between
   this page and the Worker's domain is third-party and Safari blocks those. */

let memoryToken = null;

function captureToken() {
  const m = /[#&]atlas_token=([^&]+)/.exec(location.hash || "");
  if (!m) return;
  memoryToken = decodeURIComponent(m[1]);
  try { localStorage.setItem(TOKEN_KEY, memoryToken); } catch { /* storage off */ }
  let restore = "";
  try { restore = sessionStorage.getItem(HASH_KEY) || ""; sessionStorage.removeItem(HASH_KEY); } catch { /* none */ }
  history.replaceState(null, "", location.pathname + location.search + restore);
}

function payload(raw) {
  try {
    const b = String(raw).split(".")[0].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(b + "===".slice((b.length + 3) % 4)));
  } catch { return null; }
}

function token() {
  let raw = memoryToken;
  if (!raw) { try { raw = localStorage.getItem(TOKEN_KEY); } catch { raw = null; } }
  if (!raw) return null;
  const p = payload(raw);
  if (p && typeof p.exp === "number" && p.exp * 1000 < Date.now()) { clearToken(); return null; }
  return raw;
}

function clearToken() {
  memoryToken = null;
  try { localStorage.removeItem(TOKEN_KEY); } catch { /* nothing */ }
}

function signInUrl() {
  try { if (location.hash) sessionStorage.setItem(HASH_KEY, location.hash); } catch { /* lost */ }
  return `${BASE}/login?return=${encodeURIComponent(location.origin + location.pathname + location.search)}`;
}

function promptSignIn() {
  document.documentElement.classList.add("locked");
  if (document.getElementById("gate")) return;
  const gate = document.createElement("div");
  gate.id = "gate";
  gate.innerHTML = `
    <div class="gate-card">
      <span class="kicker">FHA Loan Atlas</span>
      <h1>Every FHA multifamily loan, active and paid off.</h1>
      <p>Built monthly from HUD's insured mortgage files and property data.</p>
      <a class="go" id="gate-go">Sign in with your work account</a>
      <p class="small">Greysteel accounts only.</p>
    </div>`;
  document.body.appendChild(gate);
  gate.querySelector("#gate-go").href = signInUrl();
}

function paintSession() {
  const box = document.getElementById("session");
  if (!box || !REMOTE) return;
  const p = payload(token());
  box.innerHTML = `${p && p.email ? `<span>${esc(p.email)}</span>` : ""}<button type="button" class="link-btn">Sign out</button>`;
  box.querySelector("button").addEventListener("click", () => { clearToken(); location.reload(); });
}

/* ------------------------------------------------------------------ data */

const cache = new Map();

export async function fetchData(name) {
  if (cache.has(name)) return cache.get(name);
  const p = (async () => {
    const t = token();
    const res = await fetch(REMOTE ? `${BASE}/data/${name}` : `${BASE}/${name}`,
      REMOTE && t ? { headers: { Authorization: `Bearer ${t}` } } : {});
    if (res.status === 401 || res.status === 403) { clearToken(); promptSignIn(); throw new Error("Sign-in required"); }
    if (!res.ok) throw new Error(`${name} returned ${res.status}`);
    return res.json();
  })();
  cache.set(name, p);
  p.catch(() => cache.delete(name));
  return p;
}

/** Columnar {cols, rows} to an array of objects. */
export function expand(table) {
  const { cols, rows } = table;
  return rows.map((r) => { const o = {}; for (let i = 0; i < cols.length; i++) if (r[i] !== null) o[cols[i]] = r[i]; return o; });
}

let loansPromise = null;
/** Active loans always; terminated only when asked for (it is the bigger file). */
export function loadLoans({ terminated = false } = {}) {
  if (!loansPromise) loansPromise = fetchData("active.json").then(expand).then((rows) => rows.map((r) => ({ ...r, status: "Active" })));
  if (!terminated) return loansPromise.then((active) => ({ active, terminated: null }));
  return Promise.all([loansPromise, fetchData("terminated.json").then(expand)])
    .then(([active, t]) => ({ active, terminated: t.map((r) => ({ ...r, status: "Terminated" })) }));
}

export const loadMeta = () => fetchData("meta.json");

/* ------------------------------------------------------------------ boot */

export function boot(activeNav) {
  captureToken();
  addEventListener("hashchange", () => { if (/[#&]atlas_token=/.test(location.hash)) { captureToken(); location.reload(); } });
  document.querySelectorAll("[data-nav]").forEach((a) => a.classList.toggle("active", a.dataset.nav === activeNav));
  if (REMOTE && !token()) { promptSignIn(); return false; }
  document.documentElement.classList.remove("locked");
  paintSession();
  loadMeta().then((m) => {
    const el = document.getElementById("asof");
    if (el && m.hud_as_of) el.textContent = `HUD data through ${longDate(m.hud_as_of)}`;
  }).catch(() => {});
  return true;
}

/* ------------------------------------------------------------------ format */

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const int = (n) => (n == null ? "—" : Math.round(n).toLocaleString("en-US"));
export const pct = (n, d = 2) => (n == null ? "—" : `${Number(n).toFixed(d)}%`);
export function money(n, { exact = false } = {}) {
  if (n == null) return "—";
  if (n < 0) return "-" + money(-n, { exact });
  if (exact) return "$" + Math.round(n).toLocaleString("en-US");
  const a = Math.abs(n);
  if (a >= 1e9) return `$${(n / 1e9).toFixed(a >= 1e10 ? 1 : 2)}B`;
  if (a >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `$${Math.round(n / 1e3)}K`;
  return `$${Math.round(n)}`;
}
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function monthYear(iso) { if (!iso) return "—"; const [y, m] = iso.split("-"); return `${MONTHS[+m - 1]} ${y}`; }
export function longDate(iso) { if (!iso) return "—"; const [y, m, d] = iso.split("-"); return `${MONTHS[+m - 1]} ${+d}, ${y}`; }
export const fhaFmt = (f) => (f && f.length === 8 ? `${f.slice(0, 3)}-${f.slice(3)}` : f || "—");
export const propertyUrl = (r) => `property.html?fha=${encodeURIComponent(r.fha)}&st=${encodeURIComponent(r.st || "NA")}`;

export const PROGRAM_COLORS = {
  "223(f)": "#3b7f83", "221(d)(4)": "#f29651", "223(a)(7)": "#868d9a", "232 Healthcare": "#5a5c65",
  "542(c) Risk Share": "#579b9b", "242 Hospital": "#302d3a",
};
export const programColor = (p) => PROGRAM_COLORS[p] || "#b8b7bd";
export const tagClass = (p) => ({ "221(d)(4)": "tag-sorbet", "223(f)": "tag-seafoam" })[p] || "tag-grey";

export const ASSET_TYPES = { "MF Residential": "Multifamily", "MF Healthcare": "Healthcare", "MF Hospitals": "Hospitals" };

/* ------------------------------------------------------------------ filters
   One filter state shared by the table, map and lenders pages. It lives in the
   URL hash (so a link carries it) and in localStorage (so switching pages keeps it). */

export const DEFAULT_FILTERS = {
  status: "Active", q: "", states: [], counties: [], biz: [], programs: [], servicers: [],
  rateMin: "", rateMax: "", matFrom: "", matTo: "", termFrom: "", termTo: "", termTypes: [],
  s8: false, hapBy: "", te: false, tc: false, sort: "upb", dir: "desc",
  matWithin: "", hapWithin: "", unitsMin: "", unitsMax: "", upbMin: "", upbMax: "", reacMax: "", near: "",
  watch: [], screen: "", inDb: [],
};

/** Greysteel tools a loan also appears in (or, for the market-based ones, is covered by). */
export const TOOLS = {
  pbs8: { label: "PBS8 (Section 8)", has: (r) => !!r.pbs8 },
  rd515: { label: "515 Atlas", has: (r) => !!r.rd515 },
  loanid: { label: "LoanID", has: (r) => !!r.mkt },
  owner360: { label: "Owner 360", has: (r) => !!r.mkt && r.mkt !== "baltimore" },
  topa: { label: "TOPA Tracker (DC)", has: (r) => r.st === "DC" },
};

/** Months from today to an ISO date (negative if past). */
export function monthsUntil(iso) {
  if (!iso) return null;
  const t = new Date();
  return (+iso.slice(0, 4) - t.getFullYear()) * 12 + (+iso.slice(5, 7) - (t.getMonth() + 1));
}

/** Great-circle miles. */
export function miles(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180, a = Math.sin((lat2 - lat1) * r / 2) ** 2 +
    Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin((lon2 - lon1) * r / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(a));
}

/** near = "lat,lon,miles,label" */
export function parseNear(s) {
  if (!s) return null;
  const [lat, lon, mi, ...rest] = s.split(",");
  return { lat: +lat, lon: +lon, miles: +mi || 25, label: rest.join(",") };
}

export function readFilters() {
  const f = { ...DEFAULT_FILTERS };
  let src = null;
  const h = location.hash.replace(/^#/, "");
  if (h && !/atlas_token=/.test(h)) src = new URLSearchParams(h);
  if (!src) { try { const s = localStorage.getItem(FILTER_KEY); if (s) src = new URLSearchParams(s); } catch { /* none */ } }
  if (src) {
    for (const k of Object.keys(DEFAULT_FILTERS)) {
      if (!src.has(k)) continue;
      const v = src.get(k);
      if (Array.isArray(DEFAULT_FILTERS[k])) f[k] = v ? v.split("|") : [];
      else if (typeof DEFAULT_FILTERS[k] === "boolean") f[k] = v === "1";
      else f[k] = v;
    }
  }
  return f;
}

export function writeFilters(f) {
  const p = new URLSearchParams();
  for (const [k, d] of Object.entries(DEFAULT_FILTERS)) {
    const v = f[k];
    if (Array.isArray(d)) { if (v.length) p.set(k, v.join("|")); }
    else if (typeof d === "boolean") { if (v) p.set(k, "1"); }
    else if (v !== d && v !== "") p.set(k, v);
  }
  const s = p.toString();
  window.__fhaHash = s;
  history.replaceState(null, "", location.pathname + location.search + (s ? "#" + s : ""));
  try { localStorage.setItem(FILTER_KEY, s); } catch { /* storage off */ }
  document.querySelectorAll("[data-nav]").forEach((a) => {
    const base = a.getAttribute("href").split("#")[0];
    if (a.dataset.keep === "1") a.setAttribute("href", s ? `${base}#${s}` : base);
  });
}

const yr = (iso) => (iso ? +iso.slice(0, 4) : null);

export function applyFilters(rows, f) {
  const q = f.q.trim().toLowerCase();
  const qDigits = q.replace(/[^0-9]/g, "");
  const set = (a) => (a.length ? new Set(a) : null);
  const states = set(f.states), counties = set(f.counties), biz = set(f.biz), programs = set(f.programs),
    servicers = set(f.servicers), termTypes = set(f.termTypes);
  const rMin = f.rateMin === "" ? null : +f.rateMin, rMax = f.rateMax === "" ? null : +f.rateMax;
  const mFrom = f.matFrom ? +f.matFrom : null, mTo = f.matTo ? +f.matTo : null;
  const tFrom = f.termFrom ? +f.termFrom : null, tTo = f.termTo ? +f.termTo : null;
  const hapBy = f.hapBy ? +f.hapBy : null;
  const matWithin = f.matWithin === "" ? null : +f.matWithin, hapWithin = f.hapWithin === "" ? null : +f.hapWithin;
  const uMin = f.unitsMin === "" ? null : +f.unitsMin, uMax = f.unitsMax === "" ? null : +f.unitsMax;
  const bMin = f.upbMin === "" ? null : +f.upbMin, bMax = f.upbMax === "" ? null : +f.upbMax;
  const reacMax = f.reacMax === "" ? null : +f.reacMax;
  const near = parseNear(f.near);
  const watchSet = f.watch && f.watch.length ? new Set(f.watch) : null;
  const tools = (f.inDb || []).map((k) => TOOLS[k]).filter(Boolean);

  return rows.filter((r) => {
    if (watchSet && !watchSet.has(r.fha)) return false;
    if (tools.length && !tools.some((t) => t.has(r))) return false;
    if (states && !states.has(r.st)) return false;
    if (counties && !counties.has(`${r.st}|${r.county}`)) return false;
    if (biz && !biz.has(r.biz)) return false;
    if (programs && !programs.has(r.program)) return false;
    if (servicers && !servicers.has(r.servicer)) return false;
    if (rMin !== null && !(r.rate >= rMin)) return false;
    if (rMax !== null && !(r.rate <= rMax)) return false;
    if (mFrom !== null && !(yr(r.maturity) >= mFrom)) return false;
    if (mTo !== null && !(yr(r.maturity) <= mTo)) return false;
    if (r.status === "Terminated") {
      if (f.s8 || hapBy) return false;
      if (tFrom !== null && !(yr(r.term_date) >= tFrom)) return false;
      if (tTo !== null && !(yr(r.term_date) <= tTo)) return false;
      if (termTypes && !termTypes.has(r.term_type)) return false;
    } else {
      if (f.s8 && !r.pbs8) return false;
      if (hapBy && !(r.hap_exp && yr(r.hap_exp) <= hapBy)) return false;
      if (termTypes || tFrom !== null || tTo !== null) return false;
    }
    if (uMin !== null && !(r.units >= uMin)) return false;
    if (uMax !== null && !(r.units <= uMax)) return false;
    if (bMin !== null || bMax !== null) {
      const amt = r.status === "Terminated" ? r.orig : r.upb;
      if (bMin !== null && !(amt >= bMin)) return false;
      if (bMax !== null && !(amt <= bMax)) return false;
    }
    if (matWithin !== null) { const m = monthsUntil(r.maturity); if (m === null || m < 0 || m > matWithin || r.status === "Terminated") return false; }
    if (hapWithin !== null) { const m = monthsUntil(r.hap_exp); if (!r.pbs8 || m === null || m < 0 || m > hapWithin) return false; }
    if (reacMax !== null && !(parseInt(r.reac, 10) <= reacMax)) return false;
    if (near) {
      if (!r.lat) return false;
      r.dist = miles(near.lat, near.lon, r.lat, r.lon);
      if (r.dist > near.miles) return false;
    }
    if (f.te && !r.te) return false;
    if (f.tc && !r.tc) return false;
    if (q) {
      if (qDigits.length >= 5 && r.fha && r.fha.includes(qDigits)) return true;
      const hay = `${r.name || ""} ${r.city || ""} ${r.st || ""} ${r.zip || ""} ${r.servicer || ""} ${r.holder || ""} ${r.mgmt || ""} ${r.county || ""}`.toLowerCase();
      for (const w of q.split(/\s+/)) if (!hay.includes(w)) return false;
    }
    return true;
  });
}

export function rowsForStatus(data, status) {
  if (status === "Terminated") return data.terminated || [];
  if (status === "All") return data.active.concat(data.terminated || []);
  return data.active;
}

export const STATE_NAMES = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut",
  DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois",
  IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland",
  MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana",
  NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York",
  NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania",
  RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah",
  VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
  PR: "Puerto Rico", VI: "U.S. Virgin Islands", GU: "Guam",
};
