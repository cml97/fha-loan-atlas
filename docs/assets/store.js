/* Personal state, kept in this browser: saved screens, watchlist, refi rate, columns.
   Everything can be shared as a link; opening a shared link offers to save it. */

const KEYS = { screens: "fha.screens", watch: "fha.watch", refi: "fha.refi", cols: "fha.cols" };

function read(key, fallback) {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch { return fallback; }
}
function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage off: keep going in memory */ }
}

/* ---------- saved screens: [{ name, hash }] ---------- */
export const screens = {
  list: () => read(KEYS.screens, []),
  save(name, hash) {
    const all = screens.list().filter((s) => s.name.toLowerCase() !== name.toLowerCase());
    all.push({ name, hash });
    write(KEYS.screens, all);
  },
  remove(name) { write(KEYS.screens, screens.list().filter((s) => s.name !== name)); },
  find(hash) { return screens.list().find((s) => s.hash === hash) || null; },
};

/* ---------- watchlist: { fha: { name, city, st, added } } ---------- */
export const watch = {
  all: () => read(KEYS.watch, {}),
  has: (fha) => !!watch.all()[fha],
  toggle(r) {
    const w = watch.all();
    if (w[r.fha]) delete w[r.fha];
    else w[r.fha] = { name: r.name || "", city: r.city || "", st: r.st || "", added: new Date().toISOString().slice(0, 10) };
    write(KEYS.watch, w);
    return !!w[r.fha];
  },
  addMany(rows) {
    const w = watch.all();
    for (const r of rows) if (!w[r.fha]) w[r.fha] = { name: r.name || "", city: r.city || "", st: r.st || "", added: new Date().toISOString().slice(0, 10) };
    write(KEYS.watch, w);
  },
  fhas: () => Object.keys(watch.all()),
};

/* ---------- refi rate and visible columns ---------- */
export const refi = {
  get: () => { const v = parseFloat(read(KEYS.refi, 5.25)); return Number.isFinite(v) && v > 0 ? v : 5.25; },
  set: (v) => write(KEYS.refi, v),
};
export const columns = {
  get: (defaults) => read(KEYS.cols, defaults),
  set: (ids) => write(KEYS.cols, ids),
};

/** Monthly payment. */
export function payment(ratePct, months, principal) {
  if (!(months > 0) || !(principal > 0)) return null;
  const i = ratePct / 1200;
  return i ? (principal * i) / (1 - (1 + i) ** -months) : principal / months;
}

/** Annual savings from re-amortizing today's balance at `rate` over the same remaining term. */
export function refiSavings(r, rate) {
  if (r.status === "Terminated" || !(r.upb > 0) || !(r.pi > 0) || !(r.months_left > 6)) return null;
  const p = payment(rate, r.months_left, r.upb);
  return p == null ? null : (r.pi - p) * 12;
}

/** 0–100: how strong a refinance story the loan has at `rate`. Rate gap matters most, then size, then time left. */
export function refiScore(r, rate) {
  if (r.status === "Terminated" || !(r.upb > 0)) return null;
  const gap = (r.rate || 0) - rate;                          // percentage points above today's rate
  if (gap <= 0) return 0;                                   // no rate refi story below today's rate
  const gapPts = Math.min(60, gap * 40);                    // 1.5 points over = full marks
  const sizePts = Math.min(25, Math.max(0, (Math.log10(r.upb) - 6) * 12.5)); // $1M = 0, $100M = 25
  const timePts = r.months_left > 120 ? 15 : r.months_left > 60 ? 8 : 0;     // long runway = more value in a refi
  return Math.round(gapPts + sizePts + timePts);
}

/* ---------- sharing ---------- */
export function toast(msg) {
  let t = document.getElementById("toast");
  if (!t) { t = document.createElement("div"); t.id = "toast"; t.setAttribute("role", "status"); document.body.appendChild(t); }
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(t._h);
  t._h = setTimeout(() => { t.hidden = true; }, 2600);
}

export async function copyLink(url, what = "Link") {
  try {
    await navigator.clipboard.writeText(url);
    toast(`${what} copied. Paste it into Teams or an email.`);
  } catch {
    window.prompt("Copy this link:", url); // clipboard blocked (rare): fall back to a selectable box
  }
}

export function mailLink(url, subject) {
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(url)}`;
}
