import { db, collection, onSnapshot } from "../db.js";
import { el, toast } from "../ui.js";

export const BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
export const today = () => new Date().toLocaleDateString("sv-SE");
export const money = (cents) => (cents / 100).toLocaleString("id-ID", { maximumFractionDigits: 0 });
export const field = (label, node) => el("label", {}, label, node);
export const cell = (value, className = "") => el("td", { textContent: value, className });
export const headRow = (titles) => el("thead", {}, el("tr", {}, ...titles.map((t) => el("th", { textContent: t }))));
export const table = (titles, body, className = "") => el("div", { className: "table-wrap" }, el("table", { className }, headRow(titles), body));

/** Memantau beberapa koleksi sekaligus. onData dipanggil setelah semuanya termuat. */
export function watch(names, onData) {
  const data = {};
  const stops = names.map((name) => onSnapshot(collection(db, name), (snapshot) => {
    data[name] = Object.fromEntries(snapshot.docs.map((d) => [d.id, d.data()]));
    if (names.every((n) => data[n])) onData(data);
  }, (error) => toast(error.message, true)));
  return () => stops.forEach((stop) => stop());
}

export const pick = (docs) => Object.fromEntries(Object.entries(docs).map(([id, d]) => [id, d.accounts ?? {}]));
export const level4 = (coa) => Object.values(coa).filter((a) => a.level === 4).sort((a, b) => a.id.localeCompare(b.id));

/** Transaksi unit usaha yang sudah sah: diverifikasi di aplikasi ini, atau berstatus Approved pada aplikasi lama. */
export const sah = (t) => t.status === "verified" || t.status === "journaled" || (t.status === "history" && t.approved === true);
