import { db, collection, onSnapshot, query, where } from "../db.js";
import { el, toast, withBusy, pager } from "../ui.js";
import { exportExcel, exportPdf } from "../ekspor.js";
import { balanceAt, computeLK, movement, monthKey } from "../hitung.js";
import { BULAN, today, money, field, cell, table, watch, pick, level4 } from "./umum.js";

const LONG = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
const lastDay = (year, m) => `${new Date(year, m, 0).getDate()} ${LONG[m - 1]} ${year}`;

/** Tombol Excel dan PDF. build() mengembalikan dokumen ekspor, atau null bila data belum siap. */
function exportButtons(build) {
  const make = (text, run) => {
    const button = el("button", { type: "button", className: "ghost", textContent: text });
    button.addEventListener("click", () => withBusy(button, async () => {
      const doc = build();
      if (!doc) throw new Error("Data belum siap diunduh.");
      await run(doc);
    }));
    return button;
  };
  return el("div", { className: "actions noprint" }, make("Unduh Excel", exportExcel), make("Unduh PDF", exportPdf));
}

export function renderLedger(container) {
  let data = null, journals = [], stopJournals = () => {}, report = null;
  const account = el("select");
  const from = el("input", { type: "month", value: today().slice(0, 7) });
  const to = el("input", { type: "month", value: today().slice(0, 7) });
  const out = el("div");
  const pages = pager(() => draw());
  container.append(el("div", { className: "card" },
    el("div", { className: "grid noprint" }, field("Akun", account), field("Dari bulan", from), field("Sampai bulan", to)), exportButtons(() => report), out, pages.node));

  function draw() {
    report = null;
    pages.node.hidden = true;
    if (!data || !account.value) return;
    if (from.value > to.value || from.value.slice(0, 4) !== to.value.slice(0, 4)) {
      return out.replaceChildren(el("p", { className: "bad", textContent: "Pilih rentang dalam satu tahun yang sama." }));
    }
    const id = account.value, year = from.value.slice(0, 4);
    const sign = data.coa[id].normal === "Kredit" ? -1 : 1;
    let running = balanceAt(pick(data.openings)[year] ?? {}, pick(data.balances), year, Number(from.value.slice(5)) - 1, id);
    const rows = [el("tr", {}, cell(""), cell(""), cell("Saldo awal"), cell(""), cell(""), cell(money(sign * running), "num"))];
    const items = [{ cells: ["", "", "Saldo awal", null, null, sign * running], style: "total" }];
    for (const j of journals.filter((x) => x.status === "approved").sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number))) {
      for (const l of j.lines.filter((x) => x.coaId === id)) {
        const d = Math.round(l.debit * 100), k = Math.round(l.credit * 100);
        running += d - k;
        items.push({ cells: [j.date, j.number, l.memo || j.description, d, k, sign * running], style: "" });
        rows.push(el("tr", {}, cell(j.date), cell(j.number), cell(l.memo || j.description, "wrap"),
          cell(money(d), "num"), cell(money(k), "num"), cell(money(sign * running), "num")));
      }
    }
    const head = ["Tanggal", "Nomor", "Keterangan", "Debit", "Kredit", `Saldo (${data.coa[id].normal})`];
    out.replaceChildren(table(head, el("tbody", {}, ...pages.slice(rows))));
    const a = Number(from.value.slice(5)), b = Number(to.value.slice(5));
    report = { file: `Buku Besar ${id} ${from.value} sd ${to.value}`, report: "Buku Besar", period: `Periode ${LONG[a - 1]} s.d. ${LONG[b - 1]} ${year}`,
      sections: [{ sheet: "Buku Besar", title: `${id} ${data.coa[id].name}`, head, textColumns: 3, rows: items }] };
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
  account.addEventListener("change", () => { pages.reset(); draw(); });
  from.addEventListener("change", load);
  to.addEventListener("change", load);
  load();
  return () => { stop(); stopJournals(); };
}

export function renderTrial(container) {
  let data = null, report = null;
  const month = el("input", { type: "month", value: today().slice(0, 7) });
  const out = el("div");
  container.append(el("div", { className: "card" }, el("div", { className: "grid noprint" }, field("Bulan", month)), exportButtons(() => report), out));

  function draw() {
    if (!data) return;
    const [year, m] = [month.value.slice(0, 4), Number(month.value.slice(5))];
    const opening = pick(data.openings)[year] ?? {}, balances = pick(data.balances);
    const total = [0, 0, 0, 0];
    const rows = [], items = [];
    for (const a of level4(data.coa)) {
      const start = balanceAt(opening, balances, year, m - 1, a.id);
      const move = balances[monthKey(year, m)]?.[a.id] ?? { d: 0, k: 0 };
      const values = [start, move.d, move.k, start + movement(balances, year, m, a.id)];
      if (!values.some(Boolean)) continue;
      values.forEach((v, i) => (total[i] += v));
      items.push({ cells: [`${a.id} ${a.name}`, ...values], style: "" });
      rows.push(el("tr", {}, cell(`${a.id} ${a.name}`), ...values.map((v) => cell(money(v), "num"))));
    }
    rows.push(el("tr", { className: "sum" }, cell("TOTAL"), ...total.map((v) => cell(money(v), "num"))));
    report = { file: `Neraca Saldo ${month.value}`, report: "Neraca Saldo", period: `Per ${lastDay(Number(year), m)}`,
      sections: [{ sheet: "Neraca Saldo", title: `${LONG[m - 1]} ${year}`, head: ["Akun", "Saldo awal", "Debit", "Kredit", "Saldo akhir"], rows: [...items, { cells: ["TOTAL", ...total], style: "total" }] }] };
    const balanced = total[1] === total[2] && total[3] === 0;
    out.replaceChildren(el("p", { className: balanced ? "" : "bad",
      textContent: (balanced ? "Seimbang." : "TIDAK SEIMBANG.") + " Saldo bertanda minus berarti saldo kredit." }),
      table(["Akun", "Saldo awal", "Debit", "Kredit", "Saldo akhir"], el("tbody", {}, ...rows)));
  }

  month.addEventListener("change", draw);
  return watch(["coa", "balances", "openings"], (d) => { data = d; draw(); });
}

export function renderLK(container) {
  let data = null, report = null, part = 0;
  const month = el("input", { type: "month", value: today().slice(0, 7) });
  const zero = el("input", { type: "checkbox" });
  const scope = el("select", {}, el("option", { value: "satu", textContent: "Satu bulan saja" }), el("option", { value: "kumulatif", textContent: "Januari s.d. bulan terpilih" }));
  const status = el("p"), out = el("div");
  const titles = ["Neraca (Balance Sheet)", "Laba Rugi (Income Statement)"];
  const tabs = el("div", { className: "tabs noprint" }, ...titles.map((title, i) => {
    const tab = el("button", { type: "button", textContent: title, className: i ? "ghost" : "" });
    tab.addEventListener("click", () => {
      part = i;
      [...tabs.children].forEach((t) => (t.className = t === tab ? "" : "ghost"));
      draw();
    });
    return tab;
  }));
  container.append(el("div", { className: "card" },
    el("div", { className: "grid noprint" }, field("Cakupan", scope), field("Bulan", month), el("label", {}, zero, "Tampilkan akun bernilai nol")),
    exportButtons(() => report)), el("div", { className: "card" }, tabs, status, out));

  function draw() {
    report = null;
    if (!data) return;
    const layout = data.report_layout.lk?.rows;
    if (!layout) return out.replaceChildren(el("p", { textContent: "Template belum dipasang. Jalankan importLayout di Apps Script." }));
    const [year, upto] = [month.value.slice(0, 4), Number(month.value.slice(5))];
    const result = computeLK(layout, new Map(Object.entries(data.coa)), pick(data.openings)[year] ?? {}, pick(data.balances), year, upto);
    const single = scope.value === "satu";
    const slice = (values) => (single ? [values[upto - 1]] : values);
    const shown = result.rows.filter((r) => zero.checked || r.type !== "acc" || slice(r.values).some(Boolean));
    const months = single ? [BULAN[upto - 1]] : BULAN.slice(0, upto);
    // Baris 89 ke atas adalah laba rugi. Judul bagian pada template diganti judul tab.
    const sections = [[shown.filter((r) => r.n < 89 && r.n !== 2), false], [shown.filter((r) => r.n > 89), true]].map(([rows, ytd], i) => ({
      sheet: i ? "Laba Rugi" : "Neraca", title: titles[i],
      head: ["Uraian", ...months.map((m) => `${m} ${year}`), ...(ytd && !single ? [`YTD ${year}`] : [])],
      rows: rows.map((r) => ({
        cells: [r.label, ...slice(r.values), ...(ytd && !single ? [r.ytd] : [])],
        style: r.type === "title" ? "title" : r.type === "acc" ? "" : "total",
        indent: r.type === "acc" ? 1 : 0
      }))
    }));
    report = { file: `Laporan Keuangan ${month.value}${single ? "" : " kumulatif"}`, report: "Laporan Keuangan Konsolidasi",
      period: `Periode ${single ? `1 ${LONG[upto - 1]}` : "Januari"} s.d. ${lastDay(Number(year), upto)}`, sections };
    const section = sections[part];
    out.replaceChildren(table(section.head, el("tbody", {}, ...section.rows.map((r) =>
      el("tr", { className: r.style === "title" ? "title" : r.style ? "sum" : "acc" },
        cell(r.cells[0]), ...r.cells.slice(1).map((v) => cell(v === null ? "" : money(v), v < 0 ? "num neg" : "num"))))), "report"));
    const check = result.check.map((v, i) => (single && i !== upto - 1 ? 0 : v));
    const bad = check.some(Boolean);
    status.className = bad ? "bad" : "";
    status.replaceChildren(el("span", { className: `badge ${bad ? "no" : "ok"}`, textContent: bad
      ? "Neraca TIDAK seimbang: " + check.map((v, i) => v && `${BULAN[i]} ${money(v)}`).filter(Boolean).join(", ")
      : single ? "Neraca seimbang" : "Neraca seimbang pada semua bulan" }));
  }

  scope.addEventListener("change", draw);
  month.addEventListener("change", draw);
  zero.addEventListener("change", draw);
  return watch(["coa", "balances", "openings", "report_layout"], (d) => { data = d; draw(); });
}
