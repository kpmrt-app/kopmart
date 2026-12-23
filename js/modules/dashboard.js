import { db, collection, onSnapshot, query, where } from "../db.js";
import { el, toast } from "../ui.js";
import { exportExcel, exportPdf } from "../ekspor.js";
import { balanceAt, movement, monthKey } from "../hitung.js";
import { BULAN, money, field, cell, table, watch, pick, level4, sah, today } from "./umum.js";

const LONG = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
const MM_REV = ["4110101", "4110112", "4110113", "4120103"], MM_COGS = ["5110101", "5110113", "5110114"];
const range = (from, count) => Array.from({ length: count }, (_, i) => String(from + i));
const KT_REV = range(4110102, 10), KT_COGS = range(5110102, 11);
const rp = (cents) => `Rp${money(cents)}`;
const toCents = (n) => Math.round((n || 0) * 100);
const sum = (rows, key) => rows.reduce((t, r) => t + (r[key] || 0), 0);
const percent = (value) => (value === null ? "-" : `${value.toLocaleString("id-ID", { maximumFractionDigits: 1 })}%`);
const div = (a, b) => (b ? (a / b) * 100 : null);
const card = (label, value, href) => el("div", { className: "card" }, el(href ? "a" : "span", { textContent: label, ...(href ? { href } : {}) }), el("b", { textContent: value }));
const option = (value, textContent) => el("option", { value, textContent });

/** Status pertumbuhan dengan ambang yang sama seperti aplikasi lama. Untuk beban, kenaikan dinilai buruk. */
function status(growth, expense) {
  if (growth === null) return ["Belum ada pembanding", ""];
  const g = expense ? -growth : growth;
  if (g >= 15) return ["Sangat Baik", "ok"];
  if (g >= 5) return ["Baik", "ok"];
  if (g >= 0) return ["Cukup", "info"];
  if (g >= -5) return ["Perlu Perhatian", "wait"];
  return ["Kurang Baik", "no"];
}

/** Grafik lingkaran dua bagian. */
function donut(a, b, labelA, labelB) {
  const share = a + b > 0 ? (a / (a + b)) * 100 : 0;
  return el("div", { className: "donut-wrap" },
    el("div", { className: "donut", style: `background:conic-gradient(var(--navy) 0 ${share}%, ${a + b > 0 ? "var(--green)" : "var(--line)"} ${share}% 100%)` }),
    el("div", {}, el("p", {}, el("i", { className: "dot" }), `${labelA}: ${rp(a)} (${percent(a + b ? share : null)})`),
      el("p", {}, el("i", { className: "dot green" }), `${labelB}: ${rp(b)} (${percent(a + b ? 100 - share : null)})`)));
}

/** Daftar peringkat berdasarkan nilai penjualan. */
function ranking(rows, keyOf) {
  const map = new Map();
  for (const t of rows) {
    const g = map.get(keyOf(t)) ?? { name: keyOf(t) || "-", total: 0, count: 0, share: 0, tenant: 0, notes: 0, margin: 0 };
    g.total += toCents(t.total);
    g.count += 1;
    g.tenant += toCents(t.tenantShare ?? Math.round((t.total || 0) * (100 - (t.sharePct ?? 15))) / 100);
    g.notes += (t.notaQris || 0) + (t.notaCash || 0);
    g.margin += toCents(t.margin);
    map.set(keyOf(t), g);
  }
  const list = [...map.values()].sort((a, b) => b.total - a.total);
  list.forEach((g) => (g.share = g.total - g.tenant));
  return list;
}

export function renderDashboard(container) {
  let data = null, pending = [], input = { kantin: [], minimarket: [] }, bills = [];
  let trx = { kantin: [], minimarket: [] }, tab = "keuangan", stopTrx = [], loaded = "";
  const mode = el("select", {}, option("bulan", "Bulanan"), option("tahun", "Tahunan (Januari s.d. bulan)"));
  const month = el("input", { type: "month" });
  const tenant = el("select"), cashier = el("select");
  const tenantField = field("Tenant", tenant), cashierField = field("Kasir", cashier);
  const tabs = el("div", { className: "tabs noprint" }, ...[["keuangan", "Keuangan"], ["kantin", "Kantin"], ["minimarket", "Minimarket"]].map(([id, title], i) => {
    const node = el("button", { type: "button", textContent: title, className: i ? "ghost" : "" });
    node.addEventListener("click", () => {
      tab = id;
      [...tabs.children].forEach((t) => (t.className = t === node ? "" : "ghost"));
      draw();
    });
    return node;
  }));
  const todo = el("div", { className: "stats" }), body = el("div");
  container.append(todo, tabs, el("div", { className: "card noprint" }, el("div", { className: "grid" },
    field("Tampilan", mode), field("Bulan", month), tenantField, cashierField)), body);

  /** Periode berjalan dan pembandingnya: bulan sebelumnya, atau tahun sebelumnya pada tampilan tahunan. */
  function periods() {
    const year = Number(month.value.slice(0, 4)), m = Number(month.value.slice(5));
    if (mode.value === "tahun") {
      const months = Array.from({ length: m }, (_, i) => i + 1);
      return { year, m, now: months.map((i) => monthKey(year, i)), before: months.map((i) => monthKey(year - 1, i)),
        label: `Januari s.d. ${LONG[m - 1]} ${year}`, versus: `periode sama ${year - 1}` };
    }
    const prev = m === 1 ? monthKey(year - 1, 12) : monthKey(year, m - 1);
    return { year, m, now: [monthKey(year, m)], before: [prev], label: `${LONG[m - 1]} ${year}`, versus: `${LONG[Number(prev.slice(5)) - 1]} ${prev.slice(0, 4)}` };
  }

  /** Mutasi debit dikurangi kredit untuk akun yang lolos saringan. */
  const flow = (keys, match) => {
    const accounts = level4(data.coa).filter(match), balances = pick(data.balances);
    return keys.reduce((total, key) => total + accounts.reduce((s, a) => s + movement(balances, key.slice(0, 4), Number(key.slice(5)), a.id), 0), 0);
  };
  const figures = (keys) => {
    const revenue = -flow(keys, (a) => a.type === "Revenue") || 0, expense = flow(keys, (a) => a.type === "Expense");
    const tax = flow(keys, (a) => a.id === "6230122"), interest = flow(keys, (a) => a.id === "6230124");
    const depreciation = flow(keys, (a) => a.id.startsWith("622")), cogs = flow(keys, (a) => a.type === "Expense" && a.id.startsWith("5"));
    const ebt = revenue - (expense - tax);
    return { revenue, expense, tax, interest, depreciation, cogs, ebt, filled: keys.some((k) => data.balances[k]) };
  };
  const posTotal = (unit, keys) => toCents(sum(trx[unit].filter((t) => sah(t) && keys.includes(t.period)), "total"));

  function finance(p) {
    const now = figures(p.now), before = figures(p.before);
    const opening = pick(data.openings)[p.year] ?? {}, balances = pick(data.balances);
    const end = (match) => level4(data.coa).filter(match).reduce((s, a) => s + balanceAt(opening, balances, p.year, p.m, a.id), 0);
    const assets = end((a) => a.type === "Asset"), stock = end((a) => a.id.startsWith("117")), cash = end((a) => a.id.startsWith("111"));
    const currentAssets = end((a) => a.type === "Asset" && a.id.startsWith("11"));
    const debt = -end((a) => a.type === "Liability") || 0, currentDebt = -end((a) => a.type === "Liability" && a.id.startsWith("21")) || 0;
    const yearProfit = figures(Array.from({ length: p.m }, (_, i) => monthKey(p.year, i + 1)));
    const equity = (-end((a) => a.type === "Equity") || 0) + yearProfit.revenue - yearProfit.expense;
    const rows = [
      ["Pendapatan", now.revenue, before.revenue, false, before.filled],
      ["Penjualan Unit Minimarket (kasir)", posTotal("minimarket", p.now), posTotal("minimarket", p.before), false, true],
      ["Penjualan Unit Kantin (kasir)", posTotal("kantin", p.now), posTotal("kantin", p.before), false, true],
      ["Total Pengeluaran", now.expense, before.expense, true, before.filled],
      ["Laba Sebelum Pajak (EBT)", now.ebt, before.ebt, false, before.filled]
    ].map(([name, a, b, isExpense, filled]) => {
      const growth = filled && b ? ((a - b) / Math.abs(b)) * 100 : null;
      return { name, now: a, before: b, growth, status: status(growth, isExpense) };
    });
    const ratios = [
      ["Gross Profit Margin", percent(div(now.revenue - now.cogs, now.revenue)), "(Pendapatan dikurangi HPP) dibagi pendapatan"],
      ["EBITDA Margin", percent(div(now.ebt + now.interest + now.depreciation, now.revenue)), "EBT ditambah bunga dan penyusutan"],
      ["Return on Sales", percent(div(now.ebt + now.interest, now.revenue)), "EBT ditambah bunga, dibagi pendapatan"],
      ["Current Ratio", percent(div(currentAssets, currentDebt)), "Aset lancar dibagi hutang lancar, saldo akhir"],
      ["Debt to Equity Ratio", percent(div(debt, equity)), "Total hutang dibagi ekuitas termasuk laba berjalan"]
    ];
    const cards = [["Total Aset", assets], ["Persediaan", stock], ["Pendapatan", now.revenue], ["Pengeluaran", now.expense],
      ["Laba Sebelum Pajak", now.ebt], ["Total Saldo Kas dan Bank", cash]];
    const doc = () => ({ file: `Dashboard Keuangan ${month.value}`, report: "Dashboard Keuangan", period: p.label, sections: [
      { sheet: "Ringkasan", title: "Ringkasan", head: ["Uraian", "Nilai"], rows: cards.map(([n, v]) => ({ cells: [n, v], style: "" })) },
      { sheet: "Pertumbuhan", title: "Pertumbuhan Kinerja", textColumns: 3, head: ["Uraian", "Pertumbuhan", "Status", p.label, p.versus],
        rows: rows.map((r) => ({ cells: [r.name, percent(r.growth), r.status[0], r.now, r.before], style: "" })) },
      { sheet: "Rasio", title: "Rasio Keuangan", textColumns: 3, head: ["Rasio", "Nilai", "Cara hitung"], rows: ratios.map((r) => ({ cells: r, style: "" })) }] });
    const download = (text, run) => {
      const node = el("button", { type: "button", className: "ghost", textContent: text });
      node.addEventListener("click", () => run(doc()).catch((e) => toast(e.message, true)));
      return node;
    };
    const months = Array.from({ length: p.m }, (_, i) => figures([monthKey(p.year, i + 1)]));
    const max = Math.max(1, ...months.flatMap((x) => [x.revenue, x.expense]));
    const bar = (value, className, label) => {
      const node = el("span", { className, style: `height:${Math.max(0, (value / max) * 140)}px` });
      node.dataset.tip = `${label} ${rp(value)}`;
      return node;
    };
    const cashRows = level4(data.coa).filter((a) => a.id.startsWith("111")).map((a) => [a, balanceAt(opening, balances, p.year, p.m, a.id)]).filter(([, v]) => v);
    return [
      el("div", { className: "actions noprint" }, download("Unduh PDF", exportPdf), download("Unduh Excel", exportExcel)),
      el("div", { className: "stats" }, ...cards.map(([n, v]) => card(n, rp(v)))),
      el("div", { className: "card" }, el("h3", { textContent: `Pertumbuhan Kinerja (vs ${p.versus})` }),
        table(["Uraian", p.label, p.versus, "Pertumbuhan", "Status"], el("tbody", {}, ...rows.map((r) => el("tr", {}, cell(r.name, "wrap"),
          cell(money(r.now), "num"), cell(money(r.before), "num"), cell(percent(r.growth), "num"),
          el("td", {}, el("span", { className: `badge ${r.status[1]}`, textContent: r.status[0] }))))))),
      el("div", { className: "card" }, el("h3", { textContent: "Rasio Keuangan" }),
        table(["Rasio", "Nilai", "Cara hitung"], el("tbody", {}, ...ratios.map(([n, v, how]) => el("tr", {}, cell(n), cell(v, "num"), cell(how, "wrap")))))),
      el("div", { className: "card" }, el("h3", { textContent: "Penjualan Minimarket dan Kantin (data kasir)" }),
        donut(posTotal("minimarket", p.now), posTotal("kantin", p.now), "Minimarket", "Kantin")),
      el("div", { className: "card" }, el("h3", { textContent: `Tren pendapatan (biru) dan pengeluaran (hijau) ${p.year}` }),
        el("div", { className: "bars" }, ...months.map((x, i) => el("div", {}, bar(x.revenue, "", "Pendapatan"), bar(x.expense, "out", "Pengeluaran"), el("div", { textContent: BULAN[i] }))))),
      el("div", { className: "card" }, el("h3", { textContent: "Kas dan bank per akhir periode" }),
        table(["Akun", "Saldo"], el("tbody", {}, ...cashRows.map(([a, v]) => el("tr", {}, cell(`${a.id} ${a.name}`, "wrap"), cell(money(v), v < 0 ? "num bad" : "num"))))))
    ];
  }

  function canteen(p) {
    const rows = trx.kantin.filter((t) => sah(t) && p.now.includes(t.period) && (!tenant.value || t.tenantId === tenant.value) && (!cashier.value || t.cashierName === cashier.value));
    const total = toCents(sum(rows, "total")), groups = ranking(rows, (t) => t.tenant), notes = groups.reduce((s, g) => s + g.notes, 0);
    const share = groups.reduce((s, g) => s + g.share, 0);
    const revenue = -flow(p.now, (a) => KT_REV.includes(a.id)) || 0, cogs = flow(p.now, (a) => KT_COGS.includes(a.id));
    return [
      el("div", { className: "stats" }, card("Total penjualan", rp(total)), card("Bagi hasil koperasi", rp(share)), card("Jumlah transaksi", String(rows.length)),
        card("Rata-rata per transaksi (ATV)", rp(rows.length ? total / rows.length : 0)), card("Rata-rata per nota", rp(notes ? total / notes : 0))),
      el("div", { className: "card" }, el("h3", { textContent: "Menurut jurnal (seluruh tenant)" }),
        table(["Uraian", "Nilai"], el("tbody", {}, ...[["Pendapatan kantin", revenue], ["HPP dan beban kantin (termasuk bagian tenant)", cogs], ["Laba kantin", revenue - cogs]]
          .map(([n, v], i) => el("tr", { className: i === 2 ? "sum" : "" }, cell(n, "wrap"), cell(money(v), "num")))))),
      el("div", { className: "card" }, el("h3", { textContent: "Top 5 tenant" }),
        table(["Peringkat", "Tenant", "Penjualan"], el("tbody", {}, ...groups.slice(0, 5).map((g, i) => el("tr", {}, cell(String(i + 1)), cell(g.name, "wrap"), cell(money(g.total), "num")))))),
      el("div", { className: "card" }, el("h3", { textContent: "Rincian per tenant" }),
        table(["Tenant", "Transaksi", "Nota", "Penjualan", "Bagian koperasi", "Bagian tenant"], el("tbody", {}, ...groups.map((g) => el("tr", {},
          cell(g.name, "wrap"), cell(String(g.count), "num"), cell(String(g.notes), "num"), cell(money(g.total), "num"), cell(money(g.share), "num"), cell(money(g.tenant), "num"))))))
    ];
  }

  function market(p) {
    const rows = trx.minimarket.filter((t) => sah(t) && p.now.includes(t.period) && (!cashier.value || t.cashierName === cashier.value));
    const total = toCents(sum(rows, "total")), margin = toCents(sum(rows, "margin")), count = sum(rows, "count");
    const revenue = -flow(p.now, (a) => MM_REV.includes(a.id)) || 0, cogs = flow(p.now, (a) => MM_COGS.includes(a.id));
    const stock = balanceAt(pick(data.openings)[p.year] ?? {}, pick(data.balances), p.year, p.m, "1170101");
    const days = p.now.reduce((s, k) => s + new Date(Number(k.slice(0, 4)), Number(k.slice(5)), 0).getDate(), 0);
    const goods = flow(p.now, (a) => a.id === "5110101");
    const coverage = goods > 0 && stock > 0 ? `${Math.round(stock / (goods / days))} hari` : "-";
    return [
      el("div", { className: "stats" }, card("Penjualan (kasir)", rp(total)), card("Margin kotor (kasir)", rp(margin)), card("Persentase margin", percent(div(margin, total))),
        card("Jumlah transaksi (perkiraan pelanggan)", count.toLocaleString("id-ID")), card("Rata-rata per transaksi (ATV)", rp(count ? total / count : 0)), card("Ketahanan stok", coverage)),
      el("div", { className: "card" }, el("h3", { textContent: "Menurut jurnal" }),
        table(["Uraian", "Nilai"], el("tbody", {}, ...[["Pendapatan minimarket", revenue], ["HPP minimarket", cogs], ["Laba kotor", revenue - cogs], ["Persediaan barang dagang", stock]]
          .map(([n, v], i) => el("tr", { className: i === 2 ? "sum" : "" }, cell(n, "wrap"), cell(money(v), "num")))))),
      el("div", { className: "card" }, el("h3", { textContent: "Peringkat kasir" }),
        table(["Kasir", "Setoran", "Penjualan", "Margin"], el("tbody", {}, ...ranking(rows, (t) => t.cashierName).map((g) => el("tr", {},
          cell(g.name, "wrap"), cell(String(g.count), "num"), cell(money(g.total), "num"), cell(money(g.margin), "num"))))))
    ];
  }

  function filters() {
    const fill = (select, all, entries) => {
      const current = select.value;
      select.replaceChildren(option("", all), ...entries.sort((a, b) => a[1].localeCompare(b[1])).map(([v, t]) => option(v, t)));
      select.value = entries.some(([v]) => v === current) ? current : "";
    };
    tenantField.hidden = tab !== "kantin";
    cashierField.hidden = tab === "keuangan";
    if (tab === "keuangan") return;
    fill(tenant, "Semua tenant", [...new Map(trx.kantin.map((t) => [t.tenantId, t.tenant]))]);
    fill(cashier, "Semua kasir", [...new Set(trx[tab].map((t) => t.cashierName))].filter(Boolean).map((n) => [n, n]));
  }

  function loadTrx() {
    const p = periods(), keys = [...p.now, ...p.before].sort();
    const key = `${keys[0]}|${keys.at(-1)}`;
    if (key === loaded) return;
    loaded = key;
    stopTrx.forEach((s) => s());
    stopTrx = ["kantin", "minimarket"].map((unit) => onSnapshot(
      query(collection(db, `${unit}_trx`), where("period", ">=", keys[0]), where("period", "<=", keys.at(-1))),
      (s) => { trx[unit] = s.docs.map((d) => d.data()); draw(); }, (error) => toast(error.message, true)));
  }

  function draw() {
    if (!data) return;
    // Awalnya menampilkan bulan terakhir yang memiliki jurnal.
    if (!month.value) month.value = Object.keys(data.balances).sort().at(-1) ?? today().slice(0, 7);
    loadTrx();
    const overdue = bills.filter((b) => b.due < today() && b.amount > b.paid);
    todo.replaceChildren(card("Jurnal menunggu persetujuan", String(pending.length), "#jurnal-daftar"),
      card("Kantin menunggu verifikasi", String(input.kantin.length), "#kantin"),
      card("Minimarket menunggu verifikasi", String(input.minimarket.length), "#minimarket"),
      card("Tagihan lewat jatuh tempo", String(overdue.length), "#hutang-piutang"));
    filters();
    const p = periods();
    body.replaceChildren(...(tab === "keuangan" ? finance(p) : tab === "kantin" ? canteen(p) : market(p)));
  }

  const listen = (name, field_, value, apply) => onSnapshot(query(collection(db, name), where(field_, "==", value)),
    (s) => { apply(s.docs.map((d) => d.data())); draw(); }, (error) => toast(error.message, true));
  const stops = [
    watch(["coa", "balances", "openings"], (d) => { data = d; draw(); }),
    listen("journals", "status", "pending", (rows) => (pending = rows)),
    listen("kantin_trx", "status", "input", (rows) => (input.kantin = rows)),
    listen("minimarket_trx", "status", "input", (rows) => (input.minimarket = rows)),
    listen("bills", "status", "open", (rows) => (bills = rows))
  ];
  [mode, month, tenant, cashier].forEach((node) => node.addEventListener("change", () => month.value && draw()));
  return () => [...stops, ...stopTrx].forEach((stop) => stop());
}
