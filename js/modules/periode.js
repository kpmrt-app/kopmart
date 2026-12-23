import { inputAngka } from "../angka.js";
import { api } from "../api.js";
import { el, toast, withBusy, askConfirm, askText, switcher } from "../ui.js";
import { BULAN, today, field, cell, table, watch, level4 } from "./umum.js";

export function renderPeriod(container, profile) {
  let data = null;
  let dirty = false; // jangan menimpa isian yang belum disimpan
  const year = el("input", { type: "number", min: 2020, max: 2099, value: today().slice(0, 4) });
  const periods = el("div");
  const body = el("tbody");
  const totals = el("p");
  const search = el("input", { type: "search", placeholder: "Cari kode atau nama akun" });
  const save = el("button", { type: "button", textContent: "Simpan saldo awal" });
  const canSave = ["superadmin", "accounting"].includes(profile.role);
  save.hidden = !canSave;
  let group = "Asset";
  const groups = el("div", { className: "tabs" }, ...[["Asset", "Aset"], ["Liability", "Kewajiban"], ["Equity", "Ekuitas"]].map(([type, title], i) => {
    const tab = el("button", { type: "button", textContent: title, className: i ? "ghost" : "" });
    tab.addEventListener("click", () => {
      group = type;
      [...groups.children].forEach((t) => (t.className = t === tab ? "" : "ghost"));
      filter();
    });
    return tab;
  }));
  const views = switcher([
    ["Status periode", [el("div", { className: "card" }, el("h3", { textContent: "Status periode" }), periods)]],
    ["Saldo awal", [el("div", { className: "card" }, el("h3", { textContent: "Saldo awal per 1 Januari" }), groups, search, totals,
      table(["Akun", "Debit", "Kredit"], body, "lines"), save)]]
  ]);
  container.append(el("div", { className: "card" }, field("Tahun", year)), views.tabs, views.body);

  const lines = () => [...body.children].map((tr) => {
    const [d, k] = tr.querySelectorAll("input");
    return { coaId: tr.dataset.id, debit: Number(d.value), credit: Number(k.value) };
  });

  function count() {
    const sum = (key) => lines().reduce((t, l) => t + Math.round(l[key] * 100), 0) / 100;
    const d = sum("debit"), k = sum("credit"), diff = Math.round((d - k) * 100) / 100;
    const show = (n) => n.toLocaleString("id-ID", { maximumFractionDigits: 2 });
    totals.textContent = `Total debit ${show(d)} | Total kredit ${show(k)} | Selisih (debit dikurangi kredit) ${show(diff)}`;
    totals.className = diff ? "bad" : "";
  }

  function drawPeriods() {
    const rows = BULAN.map((name, i) => {
      const id = `${year.value}-${String(i + 1).padStart(2, "0")}`;
      const info = data.periods[id];
      const locked = info?.locked === true;
      const button = el("button", { type: "button", className: "ghost", textContent: locked ? "Buka" : "Kunci" });
      button.hidden = locked ? profile.role !== "superadmin" : !["superadmin", "manager"].includes(profile.role);
      button.addEventListener("click", () => withBusy(button, async () => {
        const reason = locked ? await askText("Alasan membuka periode", { maxLength: 120 }, "Buka periode") : "";
        if (locked ? !reason : !(await askConfirm(`Kunci periode ${name} ${year.value}?`))) return;
        await api("period.set", { period: id, locked: !locked, reason });
        toast(`Periode ${name} ${locked ? "dibuka" : "dikunci"}.`);
      }));
      return el("tr", {}, cell(`${name} ${year.value}`), cell(locked ? `Terkunci oleh ${info.byName}` : "Terbuka"), el("td", {}, button));
    });
    periods.replaceChildren(table(["Periode", "Status", ""], el("tbody", {}, ...rows)));
  }

  function drawOpening() {
    const opening = data.openings[year.value]?.accounts ?? {};
    body.replaceChildren(...level4(data.coa).filter((a) => ["Asset", "Liability", "Equity"].includes(a.type)).map((a) => {
      const cents = opening[a.id] ?? 0;
      const input = (v) => inputAngka({ value: v > 0 ? v / 100 : "", disabled: !canSave });
      const tr = el("tr", {}, cell(`${a.id} ${a.name}`), el("td", {}, input(cents)), el("td", {}, input(-cents)));
      tr.dataset.id = a.id;
      tr.dataset.type = a.type;
      return tr;
    }));
    dirty = false;
    filter();
    count();
  }

  function filter() {
    const q = search.value.toLowerCase();
    // Saat mencari, semua kelompok ikut dicari.
    for (const tr of body.children) tr.hidden = !tr.firstChild.textContent.toLowerCase().includes(q) || (!q && tr.dataset.type !== group);
  }

  body.addEventListener("input", () => { dirty = true; count(); });
  search.addEventListener("input", filter);
  year.addEventListener("change", () => { if (data) { drawPeriods(); drawOpening(); } });
  save.addEventListener("click", () => withBusy(save, async () => {
    await api("opening.save", { year: year.value, lines: lines().filter((l) => l.debit || l.credit) });
    dirty = false;
    toast("Saldo awal tersimpan.");
  }));
  return watch(["coa", "openings", "periods"], (d) => { data = d; drawPeriods(); if (!dirty) drawOpening(); });
}
