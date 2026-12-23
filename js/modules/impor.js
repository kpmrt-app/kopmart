import { db, collection, onSnapshot, query, where } from "../db.js";
import { api } from "../api.js";
import { el, toast, withBusy, askConfirm } from "../ui.js";
import { readJournals } from "../baca-jurnal.js";

const SHEETJS = "https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js";
const DEPRECIATION = ["1210104", "1210105", "1210106", "1210108", "6220101", "6220102", "6220103", "6220104"];
const PER_REQUEST = 100;
const rp = (cents) => (cents / 100).toLocaleString("id-ID", { maximumFractionDigits: 0 });
const field = (label, input) => el("label", {}, label, input);
const cell = (text, className = "") => el("td", { textContent: text, className });
const table = (titles, rows) => el("div", { className: "table-wrap" }, el("table", {},
  el("thead", {}, el("tr", {}, ...titles.map((t) => el("th", { textContent: t })))), el("tbody", {}, ...rows)));

let library;
const loadLibrary = () => (library ??= new Promise((resolve, reject) => {
  if (window.XLSX) return resolve();
  const node = el("script", { src: SHEETJS, onload: resolve });
  node.onerror = () => { library = null; node.remove(); reject(new Error("Pustaka pembaca Excel gagal dimuat. Periksa koneksi internet.")); };
  document.head.append(node);
}));

export function renderImport(container) {
  let coa = {}, result = null, fileName = "", busy = false;
  const mapping = {};
  const file = el("input", { type: "file", accept: ".xlsx,.xlsm" });
  const from = el("input", { type: "month", value: "2026-09", min: "2026-09" });
  const to = el("input", { type: "month", value: "2026-12", min: "2026-09" });
  const read = el("button", { type: "button", textContent: "Periksa berkas" });
  const preview = el("div");
  const history = el("div", { className: "card" });
  let managers = [], waiting = {}, items = null;
  container.append(el("div", { className: "card" },
    el("p", { textContent: 'Berkas harus memiliki sheet "Laporan Jurnal". Impor hanya menambah jurnal, mulai September 2026, dengan status Menunggu sampai disetujui Finance Manager. Pemeriksaan tidak menyimpan apa pun.' }),
    el("div", { className: "grid" }, field("Berkas Excel", file), field("Dari bulan", from), field("Sampai bulan", to), el("div", {}, read))), preview, history);

  const stop = onSnapshot(collection(db, "coa"), (snapshot) => {
    coa = Object.fromEntries(snapshot.docs.map((d) => [d.id, d.data()]));
  }, (error) => toast(error.message, true));

  const stopManagers = onSnapshot(query(collection(db, "users"), where("role", "==", "manager")), (snapshot) => {
    managers = snapshot.docs.map((d) => ({ ...d.data(), uid: d.id })).filter((u) => u.active);
    drawRows();
  }, (error) => toast(error.message, true));
  // Jumlah yang masih menunggu per kali impor.
  const stopWaiting = onSnapshot(query(collection(db, "journals"), where("status", "==", "pending")), (snapshot) => {
    waiting = {};
    for (const d of snapshot.docs) {
      const batch = d.data().importBatch;
      if (batch) waiting[batch] = (waiting[batch] ?? 0) + 1;
    }
    drawRows();
  }, (error) => toast(error.message, true));

  const accounts = () => Object.entries(coa).filter(([, a]) => a.level === 4 && a.active).sort(([a], [b]) => a.localeCompare(b));
  /** Kode lama pada COA; baris tanpa kode dicocokkan bila namanya persis sama dengan satu akun. */
  const known = (src) => {
    const name = src.startsWith("tanpa kode: ") ? src.slice(12).toLowerCase() : "";
    const hits = accounts().filter(([, a]) => (name ? a.name.toLowerCase() === name : a.oldCode === src));
    return hits.length === 1 ? hits[0][0] : "";
  };
  const resolveCode = (src) => mapping[src] || known(src);

  [file, from, to].forEach((input) => input.addEventListener("change", () => { result = null; preview.replaceChildren(); }));
  read.addEventListener("click", () => withBusy(read, async () => {
    const source = file.files[0];
    if (!source) throw new Error("Pilih berkas Excel lebih dahulu.");
    if (from.value < "2026-09" || to.value < from.value) throw new Error("Rentang bulan tidak sah.");
    preview.replaceChildren(el("div", { className: "card", textContent: "Membaca berkas..." }));
    await loadLibrary();
    const book = window.XLSX.read(await source.arrayBuffer(), { sheets: "Laporan Jurnal" });
    const sheet = book.Sheets["Laporan Jurnal"];
    if (!sheet) { preview.replaceChildren(); throw new Error('Sheet "Laporan Jurnal" tidak ditemukan.'); }
    const rows = window.XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: "", blankrows: true, range: 0 });
    result = readJournals(rows, from.value, to.value);
    fileName = source.name;
    await draw();
  }));

  /** Jumlah jurnal yang sudah ada per bulan, untuk mencegah pencatatan ganda. */
  const existing = (period) => new Promise((resolve) => {
    let off;
    off = onSnapshot(query(collection(db, "journals"), where("period", "==", period)), (snapshot) => {
      const list = snapshot.docs.map((d) => d.data()).filter((j) => j.status === "approved" || j.status === "pending");
      setTimeout(() => off?.());
      resolve({ manual: list.filter((j) => j.source !== "import").length, imported: list.filter((j) => j.source === "import").length });
    }, () => resolve({ manual: 0, imported: 0 }));
  });

  const list = (title, items, tone) => (items.length
    ? el("div", { className: "card" }, el("h3", { textContent: `${title} (${items.length})` }),
      ...items.slice(0, 50).map((t) => el("p", { textContent: t, className: tone })),
      items.length > 50 ? el("p", { textContent: `dan ${items.length - 50} lainnya.` }) : "")
    : "");

  async function draw() {
    // Jurnal yang seluruh barisnya akun penyusutan dilewati karena penyusutan dihitung sistem.
    const isDepreciation = (j) => j.lines.every((l) => DEPRECIATION.includes(resolveCode(l.src)));
    const unknown = new Map();
    for (const j of result.journals) for (const l of j.lines) {
      if (!known(l.src)) unknown.set(l.src, l.account);
    }
    const skipped = result.journals.filter(isDepreciation);
    const ready = result.journals.filter((j) => !isDepreciation(j));
    const unmapped = [...unknown.keys()].filter((src) => !mapping[src]);
    const months = {};
    for (const j of ready) {
      const m = (months[j.date.slice(0, 7)] ??= { count: 0, total: 0 });
      m.count++;
      m.total += j.lines.reduce((s, l) => s + l.debit, 0);
    }
    const before = await Promise.all(Object.keys(months).map(existing));
    const warnings = [...result.warnings];
    Object.keys(months).forEach((period, i) => {
      const { manual, imported } = before[i];
      if (manual) warnings.push(`${period}: sudah ada ${manual} jurnal yang diinput di aplikasi. Pastikan transaksinya tidak tercatat lagi di Excel.`);
      if (imported) warnings.push(`${period}: sudah ada ${imported} jurnal hasil impor. Baris yang sama persis akan dilewati, tetapi baris yang sudah diubah akan masuk sebagai jurnal baru.`);
    });
    if (result.rounding) warnings.push(`Selisih pembulatan yang disesuaikan: Rp${(result.rounding / 100).toLocaleString("id-ID")}.`);
    if (skipped.length) warnings.push(`${skipped.length} jurnal penyusutan dilewati. Buat penyusutannya dari menu Aset Tetap.`);

    const mapRows = [...unknown].map(([src, name]) => {
      const select = el("select", {}, el("option", { value: "", textContent: "Pilih akun" }),
        ...accounts().map(([id, a]) => el("option", { value: id, textContent: `${id} ${a.name}` })));
      select.value = mapping[src] ?? "";
      select.addEventListener("change", () => { mapping[src] = select.value; draw(); });
      return el("tr", {}, cell(src), cell(name, "wrap"), el("td", {}, select));
    });

    const total = ready.length;
    const run = el("button", { type: "button", textContent: `Impor ${total} jurnal`, disabled: !total || unmapped.length > 0 || result.errors.length > 0 });
    const progress = el("p", { role: "status" });
    run.addEventListener("click", () => withBusy(run, async () => {
      if (!(await askConfirm(`${total} jurnal dari ${fileName} akan masuk dengan status Menunggu dan belum memengaruhi laporan sampai disetujui. Lanjutkan?`, "Impor Excel"))) return;
      const payload = ready.map((j) => ({ date: j.date, ref: j.ref, description: j.description, n: j.n,
        lines: j.lines.map((l) => ({ src: l.src, coaId: resolveCode(l.src), memo: l.memo, debit: l.debit / 100, credit: l.credit / 100 })) }));
      const batch = `impor-${Date.now()}`;
      let made = 0, skip = 0;
      busy = true;
      read.disabled = true;
      try {
        for (let i = 0; i < payload.length; i += PER_REQUEST) {
          const r = await api("impor.jurnal", { batch, file: fileName, journals: payload.slice(i, i + PER_REQUEST) });
          made += r.dibuat;
          skip += r.dilewati;
          progress.textContent = `Diproses ${Math.min(i + PER_REQUEST, payload.length)} dari ${payload.length}. Jangan tutup halaman.`;
        }
        progress.textContent = `Selesai. ${made} jurnal ditambahkan, ${skip} dilewati karena sudah ada.`;
        toast("Impor selesai. Jurnal menunggu persetujuan.");
      } catch (error) {
        progress.textContent = `Terhenti setelah ${made} jurnal. ${error.message} Klik impor lagi; jurnal yang sudah masuk akan dilewati.`;
        throw error;
      } finally {
        busy = false;
        read.disabled = false;
        await drawHistory();
      }
    }));

    preview.replaceChildren(
      list("Harus diperbaiki di Excel", result.errors, "bad"),
      mapRows.length ? el("div", { className: "card" }, el("h3", { textContent: "Kode akun yang belum dikenal" }), table(["Kode di Excel", "Nama di Excel", "Akun di aplikasi"], mapRows)) : "",
      list("Perlu diperhatikan", warnings, ""),
      el("div", { className: "card" }, el("h3", { textContent: "Pratinjau" }),
        table(["Bulan", "Jumlah jurnal", "Total debit (Rp)"], Object.entries(months).map(([period, m]) => el("tr", {}, cell(period), cell(String(m.count), "num"), cell(rp(m.total), "num")))),
        total ? "" : el("p", { textContent: "Tidak ada jurnal pada rentang bulan tersebut." }), el("div", { className: "actions" }, run), progress));
  }

  async function drawHistory() {
    items = (await api("impor.daftar")).sort((a, b) => String(b.at).localeCompare(String(a.at)));
    drawRows();
  }

  /** Menjalankan aksi per 100 jurnal sampai habis. */
  async function inParts(action, payload, onPart) {
    let start = 0, left = 1;
    while (left) {
      const r = await api(action, { ...payload, mulai: start });
      onPart(r);
      start = r.berikutnya;
      left = r.sisa;
    }
  }

  let chosen = "";
  function drawRows() {
    if (!items) return;
    const manager = el("select", {}, el("option", { value: "", textContent: "Pilih Finance Manager" }),
      ...managers.map((u) => el("option", { value: u.uid, textContent: u.name })));
    manager.value = chosen;
    manager.addEventListener("change", () => (chosen = manager.value));

    const rows = items.map((item) => {
      const pending = waiting[item.batch] ?? 0;
      const approve = el("button", { type: "button", textContent: `Setujui massal (${pending})`, hidden: !pending });
      approve.addEventListener("click", () => withBusy(approve, async () => {
        if (busy) throw new Error("Tunggu proses impor selesai.");
        const chosenManager = managers.find((u) => u.uid === chosen);
        if (!chosenManager) throw new Error("Pilih Finance Manager lebih dahulu.");
        if (!(await askConfirm(`${pending} jurnal dari ${item.file} akan berstatus "Disetujui oleh ${chosenManager.name}". Nama Anda tercatat sebagai pelaksana. Lanjutkan?`, "Setujui massal"))) return;
        let done = 0;
        busy = true;
        try {
          await inParts("impor.setujui", { batch: item.batch, manager: chosenManager.uid }, (r) => (done += r.disetujui));
        } finally {
          busy = false;
        }
        toast(`${done} jurnal disetujui atas nama ${chosenManager.name}.`);
        await drawHistory();
      }));
      const cancel = el("button", { type: "button", className: "ghost", textContent: "Batalkan impor", hidden: item.status !== "aktif" });
      cancel.addEventListener("click", () => withBusy(cancel, async () => {
        if (busy) throw new Error("Tunggu proses impor selesai.");
        if (!(await askConfirm(`Batalkan ${item.jumlah} jurnal dari ${item.file}? Saldo dari jurnal yang sudah disetujui akan dikurangi kembali.`, "Batalkan impor"))) return;
        let done = 0, skip = 0;
        await inParts("impor.batal", { batch: item.batch }, (r) => { done += r.dibatalkan; skip += r.dilewati; });
        toast(`${done} jurnal dibatalkan${skip ? `, ${skip} dilewati karena sudah dibalik` : ""}.`);
        await drawHistory();
      }));
      return el("tr", {}, cell(new Date(item.at).toLocaleString("id-ID")), cell(item.file, "wrap"), cell(item.byName), cell(String(item.jumlah), "num"),
        cell(String(pending), "num"), cell(item.status), el("td", {}, approve, " ", cancel));
    });
    const anyPending = items.some((item) => waiting[item.batch]);
    history.replaceChildren(el("h3", { textContent: "Riwayat impor" }),
      anyPending ? field("Setujui massal atas nama", manager) : "",
      items.length ? table(["Waktu", "Berkas", "Oleh", "Jurnal", "Menunggu", "Status", ""], rows) : el("p", { textContent: "Belum ada impor." }));
  }
  drawHistory().catch((error) => history.replaceChildren(el("p", { textContent: `Riwayat impor belum dapat dimuat. ${error.message}` })));
  return () => { stop(); stopManagers(); stopWaiting(); };
}
