import { changePassword } from "./auth.js";
import { el, toast } from "./ui.js";

const MESSAGES = {
  "auth/invalid-credential": "Kata sandi lama salah.",
  "auth/wrong-password": "Kata sandi lama salah.",
  "auth/too-many-requests": "Terlalu banyak percobaan. Coba lagi beberapa menit lagi.",
  "auth/network-request-failed": "Koneksi bermasalah. Coba lagi.",
  "auth/weak-password": "Kata sandi baru terlalu lemah."
};

export function openPasswordDialog() {
  const input = (name, autocomplete, extra = {}) => el("input", { name, type: "password", autocomplete, required: true, ...extra });
  const oldInput = input("old", "current-password");
  const newInput = input("new", "new-password", { minLength: 8 });
  const againInput = input("again", "new-password", { minLength: 8 });
  const show = el("input", { type: "checkbox" });
  show.addEventListener("change", () => [oldInput, newInput, againInput].forEach((i) => (i.type = show.checked ? "text" : "password")));
  const cancel = el("button", { type: "button", className: "ghost", textContent: "Batal" });
  const save = el("button", { type: "submit", textContent: "Simpan" });
  // Pesan galat ditaruh di dalam dialog karena toast tertutup oleh dialog modal.
  const note = el("p", { className: "dialog-error", role: "alert" });
  const form = el("form", {},
    el("h2", { textContent: "Ganti kata sandi" }),
    el("label", {}, "Kata sandi saat ini", oldInput),
    el("label", {}, "Kata sandi baru (minimal 8 karakter)", newInput),
    el("label", {}, "Ulangi kata sandi baru", againInput),
    el("label", { className: "show-password" }, show, " Tampilkan kata sandi"),
    note,
    el("div", { className: "dialog-actions" }, cancel, save));
  const dialog = el("dialog", { className: "password-dialog" }, form);

  cancel.addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => dialog.remove());
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    note.textContent = "";
    if (newInput.value !== againInput.value) return (note.textContent = "Pengulangan kata sandi baru tidak sama.");
    if (newInput.value === oldInput.value) return (note.textContent = "Kata sandi baru harus berbeda dari yang lama.");
    save.disabled = true;
    try {
      await changePassword(oldInput.value, newInput.value);
      dialog.close();
      toast("Kata sandi berhasil diganti.");
    } catch (error) {
      note.textContent = MESSAGES[error.code] ?? "Kata sandi gagal diganti.";
    } finally { save.disabled = false; }
  });
  document.body.append(dialog);
  dialog.showModal();
}
