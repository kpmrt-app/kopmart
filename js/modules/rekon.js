import { inputAngka } from "../angka.js";
import { db, collection, onSnapshot, query, where } from "../db.js";
import { api } from "../api.js";
import { el, toast, withBusy, switcher, pager } from "../ui.js";
import { balanceAt, parseMutation, matchMutation } from "../hitung.js";
import { today, money, field, cell, table, watch, pick, level4 } from "./umum.js";

const MULAI = "2026-09";

export function renderRecon(container, profile) {
  const canSave = ["superadmin", "accounting"].includes(profile.role);
  let data = null, journals = [], cleared = new Set(), stopJournals = () => {};
  const account = el("select");
  const month = el("input", { type: "month", min: MULAI, value: today().slice(0, 7) < MULAI ? MULAI : today().slice(0, 7) });
  const statement = inputAngka({ negative: true });
  const paste = el("textarea", { rows: 4, placeholder: "tanggal;masuk;keluar\n23/12/2026;467.000;\n23/12/2026;;719.100" });
  const match = el("button", { type: "button", className: "ghost", textContent: "Cocokkan otomatis" });
  const save = el("button", { type: "button", textContent: "Simpan rekonsiliasi" });
  const report = el("p"), list = el("div"), totals = el("div");
  save.hidden = !canSave;
  const pages = pager(() => draw());
  const views = switcher([
    ["Cocokkan baris", [el("div", { className: "card" }, list, pages.node)]],
    ["Tempel mutasi bank", [el("div", { className: "card noprint" }, field("Tempel mutasi bank", paste), match, report)]]
  ]);
  container.append(el("div", { className: "card" }, el("div", { className: "grid" }, field("Akun kas atau bank", account), field("Bulan", month), field("Saldo akhir rekening koran (Rp)", statement))),
    el("div", { className: "card" }, totals, save), views.tabs, views.body);

  const saved = () => Object.values(data.recons).filter((r) => r.account === account.value);

  /** Baris buku yang belum dicocokkan pada bulan-bulan sebelumnya ikut tampil. */
  function entries() {
    const before = new Set(saved().filter((r) => r.period < month.value).flatMap((r) => r.cleared));
    return journals.filter((j) => j.status === "approved")
      .flatMap((j) => j.lines.map((l, i) => ({ key: `${j.id}:${i}`, account: l.coaId, date: j.date, number: j.number,
        text: l.memo || j.description, amount: Math.round(l.debit * 100) - Math.round(l.credit * 100) })))
      .filter((e) => e.account === account.value && !before.has(e.key))
      .sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number));
  }

  function summarize() {
    const year = month.value.slice(0, 4), m = Number(month.value.slice(5));
    const book = balanceAt(pick(data.openings)[year] ?? {}, pick(data.balances), year, m, account.value);
    const open = entries().filter((e) => !cleared.has(e.key));
    const sum = (rows) => rows.reduce((s, e) => s + e.amount, 0);
    const inTransit = sum(open.filter((e) => e.amount > 0)), outstanding = sum(open.filter((e) => e.amount < 0));
    const expected = book - inTransit - outstanding;
    const diff = Math.round(Number(statement.value || 0) * 100) - expected;
    const row = (label, value, className = "num") => el("tr", {}, cell(label), cell(money(value || 0), className));
    totals.replaceChildren(table(["Uraian", "Rp"], el("tbody", {}, row("Saldo buku akhir bulan", book),
      row("Dikurangi: penerimaan yang belum masuk bank", -inTransit), row("Ditambah: pengeluaran yang belum keluar dari bank", -outstanding),
      row("Saldo bank seharusnya", expected), row("Selisih dengan rekening koran", diff, Math.abs(diff) > 99 ? "num bad" : "num"))));
  }

  function draw() {
    if (!data || !account.value) return;
    const rows = entries().map((e) => {
      const box = el("input", { type: "checkbox", checked: cleared.has(e.key), disabled: !canSave });
      box.addEventListener("change", () => { box.checked ? cleared.add(e.key) : cleared.delete(e.key); summarize(); });
      return el("tr", {}, el("td", {}, box), cell(e.date), cell(e.number), cell(e.text, "wrap"),
        cell(e.amount > 0 ? money(e.amount) : "", "num"), cell(e.amount < 0 ? money(-e.amount) : "", "num"));
    });
    list.replaceChildren(el("h3", { textContent: "Centang baris yang sudah ada di rekening koran" }),
      table(["Cocok", "Tanggal", "Jurnal", "Uraian", "Masuk", "Keluar"], el("tbody", {}, ...pages.slice(rows))));
    summarize();
  }

  function load() {
    if (!data) return;
    const current = data.recons[`${account.value}_${month.value}`];
    cleared = new Set(current?.cleared ?? []);
    statement.value = current?.statementBalance ?? "";
    report.textContent = "";
    pages.reset();
    draw();
  }

  function watchJournals() {
    stopJournals();
    stopJournals = onSnapshot(query(collection(db, "journals"), where("period", ">=", MULAI), where("period", "<=", month.value)),
      (s) => { journals = s.docs.map((d) => ({ ...d.data(), id: d.id })); draw(); }, (error) => toast(error.message, true));
  }

  account.addEventListener("change", load);
  month.addEventListener("change", () => { if (month.value < MULAI) month.value = MULAI; watchJournals(); load(); });
  statement.addEventListener("input", () => data && summarize());
  match.addEventListener("click", () => {
    const { rows, bad } = parseMutation(paste.value);
    const result = matchMutation(entries().filter((e) => !cleared.has(e.key)), rows);
    result.matched.forEach((key) => cleared.add(key));
    draw();
    const missing = result.unmatched.map((s) => `${s.date} ${money(s.amount)}`).join(", ");
    report.textContent = `${result.matched.size} baris cocok.` + (missing ? ` Ada di bank tetapi tidak di buku: ${missing}.` : "") + (bad.length ? ` Tidak terbaca: ${bad.length} baris.` : "");
  });
  save.addEventListener("click", () => withBusy(save, async () => {
    if (statement.value === "") throw new Error("Saldo akhir rekening koran wajib diisi.");
    await api("recon.save", { account: account.value, period: month.value, statementBalance: Number(statement.value), cleared: [...cleared] });
    toast("Rekonsiliasi tersimpan.");
  }));

  watchJournals();
  let filled = false;
  const stop = watch(["coa", "recons", "balances", "openings"], (d) => {
    data = d;
    if (!filled) {
      filled = true;
      account.replaceChildren(...level4(d.coa).filter((a) => a.active && a.id.startsWith("111")).map((a) => el("option", { value: a.id, textContent: `${a.id} ${a.name}` })));
      account.value = "1110109";
      load();
    }
  });
  return () => { stop(); stopJournals(); };
}
