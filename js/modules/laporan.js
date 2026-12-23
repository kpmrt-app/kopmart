import { db, collection, onSnapshot, query, where } from "../db.js";
import { el, toast } from "../ui.js";
import { balanceAt, computeLK, movement, monthKey } from "../hitung.js";
import { BULAN, today, money, field, cell, table, watch, pick, level4 } from "./umum.js";

export function renderLedger(container) {
  let data = null, journals = [], stopJournals = () => {};
  const account = el("select");
  const from = el("input", { type: "month", value: today().slice(0, 4) + "-01" });
  const to = el("input", { type: "month", value: today().slice(0, 7) });
  const out = el("div");
  container.append(el("div", { className: "card" },
    el("div", { className: "grid noprint" }, field("Akun", account), field("Dari bulan", from), field("Sampai bulan", to)), out));

  function draw() {
    if (!data || !account.value) return;
    if (from.value > to.value || from.value.slice(0, 4) !== to.value.slice(0, 4)) {
      return out.replaceChildren(el("p", { className: "bad", textContent: "Pilih rentang dalam satu tahun yang sama." }));
    }
    const id = account.value, year = from.value.slice(0, 4);
    const sign = data.coa[id].normal === "Kredit" ? -1 : 1;
    let running = balanceAt(pick(data.openings)[year] ?? {}, pick(data.balances), year, Number(from.value.slice(5)) - 1, id);
    const rows = [el("tr", {}, cell(""), cell(""), cell("Saldo awal"), cell(""), cell(""), cell(money(sign * running), "num"))];
    for (const j of journals.filter((x) => x.status === "approved").sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number))) {
      for (const l of j.lines.filter((x) => x.coaId === id)) {
        const d = Math.round(l.debit * 100), k = Math.round(l.credit * 100);
        running += d - k;
        rows.push(el("tr", {}, cell(j.date), cell(j.number), cell(l.memo || j.description, "wrap"),
          cell(money(d), "num"), cell(money(k), "num"), cell(money(sign * running), "num")));
      }
    }
    out.replaceChildren(table(["Tanggal", "Nomor", "Keterangan", "Debit", "Kredit", `Saldo (${data.coa[id].normal})`], el("tbody", {}, ...rows)));
  }

  function load() {
    stopJournals(); journals = []; draw();
    stopJournals = onSnapshot(query(collection(db, "journals"), where("period", ">=", from.value), where("period", "<=", to.value)),
      (s) => { journals = s.docs.map((d) => d.data()); draw(); }, (e) => toast(e.message, true));
  }

  const stop = watch(["coa", "balances", "openings"], (d) => {
    data = d;
    const current = account.value;
    account.replaceChildren(...level4(d.coa).map((a) => el("option", { value: a.id, textContent: `${a.id} ${a.name}` })));
    if (current) account.value = current;
    draw();
  });
  account.addEventListener("change", draw);
  from.addEventListener("change", load);
  to.addEventListener("change", load);
  load();
  return () => { stop(); stopJournals(); };
}

export function renderTrial(container) {
  let data = null;
  const month = el("input", { type: "month", value: today().slice(0, 7) });
  const out = el("div");
  container.append(el("div", { className: "card" }, el("div", { className: "grid noprint" }, field("Bulan", month)), out));

  function draw() {
    if (!data) return;
    const [year, m] = [month.value.slice(0, 4), Number(month.value.slice(5))];
    const opening = pick(data.openings)[year] ?? {}, balances = pick(data.balances);
    const total = [0, 0, 0, 0];
    const rows = [];
    for (const a of level4(data.coa)) {
      const start = balanceAt(opening, balances, year, m - 1, a.id);
      const move = balances[monthKey(year, m)]?.[a.id] ?? { d: 0, k: 0 };
      const values = [start, move.d, move.k, start + movement(balances, year, m, a.id)];
      if (!values.some(Boolean)) continue;
      values.forEach((v, i) => (total[i] += v));
      rows.push(el("tr", {}, cell(`${a.id} ${a.name}`), ...values.map((v) => cell(money(v), "num"))));
    }
    rows.push(el("tr", {}, cell("TOTAL"), ...total.map((v) => cell(money(v), "num"))));
    const balanced = total[1] === total[2] && total[3] === 0;
    out.replaceChildren(el("p", { className: balanced ? "" : "bad",
      textContent: (balanced ? "Seimbang." : "TIDAK SEIMBANG.") + " Saldo bertanda minus berarti saldo kredit." }),
      table(["Akun", "Saldo awal", "Debit", "Kredit", "Saldo akhir"], el("tbody", {}, ...rows)));
  }

  month.addEventListener("change", draw);
  return watch(["coa", "balances", "openings"], (d) => { data = d; draw(); });
}

export function renderLK(container) {
  let data = null, result = null;
  const month = el("input", { type: "month", value: today().slice(0, 7) });
  const zero = el("input", { type: "checkbox" });
  const csv = el("button", { type: "button", className: "ghost", textContent: "Unduh CSV" });
  const print = el("button", { type: "button", className: "ghost", textContent: "Cetak / PDF" });
  const out = el("div");
  container.append(el("div", { className: "card" },
    el("div", { className: "grid noprint" }, field("Sampai bulan", month), field("Tampilkan akun bernilai nol", zero)),
    el("p", {}, csv, " ", print), out));

  function draw() {
    if (!data) return;
    const layout = data.report_layout.lk?.rows;
    if (!layout) return out.replaceChildren(el("p", { textContent: "Template belum dipasang. Jalankan importLayout di Apps Script." }));
    const [year, upto] = [month.value.slice(0, 4), Number(month.value.slice(5))];
    result = computeLK(layout, new Map(Object.entries(data.coa)), pick(data.openings)[year] ?? {}, pick(data.balances), year, upto);
    result.head = ["Uraian", ...BULAN.slice(0, upto), `YTD ${year}`];
    result.shown = result.rows.filter((r) => zero.checked || r.type !== "acc" || r.values.some(Boolean));
    const rows = result.shown.map((r) => el("tr", { className: r.type === "acc" ? "acc" : r.type === "title" ? "title" : "sum" },
      cell(r.label), ...[...r.values, r.ytd].map((v) => cell(v === null ? "" : money(v), "num"))));
    const bad = result.check.some(Boolean);
    out.replaceChildren(el("p", { className: bad ? "bad" : "", textContent: bad
      ? "Neraca TIDAK seimbang: " + result.check.map((v, i) => v && `${BULAN[i]} ${money(v)}`).filter(Boolean).join(", ")
      : "Neraca seimbang pada semua bulan." }), table(result.head, el("tbody", {}, ...rows), "report"));
  }

  csv.addEventListener("click", () => {
    if (!result) return;
    const num = (v) => (v === null ? "" : String(v / 100).replace(".", ","));
    const lines = [result.head, ...result.shown.map((r) => [`"${r.label.replaceAll('"', '""')}"`, ...r.values.map(num), num(r.ytd)])];
    const blob = new Blob(["\ufeff" + lines.map((l) => l.join(";")).join("\r\n")], { type: "text/csv" });
    const link = el("a", { href: URL.createObjectURL(blob), download: `LK Konsol ${month.value}.csv` });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  });
  print.addEventListener("click", () => window.print());
  month.addEventListener("change", draw);
  zero.addEventListener("change", draw);
  return watch(["coa", "balances", "openings", "report_layout"], (d) => { data = d; draw(); });
}
