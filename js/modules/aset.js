import { inputAngka } from "../angka.js";
import { db, doc, onSnapshot } from "../db.js";
import { api } from "../api.js";
import { showLog } from "./riwayat.js";
import { el, toast, withBusy, askConfirm, switcher, pager } from "../ui.js";
import { balanceAt, depreciation } from "../hitung.js";
import { today, money, field, cell, table, watch, pick } from "./umum.js";

const GROUPS = {
  gedung: ["Gedung/Bangunan", "1210101", "1210104"],
  peralatan: ["Peralatan Kantor", "1210102", "1210105"],
  furnitur: ["Furnitur dan Peralatan", "1210103", "1210106"],
  kendaraan: ["Kendaraan", "1210107", "1210108"]
};

export function renderAssets(container, profile) {
  let data = null, editing = null, draftKey = "";
  const canEdit = ["superadmin", "accounting"].includes(profile.role);
  const month = el("input", { type: "month", value: "2026-08" });
  const list = el("div"), check = el("div");

  const name = el("input", { required: true, maxLength: 120 });
  const group = el("select", {}, ...Object.entries(GROUPS).map(([value, g]) => el("option", { value, textContent: g[0] })));
  const date = el("input", { type: "date", required: true });
  const start = el("input", { type: "month", required: true });
  const life = el("input", { type: "number", min: 1, max: 600, required: true });
  const cost = inputAngka({ required: true });
  const stop = el("input", { type: "month" });
  const rate = el("input", { type: "number", min: 1, max: 100, step: "0.01", placeholder: "Contoh: 25" });
  const draftBox = el("div"), logBox = el("div");
  const save = el("button", { type: "submit", textContent: "Simpan aset" });
  const reset = el("button", { type: "button", className: "ghost", textContent: "Kosongkan" });
  const title = el("h3", { textContent: "Aset baru" });
  const form = el("form", { className: "card noprint" }, title,
    el("p", { textContent: "Formulir ini tidak membuat jurnal perolehan. Catat pembeliannya lewat Input Jurnal." }),
    el("div", { className: "grid" }, field("Nama aset", name), field("Kelompok", group), field("Tanggal perolehan", date),
      field("Mulai susut", start), field("Umur manfaat (bulan)", life), field("atau tarif per tahun (%)", rate), field("Harga perolehan", cost), field("Henti susut (jika dilepas)", stop)),
    save, " ", reset);

  const period = el("input", { type: "month", value: "2026-09" });
  const run = el("button", { type: "button", textContent: "Buat jurnal penyusutan" });
  const runCard = el("div", { className: "card noprint" }, el("h3", { textContent: "Penyusutan bulanan" }),
    el("p", { textContent: "Untuk September 2026 ke atas. Jurnalnya menunggu persetujuan Finance Manager. Saat ini belum perlu dijalankan." }),
    field("Bulan", period), run);

  const pages = pager(() => draw());
  const tabs = [["Daftar aset", [el("div", { className: "card" }, field("Posisi per akhir bulan", month), list, pages.node)]],
    ["Pencocokan buku besar", [el("div", { className: "card" }, check)]]];
  if (canEdit) tabs.push(["Tambah atau ubah aset", [draftBox, form]], ["Penyusutan", [runCard]]);
  const views = switcher(tabs);
  container.append(views.tabs, views.body);

  function clear() {
    editing = null; draftKey = ""; form.reset(); title.textContent = "Aset baru";
  }

  function edit(id) {
    const a = data.assets[id];
    editing = id; title.textContent = `Ubah ${a.name}`;
    Object.entries({ name, group, date, start, life, cost, stop }).forEach(([key, input]) => (input.value = a[key]));
    views.show(2);
  }

  function draw() {
    if (!data) return;
    const total = { cost: 0, accumulated: 0, book: 0 };
    const byGroup = {};
    const rows = Object.entries(data.assets).sort(([a], [b]) => a.localeCompare(b)).map(([id, a]) => {
      const v = depreciation(a, month.value);
      for (const key of Object.keys(total)) total[key] += v[key];
      const g = (byGroup[a.group] ??= { cost: 0, accumulated: 0 });
      g.cost += v.cost; g.accumulated += v.accumulated;
      const button = el("button", { type: "button", className: "ghost", textContent: "Ubah" });
      button.addEventListener("click", () => edit(id));
      const history = el("button", { type: "button", className: "ghost", textContent: "Riwayat" });
      history.addEventListener("click", () => withBusy(history, () => showLog(logBox, id, a.name)));
      return el("tr", {}, cell(a.name, "wrap"), cell(GROUPS[a.group][0]), cell(a.date), cell(`${v.used} dari ${a.life}`),
        cell(money(v.cost), "num"), cell(money(v.accumulated), "num"), cell(money(v.book), "num"), el("td", {}, ...(canEdit ? [button, " "] : []), history));
    });
    rows.push(el("tr", { className: "sum" }, cell("TOTAL"), cell(""), cell(""), cell(""),
      cell(money(total.cost), "num"), cell(money(total.accumulated), "num"), cell(money(total.book), "num"), cell("")));
    list.replaceChildren(table(["Aset", "Kelompok", "Perolehan", "Sudah susut", "Harga", "Akumulasi", "Nilai buku", ""], el("tbody", {}, ...pages.slice(rows.slice(0, -1)), rows.at(-1))));

    const [year, m] = [month.value.slice(0, 4), Number(month.value.slice(5))];
    const opening = pick(data.openings)[year] ?? {}, balances = pick(data.balances);
    const compare = Object.entries(GROUPS).flatMap(([key, [label, asset, accum]]) => {
      const register = byGroup[key] ?? { cost: 0, accumulated: 0 };
      return [[`${label}: harga`, register.cost, balanceAt(opening, balances, year, m, asset)],
        [`${label}: akumulasi`, register.accumulated, -balanceAt(opening, balances, year, m, accum) || 0]];
    }).filter(([, a, b]) => a || b).map(([label, a, b]) => el("tr", {}, cell(label), cell(money(a), "num"), cell(money(b), "num"),
      cell(money(b - a), Math.abs(b - a) > 500 ? "num bad" : "num")));
    check.replaceChildren(el("h3", { textContent: "Pencocokan dengan buku besar" }),
      el("p", { textContent: "Selisih wajar muncul sebelum data Januari sampai Agustus diimpor." }),
      table(["Uraian", "Daftar aset", "Buku besar", "Selisih"], el("tbody", {}, ...compare)));
  }

  month.addEventListener("change", draw);
  reset.addEventListener("click", clear);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    withBusy(save, async () => {
      await api("asset.save", { id: editing, name: name.value, group: group.value, date: date.value, start: start.value,
        life: Number(life.value), cost: Number(cost.value), stop: stop.value, draftKey });
      toast("Aset tersimpan.");
      clear();
    });
  });
  date.addEventListener("change", () => { if (!editing) start.value = date.value.slice(0, 7); });
  run.addEventListener("click", () => withBusy(run, async () => {
    if (!(await askConfirm(`Buat jurnal penyusutan ${period.value}?`))) return;
    const result = await api("asset.depreciate", { period: period.value });
    toast(`${result.number} dibuat dan menunggu persetujuan.`);
  }));
  rate.addEventListener("input", () => { if (Number(rate.value) > 0) life.value = Math.round(1200 / Number(rate.value)); });

  /** Pembelian aset dari jurnal yang disetujui, menunggu dilengkapi. */
  const stopDrafts = canEdit ? onSnapshot(doc(db, "settings", "asset_drafts"), (snapshot) => {
    const items = snapshot.data()?.items ?? [];
    views.tabs.children[2].textContent = "Tambah atau ubah aset" + (items.length ? ` (${items.length} draf)` : "");
    draftBox.replaceChildren(...(items.length ? [el("div", { className: "card noprint" }, el("h3", { textContent: `Draf aset dari jurnal pembelian (${items.length})` }),
      table(["Tanggal", "Nama", "Kelompok", "Harga", "Jurnal", ""], el("tbody", {}, ...items.map((d) => {
        const fill = el("button", { type: "button", textContent: "Lengkapi" });
        fill.addEventListener("click", () => {
          clear();
          draftKey = d.key;
          Object.assign(name, { value: d.name }); group.value = d.group; date.value = d.date; start.value = d.date.slice(0, 7); cost.value = d.cost;
          title.textContent = "Aset baru dari jurnal " + d.journalNo;
        });
        return el("tr", {}, cell(d.date), cell(d.name, "wrap"), cell(GROUPS[d.group][0]), cell(money(Math.round(d.cost * 100)), "num"), cell(d.journalNo), el("td", {}, fill));
      }))))] : []));
  }) : () => {};
  const stopData = watch(["assets", "balances", "openings"], (d) => { data = d; draw(); });
  return () => { stopData(); stopDrafts(); };
}
