import { api } from "../api.js";
import { el } from "../ui.js";

const AKSI = { create: "Dibuat", update: "Diubah", verify: "Diverifikasi", reject: "Dikembalikan", cancel: "Dibatalkan",
  approve: "Disetujui", reverse: "Dibalik", depreciate: "Disusutkan" };

/** Menampilkan riwayat perubahan satu data dalam dialog, langsung sejak tombol ditekan. */
export async function showLog(box, target, title) {
  const content = el("div", {}, el("p", { textContent: "Memuat riwayat..." }));
  const close = el("button", { type: "button", className: "ghost", textContent: "Tutup" });
  const dialog = el("dialog", { className: "password-dialog history-dialog" },
    el("h2", { textContent: `Riwayat ${title}` }), content, el("div", { className: "dialog-actions" }, close));
  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  try {
    const rows = await api("log.list", { target });
    const items = rows.map((r) => el("li", { textContent:
      `${new Date(r.at).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })}: ${AKSI[r.action.split(".")[1]] ?? r.action} oleh ${r.by}${r.detail ? ` (${r.detail})` : ""}` }));
    content.replaceChildren(items.length ? el("ul", {}, ...items)
      : el("p", { textContent: "Belum ada riwayat. Data hasil impor tidak membawa riwayat; perubahan berikutnya akan tercatat di sini." }));
  } catch (error) {
    content.replaceChildren(el("p", { className: "dialog-error", textContent: `Riwayat gagal dimuat: ${error.message}` }));
  }
}
