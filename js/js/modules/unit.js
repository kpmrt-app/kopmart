import { db, doc, collection, onSnapshot, query, where } from "../db.js";
import { api } from "../api.js";
import { el, toast, withBusy, badgeCell, askConfirm, askText } from "../ui.js";
import { today, money, field, cell, table, level4 } from "./umum.js";
import { renderRecap } from "./rekap.js";

const STATUS = { history: "Riwayat aplikasi lama", input: "Menunggu verifikasi", verified: "Terverifikasi", journaled: "Sudah dijurnal", rejected: "Dikembalikan", cancelled: "Dibatalkan" };
const KANAL = { kantin: [["qris", "QRIS"], ["cash", "Tunai"]], minimarket: [["qris", "QRIS"], ["cash", "Tunai"], ["edc", "EDC"], ["voucher", "Voucher"]] };
const BAWAAN = { startDate: "2026-09-01", sharePct: 15, kantinBank: "1110109", konsinyasi: "2110102", mmRevenue: "4110101", mmQris: "1110108",
  mmEdc: "1110108", mmCash: "1110101", mmVoucher: "2160103", feeAccount: "6230115", shortAccount: "7110103", overAccount: "7110102" };
const ATURAN = { kantinBank: "Bank penerima QRIS kantin", konsinyasi: "Hutang Konsinyasi", mmRevenue: "Pendapatan minimarket", mmQris: "QRIS minimarket masuk ke",
  mmEdc: "EDC minimarket masuk ke", mmCash: "Tunai minimarket masuk ke", mmVoucher: "Akun voucher", feeAccount: "Selisih kurang non-tunai",
  shortAccount: "Selisih kurang tunai", overAccount: "Selisih lebih" };

const rp = (n) => money(Math.round((n || 0) * 100));
const sum = (rows, key) => rows.reduce((t, r) => t + (r[key] || 0), 0);
const num = () => el("input", { type: "number", min: 0, step: "1", inputMode: "numeric" });
const button = (text, task, ghost = false) => {
  const node = el("button", { type: "button", textContent: text, className: ghost ? "ghost" : "" });
  node.addEventListener("click", () => withBusy(node, task));
  return node;
};

export function renderUnit(container, profile, unit) {
  const kasir = profile.role.startsWith("kasir");
  const finance = ["superadmin", "accounting"].includes(profile.role);
  const collectionName = `${unit}_trx`;
  let trx = [], unpaid = [], tenants = {}, coa = {}, rules = BAWAAN, editing = null, newId = crypto.randomUUID();
  let stopDate = () => {};
  const stops = [];
  const listen = (ref, apply) => stops.push(onSnapshot(ref, apply, (error) => toast(error.message, true)));
  const docs = (snapshot) => snapshot.docs.map((d) => ({ ...d.data(), id: d.id }));

  // ---- Input kasir ----
  const date = el("input", { type: "date", required: true, value: today(), max: today() });
  const shift = el("select", {}, ...["Pagi", "Siang", "Sore"].map((s) => el("option", { textContent: s })));
  const tenant = el("select", { required: unit === "kantin" });
  const amounts = Object.fromEntries(KANAL[unit].map(([key]) => [key, num()]));
  const extra = unit === "kantin" ? { notaQris: ["Jumlah nota QRIS", num()], notaCash: ["Jumlah nota tunai", num()] }
    : { count: ["Jumlah transaksi", num()], margin: ["Margin (informasi)", num()] };
  const note = el("input", { maxLength: 120 });
  const special = el("input", { type: "checkbox" });
  const hint = el("p");
  const formTitle = el("h3", { textContent: "Input penjualan" });
  const save = el("button", { type: "submit", textContent: "Simpan" });
  const reset = el("button", { type: "button", className: "ghost", textContent: "Kosongkan" });
  const form = el("form", { className: "card noprint" }, formTitle,
    el("div", { className: "grid" }, field("Tanggal", date), field("Shift", shift), ...(unit === "kantin" ? [field("Tenant", tenant)] : []),
      ...KANAL[unit].map(([key, label]) => field(`${label} (Rp)`, amounts[key])),
      ...Object.values(extra).map(([label, input]) => field(label, input)), field("Catatan", note),
      ...(unit === "kantin" ? [el("label", {}, special, "Pesanan / Special Project")] : [])),
    hint, save, " ", reset);

  // ---- Daftar dan verifikasi ----
  const listDate = el("input", { type: "date", value: today() });
  const list = el("div"), verifyBox = el("div");
  const listCard = el("div", { className: "card" }, field("Penjualan tanggal", listDate), list, verifyBox);
  const payCard = el("div", { className: "card" });
  const ruleCard = el("div", { className: "card" });

  const recapBox = el("div");
  let stopRecap = () => {};
  const pages = [];
  if (finance || kasir) pages.push(["Input", [form, listCard]]);
  else pages.push(["Daftar", [listCard]]);
  pages.push(["Rekap dan cetak", [recapBox]]);
  if (unit === "kantin" && !kasir) pages.push(["Bayar tenant", [payCard]]);
  if (finance) pages.push(["Aturan jurnal", [ruleCard]]);
  const body = el("div");
  const tabs = el("div", { className: "tabs noprint" }, ...pages.map(([title, nodes], i) => {
    const tab = el("button", { type: "button", textContent: title, className: i ? "ghost" : "" });
    tab.addEventListener("click", () => {
      [...tabs.children].forEach((t) => (t.className = t === tab ? "" : "ghost"));
      body.replaceChildren(...nodes);
      if (title === "Aturan jurnal") drawRules();
      stopRecap(); stopRecap = () => {};
      if (title === "Rekap dan cetak") { recapBox.replaceChildren(); stopRecap = renderRecap(recapBox, profile, unit); }
    });
    return tab;
  }));
  body.replaceChildren(...pages[0][1]);
  container.append(tabs, body);

  function preview() {
    const total = KANAL[unit].reduce((t, [key]) => t + Number(amounts[key].value || 0), 0);
    const share = Math.round(total * (100 - rules.sharePct)) / 100;
    hint.textContent = `Total Rp${rp(total)}` + (unit === "kantin" ? `. Bagian koperasi ${rules.sharePct}% Rp${rp(total - share)}, bagian tenant Rp${rp(share)}.` : "");
  }

  function clear() {
    editing = null; newId = crypto.randomUUID();
    [...Object.values(amounts), ...Object.values(extra).map((e) => e[1]), note].forEach((i) => (i.value = ""));
    tenant.value = ""; special.checked = false; formTitle.textContent = "Input penjualan"; preview();
  }

  function edit(t) {
    editing = t.id; formTitle.textContent = "Perbaiki input";
    date.value = t.date; shift.value = t.shift; tenant.value = t.tenantId || ""; note.value = t.note || "";
    special.checked = Boolean(t.special);
    Object.entries(amounts).forEach(([key, input]) => (input.value = t[key] || ""));
    Object.entries(extra).forEach(([key, [, input]]) => (input.value = t[key] || ""));
    preview(); form.scrollIntoView();
  }

  function drawList() {
    const rows = trx.filter((t) => t.status !== "cancelled" && (!kasir || t.cashierUid === profile.uid))
      .sort((a, b) => a.shift.localeCompare(b.shift) || (a.tenant || "").localeCompare(b.tenant || ""));
    const checks = new Map();
    const lines = rows.map((t) => {
      const actions = [];
      const open = t.status === "input" || t.status === "rejected";
      if (open && (finance || t.cashierUid === profile.uid)) {
        actions.push(button("Ubah", async () => edit(t), true), " ", button("Batal", async () => {
          if (await askConfirm("Batalkan input ini?")) await api("trx.cancel", { unit, id: t.id });
        }, true));
      }
      let box = "";
      if (finance && t.status === "input") {
        box = el("input", { type: "checkbox", checked: true });
        checks.set(t.id, box);
        actions.push(" ", button("Selisih", async () => openVerify(t), true));
      }
      if (finance && (t.status === "input" || t.status === "verified")) {
        actions.push(" ", button("Kembalikan", async () => {
          const reason = await askText("Alasan pengembalian ke kasir", { maxLength: 120 }, "Kembalikan transaksi");
          if (reason) await api("trx.reject", { unit, id: t.id, note: reason });
        }, true));
      }
      return el("tr", {}, el("td", {}, box), cell(t.shift), cell(unit === "kantin" ? t.tenant : t.cashierName, "wrap"),
        ...KANAL[unit].map(([key]) => cell(rp(t[key]), "num")), cell(rp(t.total), "num"), badgeCell(STATUS[t.status], { input: "wait", verified: "info", journaled: "ok", rejected: "no" }[t.status], [t.journalNo, t.verifyNote].filter(Boolean).join(" | ")), el("td", {}, ...actions));
    });
    if (rows.length) {
      lines.push(el("tr", { className: "sum" }, cell(""), cell("TOTAL"), cell(""),
        ...KANAL[unit].map(([key]) => cell(rp(sum(rows, key)), "num")), cell(rp(sum(rows, "total")), "num"), cell(""), cell("")));
    }
    const titles = ["", "Shift", unit === "kantin" ? "Tenant" : "Kasir", ...KANAL[unit].map((k) => k[1]), "Total", "Status", ""];
    const actions = [];
    if (finance && checks.size) {
      actions.push(button("Verifikasi yang dicentang (sesuai laporan)", async () => {
        const ids = [...checks].filter(([, box]) => box.checked).map(([id]) => id);
        if (!ids.length) throw new Error("Belum ada yang dicentang.");
        if (!(await askConfirm(`${ids.length} transaksi sudah cocok dengan uang yang masuk?`))) return;
        const result = await api("trx.verify", { unit, ids });
        toast(`${result.count} transaksi terverifikasi.`);
      }), " ");
    }
    const ready = rows.filter((t) => t.status === "verified").length;
    if (finance && ready) {
      actions.push(button(`Buat jurnal rekap (${ready} transaksi)`, async () => {
        const result = await api("trx.journal", { unit, date: listDate.value });
        toast(`${result.number} dibuat dan menunggu persetujuan.`);
      }));
    }
    list.replaceChildren(rows.length ? table(titles, el("tbody", {}, ...lines)) : el("p", { textContent: "Belum ada data pada tanggal ini." }),
      el("div", { className: "actions noprint" }, ...actions));
    verifyBox.replaceChildren();
  }

  function openVerify(t) {
    const inputs = Object.fromEntries(KANAL[unit].filter(([k]) => k !== "voucher").map(([key]) => [key, el("input", { type: "number", min: 0, step: "0.01", value: t[key] })]));
    const reason = el("input", { maxLength: 120 });
    verifyBox.replaceChildren(el("h3", { textContent: `Uang yang diterima: ${t.tenant || "Minimarket"} (${t.shift})` }),
      el("div", { className: "grid" }, ...KANAL[unit].filter(([k]) => inputs[k]).map(([key, label]) => field(`${label} (laporan Rp${rp(t[key])})`, inputs[key])),
        field("Keterangan selisih", reason)),
      button("Simpan verifikasi", async () => {
        await api("trx.verify", { unit, ids: [t.id], note: reason.value,
          received: Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, Number(i.value || 0)])) });
        toast("Terverifikasi.");
      }));
    verifyBox.scrollIntoView();
  }

  // ---- Pembayaran tenant ----
  const payDate = el("input", { type: "date", value: today(), max: today() });
  const paySource = el("select");
  const payMode = el("select", {}, el("option", { value: "qris", textContent: "QRIS saja (tunai sudah diambil tenant)" }),
    el("option", { value: "semua", textContent: "QRIS dan tunai (semua lewat transfer)" }));
  payMode.addEventListener("change", () => drawPay());
  /** Nilai yang ditransfer untuk sekumpulan penjualan. Sama dengan hitungan payTenant_ di Unit.gs. */
  const transferOf = (rows) => rows.reduce((total, r) => total + (payMode.value === "qris"
    ? Math.min(Math.round(r.tenantShare * 100), Math.round(Math.round(r.qris * 100) * (100 - r.sharePct) / 100))
    : Math.round(r.tenantShare * 100)), 0) / 100;

  function drawPay() {
    const groups = {};
    for (const t of unpaid) {
      const account = tenants[t.tenantId]?.accountNo || "";
      (groups[account || t.tenant] ??= { account, rows: [] }).rows.push(t);
    }
    const rows = Object.values(groups).sort((a, b) => a.rows[0].tenant.localeCompare(b.rows[0].tenant)).map((g) => {
      const names = [...new Set(g.rows.map((r) => r.tenant))].join(", ");
      const total = sum(g.rows, "tenantShare");
      const dates = g.rows.map((r) => r.date).sort();
      const range = dates[0] === dates.at(-1) ? dates[0] : `${dates[0]} s.d. ${dates.at(-1)}`;
      const action = finance ? button("Catat pembayaran", async () => {
        const batch = [...g.rows].sort((a, b) => a.date.localeCompare(b.date)).filter((r) => r.date <= payDate.value).slice(0, 150);
        if (!batch.length) throw new Error("Tidak ada penjualan sampai tanggal bayar tersebut.");
        const cashPart = sum(batch, "tenantShare") - transferOf(batch);
        if (!(await askConfirm(`Transfer Rp${rp(transferOf(batch))} untuk ${names} pada ${payDate.value}?` +
          (cashPart > 0 ? ` Bagian tunai Rp${rp(cashPart)} dicatat sudah diambil di kantin.` : "")))) return;
        const result = await api("tenant.pay", { ids: batch.map((r) => r.id), date: payDate.value, source: paySource.value, mode: payMode.value });
        toast(`${result.number} dibuat dan menunggu persetujuan.`);
      }) : "";
      return el("tr", {}, cell(names, "wrap"), cell(g.account || "Belum ada rekening", "wrap"), cell(range), cell(String(g.rows.length), "num"),
        cell(rp(total), "num"), cell(rp(transferOf(g.rows)), "num"), el("td", {}, action));
    });
    rows.push(el("tr", { className: "sum" }, cell("TOTAL BELUM DIBAYAR"), cell(""), cell(""), cell(""), cell(rp(sum(unpaid, "tenantShare")), "num"), cell(rp(transferOf(unpaid)), "num"), cell("")));
    payCard.replaceChildren(el("h3", { textContent: "Bagian tenant yang belum dibayar" }),
      el("p", { textContent: "Hanya penjualan yang jurnalnya sudah disetujui. Lakukan transfer di bank, lalu catat di sini." }),
      ...(finance ? [el("div", { className: "grid noprint" }, field("Tanggal bayar", payDate), field("Dibayar dari", paySource), field("Isi transfer", payMode))] : []),
      table(["Tenant", "Rekening", "Tanggal penjualan", "Transaksi", "Bagian tenant", "Ditransfer", ""], el("tbody", {}, ...rows)));
  }

  // ---- Aturan jurnal ----
  function drawRules() {
    const startDate = el("input", { type: "date", min: "2026-09-01", value: rules.startDate });
    const sharePct = el("input", { type: "number", min: 0, max: 100, step: "0.01", value: rules.sharePct });
    const selects = Object.fromEntries(Object.keys(ATURAN).map((key) => {
      const select = el("select", {}, ...level4(coa).filter((a) => a.active).map((a) => el("option", { value: a.id, textContent: `${a.id} ${a.name}` })));
      select.value = rules[key];
      return [key, select];
    }));
    ruleCard.replaceChildren(el("h3", { textContent: "Aturan jurnal otomatis" }),
      el("div", { className: "grid" }, field("Modul berlaku mulai", startDate), field("Bagi hasil koperasi (%)", sharePct),
        ...Object.entries(ATURAN).map(([key, label]) => field(label, selects[key]))),
      button("Simpan aturan", async () => {
        await api("settings.posting", { startDate: startDate.value, sharePct: Number(sharePct.value),
          ...Object.fromEntries(Object.entries(selects).map(([k, s]) => [k, s.value])) });
        toast("Aturan tersimpan.");
      }));
  }

  // ---- Data ----
  function watchDate() {
    stopDate();
    trx = [];
    stopDate = onSnapshot(query(collection(db, collectionName), where("date", "==", listDate.value)),
      (s) => { trx = docs(s); drawList(); }, (error) => toast(error.message, true));
  }
  listDate.addEventListener("change", watchDate);
  watchDate();

  listen(collection(db, "tenants"), (s) => {
    tenants = Object.fromEntries(docs(s).map((t) => [t.id, t]));
    const selected = tenant.value;
    tenant.replaceChildren(el("option", { value: "", textContent: "Pilih tenant" }), ...Object.values(tenants)
      .filter((t) => t.active && ["Masjid", "Hangar 2", "Hangar 4", "Engine Shop", "Warmindo"].includes(t.location))
      .sort((a, b) => a.name.localeCompare(b.name)).map((t) => el("option", { value: t.id, textContent: `${t.name} (${t.location})` })));
    tenant.value = selected;
    drawPay();
  });
  if (!kasir) {
    listen(doc(db, "settings", "posting"), (s) => { rules = { ...BAWAAN, ...s.data() }; preview(); });
    listen(collection(db, "coa"), (s) => {
      coa = Object.fromEntries(docs(s).map((a) => [a.id, a]));
      paySource.replaceChildren(...level4(coa).filter((a) => a.active && a.id.startsWith("111"))
        .map((a) => el("option", { value: a.id, textContent: `${a.id} ${a.name}` })));
      paySource.value = BAWAAN.kantinBank;
    });
    if (unit === "kantin") listen(query(collection(db, "kantin_trx"), where("unpaid", "==", true)), (s) => { unpaid = docs(s); drawPay(); });
  }

  form.addEventListener("input", preview);
  reset.addEventListener("click", clear);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    withBusy(save, async () => {
      await api("trx.save", { unit, id: editing || newId, isNew: !editing, date: date.value, shift: shift.value, tenantId: tenant.value, note: note.value, special: special.checked,
        ...Object.fromEntries(Object.entries(amounts).map(([k, i]) => [k, Number(i.value || 0)])),
        ...Object.fromEntries(Object.entries(extra).map(([k, [, i]]) => [k, Number(i.value || 0)])) });
      toast("Tersimpan.");
      listDate.value = date.value;
      watchDate();
      clear();
    });
  });
  preview();

  return () => { stopRecap(); stopDate(); stops.forEach((stop) => stop()); };
}
