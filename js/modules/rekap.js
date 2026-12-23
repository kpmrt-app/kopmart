// Rekap, nota, pencairan, dan riwayat transaksi kantin dan minimarket.
import { db, collection, onSnapshot, query, where } from "../db.js";
import { el, toast, withBusy, badgeCell, pager } from "../ui.js";
import { exportExcel, exportPdf } from "../ekspor.js";
import { notaKantin, buktiMinimarket, pencairan, pencairanPdf, pencairanExcel, tanggal } from "../cetak.js";
import { today, money, field, cell, table, sah } from "./umum.js";
import { showLog } from "./riwayat.js";

const SHIFTS = ["Pagi", "Siang", "Sore"];
const PER_PAGE = 25;
const rp = (n) => money(Math.round((n || 0) * 100));
const cents = (n) => Math.round((n || 0) * 100);
const sum = (rows, key) => rows.reduce((t, r) => t + (r[key] || 0), 0);
const option = (value, textContent) => el("option", { value, textContent });

export function renderRecap(container, profile, unit) {
  const kantin = unit === "kantin", kasir = profile.role.startsWith("kasir");
  const channels = kantin ? [["qris", "QRIS"], ["cash", "Tunai"]] : [["qris", "QRIS"], ["cash", "Tunai"], ["edc", "EDC"], ["voucher", "Voucher"]];
  let rows = [], tenants = {}, page = 1, stop = () => {};
  const picked = new Set();

  const from = el("input", { type: "date", value: `${today().slice(0, 7)}-01` });
  const to = el("input", { type: "date", value: today() });
  const who = el("select");
  const category = el("select", {}, option("", "Semua kategori"), option("biasa", "Kantin"), option("khusus", "Pesanan / Special Project"));
  const state = el("select", {}, option("sah", "Sudah disetujui"), option("belum", "Belum disetujui"), option("", "Semua"));
  const mode = el("select", {}, option("qris", "QRIS saja"), option("semua", "QRIS dan tunai"));
  const summary = el("p"), list = el("div"), pager = el("div", { className: "actions noprint" }), logBox = el("div");

  const button = (text, task, ghost = true) => {
    const node = el("button", { type: "button", textContent: text, className: ghost ? "ghost" : "" });
    node.addEventListener("click", () => withBusy(node, task));
    return node;
  };

  function filtered() {
    return rows.filter((t) => t.status !== "cancelled" && t.status !== "rejected")
      .filter((t) => !kasir || t.status === "history" || t.cashierUid === profile.uid)
      .filter((t) => !who.value || (kantin ? t.tenantId : t.cashierName) === who.value)
      .filter((t) => !category.value || (category.value === "khusus") === Boolean(t.special))
      .filter((t) => !state.value || (state.value === "sah") === sah(t))
      .sort((a, b) => a.date.localeCompare(b.date) || (a.tenant || "").localeCompare(b.tenant || "") || SHIFTS.indexOf(a.shift) - SHIFTS.indexOf(b.shift));
  }

  /** Baris yang dicentang, atau semua hasil filter bila tidak ada yang dicentang. Hanya yang sudah disetujui. */
  function chosen() {
    const all = filtered();
    const marked = all.filter((t) => picked.has(t.id));
    const list_ = (marked.length ? marked : all).filter(sah);
    if (!list_.length) throw new Error("Tidak ada transaksi yang sudah disetujui pada pilihan ini.");
    return list_;
  }

  const period = () => (from.value === to.value ? tanggal(from.value) : `${tanggal(from.value)} s.d. ${tanggal(to.value)}`);

  /** Rekap per tanggal (dan tenant) dengan kolom per shift, seperti tabel aplikasi lama. */
  function recapDoc() {
    const all = filtered();
    if (!all.length) throw new Error("Tidak ada data.");
    const marked = all.filter((t) => picked.has(t.id)), data = marked.length ? marked : all;
    const shifts = SHIFTS.filter((s) => data.some((t) => t.shift === s));
    const used = channels.filter(([k]) => data.some((t) => t[k]));
    const groups = new Map();
    for (const t of data) {
      const key = `${t.date}|${t.tenantId || ""}|${t.special ? 1 : 0}`;
      (groups.get(key) ?? groups.set(key, []).get(key)).push(t);
    }
    const textColumns = kantin ? 3 : 1;
    const values = (set) => [
      ...shifts.flatMap((s) => used.map(([k]) => cents(sum(set.filter((t) => t.shift === s), k)))),
      ...used.map(([k]) => cents(sum(set, k))), cents(sum(set, "total")),
      ...(kantin ? [] : [cents(sum(set, "margin"))])
    ];
    const body = [...groups.values()].map((set) => ({ style: "", cells: [set[0].date,
      ...(kantin ? [set[0].tenant + (set[0].special ? " Special" : ""), set[0].location] : []), ...values(set)] }));
    body.push({ style: "total", cells: ["TOTAL", ...(kantin ? ["", ""] : []), ...values(data)] });
    const head = ["Tanggal", ...(kantin ? ["Tenant", "Kantin"] : []), ...shifts.flatMap((s) => used.map(([, l]) => `${s} ${l}`)),
      ...used.map(([, l]) => `Total ${l}`), "Pendapatan", ...(kantin ? [] : ["Margin"])];
    const title = kantin ? "Kas Kantin" : "Kas Minimarket";
    return { file: `Rekap ${title} ${from.value} sd ${to.value}`, report: "Rekapitulasi", period: period(),
      sections: [{ sheet: "Rekap", title, head, textColumns, rows: body }] };
  }

  function draw() {
    const all = filtered();
    const pages = Math.max(1, Math.ceil(all.length / PER_PAGE));
    page = Math.min(page, pages);
    summary.textContent = `${all.length} transaksi. Total Rp${rp(sum(all, "total"))}` +
      (kantin ? `. QRIS Rp${rp(sum(all, "qris"))}, tunai Rp${rp(sum(all, "cash"))}.` : `. Margin Rp${rp(sum(all, "margin"))}.`) +
      (picked.size ? ` Dicentang: ${picked.size}.` : "");
    const body = all.slice((page - 1) * PER_PAGE, page * PER_PAGE).map((t) => {
      const box = el("input", { type: "checkbox", checked: picked.has(t.id) });
      box.addEventListener("change", () => { if (box.checked) picked.add(t.id); else picked.delete(t.id); draw(); });
      const actions = [];
      if (sah(t)) actions.push(button(kantin ? "Nota" : "Bukti", () => (kantin ? notaKantin([t]) : buktiMinimarket([t]))), " ");
      actions.push(button("Riwayat", () => showLog(logBox, t.id, `${t.tenant || "Minimarket"} ${t.date} ${t.shift}`)));
      return el("tr", {}, el("td", {}, box), cell(t.date), cell(t.shift),
        cell(kantin ? t.tenant + (t.special ? " (khusus)" : "") : t.cashierName, "wrap"),
        ...channels.map(([k]) => cell(rp(t[k]), "num")), cell(rp(t.total), "num"),
        badgeCell(sah(t) ? "Disetujui" : "Belum", sah(t) ? "ok" : "wait", t.status === "history" ? "Aplikasi lama" : ""),
        el("td", {}, ...actions));
    });
    list.replaceChildren(all.length ? table(["", "Tanggal", "Shift", kantin ? "Tenant" : "Kasir", ...channels.map((c) => c[1]), "Total", "Status", ""], el("tbody", {}, ...body))
      : el("p", { textContent: "Tidak ada data pada rentang ini." }));
    const all_ = button("Centang semua hasil", async () => { filtered().forEach((t) => picked.add(t.id)); draw(); });
    const none = button("Hapus centang", async () => { picked.clear(); draw(); });
    const prev = button("Sebelumnya", async () => { page--; draw(); }), next = button("Berikutnya", async () => { page++; draw(); });
    prev.disabled = page === 1; next.disabled = page === pages;
    pager.replaceChildren(prev, el("span", { textContent: `Halaman ${page} dari ${pages}` }), next, all_, none);
  }

  function options() {
    const current = who.value;
    const entries = kantin ? Object.values(tenants).map((t) => [t.id, `${t.name} (${t.location})`])
      : [...new Set(rows.map((t) => t.cashierName))].filter(Boolean).map((n) => [n, n]);
    who.replaceChildren(option("", kantin ? "Semua tenant" : "Semua kasir"), ...entries.sort((a, b) => a[1].localeCompare(b[1])).map(([v, t]) => option(v, t)));
    who.value = current;
  }

  function loadRange() {
    stop(); rows = []; picked.clear(); page = 1;
    if (!from.value || !to.value || from.value > to.value) { draw(); return toast("Rentang tanggal tidak valid.", true); }
    stop = onSnapshot(query(collection(db, `${unit}_trx`), where("date", ">=", from.value), where("date", "<=", to.value)),
      (s) => { rows = s.docs.map((d) => ({ ...d.data(), id: d.id })); options(); draw(); }, (error) => toast(error.message, true));
  }

  const printNotes = button(kantin ? "Cetak nota" : "Cetak bukti setoran", async () => {
    const list_ = chosen();
    if (list_.length > 100) throw new Error("Maksimal 100 lembar sekali cetak. Centang sebagian atau persempit tanggal.");
    await (kantin ? notaKantin(list_) : buktiMinimarket(list_));
  }, false);
  const exports = [printNotes, button("Rekap Excel", () => exportExcel(recapDoc())), button("Rekap PDF", () => exportPdf(recapDoc()))];

  const payout = () => pencairan(chosen(), tenants, mode.value === "semua");
  const payoutBox = kantin && !kasir ? el("div", { className: "card noprint" }, el("h3", { textContent: "Export pencairan tenant" }),
    el("div", { className: "grid" }, field("Isi pencairan", mode)),
    el("div", { className: "actions" }, button("Export QRIS (PDF)", () => pencairanPdf(payout(), period()), false),
      button("Export QRIS (Excel)", () => pencairanExcel(payout(), period())))) : "";

  container.append(el("div", { className: "card" },
    el("div", { className: "grid noprint" }, field("Dari tanggal", from), field("Sampai tanggal", to), field(kantin ? "Tenant" : "Kasir", who),
      ...(kantin ? [field("Kategori", category)] : []), field("Status", state)),
    el("div", { className: "actions noprint" }, ...exports), el("p", { textContent: "Cetak dan export memakai baris yang dicentang. Bila tidak ada centang, memakai semua hasil filter." })),
    payoutBox, logBox, el("div", { className: "card" }, summary, list, pager));

  from.addEventListener("change", loadRange);
  to.addEventListener("change", loadRange);
  [who, category, state].forEach((s) => s.addEventListener("change", () => { picked.clear(); page = 1; draw(); }));
  const stopTenants = kantin ? onSnapshot(collection(db, "tenants"), (s) => {
    tenants = Object.fromEntries(s.docs.map((d) => [d.id, { ...d.data(), id: d.id }])); options(); draw();
  }) : () => {};
  loadRange();
  return () => { stop(); stopTenants(); };
}
