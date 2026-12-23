import { db, collection, onSnapshot } from "../db.js";
import { api } from "../api.js";
import { el, toast, withBusy, askText } from "../ui.js";
import { ROLES } from "../menu.js";

const roleSelect = (value) => {
  const select = el("select", { name: "role" },
    ...Object.entries(ROLES).map(([v, t]) => el("option", { value: v, textContent: t })));
  select.value = value;
  return select;
};
const field = (label, input) => el("label", {}, label, input);

export function renderUsers(container, profile) {
  const form = el("form", { className: "card grid" },
    field("Username", el("input", { name: "username", required: true, pattern: "[a-z0-9._\\-]{3,30}" })),
    field("Nama lengkap", el("input", { name: "fullname", required: true })),
    field("Kata sandi awal", el("input", { name: "password", type: "password", required: true, minLength: 8 })),
    field("Peran", roleSelect("accounting")),
    el("label", {}, el("button", { type: "submit", textContent: "Tambah pengguna" })));

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    withBusy(event.submitter, async () => {
      await api("user.create", data);
      form.reset();
      toast("Pengguna berhasil ditambahkan.");
    });
  });

  form.elements.username.dataset.hint = "3 sampai 30 karakter: huruf kecil, angka, titik, garis.";
  const body = el("tbody");
  const head = el("tr", {}, ...["Username", "Nama", "Peran", "Status", "Aksi"].map((t) => el("th", { textContent: t })));
  container.append(form, el("div", { className: "card" }, el("div", { className: "table-wrap" }, el("table", {}, el("thead", {}, head), body))));

  const update = (button, data) => withBusy(button, async () => {
    await api("user.update", data);
    toast("Perubahan tersimpan.");
  });

  return onSnapshot(collection(db, "users"), (snapshot) => {
    body.replaceChildren(...snapshot.docs.map((d) => {
      const user = d.data();
      const self = d.id === profile.uid;
      const role = roleSelect(user.role);
      role.disabled = self;
      role.addEventListener("change", () => update(role, { uid: d.id, role: role.value }));
      const toggle = el("button", { type: "button", className: "ghost", disabled: self, textContent: user.active ? "Nonaktifkan" : "Aktifkan" });
      toggle.addEventListener("click", () => update(toggle, { uid: d.id, active: !user.active }));
      const reset = el("button", { type: "button", className: "ghost", textContent: "Ganti sandi" });
      reset.addEventListener("click", async () => {
        const password = await askText(`Kata sandi baru untuk ${user.username} (minimal 8 karakter)`, { type: "password", minLength: 8 }, "Ganti sandi pengguna");
        if (password) update(reset, { uid: d.id, password });
      });
      return el("tr", {},
        el("td", { textContent: user.username }),
        el("td", { textContent: user.name }),
        el("td", {}, role),
        el("td", { textContent: user.active ? "Aktif" : "Nonaktif" }),
        el("td", {}, toggle, " ", reset));
    }));
  }, (error) => toast(error.message, true));
}
