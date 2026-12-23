import { db, collection, onSnapshot, query, where } from "../db.js";
import { el, toast } from "../ui.js";
import { balanceAt, movement, monthKey } from "../hitung.js";
import { BULAN, today, money, field, cell, table, watch, pick, level4 } from "./umum.js";

const rp = (cents) => `Rp${money(cents)}`;

export function renderDashboard(container) {
  let data = null, pending = [], input = { kantin: [], minimarket: [] }, bills = [];
  const month = el("input", { type: "month", value: today().slice(0, 7) });
  const body = el("div");
  container.append(el("div", { className: "card" }, field("Bulan", month),
    el("p", { textContent: "Angka hanya berasal dari jurnal yang sudah disetujui." })), body);

  function draw() {
    if (!data) return;
    const year = month.value.slice(0, 4), m = Number(month.value.slice(5));
    const accounts = level4(data.coa), balances = pick(data.balances), opening = pick(data.openings)[year] ?? {};
    const flow = (type, i) => accounts.filter((a) => a.type === type)
      .reduce((sum, a) => sum + movement(balances, year, i, a.id) * (type === "Revenue" ? -1 : 1), 0);
    const cash = accounts.filter((a) => a.id.startsWith("111")).map((a) => [a, balanceAt(opening, balances, year, m, a.id)]).filter(([, v]) => v);
    const owed = -balanceAt(opening, balances, year, m, "2110102") || 0;
    const overdue = bills.filter((b) => b.due < today() && b.amount > b.paid);
    const card = (label, value, href) => el("div", { className: "card" }, el(href ? "a" : "span", { textContent: label, ...(href ? { href } : {}) }), el("b", { textContent: value }));
    const revenue = flow("Revenue", m), expense = flow("Expense", m);
    const months = Array.from({ length: m }, (_, i) => ({ i: i + 1, in: flow("Revenue", i + 1), out: flow("Expense", i + 1) }));
    const max = Math.max(1, ...months.flatMap((x) => [x.in, x.out]));
    const bar = (value, className, label) => el("span", { className, title: `${label} ${rp(value)}`, style: `height:${Math.max(0, (value / max) * 140)}px` });
    body.replaceChildren(
      el("div", { className: "stats" },
        card("Pendapatan bulan ini", rp(revenue)), card("Beban dan HPP bulan ini", rp(expense)), card("Laba sebelum pajak", rp(revenue - expense)),
        card("Saldo kas dan bank", rp(cash.reduce((s, [, v]) => s + v, 0))), card("Hutang konsinyasi", rp(owed))),
      el("div", { className: "stats" },
        card("Jurnal menunggu persetujuan", String(pending.length), "#jurnal-daftar"),
        card("Kantin menunggu verifikasi", String(input.kantin.length), "#kantin"),
        card("Minimarket menunggu verifikasi", String(input.minimarket.length), "#minimarket"),
        card("Tagihan lewat jatuh tempo", String(overdue.length), "#hutang-piutang")),
      el("div", { className: "card" }, el("h3", { textContent: `Pendapatan (biru) dan beban (jingga) ${year}` }),
        el("div", { className: "bars" }, ...months.map((x) => el("div", {}, bar(x.in, "", "Pendapatan"), bar(x.out, "out", "Beban"), el("div", { textContent: BULAN[x.i - 1] }))))),
      el("div", { className: "card" }, el("h3", { textContent: `Kas dan bank per ${monthKey(year, m)}` }),
        table(["Akun", "Saldo"], el("tbody", {}, ...cash.map(([a, v]) => el("tr", {}, cell(`${a.id} ${a.name}`, "wrap"), cell(money(v), v < 0 ? "num bad" : "num")))))));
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
  month.addEventListener("change", draw);
  return () => stops.forEach((stop) => stop());
}
