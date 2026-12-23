import { inputAngka } from "../angka.js";
import { db, collection, onSnapshot, query, where } from "../db.js";
import { api } from "../api.js";
import { el, toast, withBusy, badgeCell, askConfirm, askText, modal, pager } from "../ui.js";
import { exportExcel } from "../ekspor.js";
import { showLog } from "./riwayat.js";

const STATUS = { pending: "Menunggu", approved: "Disetujui", rejected: "Ditolak", cancelled: "Dibatalkan" };
const money = (n) => Number(n || 0).toLocaleString("id-ID", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const today = () => new Date().toLocaleDateString("sv-SE");
const field = (label, node) => el("label", {}, label, node);
const cell = (value, className = "") => el("td", { textContent: value, className });
const headRow = (titles) => el("thead", {}, el("tr", {}, ...titles.map((t) => el("th", { textContent: t }))));
const accountMap = (snapshot) => new Map(snapshot.docs.map((d) => [d.id, d.data()]));

let draft = null; // jurnal yang sedang direvisi

const readFile = (file) => new Promise((resolve, reject) => {
  if (file.size > 3 * 1024 * 1024) return reject(new Error("Ukuran lampiran maksimal 3 MB."));
  const reader = new FileReader();
  reader.onload = () => resolve({ name: file.name, type: file.type, base64: reader.result.split(",")[1] });
  reader.onerror = () => reject(new Error("Lampiran gagal dibaca."));
  reader.readAsDataURL(file);
});

export function renderJournalForm(container) {
  let editing = draft;
  draft = null;
  let id = editing ? editing.id : crypto.randomUUID();
  let accounts = new Map();

  const date = el("input", { type: "date", required: true, value: editing?.date ?? today() });
  const ref = el("input", { value: editing?.ref ?? "" });
  const description = el("input", { required: true, maxLength: 120, value: editing?.description ?? "" });
  const file = el("input", { type: "file", accept: ".pdf,.jpg,.jpeg,.png" });
  const list = el("datalist", { id: "daftarAkun" });
  const body = el("tbody");
  const totals = el("p");
  const submit = el("button", { type: "submit", textContent: editing ? "Simpan revisi" : "Kirim untuk disetujui" });
  const addButton = el("button", { type: "button", className: "ghost", textContent: "+ Baris" });

  const rows = () => [...body.children].map((tr) => {
    const [akun, memo, debit, credit] = tr.querySelectorAll("input");
    return { akun, coaId: akun.value.split(" ")[0], memo: memo.value, debit: Number(debit.value), credit: Number(credit.value) };
  });

  function count() {
    const sum = (key) => rows().reduce((total, r) => total + Math.round(r[key] * 100), 0) / 100;
    const debit = sum("debit"), credit = sum("credit"), diff = Math.round((debit - credit) * 100) / 100;
    totals.textContent = `Total debit ${money(debit)} | Total kredit ${money(credit)} | Selisih ${money(Math.abs(diff))}`;
    totals.className = diff ? "bad" : "";
  }

  function addRow(line = {}) {
    const akun = el("input", { className: "akun", placeholder: "Ketik kode atau nama akun", value: line.coaId ?? "" });
    akun.setAttribute("list", "daftarAkun");
    const number = (value) => inputAngka({ value: value || "" });
    const remove = el("button", { type: "button", className: "ghost", textContent: "×", title: "Hapus baris" });
    const up = el("button", { type: "button", className: "ghost", textContent: "↑", title: "Naikkan baris" });
    const tr = el("tr", {}, ...[akun, el("input", { value: line.memo ?? "" }), number(line.debit), number(line.credit), el("span", { className: "row-tools" }, up, remove)]
      .map((node) => el("td", {}, node)));
    remove.addEventListener("click", () => { tr.remove(); count(); });
    up.addEventListener("click", () => tr.previousElementSibling?.before(tr));
    body.append(tr);
    count();
  }

  const form = el("form", { className: "card" },
    el("h3", { textContent: editing ? `Revisi ${editing.number}` : "Jurnal baru" }),
    el("div", { className: "grid" }, field("Tanggal", date), field("No. referensi", ref), field("Keterangan", description), field("Lampiran (maks. 3 MB)", file)),
    el("div", { className: "table-wrap" }, el("table", { className: "lines" }, headRow(["Akun", "Catatan", "Debit", "Kredit", ""]), body)),
    addButton, totals, submit, list);

  addButton.addEventListener("click", () => addRow());
  form.addEventListener("input", count);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    withBusy(submit, async () => {
      const lines = rows().filter((r) => r.akun.value || r.debit || r.credit)
        .map(({ coaId, memo, debit, credit }) => ({ coaId, memo, debit, credit }));
      const payload = { id, isNew: !editing, date: date.value, ref: ref.value, description: description.value, lines };
      if (file.files[0]) payload.file = await readFile(file.files[0]);
      const result = await api("journal.save", payload);
      toast(`${result.number} tersimpan dan menunggu persetujuan.`);
      editing = null;
      id = crypto.randomUUID();
      form.reset();
      date.value = today();
      body.replaceChildren();
      addRow(); addRow();
      submit.textContent = "Kirim untuk disetujui";
      form.querySelector("h3").textContent = "Jurnal baru";
    });
  });

  container.append(form);
  (editing?.lines ?? [{}, {}]).forEach(addRow);

  return onSnapshot(collection(db, "coa"), (snapshot) => {
    accounts = accountMap(snapshot);
    list.replaceChildren(...[...accounts.values()].filter((a) => a.level === 4 && a.active)
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((a) => el("option", { value: `${a.id} ${a.name}` })));
    for (const r of rows()) {
      const account = accounts.get(r.akun.value);
      if (account) r.akun.value = `${account.id} ${account.name}`;
    }
  }, (error) => toast(error.message, true));
}

export function renderJournalList(container, profile, pendingOnly) {
  let journals = [];
  let accounts = new Map();
  let selected = null;
  let stopJournals = () => {};

  const month = el("input", { type: "month", value: today().slice(0, 7) });
  const status = el("select", {}, el("option", { value: "", textContent: "Semua status" }),
    ...Object.entries(STATUS).map(([value, textContent]) => el("option", { value, textContent })));
  const search = el("input", { type: "search", placeholder: "Nomor, keterangan, atau pembuat" });
  const cashAccount = el("select", {}, el("option", { value: "", textContent: "Semua akun" }));
  const order = el("select", {}, ...[["baru", "Tanggal terbaru"], ["lama", "Tanggal terlama"], ["besar", "Nilai terbesar"]]
    .map(([value, textContent]) => el("option", { value, textContent })));
  let shownRows = [];
  const download = el("button", { type: "button", className: "ghost", textContent: "Unduh Excel" });
  const logBox = el("div");
  const pages = pager(() => draw());
  const summary = el("p");
  const body = el("tbody");
  const detail = modal(container, () => (selected = null));
  const filters = el("div", { className: "grid" });
  if (!pendingOnly) filters.append(field("Bulan", month), field("Status", status), field("Akun kas atau bank", cashAccount), field("Urutkan", order));
  filters.append(field("Cari", search));
  container.append(el("div", { className: "card" }, filters, el("div", { className: "actions noprint" }, download), summary,
    el("div", { className: "table-wrap" }, el("table", {}, headRow(["Tanggal", "Nomor", "Keterangan", "Pembuat", "Total", "Status", ""]), body)), pages.node));

  function draw() {
    const q = search.value.toLowerCase();
    const shown = journals
      .filter((j) => !status.value || j.status === status.value)
      .filter((j) => `${j.number} ${j.description} ${j.createdByName}`.toLowerCase().includes(q))
      .filter((j) => !cashAccount.value || j.lines.some((l) => l.coaId === cashAccount.value))
      .sort((a, b) => (order.value === "besar" && b.total - a.total) || (order.value === "lama" ? -1 : 1) * (b.date.localeCompare(a.date) || b.number.localeCompare(a.number)));
    shownRows = shown;
    summary.textContent = `${shown.length} jurnal, total ${money(shown.reduce((s, j) => s + j.total, 0))}`;
    body.replaceChildren(...pages.slice(shown).map((j) => {
      const open = el("button", { type: "button", className: "ghost", textContent: "Lihat" });
      open.addEventListener("click", () => { selected = j.id; drawDetail(); });
      return el("tr", {}, cell(j.date), cell(j.number), cell(j.description, "wrap"), cell(j.createdByName),
        cell(money(j.total), "num"), badgeCell(STATUS[j.status], { pending: "wait", approved: "ok", rejected: "no" }[j.status], ["approved", "rejected"].includes(j.status) ? j.decidedByName : ""), el("td", {}, open));
    }));
    drawDetail();
  }

  function action(label, run, ghost = false) {
    const button = el("button", { type: "button", textContent: label, className: ghost ? "ghost" : "" });
    button.addEventListener("click", () => withBusy(button, run));
    return button;
  }

  function drawDetail() {
    const j = journals.find((x) => x.id === selected);
    if (!j) return detail.close();
    const maker = ["superadmin", "accounting"].includes(profile.role);
    const checker = ["superadmin", "manager"].includes(profile.role);
    const buttons = [];

    if (j.status === "pending" && checker) {
      buttons.push(action("Setujui", async () => {
        if (!(await askConfirm(`Setujui ${j.number}?`))) return;
        await api("journal.decide", { id: j.id, approve: true });
        toast(`${j.number} disetujui.`);
      }));
      buttons.push(action("Tolak", async () => {
        const note = await askText("Alasan penolakan", { maxLength: 120 }, "Tolak jurnal");
        if (!note) return;
        await api("journal.decide", { id: j.id, approve: false, note });
        toast(`${j.number} ditolak.`);
      }, true));
    }
    if (["pending", "rejected"].includes(j.status) && maker) {
      if (!j.reversalOf && !j.source) buttons.push(action("Revisi", async () => { draft = j; location.hash = "jurnal-input"; }, true));
      buttons.push(action("Batalkan", async () => {
        if (!(await askConfirm(`Batalkan ${j.number}?`))) return;
        await api("journal.cancel", { id: j.id });
        toast(`${j.number} dibatalkan.`);
      }, true));
    }
    if (j.status === "approved" && maker && !j.reversalId && !j.reversalOf) {
      buttons.push(action("Buat jurnal pembalik", async () => {
        if (!(await askConfirm(`Buat jurnal pembalik untuk ${j.number} bertanggal hari ini?`))) return;
        const result = await api("journal.reverse", { id: j.id });
        toast(`${result.number} dibuat dan menunggu persetujuan.`);
      }, true));
    }
    if (j.fileId) {
      buttons.push(action("Unduh lampiran", async () => {
        const f = await api("journal.file", { id: j.id });
        const bytes = Uint8Array.from(atob(f.base64), (c) => c.charCodeAt(0));
        const link = el("a", { href: URL.createObjectURL(new Blob([bytes], { type: f.type })), download: f.name });
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      }, true));
    }
    buttons.push(action("Riwayat", () => showLog(logBox, j.number, j.number), true));
    buttons.push(action("Tutup", async () => { selected = null; detail.close(); }, true));

    const lines = j.lines.map((l) => el("tr", {},
      cell(`${l.coaId} ${accounts.get(l.coaId)?.name ?? ""}`), cell(l.memo, "wrap"),
      cell(money(l.debit), "num"), cell(money(l.credit), "num")));
    const info = [`${j.date}`, `Dibuat ${j.createdByName}`, STATUS[j.status],
      j.decidedByName && `Diputuskan ${j.decidedByName}`, j.overrideByName && `Disetujui massal melalui ${j.overrideByName}`, j.ref && `Ref ${j.ref}`,
      j.note && `Alasan: ${j.note}`, j.reversedBy && `Sudah dibalik oleh ${j.reversedBy}`].filter(Boolean).join(" | ");

    detail.open(

      el("h3", { textContent: `${j.number}: ${j.description}` }), el("p", { textContent: info }),
      el("div", { className: "table-wrap" }, el("table", {}, headRow(["Akun", "Catatan", "Debit", "Kredit"]), el("tbody", {}, ...lines))),
      el("div", { className: "actions modal-actions" }, ...buttons));
  }

  function load() {
    stopJournals();
    journals = []; selected = null;
    pages.reset();
    draw();
    const filter = pendingOnly ? where("status", "==", "pending") : where("period", "==", month.value);
    stopJournals = onSnapshot(query(collection(db, "journals"), filter), (snapshot) => {
      journals = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
      draw();
    }, (error) => toast(error.message, true));
  }

  download.addEventListener("click", () => withBusy(download, async () => {
    if (!shownRows.length) throw new Error("Tidak ada jurnal untuk diunduh.");
    const c = (v) => Math.round((v || 0) * 100);
    const rows = shownRows.flatMap((j) => j.lines.map((l) => ({ style: "", cells: [j.date, j.number, j.description,
      `${l.coaId} ${accounts.get(l.coaId)?.name ?? ""}`, l.memo || "", STATUS[j.status], j.createdByName || "",
      j.status === "approved" ? j.decidedByName || "" : "", c(l.debit), c(l.credit)] })));
    const total = (i) => rows.reduce((s, r) => s + r.cells[i], 0);
    rows.push({ style: "total", cells: ["TOTAL", "", "", "", "", "", "", "", total(8), total(9)] });
    await exportExcel({ file: `Daftar Jurnal ${pendingOnly ? "menunggu" : month.value}`, report: "Daftar Jurnal",
      period: pendingOnly ? "Menunggu persetujuan" : `Periode ${month.value}`, sections: [{ sheet: "Jurnal", title: "Rincian", textColumns: 8,
        head: ["Tanggal", "Nomor", "Keterangan", "Akun", "Catatan", "Status", "Pembuat", "Disetujui oleh", "Debit", "Kredit"], rows }] });
  }));
  for (const node of [cashAccount, order, status]) node.addEventListener("change", () => { pages.reset(); draw(); });
  month.addEventListener("change", load);
  search.addEventListener("input", () => { pages.reset(); draw(); });
  const stopAccounts = onSnapshot(collection(db, "coa"), (snapshot) => {
    accounts = accountMap(snapshot);
    cashAccount.replaceChildren(el("option", { value: "", textContent: "Semua akun" }), ...[...accounts.values()]
      .filter((a) => a.level === 4 && a.id.startsWith("111")).sort((a, b) => a.id.localeCompare(b.id))
      .map((a) => el("option", { value: a.id, textContent: `${a.id} ${a.name}` })));
    draw();
  });
  load();
  return () => { stopJournals(); stopAccounts(); };
}
