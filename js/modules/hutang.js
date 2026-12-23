import { inputAngka } from "../angka.js";
import { api } from "../api.js";
import { el, toast, withBusy, badgeCell, askConfirm, switcher, pager, modal } from "../ui.js";
import { today, money, field, cell, table, watch, level4 } from "./umum.js";

const STATUS = { pending: "Jurnal menunggu", open: "Belum lunas", paid: "Lunas", void: "Batal" };
const rp = (n) => money(Math.round(n * 100));
const age = (due) => Math.floor((Date.parse(today()) - Date.parse(due)) / 86400000);
const BUCKETS = [["Belum jatuh tempo", (d) => d <= 0], ["1 sampai 30 hari", (d) => d > 0 && d <= 30], ["31 sampai 60 hari", (d) => d > 30 && d <= 60], ["Lebih dari 60 hari", (d) => d > 60]];

export function renderBills(container, profile) {
  const finance = ["superadmin", "accounting"].includes(profile.role);
  let data = null, type = "payable", newId = crypto.randomUUID(), selected = null;

  const kind = el("select", {}, el("option", { value: "payable", textContent: "Hutang (kita membayar)" }), el("option", { value: "receivable", textContent: "Piutang (kita menerima)" }));
  const showPaid = el("input", { type: "checkbox" });
  const summary = el("div", { className: "stats" }), list = el("div");
  const payBox = modal(container, () => (selected = null));
  const pages = pager(() => draw());

  const party = el("input", { required: true, maxLength: 120 });
  const description = el("input", { required: true, maxLength: 120 });
  const date = el("input", { type: "date", required: true, value: today(), max: today() });
  const due = el("input", { type: "date", required: true });
  const amount = inputAngka({ required: true });
  const account = el("select", { required: true }), counter = el("select");
  const noJournal = el("input", { type: "checkbox" });
  const save = el("button", { type: "submit", textContent: "Simpan" });
  const form = el("form", { className: "card noprint" }, el("h3", { textContent: "Catat tagihan baru" }),
    el("div", { className: "grid" }, field("Nama pihak", party), field("Keterangan", description), field("Tanggal", date), field("Jatuh tempo", due),
      field("Nilai (Rp)", amount), field("Akun hutang atau piutang", account), field("Akun lawan", counter)),
    el("label", {}, noJournal, " Tanpa jurnal (saldonya sudah ada di buku, misalnya tagihan lama)"), save);

  container.append(el("div", { className: "card" }, field("Jenis", kind), el("label", {}, showPaid, " Tampilkan yang lunas dan batal")),
    summary);
  const views = switcher([["Daftar tagihan", [list, pages.node]], ...(finance ? [["Catat tagihan baru", [form]]] : [])]);
  if (finance) container.append(views.tabs);
  container.append(views.body);

  const option = (a) => el("option", { value: a.id, textContent: `${a.id} ${a.name}` });
  function fillAccounts() {
    const all = level4(data.coa).filter((a) => a.active);
    const want = type === "payable" ? (a) => a.type === "Liability" : (a) => a.id.startsWith("114") || a.id.startsWith("115");
    account.replaceChildren(...all.filter(want).map(option));
    counter.replaceChildren(el("option", { value: "", textContent: "Pilih akun lawan" }), ...all.map(option));
  }

  const state = (b) => (b.status === "open" && b.paid >= b.amount ? "paid" : b.status);
  const rest = (b) => Math.round((b.amount - b.paid) * 100) / 100;

  function openPay(b) {
    selected = b.id;
    const value = inputAngka({ value: Math.round((rest(b) - b.pending) * 100) / 100 });
    const when = el("input", { type: "date", value: today(), max: today() });
    const source = el("select", {}, ...level4(data.coa).filter((a) => a.active && a.id.startsWith("111")).map(option));
    const button = el("button", { type: "button", textContent: "Buat jurnal pembayaran" });
    button.addEventListener("click", () => withBusy(button, async () => {
      const result = await api("bill.pay", { id: b.id, date: when.value, amount: Number(value.value), source: source.value });
      toast(`${result.number} dibuat dan menunggu persetujuan.`);
      payBox.close();
    }));
    payBox.open(el("h3", { textContent: `${b.type === "payable" ? "Bayar" : "Terima"}: ${b.party}` }),
      el("div", { className: "grid" }, field("Nilai (Rp)", value), field("Tanggal", when), field("Akun kas atau bank", source)), button);
  }

  function draw() {
    if (!data) return;
    const all = Object.values(data.bills).filter((b) => b.type === type);
    const open = all.filter((b) => state(b) === "open");
    summary.replaceChildren(...BUCKETS.map(([label, test]) => el("div", { className: "card" }, el("span", { textContent: label }),
      el("b", { textContent: `Rp${rp(open.filter((b) => test(age(b.due))).reduce((s, b) => s + rest(b), 0))}` }))));
    const rows = all.filter((b) => showPaid.checked || ["open", "pending"].includes(state(b))).sort((a, b) => a.due.localeCompare(b.due)).map((b) => {
      const actions = [];
      if (finance && state(b) === "open" && rest(b) > b.pending) {
        const pay = el("button", { type: "button", textContent: type === "payable" ? "Bayar" : "Terima" });
        pay.addEventListener("click", () => openPay(b));
        actions.push(pay);
      }
      if (finance && state(b) === "open" && !b.journalId && !b.paid && !b.pending) {
        const cancel = el("button", { type: "button", className: "ghost", textContent: "Batal" });
        cancel.addEventListener("click", () => withBusy(cancel, async () => { if (await askConfirm("Batalkan tagihan ini?")) await api("bill.cancel", { id: b.id }); }));
        actions.push(" ", cancel);
      }
      const late = state(b) === "open" && age(b.due) > 0;
      return el("tr", {}, cell(b.party, "wrap"), cell(b.description, "wrap"), cell(b.date), cell(b.due, late ? "bad" : ""),
        cell(rp(b.amount), "num"), cell(rp(b.paid), "num"), cell(rp(rest(b)), "num"),
        badgeCell(STATUS[state(b)], late ? "no" : { pending: "wait", open: "info", paid: "ok" }[state(b)], b.pending ? `Bayar menunggu Rp${rp(b.pending)}` : ""), el("td", {}, ...actions));
    });
    list.replaceChildren(el("div", { className: "card" }, rows.length
      ? table(["Pihak", "Keterangan", "Tanggal", "Jatuh tempo", "Nilai", "Terbayar", "Sisa", "Status", ""], el("tbody", {}, ...pages.slice(rows)))
      : el("p", { textContent: "Belum ada tagihan." })));
  }

  kind.addEventListener("change", () => { type = kind.value; fillAccounts(); pages.reset(); draw(); });
  showPaid.addEventListener("change", () => { pages.reset(); draw(); });
  date.addEventListener("change", () => (due.min = date.value));
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    withBusy(save, async () => {
      await api("bill.save", { id: newId, type, party: party.value, description: description.value, date: date.value, due: due.value,
        amount: Number(amount.value), account: account.value, counter: counter.value, noJournal: noJournal.checked });
      toast("Tagihan tersimpan.");
      newId = crypto.randomUUID();
      [party, description, amount, due].forEach((i) => (i.value = ""));
    });
  });
  let filled = false;
  return watch(["bills", "coa"], (d) => { data = d; if (!filled) { filled = true; fillAccounts(); } draw(); });
}
