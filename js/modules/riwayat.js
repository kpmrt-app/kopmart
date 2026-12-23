import { api } from "../api.js";
import { el } from "../ui.js";

const AKSI = { create: "Dibuat", update: "Diubah", verify: "Diverifikasi", reject: "Dikembalikan", cancel: "Dibatalkan",
  approve: "Disetujui", reverse: "Dibalik", depreciate: "Disusutkan" };

/** Menampilkan riwayat perubahan satu data di dalam box. */
export async function showLog(box, target, title) {
  const rows = await api("log.list", { target });
  const items = rows.map((r) => el("li", { textContent:
    `${new Date(r.at).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })}: ${AKSI[r.action.split(".")[1]] ?? r.action} oleh ${r.by}${r.detail ? ` (${r.detail})` : ""}` }));
  const close = el("button", { type: "button", className: "ghost", textContent: "Tutup" });
  close.addEventListener("click", () => box.replaceChildren());
  box.replaceChildren(el("div", { className: "card noprint" }, el("h3", { textContent: `Riwayat ${title}` }),
    items.length ? el("ul", {}, ...items) : el("p", { textContent: "Belum ada riwayat di aplikasi ini. Data lama diimpor tanpa riwayat." }), close));
  box.scrollIntoView();
}
