/* Excel export of the loans in view, with real dates and number formats. */
const EXCELJS = "https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js";

function loadExcelJS() {
  if (window.ExcelJS) return Promise.resolve(window.ExcelJS);
  return new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = EXCELJS;
    s.onload = () => res(window.ExcelJS);
    s.onerror = () => rej(new Error("Could not load the Excel library"));
    document.head.appendChild(s);
  });
}

const d = (iso) => (iso ? new Date(`${iso}T00:00:00Z`) : null);
const fha = (f) => (f && f.length === 8 ? `${f.slice(0, 3)}-${f.slice(3)}` : f);

const COLUMNS = [
  ["FHA Number", (r) => fha(r.fha), 13],
  ["Status", (r) => r.status, 11],
  ["Property", (r) => r.name, 34],
  ["City", (r) => r.city, 18],
  ["State", (r) => r.st, 7],
  ["ZIP", (r) => r.zip, 8],
  ["County", (r) => r.county, 16],
  ["Units / Beds", (r) => r.units, 11, "#,##0"],
  ["Asset Type", (r) => ({ "MF Residential": "Multifamily", "MF Healthcare": "Healthcare", "MF Hospitals": "Hospitals" })[r.biz] || r.biz || null, 13],
  ["Program", (r) => r.program, 16],
  ["Interest Rate", (r) => (r.rate == null ? null : r.rate / 100), 12, "0.00%"],
  ["Original Amount", (r) => r.orig, 15, "$#,##0"],
  ["Unpaid Balance", (r) => r.upb, 15, "$#,##0"],
  ["Monthly P&I", (r) => r.pi, 13, "$#,##0"],
  ["Endorsed", (r) => d(r.endorsed), 11, "mm/dd/yyyy"],
  ["Maturity", (r) => d(r.maturity), 11, "mm/dd/yyyy"],
  ["Servicer", (r) => r.servicer, 24],
  ["Holder", (r) => r.holder, 24],
  ["Tax-Exempt", (r) => (r.te ? "Yes" : ""), 10],
  ["LIHTC", (r) => (r.tc ? "Yes" : ""), 8],
  ["HAP Expiration", (r) => d(r.hap_exp), 13, "mm/dd/yyyy"],
  ["HAP Units", (r) => r.hap_units, 10, "#,##0"],
  ["REAC", (r) => r.reac, 8],
  ["Management Agent", (r) => r.mgmt, 30],
  ["Terminated", (r) => d(r.term_date), 11, "mm/dd/yyyy"],
  ["Termination Type", (r) => r.term_type, 18],
  ["Refi Savings / Yr", (r) => (r.savings == null ? null : Math.round(r.savings)), 15, "$#,##0"],
  ["Refi Score", (r) => r.score ?? null, 10],
  ["515 Atlas ID", (r) => r.rd515 || null, 12],
  ["LoanID Market", (r) => ({ dc: "Washington DC", montgomery: "Montgomery County", princegeorges: "Prince George's County", baltimore: "Baltimore City", hampton: "Hampton Roads" })[r.mkt] || null, 18],
  ["PBS8 Link", (r) => (r.pbs8 ? { text: "Open in PBS8", hyperlink: r.pbs8 } : null), 14],
];

export async function exportRows(rows, filename, status, rate) {
  const btn = document.getElementById("export");
  const label = btn?.textContent;
  if (btn) { btn.disabled = true; btn.textContent = "Building…"; }
  try {
    const ExcelJS = await loadExcelJS();
    const cols = COLUMNS.filter(([h]) =>
      !(status === "Active" && ["Status", "Terminated", "Termination Type"].includes(h)) &&
      !(status === "Terminated" && ["Status", "Unpaid Balance", "Monthly P&I", "County", "HAP Expiration", "HAP Units", "REAC", "Management Agent", "PBS8 Link", "Refi Savings / Yr", "Refi Score", "515 Atlas ID", "LoanID Market"].includes(h)));
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("FHA Loans", { views: [{ state: "frozen", ySplit: 1, xSplit: 3 }] });
    ws.columns = cols.map(([header, , width, numFmt]) => ({ header, width, style: numFmt ? { numFmt } : {} }));
    for (const r of rows) ws.addRow(cols.map(([, get]) => get(r) ?? null));
    const head = ws.getRow(1);
    head.font = { bold: true, color: { argb: "FFFFFFFF" }, name: "Arial", size: 10 };
    head.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF081937" } };
    head.alignment = { vertical: "middle" };
    head.height = 20;
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
    const link = cols.findIndex(([h]) => h === "PBS8 Link") + 1;
    if (link) ws.getColumn(link).font = { color: { argb: "FF3B7F83" }, underline: true };

    if (rate && status !== "Terminated") {
      const notes = wb.addWorksheet("Notes");
      notes.addRow(["Source", "HUD FHA multifamily insured mortgages (active and terminated) and HUD Insured Multifamily Properties"]);
      notes.addRow(["Refi savings", `Current P&I vs. today's balance re-amortized at ${rate.toFixed(2)}% over the same remaining term, before MIP and closing costs`]);
      notes.addRow(["Unpaid balance", "HUD's scheduled amortized balance; actual balances can differ"]);
      notes.getColumn(1).width = 16; notes.getColumn(2).width = 110; notes.getColumn(1).font = { bold: true };
    }
    const buf = await wb.xlsx.writeBuffer();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  } catch (e) {
    alert(e.message);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = label; }
  }
}
