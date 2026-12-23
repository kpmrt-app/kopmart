import { db, collection, onSnapshot } from "../db.js";
import { api } from "../api.js";
import { el, toast, withBusy } from "../ui.js";

const field = (label, input) => el("label", {}, label, input);
const input = (name, required = false) => el("input", { name, required });
const select = (name, options) => el("select", { name },
  ...options.map(([value, text]) => el("option", { value, textContent: text })));
const statusSelect = () => select("active", [["true", "Aktif"], ["false", "Nonaktif"]]);

export function renderMaster(container) {
  const data = { coa: [], banks: [], tenants: [] };
  const tabs = el("div", { className: "tabs" });
  const view = el("div");
  let current = "coa";
  let refresh = () => {};

  const assetAccounts = () => data.coa
    .filter((a) => a.level === 4 && a.type === "Asset" && a.active)
    .map((a) => [a.id, `${a.id} ${a.name}`]);

  const config = {
    coa: {
      title: "COA", action: "coa.save", key: "id",
      head: ["Kode", "Nama akun", "Level", "Tipe", "Normal", "Kode lama", "Status"],
      row: (a) => [a.id, a.name, a.level, a.type, a.normal, a.oldCode || "", a.active ? "Aktif" : "Nonaktif"],
      fields: () => [
        ["Kode akun (7 digit)", input("id", true)],
        ["Nama akun", input("name", true)],
        ["Akun induk", select("parentId", [["", "Pilih induk"], ...data.coa.filter((a) => a.level < 4).map((a) => [a.id, `${a.id} ${a.name}`])])],
        ["Tipe", select("type", ["Asset", "Liability", "Equity", "Revenue", "Expense"].map((v) => [v, v]))],
        ["Saldo normal", select("normal", [["Debit", "Debit"], ["Kredit", "Kredit"]])],
        ["Status", statusSelect()]
      ],
      locked: ["id", "parentId"]
    },
    banks: {
      title: "Bank", action: "bank.save", key: "code",
      head: ["Kode", "Bank", "No. rekening", "Atas nama", "Akun COA", "Status"],
      row: (b) => [b.code, b.name, b.accountNo, b.holder, b.coaId, b.active ? "Aktif" : "Nonaktif"],
      fields: () => [
        ["Kode bank", input("code", true)],
        ["Nama bank", input("name", true)],
        ["No. rekening", input("accountNo")],
        ["Atas nama", input("holder")],
        ["Akun COA", select("coaId", [["", "Pilih akun"], ...assetAccounts()])],
        ["Status", statusSelect()]
      ],
      locked: ["code"]
    },
    tenants: {
      title: "Tenant", action: "tenant.save", key: "name",
      head: ["Nama", "Lokasi", "Rekening", "Kategori", "Status"],
      row: (t) => [t.name, t.location, t.accountNo, t.category, t.active ? "Aktif" : "Nonaktif"],
      fields: () => [
        ["Nama tenant", input("name", true)],
        ["Lokasi", select("location", ["Masjid", "Hangar 2", "Hangar 4", "Engine Shop", "Warmindo"].map((v) => [v, v]))],
        ["Rekening", input("accountNo")],
        ["Kategori", select("category", [["Kantin", "Kantin"], ["Pesanan", "Pesanan / Special Project"]])],
        ["Status", statusSelect()]
      ],
      locked: ["name"]
    }
  };

  function open(name) {
    current = name;
    const page = config[name];
    let editing = null;
    for (const button of tabs.children) button.className = button.dataset.tab === name ? "" : "ghost";

    const form = el("form", { className: "card grid" });
    const submit = el("button", { type: "submit" });
    const cancel = el("button", { type: "button", className: "ghost", textContent: "Batal" });
    const search = el("input", { type: "search", placeholder: "Cari..." });
    const body = el("tbody");

    function buildForm(record) {
      editing = record;
      form.replaceChildren(...page.fields().map(([label, node]) => field(label, node)), el("div", {}, submit, " ", cancel));
      submit.textContent = record ? "Simpan perubahan" : `Tambah ${page.title}`;
      cancel.hidden = !record;
      if (!record) return;
      for (const node of form.elements) {
        if (!node.name) continue;
        if (record[node.name] !== undefined) node.value = String(record[node.name]);
        node.disabled = page.locked.includes(node.name);
      }
    }

    function draw() {
      const query = search.value.toLowerCase();
      const rows = [...data[name]]
        .sort((a, b) => String(a[page.key]).localeCompare(String(b[page.key])))
        .filter((r) => page.row(r).join(" ").toLowerCase().includes(query));
      body.replaceChildren(...rows.map((record) => {
        const cells = page.row(record).map((value) => el("td", { textContent: value }));
        if (name === "coa") cells[1].className = "l" + record.level;
        const edit = el("button", { type: "button", className: "ghost", textContent: "Ubah" });
        edit.addEventListener("click", () => { buildForm(record); form.scrollIntoView(); });
        return el("tr", {}, ...cells, el("td", {}, edit));
      }));
    }

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const payload = {};
      // elements dipakai agar kolom yang terkunci tetap terkirim
      for (const node of form.elements) if (node.name) payload[node.name] = node.value;
      payload.active = payload.active === "true";
      payload.isNew = !editing;
      if (editing && name === "tenants") payload.id = editing.docId;
      withBusy(submit, async () => {
        await api(page.action, payload);
        buildForm(null);
        toast("Data tersimpan.");
      });
    });
    cancel.addEventListener("click", () => buildForm(null));
    search.addEventListener("input", draw);

    // Pilihan akun baru diperbarui saat data tiba, tanpa menimpa isian pengguna.
    let filled = false;
    refresh = () => {
      const typing = [...form.elements].some((n) => n.tagName === "INPUT" && n.value);
      if (!typing && !editing && (!filled || data.coa.length)) { buildForm(null); filled = true; }
      draw();
    };

    const head = el("tr", {}, ...[...page.head, "Aksi"].map((t) => el("th", { textContent: t })));
    view.replaceChildren(form, el("div", { className: "card" }, field("Cari", search), el("div", { className: "table-wrap" }, el("table", {}, el("thead", {}, head), body))));
    buildForm(null);
    draw();
  }

  for (const [name, page] of Object.entries(config)) {
    const button = el("button", { type: "button", textContent: page.title });
    button.dataset.tab = name;
    button.addEventListener("click", () => open(name));
    tabs.append(button);
  }
  container.append(tabs, view);
  open(current);

  const stops = Object.keys(data).map((name) => onSnapshot(collection(db, name), (snapshot) => {
    data[name] = snapshot.docs.map((d) => ({ docId: d.id, ...d.data() }));
    if (name === current || name === "coa") refresh();
  }, (error) => toast(error.message, true)));
  return () => stops.forEach((stop) => stop());
}
