/* Plain-English search. Turns a question into the same filters the chips use,
   with no paid API: just rules over words HUD's data can answer.

     "HAP contract and loan maturing soon"
     "223(f) loans over 6% in Ohio"
     "Section 8 deals within 10 miles of Baltimore, MD"
     "Lument loans maturing by 2028 with REAC under 70"
     "payoffs in Texas since 2024"

   parse() returns { patch, said, rest }: the filter changes, a plain list of what
   was understood (shown under the heading), and any leftover words. */
import { STATE_NAMES, DEFAULT_FILTERS, monthsUntil, money } from "./core.js";

const SOON_MONTHS = 36;
const NAME_TO_ST = Object.fromEntries(Object.entries(STATE_NAMES).map(([k, v]) => [v.toLowerCase(), k]));

const PROGRAMS = [
  [/\b223\s*\(?\s*a\s*\)?\s*\(?\s*7\s*\)?|\ba7\b/, "223(a)(7)"],
  [/\b223\s*\(?\s*f\s*\)?(?!\w)/, "223(f)"],
  [/\b221\s*\(?\s*d\s*\)?\s*\(?\s*4\s*\)?|\bd4\b|new construction|construction loans?/, "221(d)(4)"],
  [/\b542\s*\(?\s*c?\s*\)?|risk[- ]shar/, "542(c) Risk Share"],
  [/\b241\b|supplemental/, "241 Supplemental"],
];

const NUM = "(\\d+(?:\\.\\d+)?)";

/** "36 months" / "3 years" / "by 2028" / "soon" near a keyword → months, or null. */
function windowMonths(text) {
  let m;
  if ((m = new RegExp(`(?:within|in|next|over the next|inside of)\\s+(?:the\\s+)?(?:next\\s+)?${NUM}\\s*(months?|mos?|years?|yrs?)`).exec(text)))
    return Math.round(+m[1] * (/^y/.test(m[2]) ? 12 : 1));
  if ((m = /\b(?:by|before|through|thru|until|ending|end of)\s+(20\d\d)\b/.exec(text)))
    return Math.max(0, monthsUntil(`${m[1]}-12-01`));
  if ((m = new RegExp(`\\b${NUM}\\s*(months?|years?)\\b`).exec(text)))
    return Math.round(+m[1] * (/^y/.test(m[2]) ? 12 : 1));
  if (/\b(soon|near[- ]term|upcoming|coming up|imminent|shortly|expiring|maturing)\b/.test(text)) return SOON_MONTHS;
  return null;
}

/** Biggest city match in the data: "houston", "baltimore, md", "st. louis". */
function findPlace(phrase, data) {
  const p = phrase.trim().replace(/[.?!]+$/, "");
  if (!p) return null;
  let st = null, city = p;
  const m = /^(.*?)[,\s]+([a-z]{2})$/i.exec(p);
  if (m && STATE_NAMES[m[2].toUpperCase()]) { city = m[1]; st = m[2].toUpperCase(); }
  else {
    for (const [name, code] of Object.entries(NAME_TO_ST)) {
      if (p.toLowerCase().endsWith(" " + name)) { city = p.slice(0, -name.length).replace(/[,\s]+$/, ""); st = code; break; }
    }
  }
  const norm = (s) => String(s || "").toLowerCase().replace(/\bst\.?\s/, "saint ").replace(/[^a-z ]/g, "").trim();
  const want = norm(city);
  if (/^\d{5}$/.test(city.trim())) {
    const pts = data.active.filter((r) => r.zip === city.trim() && r.lat);
    if (pts.length) return centroid(pts, `ZIP ${city.trim()}`);
  }
  const pts = data.active.filter((r) => r.lat && norm(r.city) === want && (!st || r.st === st));
  if (!pts.length) return null;
  // If the city name exists in several states and none was given, use the state with the most loans.
  const byState = new Map();
  for (const r of pts) byState.set(r.st, (byState.get(r.st) || []).concat(r));
  const best = [...byState.entries()].sort((a, b) => b[1].length - a[1].length)[0];
  return centroid(best[1], `${best[1][0].city}, ${best[0]}`);
}

function centroid(pts, label) {
  const lat = pts.reduce((s, r) => s + r.lat, 0) / pts.length;
  const lon = pts.reduce((s, r) => s + r.lon, 0) / pts.length;
  return { lat: lat.toFixed(4), lon: lon.toFixed(4), label };
}

export function parse(query, data) {
  const raw = query.trim();
  // Just a state: "VA", "va", "Virginia", "va, md"
  const parts = raw.split(/\s*(?:,|\band\b|&|\/|\s)\s*/i).filter(Boolean);
  const asStates = parts.map((p) => (STATE_NAMES[p.toUpperCase()] ? p.toUpperCase() : NAME_TO_ST[p.toLowerCase()]));
  const whole = NAME_TO_ST[raw.toLowerCase()];
  if (whole || (parts.length && asStates.every(Boolean))) {
    const states = whole ? [whole] : [...new Set(asStates)];
    return { patch: { status: "Active", states }, said: [states.map((s) => STATE_NAMES[s] || s).join(", ")], understood: true };
  }
  const t = " " + raw.toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, " ") + " ";
  const patch = {};
  const said = [];
  let used = t;
  const eat = (re) => { used = used.replace(re, " "); };

  // Status
  if (/\b(paid off|payoffs?|prepaid|prepayments?|terminated|retired|refinanced out)\b/.test(t)) {
    patch.status = "Terminated"; said.push("Terminated loans"); eat(/\b(paid off|payoffs?|prepaid|prepayments?|terminated|retired|refinanced out)\b/g);
    if (/\bprepa(id|y)/.test(t)) { patch.termTypes = ["Prepayment"]; said.push("Prepayments only"); }
    if (/\bassign(ed|ments?)\b/.test(t)) { patch.termTypes = ["Assignment"]; said.push("Assignments only"); }
    let m;
    if ((m = /\b(?:since|after|from)\s+(20\d\d|19\d\d)\b/.exec(t))) { patch.termFrom = m[1]; said.push(`Terminated ${m[1]} or later`); eat(m[0]); }
    if ((m = /\b(?:in|during)\s+(20\d\d)\b/.exec(t))) { patch.termFrom = m[1]; patch.termTo = m[1]; said.push(`Terminated in ${m[1]}`); eat(m[0]); }
  } else if (/\b(all loans|active and terminated|including terminated)\b/.test(t)) {
    patch.status = "All"; said.push("Active and terminated");
  } else {
    patch.status = "Active";
  }

  // Section 8 and the two expirations
  const hap = /\b(hap|section ?8|sec ?8|s8|project[- ]based|pbs8|subsidi[sz]ed)\b/.test(t);
  const hapExpiry = hap && /\b(hap|contracts?|section ?8|sec ?8|s8)\b[^.]*\b(expir\w*|ending|ends|renew\w*|roll\w*|soon|by 20\d\d)|\b(expir\w*|ending|renewals?)\b[^.]*\b(hap|contracts?)\b/.test(t);
  const loanMaturity = /\bmatur\w*|\bballoon|\bloans? (?:that )?(?:expir|end)\w*|\b(?:and|&|\/) ?(?:the )?loans?\b[^.]*\b(expir|end|matur)\w*|(expir\w*|ending)\/matur/.test(t)
    || (!hap && /\bexpir\w*/.test(t));
  const win = windowMonths(t);
  if (hap) { patch.s8 = true; said.push("Has a Section 8 contract"); }
  if (hapExpiry && patch.status !== "Terminated") {
    patch.hapWithin = String(win ?? SOON_MONTHS);
    said.push(`HAP expires within ${patch.hapWithin} months${win == null ? " (my reading of \"soon\")" : ""}`);
  }
  if (loanMaturity && patch.status !== "Terminated") {
    patch.matWithin = String(win ?? SOON_MONTHS);
    said.push(`Loan matures within ${patch.matWithin} months${win == null ? " (my reading of \"soon\")" : ""}`);
  }
  eat(/\b(hap|section ?8|sec ?8|s8|project[- ]based|pbs8|subsidi[sz]ed|contracts?|expir\w*|matur\w*|ending|end|soon|renewals?|balloons?)\b/g);

  // Rate
  let m;
  if ((m = new RegExp(`between\\s+${NUM}\\s*%?\\s*(?:and|-|to)\\s+${NUM}\\s*%`).exec(t))) {
    patch.rateMin = m[1]; patch.rateMax = m[2]; said.push(`Rate ${m[1]}–${m[2]}%`); eat(m[0]);
  } else {
    if ((m = new RegExp(`(?:above|over|greater than|more than|higher than|at least|>=?|north of)\\s*${NUM}\\s*%`).exec(t))) { patch.rateMin = m[1]; said.push(`Rate ${m[1]}% or higher`); eat(m[0]); }
    if ((m = new RegExp(`(?:below|under|less than|lower than|at most|<=?|south of)\\s*${NUM}\\s*%`).exec(t))) { patch.rateMax = m[1]; said.push(`Rate ${m[1]}% or lower`); eat(m[0]); }
  }
  if (!patch.rateMin && /\bhigh[- ]rate|\bhigh (interest|coupon)|\brefi candidates?\b/.test(t)) { patch.rateMin = "6"; said.push("Rate 6% or higher (my reading of \"high rate\")"); }
  if (!patch.rateMax && /\blow[- ]rate|\blow (interest|coupon)/.test(t)) { patch.rateMax = "3"; said.push("Rate 3% or lower (my reading of \"low rate\")"); }

  // Size: units, then dollars
  if ((m = /(?:over|above|more than|at least|>=?)\s*(\d{2,5})\s*(?:units|beds|apartments)/.exec(t)) || (m = /(\d{2,5})\s*\+\s*(?:units|beds)/.exec(t))) {
    patch.unitsMin = m[1]; said.push(`${m[1]}+ units`); eat(m[0]);
  }
  if ((m = /(?:under|below|less than|fewer than|at most|<=?)\s*(\d{2,5})\s*(?:units|beds|apartments)/.exec(t))) { patch.unitsMax = m[1]; said.push(`${m[1]} units or fewer`); eat(m[0]); }
  const dollars = (n, u) => +n * (/^(b|bn|billion)/.test(u) ? 1e9 : /^(m|mm|mil|million)/.test(u) ? 1e6 : /^(k|thousand)/.test(u) ? 1e3 : 1);
  if ((m = /(?:over|above|more than|at least|bigger than|larger than)\s*\$\s?(\d+(?:\.\d+)?)\s*(b|bn|billion|m|mm|mil|million|k|thousand)?\b/.exec(t))) {
    patch.upbMin = String(dollars(m[1], m[2] || "")); said.push(`Balance ${money(+patch.upbMin)}+`); eat(m[0]);
  }
  if ((m = /(?:under|below|less than|smaller than)\s*\$\s?(\d+(?:\.\d+)?)\s*(b|bn|billion|m|mm|mil|million|k|thousand)?\b/.exec(t))) {
    patch.upbMax = String(dollars(m[1], m[2] || "")); said.push(`Balance up to ${money(+patch.upbMax)}`); eat(m[0]);
  }

  // REAC
  if ((m = /reac\s*(?:score)?\s*(?:below|under|less than|<=?|of)?\s*(\d{2})/.exec(t))) { patch.reacMax = m[1]; said.push(`REAC ${m[1]} or lower`); eat(m[0]); }
  else if (/\b(failing|bad|low) reac\b/.test(t)) { patch.reacMax = "60"; said.push("REAC 60 or lower (failing)"); }

  // Programs and asset type
  const progs = PROGRAMS.filter(([re]) => re.test(t)).map(([, p]) => p);
  if (progs.length) { patch.programs = progs; said.push(progs.join(", ")); PROGRAMS.forEach(([re]) => eat(new RegExp(re.source, "g"))); }
  if (/\b(healthcare|nursing|assisted living|skilled nursing|snf|alf|232)\b/.test(t)) { patch.biz = ["MF Healthcare"]; said.push("Healthcare"); }
  else if (/\b(hospitals?|242)\b/.test(t)) { patch.biz = ["MF Hospitals"]; said.push("Hospitals"); }
  else if (/\b(apartments?|residential|multifamily|multi-family|housing)\b/.test(t) && !progs.includes("232 Healthcare")) { patch.biz = ["MF Residential"]; if (/\b(multifamily|multi-family|residential)\b/.test(t)) said.push("Multifamily"); }
  if (/\b(tax[- ]exempt|bonds?)\b/.test(t)) { patch.te = true; said.push("Tax-exempt bonds"); }
  if (/\b(lihtc|tax credits?|4%|9%)\b/.test(t)) { patch.tc = true; said.push("LIHTC"); }

  // Servicers (match the names that exist in the data)
  const servicers = [...new Set(data.active.map((r) => r.servicer).filter(Boolean))];
  const svc = servicers.filter((s) => {
    const n = s.toLowerCase();
    return n.length > 3 && (t.includes(` ${n} `) || t.includes(` ${n.replace(" & ", " and ")} `));
  });
  if (svc.length) { patch.servicers = svc; said.push(`Serviced by ${svc.join(", ")}`); }

  // Near a place: "near X", "within N miles of X", "closest to X"
  if ((m = /(?:within\s+(\d+)\s*(?:mi|miles?)\s+of|near|around|close to|(?:closest|nearest)(?:\s+\w+){0,2}\s+(?:to|near)|outside(?: of)?)\s+([a-z .'-]+?(?:,\s*[a-z]{2})?)(?=\s+(?:with|that|and|which|where|over|under|above|below|maturing|expiring|having|in \d)|[?.!]|\s*$)/.exec(t.trim() + " "))) {
    const place = findPlace(m[2], data);
    if (place) {
      const mi = m[1] || (/\b(closest|nearest)\b/.test(t) ? "50" : "25");
      patch.near = `${place.lat},${place.lon},${mi},${place.label}`;
      patch.sort = "dist"; patch.dir = "asc";
      said.push(`Within ${mi} miles of ${place.label}`);
      eat(m[0]);
    }
  }

  // "in Houston" / "in Fort Worth, TX": a city, when it isn't a state name
  if (!patch.near && (m = /\bin\s+([a-z .'-]+?(?:,\s*[a-z]{2})?)(?=\s+(?:with|that|and|which|where|over|under|above|below|maturing|expiring|having|since|in)\b|[?.!]|\s*$)/.exec(t.trim()))) {
    const phrase = m[1].trim();
    if (!NAME_TO_ST[phrase] && !/^(the|next|20\d\d|\d+)/.test(phrase) && !(phrase.length === 2 && STATE_NAMES[phrase.toUpperCase()])) {
      const place = findPlace(phrase, data);
      if (place) {
        patch.near = `${place.lat},${place.lon},15,${place.label}`;
        said.push(`Within 15 miles of ${place.label}`);
      }
    }
  }

  // States: full names anywhere; two-letter codes only when typed in capitals ("IN", "OR" are words)
  const states = new Set();
  for (const [name, code] of Object.entries(NAME_TO_ST)) {
    if (new RegExp(`\\b${name}\\b`).test(used) && !(name === "washington" && /washington,? ?dc|washington d\.?c/.test(t))) states.add(code);
  }
  if (/\bwashington,? ?d\.?c\.?\b|\bd\.?c\.?\b/.test(t) && !patch.near) states.add("DC");
  for (const tok of raw.split(/[^A-Za-z]+/)) if (tok.length === 2 && tok === tok.toUpperCase() && STATE_NAMES[tok] && !["OR", "IN", "ME", "OK", "HI"].includes(tok)) states.add(tok);
  for (const tok of ["OR", "IN", "ME", "OK", "HI"]) if (new RegExp(`(?:^|,\\s*|\\bin\\s+)${tok}\\b`).test(raw) && raw.includes(tok)) states.add(tok);
  if (states.size && !patch.near) { patch.states = [...states]; said.push(patch.states.map((s) => STATE_NAMES[s] || s).join(", ")); }

  // Sort words
  if (/\b(largest|biggest|highest balance|largest balance)\b/.test(t)) { patch.sort = "upb"; patch.dir = "desc"; said.push("Largest first"); }
  else if (/\bhighest rates?\b/.test(t)) { patch.sort = "rate"; patch.dir = "desc"; said.push("Highest rate first"); }
  else if (/\blowest rates?\b/.test(t)) { patch.sort = "rate"; patch.dir = "asc"; said.push("Lowest rate first"); }
  else if (!patch.sort && patch.matWithin) { patch.sort = "maturity"; patch.dir = "asc"; said.push("Soonest maturity first"); }
  else if (!patch.sort && patch.hapWithin) { patch.sort = "hap_exp"; patch.dir = "asc"; said.push("Soonest HAP expiration first"); }
  else if (!patch.sort && patch.status === "Terminated") { patch.sort = "term_date"; patch.dir = "desc"; }

  return { patch, said, understood: said.length > 0 };
}

/** A fresh filter set: everything cleared, then the parsed changes. */
export function applyParsed(f, patch) {
  for (const [k, d] of Object.entries(DEFAULT_FILTERS)) f[k] = Array.isArray(d) ? [] : d;
  Object.assign(f, patch);
  f.q = "";
}

/** Wire a search box: plain typing is a name search; Enter on a question runs the parser. */
export function wireAsk({ input, status, hint, getData, filters, onApply }) {
  const show = (html) => { status.innerHTML = html; status.hidden = !html; };
  input.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    const data = getData();
    if (!data) return;
    const { patch, said, understood } = parse(input.value, data);
    if (!understood) return; // just a name search; the live text filter already handled it
    e.preventDefault();
    applyParsed(filters, patch);
    input.value = "";
    if (hint) hint.hidden = true;
    show(`Read as: ${said.map((s) => `<span class="said">${escapeHtml(s)}</span>`).join("")} <button type="button" class="text-btn" data-clear-ask>Undo</button>`);
    onApply(true);
  });
  input.addEventListener("input", () => {
    const data = getData();
    if (!hint) return;
    hint.hidden = !(data && input.value.trim() && parse(input.value, data).understood);
  });
  status.addEventListener("click", (e) => {
    if (!e.target.closest("[data-clear-ask]")) return;
    applyParsed(filters, { status: "Active" });
    show("");
    onApply(true);
  });
}

const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
