import { db, doc, collection, onSnapshot, query, where, getCountFromServer } from "../db.js";
import { el, toast } from "../ui.js";
import { exportExcel, exportPdf } from "../ekspor.js";
import { balanceAt, movement, monthKey } from "../hitung.js";
import { BULAN, money, field, cell, table, watch, pick, level4, sah, today } from "./umum.js";
import { kolom, area, donat, batang, mini, WARNA } from "../grafik.js";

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

const panel = (title, content, wide = false) => el("div", { className: wide ? "card wide" : "card" }, el("h3", { textContent: title }), content);
const charts = (...panels) => el("div", { className: "charts" }, ...panels);

/** Kartu indikator utama: nilai, perubahan terhadap pembanding, dan garis tren. */
function kpi(label, value, { before, trend, expense, color, note } = {}) {
  const growth = before ? ((value - before) / Math.abs(before)) * 100 : null;
  const good = growth !== null && (expense ? growth <= 0 : growth >= 0);
  const node = el("div", { className: "kpi" }, el("span", { textContent: label }), el("b", { textContent: rp(value) }),
    growth === null ? el("small", { textContent: note ?? "Tanpa pembanding" })
      : el("small", { className: good ? "up" : "down", textContent: `${growth >= 0 ? "▲" : "▼"} ${percent(Math.abs(growth))} ${good ? "membaik" : "memburuk"}` }));
  node.style.setProperty("--kpi", color);
  if (trend?.length > 1) node.append(mini(trend, color));
  return node;
}

/** Menjumlahkan nilai menurut kunci, terurut dari yang terbesar. */
function groupSum(rows, keyOf, valueOf) {
  const map = new Map();
  for (const r of rows) map.set(keyOf(r), (map.get(keyOf(r)) ?? 0) + valueOf(r));
  return [...map].sort((a, b) => b[1] - a[1]);
}

/** Penjualan per tanggal, atau per bulan pada tampilan tahunan. */
function salesTrend(rows, yearly) {
  const map = new Map();
  for (const t of rows) {
    const key = yearly ? t.period : t.date;
    map.set(key, (map.get(key) ?? 0) + toCents(t.total));
  }
  const keys = [...map.keys()].sort();
  return keys.length ? kolom(keys.map((k) => (yearly ? BULAN[Number(k.slice(5)) - 1] : String(Number(k.slice(8))))), [{ name: "Penjualan", values: keys.map((k) => map.get(k)) }])
    : el("p", { className: "empty", textContent: "Belum ada data." });
}

/** Daftar peringkat berdasarkan nilai penjualan. */
function ranking(rows, keyOf) {
  const map = new Map();
  for (const t of rows) {
    const g = map.get(keyOf(t)) ?? { name: keyOf(t) || "-", total: 0, count: 0, share: 0, tenant: 0, notes: 0, margin: 0 };
    g.total += toCents(t.total);
    g.count += t.n ?? 1;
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
  let data = null, waiting = { jurnal: "-", kantin: "-", minimarket: "-" }, bills = [], ready = true;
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
  const notice = el("p", { className: "card", hidden: true, textContent: "Ringkasan penjualan belum dibuat. Jalankan bangunRingkasan di Apps Script, dan pastikan aturan Firestore terbaru sudah dipublikasikan." });
  container.append(todo, notice, tabs, el("div", { className: "card noprint" }, el("div", { className: "grid" },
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
    const indexes = Array.from({ length: p.m }, (_, i) => i + 1), labels = indexes.map((i) => BULAN[i - 1]);
    const months = indexes.map((i) => figures([monthKey(p.year, i)]));
    const endAt = (i, match) => level4(data.coa).filter(match).reduce((s, a) => s + balanceAt(opening, balances, p.year, i, a.id), 0);
    const cashTrend = indexes.map((i) => endAt(i, (a) => a.id.startsWith("111")));
    const assetTrend = indexes.map((i) => endAt(i, (a) => a.type === "Asset"));
    const stockTrend = indexes.map((i) => endAt(i, (a) => a.id.startsWith("117")));
    const cashRows = level4(data.coa).filter((a) => a.id.startsWith("111")).map((a) => [a, balanceAt(opening, balances, p.year, p.m, a.id)]).filter(([, v]) => v);

    /** Nilai per akun dikelompokkan menurut akun induknya. */
    const byParent = (match, valueOf) => groupSum(level4(data.coa).filter(match).map((a) => [data.coa[a.parentId]?.name ?? a.name, valueOf(a)]), (r) => r[0], (r) => r[1]);
    const spent = (a) => flow(p.now, (x) => x.id === a.id);
    const balanceNow = (a) => balanceAt(opening, balances, p.year, p.m, a.id);
    const expenseParts = byParent((a) => a.type === "Expense", spent);
    const assetParts = byParent((a) => a.type === "Asset", balanceNow);
    const topCosts = level4(data.coa).filter((a) => a.type === "Expense" && !a.id.startsWith("5"))
      .map((a) => [a.name, spent(a)]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 5);
    const minimarket = -flow(p.now, (a) => MM_REV.includes(a.id)) || 0, canteenRevenue = -flow(p.now, (a) => KT_REV.includes(a.id)) || 0;
    const revenueParts = [["Minimarket", minimarket], ["Kantin", canteenRevenue], ["Pendapatan lain", now.revenue - minimarket - canteenRevenue]];
    const previous = p.m > 1 ? p.m - 2 : null;
    const balanceBefore = (trend) => (mode.value === "bulan" && previous !== null ? trend[previous] : null);
    const profit = before.filled ? before.ebt : null;

    return [
      el("div", { className: "actions noprint" }, download("Unduh PDF", exportPdf), download("Unduh Excel", exportExcel)),
      el("div", { className: "kpis" },
        kpi("Pendapatan", now.revenue, { before: before.filled && before.revenue, trend: months.map((x) => x.revenue), color: WARNA[0] }),
        kpi("Pengeluaran", now.expense, { before: before.filled && before.expense, trend: months.map((x) => x.expense), color: WARNA[1], expense: true }),
        kpi("Laba Sebelum Pajak", now.ebt, { before: profit, trend: months.map((x) => x.ebt), color: WARNA[2] }),
        kpi("Saldo Kas dan Bank", cash, { before: balanceBefore(cashTrend), trend: cashTrend, color: WARNA[4], note: "Saldo akhir periode" }),
        kpi("Total Aset", assets, { before: balanceBefore(assetTrend), trend: assetTrend, color: WARNA[3], note: "Saldo akhir periode" }),
        kpi("Persediaan", stock, { before: balanceBefore(stockTrend), trend: stockTrend, color: WARNA[5], note: "Saldo akhir periode" })),
      charts(
        panel(`Pendapatan, pengeluaran, dan laba ${p.year}`, kolom(labels, [{ name: "Pendapatan", values: months.map((x) => x.revenue) }, { name: "Pengeluaran", values: months.map((x) => x.expense) }],
          { name: "Laba sebelum pajak", values: months.map((x) => x.ebt) }), true),
        panel("Sumber pendapatan", donat(revenueParts, "Sumber pendapatan")),
        panel("Komposisi pengeluaran", donat(expenseParts, "Komposisi pengeluaran")),
        panel(`Tren saldo kas dan bank ${p.year}`, area(labels, cashTrend, "Kas dan bank", WARNA[4])),
        panel("Sebaran kas dan bank", donat(cashRows.map(([a, v]) => [a.name, v]), "Sebaran kas dan bank")),
        panel("Komposisi aset", donat(assetParts, "Komposisi aset")),
        panel("Hutang dan ekuitas", donat([["Total hutang", debt], ["Ekuitas", equity]], "Hutang dan ekuitas")),
        panel("5 biaya operasional terbesar", batang(topCosts, WARNA[1])),
        panel("Rasio Keuangan", el("div", { className: "ratios" }, ...ratios.map(([n, v, how]) => el("div", {}, el("span", { textContent: n }), el("b", { textContent: v }), el("small", { textContent: how })))))),
      panel(`Pertumbuhan Kinerja (vs ${p.versus})`,
        table(["Uraian", p.label, p.versus, "Pertumbuhan", "Status"], el("tbody", {}, ...rows.map((r) => el("tr", {}, cell(r.name, "wrap"),
          cell(money(r.now), "num"), cell(money(r.before), "num"), cell(percent(r.growth), "num"),
          el("td", {}, el("span", { className: `badge ${r.status[1]}`, textContent: r.status[0] })))))))
    ];
  }

  function canteen(p) {
    const rows = trx.kantin.filter((t) => sah(t) && p.now.includes(t.period) && (!tenant.value || t.tenantId === tenant.value) && (!cashier.value || t.cashierName === cashier.value));
    const total = toCents(sum(rows, "total")), groups = ranking(rows, (t) => t.tenant), notes = groups.reduce((s, g) => s + g.notes, 0);
    const share = groups.reduce((s, g) => s + g.share, 0);
    const records = groups.reduce((s, g) => s + g.count, 0);
    const revenue = -flow(p.now, (a) => KT_REV.includes(a.id)) || 0, cogs = flow(p.now, (a) => KT_COGS.includes(a.id));
    return [
      el("div", { className: "stats" }, card("Total penjualan", rp(total)), card("Bagi hasil koperasi", rp(share)), card("Jumlah transaksi", String(records)),
        card("Rata-rata per transaksi (ATV)", rp(records ? total / records : 0)), card("Rata-rata per nota", rp(notes ? total / notes : 0))),
      charts(
        panel(mode.value === "tahun" ? "Penjualan per bulan" : "Penjualan per tanggal", salesTrend(rows, mode.value === "tahun"), true),
        panel("Cara bayar", donat([["QRIS", toCents(sum(rows, "qris"))], ["Tunai", toCents(sum(rows, "cash"))]], "Cara bayar")),
        panel("Bagi hasil", donat([["Bagian tenant", total - share], ["Bagian koperasi", share]], "Bagi hasil")),
        panel("Penjualan per lokasi", donat(groupSum(rows, (t) => t.location || "Lainnya", (t) => toCents(t.total)), "Penjualan per lokasi")),
        panel("Top 5 tenant", batang(groups.slice(0, 5).map((g) => [g.name, g.total])))),
      el("div", { className: "card" }, el("h3", { textContent: "Menurut jurnal (seluruh tenant)" }),
        table(["Uraian", "Nilai"], el("tbody", {}, ...[["Pendapatan kantin", revenue], ["HPP dan beban kantin (termasuk bagian tenant)", cogs], ["Laba kantin", revenue - cogs]]
          .map(([n, v], i) => el("tr", { className: i === 2 ? "sum" : "" }, cell(n, "wrap"), cell(money(v), "num")))))),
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
      charts(
        panel(mode.value === "tahun" ? "Penjualan per bulan" : "Penjualan per tanggal", salesTrend(rows, mode.value === "tahun"), true),
        panel("Cara bayar", donat([["QRIS", toCents(sum(rows, "qris"))], ["Tunai", toCents(sum(rows, "cash"))], ["EDC", toCents(sum(rows, "edc"))], ["Voucher", toCents(sum(rows, "voucher"))]], "Cara bayar")),
        panel("Penjualan per shift", batang(groupSum(rows, (t) => t.shift || "-", (t) => toCents(t.total)), WARNA[4]))),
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

  /** Penjualan dibaca dari ringkasan harian (satu dokumen per unit per bulan), bukan dari tiap transaksi. */
  function loadTrx() {
    const p = periods(), keys = [...p.now, ...p.before].sort();
    const key = `${keys[0]}|${keys.at(-1)}`;
    if (key === loaded) return;
    loaded = key;
    stopTrx.forEach((s) => s());
    trx = { kantin: [], minimarket: [] };
    stopTrx = ["kantin", "minimarket"].map((unit) => onSnapshot(
      query(collection(db, "ringkasan"), where("key", ">=", `${unit}_${keys[0]}`), where("key", "<=", `${unit}_${keys.at(-1)}`)),
      (s) => {
        trx[unit] = s.docs.flatMap((d) => JSON.parse(d.data().data)).map((r) => ({ ...r, status: "verified" }));
        draw();
      }, (error) => toast(error.message, true)));
  }

  function draw() {
    if (!data) return;
    // Awalnya menampilkan bulan terakhir yang memiliki jurnal.
    if (!month.value) month.value = Object.keys(data.balances).sort().at(-1) ?? today().slice(0, 7);
    loadTrx();
    const overdue = bills.filter((b) => b.due < today() && b.amount > b.paid);
    todo.replaceChildren(card("Jurnal menunggu persetujuan", String(waiting.jurnal), "#jurnal-daftar"),
      card("Kantin menunggu verifikasi", String(waiting.kantin), "#kantin"),
      card("Minimarket menunggu verifikasi", String(waiting.minimarket), "#minimarket"),
      card("Tagihan lewat jatuh tempo", String(overdue.length), "#hutang-piutang"));
    filters();
    const p = periods();
    notice.hidden = ready;
    body.replaceChildren(...(tab === "keuangan" ? finance(p) : tab === "kantin" ? canteen(p) : market(p)));
  }

  const listen = (name, field_, value, apply) => onSnapshot(query(collection(db, name), where(field_, "==", value)),
    (s) => { apply(s.docs.map((d) => d.data())); draw(); }, (error) => toast(error.message, true));
  const stops = [
    watch(["coa", "balances", "openings"], (d) => { data = d; draw(); }),
    listen("bills", "status", "open", (rows) => (bills = rows))
  ];
  // Jumlah antrean cukup dihitung (1 pembacaan per 1.000 dokumen), tidak perlu mengunduh isinya.
  [["jurnal", "journals", "pending"], ["kantin", "kantin_trx", "input"], ["minimarket", "minimarket_trx", "input"]].forEach(([id, name, value]) =>
    getCountFromServer(query(collection(db, name), where("status", "==", value)))
      .then((s) => { waiting[id] = s.data().count; draw(); }, (error) => toast(error.message, true)));
  stops.push(onSnapshot(doc(db, "ringkasan", "_siap"), (s) => { ready = s.exists(); draw(); }, (error) => toast(error.message, true)));
  [mode, month, tenant, cashier].forEach((node) => node.addEventListener("change", () => month.value && draw()));
  return () => [...stops, ...stopTrx].forEach((stop) => stop());
}
